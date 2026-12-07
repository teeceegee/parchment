import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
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

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

function readJsonBody(request, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let body = "";
    let failed = false;
    request.on("data", (chunk) => {
      if (failed) return;
      body += chunk;
      if (body.length > maxBytes) {
        failed = true;
        request.destroy();
        reject(new Error("Payload too large"));
      }
    });
    request.on("end", () => {
      if (failed) return;
      try {
        resolve(body ? JSON.parse(body) : {});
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

async function getCombinedCssBuffer(publicDir) {
  const cssDir = join(publicDir, "css");
  let entries;
  try {
    entries = (await readdir(cssDir)).filter((f) => f.endsWith(".css")).sort();
  } catch {
    return null;
  }
  if (!entries.length) return null;
  const chunks = await Promise.all(entries.map((f) => readFile(join(cssDir, f))));
  return Buffer.concat(chunks.flatMap((buf) => [buf, Buffer.from("\n")]));
}

async function getAssetVersion(publicDir) {
  const hash = createHash("sha256");
  const cssBuf = await getCombinedCssBuffer(publicDir);
  if (cssBuf) hash.update(cssBuf);
  try {
    hash.update(await readFile(join(publicDir, "app.js")));
  } catch {
    // Ignore if app.js is absent in minimal test fixtures
  }
  return hash.digest("hex").slice(0, 10);
}

async function tryServeModularCss(publicDir, request, response) {
  const combined = await getCombinedCssBuffer(publicDir);
  if (!combined) return false;
  const etag = computeEtag(combined);
  if (request.headers["if-none-match"] === etag) {
    response.writeHead(304, { etag, "cache-control": "no-cache" });
    response.end();
    return true;
  }
  response.writeHead(200, {
    "content-type": "text/css; charset=utf-8",
    "cache-control": "no-cache",
    etag,
  });
  response.end(combined);
  return true;
}

async function serveStatic(publicDir, request, response, pathname) {
  if (pathname === "/styles.css") {
    const servedModular = await tryServeModularCss(publicDir, request, response);
    if (servedModular) return;
  }

  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(publicDir, requested));
  if (!filePath.startsWith(publicDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    let body = await readFile(filePath);
    if (requested === "/index.html") {
      const version = await getAssetVersion(publicDir);
      const html = body
        .toString("utf8")
        .replace(/href="\/styles\.css(?:\?v=[^"]*)?"/, `href="/styles.css?v=${version}"`)
        .replace(/src="\/app\.js(?:\?v=[^"]*)?"/, `src="/app.js?v=${version}"`);
      body = Buffer.from(html, "utf8");
    }
    const etag = computeEtag(body);
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, { etag, "cache-control": "no-cache" });
      response.end();
      return;
    }
    response.writeHead(200, {
      "content-type": MIME_TYPES[extname(filePath)] || "application/octet-stream",
      "cache-control": "no-cache",
      etag,
    });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
}

export function createRequestHandler({ publicDir }) {
  return async function handleRequest(request, response) {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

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
  };
}
