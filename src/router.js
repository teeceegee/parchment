import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { getAirspaceTelemetry } from "./services/airspace.js";
import { getCalendarEvents } from "./services/calendar.js";
import { getDrivingRouteDetail, getDrivingTimes } from "./services/driving.js";
import { getHomeControls, setRoomTemperature, triggerHomeScript } from "./services/homeControls.js";
import { getLifeSupport, toggleLifeSupportLight } from "./services/lifeSupport.js";
import { getTileCacheStats, handleTileProxy } from "./services/tileProxy.js";
import { getCommuteTransit } from "./services/transit.js";
import { getCachedVehiclesFallback, getVehiclesTelemetry, setVehicleClimate } from "./services/vehicles.js";
import { getWeather } from "./services/weather.js";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "SAMEORIGIN",
};

function withSecurityHeaders(headers = {}) {
  return { ...SECURITY_HEADERS, ...headers };
}

function sendJson(response, status, body) {
  response.writeHead(status, withSecurityHeaders({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }));
  response.end(JSON.stringify(body));
}

function isSameOriginPost(request) {
  const ct = String(request.headers["content-type"] || "").toLowerCase();
  if (!ct.includes("application/json")) return false;
  const fetchSite = String(request.headers["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite === "cross-site") return false;
  const origin = request.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(request.headers.host || "").toLowerCase();
      if (!reqHost || originHost !== reqHost) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function readJsonBody(request, maxBytes = 16384) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let failed = false;
    request.on("data", (chunk) => {
      if (failed) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        failed = true;
        request.destroy();
        reject(new Error("Payload too large"));
        return;
      }
      chunks.push(buf);
    });
    request.on("end", () => {
      if (failed) return;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", (err) => {
      if (!failed) reject(err);
    });
  });
}

function computeEtag(buffer) {
  return `"${createHash("sha256").update(buffer).digest("hex").slice(0, 16)}"`;
}

let cssCache = { key: "", combined: null, etag: "" };
let assetVersionCache = { key: "", version: "" };

async function getCombinedCss(publicDir) {
  const cssDir = join(publicDir, "css");
  let entries;
  try {
    entries = (await readdir(cssDir)).filter((f) => f.endsWith(".css")).sort();
  } catch {
    return null;
  }
  if (!entries.length) return null;
  const stats = await Promise.all(entries.map((f) => stat(join(cssDir, f))));
  const key = entries.map((f, i) => `${f}:${stats[i].mtimeMs}`).join("|");
  if (cssCache.key === key && cssCache.combined) {
    return cssCache;
  }
  const chunks = await Promise.all(entries.map((f) => readFile(join(cssDir, f))));
  const combined = Buffer.concat(chunks.flatMap((buf) => [buf, Buffer.from("\n")]));
  cssCache = { key, combined, etag: computeEtag(combined) };
  return cssCache;
}

async function getAssetVersion(publicDir) {
  const css = await getCombinedCss(publicDir);
  let appStatMtime = 0;
  try {
    appStatMtime = (await stat(join(publicDir, "app.js"))).mtimeMs;
  } catch {
    // Ignore if app.js is absent in minimal test fixtures
  }
  const key = `${css?.key || ""}|app.js:${appStatMtime}`;
  if (assetVersionCache.key === key && assetVersionCache.version) {
    return assetVersionCache.version;
  }
  const hash = createHash("sha256");
  if (css?.combined) hash.update(css.combined);
  try {
    hash.update(await readFile(join(publicDir, "app.js")));
  } catch {
    // Ignore
  }
  const version = hash.digest("hex").slice(0, 10);
  assetVersionCache = { key, version };
  return version;
}

async function tryServeModularCss(publicDir, request, response) {
  const css = await getCombinedCss(publicDir);
  if (!css) return false;
  if (request.headers["if-none-match"] === css.etag) {
    response.writeHead(304, withSecurityHeaders({ etag: css.etag, "cache-control": "no-cache" }));
    response.end();
    return true;
  }
  response.writeHead(200, withSecurityHeaders({
    "content-type": "text/css; charset=utf-8",
    "cache-control": "no-cache",
    etag: css.etag,
  }));
  response.end(css.combined);
  return true;
}

async function serveStatic(publicDir, request, response, pathname) {
  if (pathname === "/styles.css") {
    const servedModular = await tryServeModularCss(publicDir, request, response);
    if (servedModular) return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    response.writeHead(400, withSecurityHeaders());
    response.end("Bad request");
    return;
  }
  if (decodedPath.includes("\0")) {
    response.writeHead(400, withSecurityHeaders());
    response.end("Bad request");
    return;
  }

  const resolvedPublicDir = resolve(publicDir);
  const filePath = resolve(resolvedPublicDir, `.${decodedPath.startsWith("/") ? decodedPath : `/${decodedPath}`}`);
  if (filePath !== resolvedPublicDir && !filePath.startsWith(resolvedPublicDir + sep)) {
    response.writeHead(403, withSecurityHeaders());
    response.end("Forbidden");
    return;
  }

  try {
    let body = await readFile(filePath);
    if (decodedPath === "/index.html") {
      const version = await getAssetVersion(resolvedPublicDir);
      const html = body
        .toString("utf8")
        .replace(/href="\/styles\.css(?:\?v=[^"]*)?"/, `href="/styles.css?v=${version}"`)
        .replace(/src="\/app\.js(?:\?v=[^"]*)?"/, `src="/app.js?v=${version}"`);
      body = Buffer.from(html, "utf8");
    }
    const etag = computeEtag(body);
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, withSecurityHeaders({ etag, "cache-control": "no-cache" }));
      response.end();
      return;
    }
    response.writeHead(200, withSecurityHeaders({
      "content-type": MIME_TYPES[extname(filePath)] || "application/octet-stream",
      "cache-control": "no-cache",
      etag,
    }));
    response.end(body);
  } catch {
    response.writeHead(404, withSecurityHeaders());
    response.end("Not found");
  }
}

export function createRequestHandler({ publicDir }) {
  return async function handleRequest(request, response) {
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

      if (request.method === "POST" && !isSameOriginPost(request)) {
        sendJson(response, 403, { error: "Forbidden: same-origin JSON required" });
        return;
      }

    if (url.pathname === "/api/health") {
      sendJson(response, 200, {
        status: "ok",
        service: "parchment",
        time: new Date().toISOString(),
        tileCache: getTileCacheStats(),
      });
      return;
    }

    if (url.pathname === "/api/calendar") {
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      const fromTime = from ? Date.parse(from) : Number.NEGATIVE_INFINITY;
      const toTime = to ? Date.parse(to) : Number.POSITIVE_INFINITY;
      const calendar = await getCalendarEvents();
      const events = calendar.events.filter((item) => Date.parse(item.end) >= fromTime && Date.parse(item.start) <= toTime);
      sendJson(response, 200, { ...calendar, generatedAt: new Date().toISOString(), events });
      return;
    }

    if (url.pathname === "/api/weather") {
      try {
        sendJson(response, 200, await getWeather(url.searchParams.get("date") || undefined));
      } catch (error) {
        sendJson(response, 200, { configured: false, error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/home-controls" && request.method === "GET") {
      try {
        sendJson(response, 200, await getHomeControls());
      } catch (error) {
        sendJson(response, 502, { configured: true, error: error.message, rooms: [] });
      }
      return;
    }

    if (url.pathname === "/api/home-controls/temperature" && request.method === "POST") {
      try {
        const body = await readJsonBody(request);
        const result = await setRoomTemperature(body.room, body.temperature);
        sendJson(response, result.status, result.body);
      } catch (error) {
        sendJson(response, 502, { error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/home-controls/script" && request.method === "POST") {
      try {
        const body = await readJsonBody(request);
        const result = await triggerHomeScript(body.script, body.action);
        sendJson(response, result.status, result.body);
      } catch (error) {
        sendJson(response, 502, { error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/life-support" && request.method === "GET") {
      try {
        sendJson(response, 200, await getLifeSupport());
      } catch (error) {
        sendJson(response, 502, { configured: true, error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/life-support/light" && request.method === "POST") {
      try {
        const body = await readJsonBody(request);
        const result = await toggleLifeSupportLight(body.entityId, body.on);
        sendJson(response, result.status, result.body);
      } catch (error) {
        sendJson(response, 502, { error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/vehicles/climate" && request.method === "POST") {
      try {
        const body = await readJsonBody(request);
        const result = await setVehicleClimate(body.vehicle, body.action);
        sendJson(response, result.status, result.body);
      } catch (error) {
        sendJson(response, 502, { error: error.message });
      }
      return;
    }

    if (url.pathname === "/api/vehicles") {
      try {
        const forceRefresh = url.searchParams.get("refresh") === "1";
        sendJson(response, 200, await getVehiclesTelemetry(forceRefresh));
      } catch (error) {
        sendJson(response, 200, {
          configured: true,
          generatedAt: new Date().toISOString(),
          error: error.message,
          evs: getCachedVehiclesFallback(),
        });
      }
      return;
    }

    if (url.pathname === "/api/driving/route") {
      try {
        const id = url.searchParams.get("id") || "";
        const detail = await getDrivingRouteDetail(id);
        if (!detail) {
          sendJson(response, 404, { error: "Unknown destination" });
          return;
        }
        sendJson(response, 200, detail);
      } catch (error) {
        sendJson(response, 502, { error: error.message });
      }
      return;
    }

    if (await handleTileProxy(url.pathname, response)) {
      return;
    }

    if (url.pathname === "/api/driving") {
      try {
        sendJson(response, 200, await getDrivingTimes());
      } catch (error) {
        sendJson(response, 200, {
          generatedAt: new Date().toISOString(),
          liveTraffic: false,
          error: error.message,
          routes: [],
        });
      }
      return;
    }

    if (url.pathname === "/api/airspace" && request.method === "GET") {
      sendJson(response, 200, await getAirspaceTelemetry());
      return;
    }

    if (url.pathname === "/api/commute") {
      sendJson(response, 200, await getCommuteTransit());
      return;
    }

      await serveStatic(publicDir, request, response, url.pathname);
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 500, { error: error?.message || "Internal server error" });
      } else {
        response.end();
      }
    }
  };
}
