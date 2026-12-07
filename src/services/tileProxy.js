import { LruCache } from "../lib/cache.js";

const tileCache = new LruCache(250);

async function fetchCachedTile(cacheKey, upstreamUrl, ttlMs) {
  return tileCache.getOrLoad(cacheKey, ttlMs, async () => {
    const res = await fetch(upstreamUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      const err = new Error(`Upstream tile HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return Buffer.from(await res.arrayBuffer());
  });
}

function isValidTileCoords(zStr, xStr, yStr) {
  const z = Number(zStr);
  const x = Number(xStr);
  const y = Number(yStr);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (z < 0 || z > 19) return false;
  const max = 2 ** z;
  return x >= 0 && x < max && y >= 0 && y < max;
}

function sendBadTile(response) {
  response.writeHead(400);
  response.end();
}

export async function handleTileProxy(pathname, response) {
  const radarMatch = /^\/api\/radar-tile\/([a-z0-9_-]{4,32})\/(\d{1,2})\/(\d+)\/(\d+)\.png$/i.exec(pathname);
  if (radarMatch) {
    const [, frameId, z, x, y] = radarMatch;
    if (!isValidTileCoords(z, x, y)) {
      sendBadTile(response);
      return true;
    }
    const url = `https://tilecache.rainviewer.com/v2/radar/${encodeURIComponent(frameId)}/256/${z}/${x}/${y}/2/1_1.png`;
    await respondTile(response, `radar:${frameId}:${z}:${x}:${y}`, url, 30 * 60 * 1000, 1800);
    return true;
  }

  const mapMatch = /^\/api\/map-tile\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(pathname);
  if (mapMatch) {
    const [, z, x, y] = mapMatch;
    if (!isValidTileCoords(z, x, y)) {
      sendBadTile(response);
      return true;
    }
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    if (!tomtomKey) {
      response.writeHead(404);
      response.end();
      return true;
    }
    const url = `https://api.tomtom.com/map/1/tile/basic/night/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}`;
    await respondTile(response, `map:${z}:${x}:${y}`, url, 12 * 60 * 60 * 1000, 86400);
    return true;
  }

  const trafficMatch = /^\/api\/traffic-tile\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(pathname);
  if (trafficMatch) {
    const [, z, x, y] = trafficMatch;
    if (!isValidTileCoords(z, x, y)) {
      sendBadTile(response);
      return true;
    }
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    if (!tomtomKey) {
      response.writeHead(404);
      response.end();
      return true;
    }
    const url = `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}`;
    await respondTile(response, `traffic:${z}:${x}:${y}`, url, 2 * 60 * 1000, 120);
    return true;
  }

  const airspaceMatch = /^\/api\/airspace-tile\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(pathname);
  if (airspaceMatch) {
    const [, z, x, y] = airspaceMatch;
    if (!isValidTileCoords(z, x, y)) {
      sendBadTile(response);
      return true;
    }
    const url = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
    await respondTile(response, `airspace:${z}:${x}:${y}`, url, 12 * 60 * 60 * 1000, 86400);
    return true;
  }

  return false;
}

async function respondTile(response, cacheKey, upstreamUrl, memTtlMs, maxAgeSec) {
  try {
    const buf = await fetchCachedTile(cacheKey, upstreamUrl, memTtlMs);
    response.writeHead(200, {
      "content-type": "image/png",
      "cache-control": `public, max-age=${maxAgeSec}`,
    });
    response.end(buf);
  } catch (err) {
    response.writeHead(err?.status && err.status >= 400 && err.status < 600 ? err.status : 502);
    response.end();
  }
}

export function getTileCacheStats() {
  return { entries: tileCache.size, maxEntries: tileCache.maxEntries };
}
