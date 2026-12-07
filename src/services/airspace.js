import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NCL_AIRPORT, NCL_SWEEP_RADIUS_NM, SECTOR_RADIUS_NM } from "../../config/airports.js";
import { DEFAULT_ORIGIN } from "../../config/household.js";
import { createAsyncCache, LruCache } from "../lib/cache.js";
import { fetchJson } from "../lib/http.js";
import {
  getAeroDataBoxKey,
  getAirLabsKey,
  getNclSchedules,
  mergeNclTimetable,
  normalizeAeroDataBoxSchedule,
} from "./airspaceTimetable.js";

export { NCL_AIRPORT, NCL_SWEEP_RADIUS_NM, SECTOR_RADIUS_NM, mergeNclTimetable, normalizeAeroDataBoxSchedule };

const AIRSPACE_CACHE_TTL_MS = 12_000;
const ROUTE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RECENT_BOARD_TTL_MS = 6 * 60 * 60 * 1000;
const NCL_BOARD_CACHE_PATH = join(process.cwd(), "cache", "ncl-board.json");

const airspaceCache = createAsyncCache(AIRSPACE_CACHE_TTL_MS);
const routeCache = new LruCache(400);
const recentNclBoard = new Map();

let boardLoadedFromDisk = false;
let lastBoardWriteAt = 0;
let bgPollerTimer = null;

export function haversineNm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 3440.065 * c;
}

export function formatAltitude(altFt, onGround = false) {
  if (onGround || altFt === "ground") return "GND";
  const n = Number(altFt);
  if (!Number.isFinite(n)) return "—";
  if (n >= 18000) return `FL${Math.round(n / 100)}`;
  return `${Math.round(n).toLocaleString("en-GB")} ft`;
}

export function classifyNclMovement(ac) {
  const destIcao = String(ac?.destination?.icao || "").toUpperCase();
  const destIata = String(ac?.destination?.iata || "").toUpperCase();
  const origIcao = String(ac?.origin?.icao || "").toUpperCase();
  const origIata = String(ac?.origin?.iata || "").toUpperCase();

  if (destIcao === "EGNT" || destIata === "NCL") return "arrival";
  if (origIcao === "EGNT" || origIata === "NCL") return "departure";

  const hasRoute = Boolean(destIcao || destIata || origIcao || origIata);
  if (!hasRoute) {
    const dist = Number(ac?.distNclNm);
    const alt = Number(ac?.altitudeFt);
    const vRate = Number(ac?.verticalRateFpm);
    if (Number.isFinite(dist) && dist <= 20 && Number.isFinite(alt) && Number.isFinite(vRate)) {
      if (alt <= 10000 && vRate < -250) return "arrival";
      if (alt <= 12000 && vRate > 350) return "departure";
    }
  }
  return "overflight";
}

async function lookupCallsignRoute(callsign) {
  const clean = String(callsign || "").trim().toUpperCase();
  if (!clean || !/^[A-Z0-9]{3,8}$/.test(clean)) return null;

  return routeCache.getOrLoad(clean, ROUTE_CACHE_TTL_MS, async () => {
    try {
      const data = await fetchJson(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(clean)}`, { timeoutMs: 3000 });
      const fr = data?.response?.flightroute;
      if (!fr) return null;
      return {
        airline: fr.airline?.name || null,
        iataFlight: fr.callsign_iata || null,
        origin: fr.origin
          ? {
              icao: fr.origin.icao_code || null,
              iata: fr.origin.iata_code || null,
              city: fr.origin.municipality || fr.origin.name || null,
            }
          : null,
        destination: fr.destination
          ? {
              icao: fr.destination.icao_code || null,
              iata: fr.destination.iata_code || null,
              city: fr.destination.municipality || fr.destination.name || null,
            }
          : null,
      };
    } catch {
      return null;
    }
  });
}

async function fetchRawAdsb() {
  const sources = [
    {
      name: "adsb.fi",
      url: `https://opendata.adsb.fi/api/v2/lat/${NCL_AIRPORT.lat}/lon/${NCL_AIRPORT.lon}/dist/${NCL_SWEEP_RADIUS_NM}`,
    },
    {
      name: "adsb.lol",
      url: `https://api.adsb.lol/v2/point/${NCL_AIRPORT.lat}/${NCL_AIRPORT.lon}/${NCL_SWEEP_RADIUS_NM}`,
    },
  ];

  let lastError = null;
  for (const src of sources) {
    try {
      const data = await fetchJson(src.url, { timeoutMs: 5500 });
      const list = Array.isArray(data?.aircraft) ? data.aircraft : Array.isArray(data?.ac) ? data.ac : [];
      return { source: src.name, list };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("ADS-B feeds unavailable");
}

function normalizeAircraft(raw, routeInfo) {
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const callsign = String(raw.flight || "").trim().toUpperCase() || null;
  const onGround = raw.alt_baro === "ground";
  const altitudeFt = onGround ? 0 : Number.isFinite(Number(raw.alt_baro)) ? Number(raw.alt_baro) : Number.isFinite(Number(raw.alt_geom)) ? Number(raw.alt_geom) : null;
  const speedKt = Number.isFinite(Number(raw.gs)) ? Math.round(Number(raw.gs)) : null;
  const headingDeg = Number.isFinite(Number(raw.track)) ? Math.round(Number(raw.track)) : Number.isFinite(Number(raw.true_heading)) ? Math.round(Number(raw.true_heading)) : 0;
  const verticalRateFpm = Number.isFinite(Number(raw.baro_rate)) ? Math.round(Number(raw.baro_rate)) : Number.isFinite(Number(raw.geom_rate)) ? Math.round(Number(raw.geom_rate)) : 0;
  const distHomeNm = Number(haversineNm(DEFAULT_ORIGIN.latitude, DEFAULT_ORIGIN.longitude, lat, lon).toFixed(1));
  const distNclNm = Number(haversineNm(NCL_AIRPORT.lat, NCL_AIRPORT.lon, lat, lon).toFixed(1));

  const item = {
    hex: String(raw.hex || "").toLowerCase(),
    callsign,
    iataFlight: routeInfo?.iataFlight || null,
    airline: routeInfo?.airline || null,
    registration: raw.r ? String(raw.r).trim() : null,
    type: raw.t ? String(raw.t).trim() : null,
    squawk: raw.squawk ? String(raw.squawk).trim() : null,
    lat,
    lon,
    altitudeFt,
    altitudeText: formatAltitude(altitudeFt, onGround),
    onGround,
    speedKt,
    headingDeg,
    verticalRateFpm,
    distHomeNm,
    distNclNm,
    origin: routeInfo?.origin || null,
    destination: routeInfo?.destination || null,
  };

  item.movement = classifyNclMovement(item);
  if (item.movement === "arrival" && !item.onGround) {
    item.etaMins = Math.max(1, Math.round((distNclNm / Math.max(120, speedKt || 180)) * 60));
  } else {
    item.etaMins = null;
  }
  return item;
}

async function ensureBoardLoadedFromDisk() {
  if (boardLoadedFromDisk) return;
  boardLoadedFromDisk = true;
  try {
    const raw = await readFile(NCL_BOARD_CACHE_PATH, "utf8");
    const entries = JSON.parse(raw);
    const now = Date.now();
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry?.key && now - Number(entry.seenAt || 0) <= RECENT_BOARD_TTL_MS) {
          entry.live = false;
          recentNclBoard.set(entry.key, entry);
        }
      }
    }
  } catch {
    // No persisted board yet
  }
}

async function persistBoardToDisk(nowMs) {
  if (nowMs - lastBoardWriteAt < 30_000) return;
  lastBoardWriteAt = nowMs;
  try {
    await mkdir(join(process.cwd(), "cache"), { recursive: true });
    await writeFile(NCL_BOARD_CACHE_PATH, JSON.stringify([...recentNclBoard.values()]), "utf8");
  } catch {
    // Non-fatal if cache dir cannot be written
  }
}

function updateLiveBoardMemory(aircraft, nowMs) {
  const liveMap = new Map();

  for (const ac of aircraft) {
    if (ac.movement !== "arrival" && ac.movement !== "departure") continue;
    const key = `${ac.movement}:${ac.callsign || ac.hex}`;
    const status =
      ac.movement === "arrival"
        ? ac.onGround || (ac.distNclNm <= 2 && (ac.altitudeFt ?? 9999) <= 450)
          ? "LANDED"
          : ac.distNclNm <= 12
            ? "APPROACH"
            : `INBOUND · ${ac.etaMins ?? "?"}M`
        : ac.onGround
          ? "TAXI / DEPARTING"
          : ac.distNclNm <= 15 && ac.verticalRateFpm > 200
            ? "CLIMBING"
            : "AIRBORNE";

    const entry = {
      key,
      hex: ac.hex,
      callsign: ac.callsign || ac.hex.toUpperCase(),
      iataFlight: ac.iataFlight,
      airline: ac.airline,
      type: ac.type,
      registration: ac.registration,
      movement: ac.movement,
      origin: ac.origin,
      destination: ac.destination,
      scheduledTime: null,
      estimatedTime: null,
      delayedMins: 0,
      gate: null,
      altitudeText: ac.altitudeText,
      distNclNm: ac.distNclNm,
      etaMins: ac.etaMins,
      status,
      live: true,
      seenAt: nowMs,
      sortTs: nowMs,
      seenTimeText: new Date(nowMs).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
    };
    recentNclBoard.set(key, entry);
    liveMap.set(key, entry);
  }

  for (const [key, entry] of recentNclBoard.entries()) {
    if (nowMs - entry.seenAt > RECENT_BOARD_TTL_MS) {
      recentNclBoard.delete(key);
      continue;
    }
    if (!liveMap.has(key)) {
      entry.live = false;
      if (entry.movement === "arrival" && !String(entry.status || "").startsWith("LANDED")) {
        entry.status = `LANDED ${entry.seenTimeText}`;
      } else if (entry.movement === "departure" && !String(entry.status || "").startsWith("DEPARTED")) {
        entry.status = `DEPARTED ${entry.seenTimeText}`;
      }
    }
  }

  void persistBoardToDisk(nowMs);
  return [...recentNclBoard.values()];
}

export async function getAirspaceTelemetry({ includeTimetable = true } = {}) {
  try {
    await ensureBoardLoadedFromDisk();

    return await airspaceCache.get(async () => {
      const nowMs = Date.now();
      const [{ source, list }, scheduleData] = await Promise.all([
        fetchRawAdsb(),
        getNclSchedules({ allowFetch: includeTimetable }),
      ]);

      const validRaw = list
        .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
        .map((r) => ({
          raw: r,
          distNcl: haversineNm(NCL_AIRPORT.lat, NCL_AIRPORT.lon, Number(r.lat), Number(r.lon)),
          alt: r.alt_baro === "ground" ? 0 : Number(r.alt_baro ?? r.alt_geom ?? 40000),
          vRate: Math.abs(Number(r.baro_rate ?? r.geom_rate ?? 0)),
        }));

      // Prioritize low-altitude / climbing / descending / close-to-NCL aircraft for route lookup
      validRaw.sort((a, b) => {
        const aPriority = (a.alt <= 18000 || a.vRate >= 300 ? 0 : 1000) + a.distNcl;
        const bPriority = (b.alt <= 18000 || b.vRate >= 300 ? 0 : 1000) + b.distNcl;
        return aPriority - bPriority;
      });

      const uncachedCallsigns = [];
      for (const entry of validRaw) {
        const cs = String(entry.raw.flight || "").trim().toUpperCase();
        if (cs && !routeCache.get(cs) && !uncachedCallsigns.includes(cs)) {
          uncachedCallsigns.push(cs);
        }
        if (uncachedCallsigns.length >= 24) break;
      }

      await Promise.allSettled(uncachedCallsigns.map((cs) => lookupCallsignRoute(cs)));

      const allNormalized = [];
      for (const entry of validRaw) {
        const cs = String(entry.raw.flight || "").trim().toUpperCase();
        const routeInfo = cs ? routeCache.get(cs) || null : null;
        const norm = normalizeAircraft(entry.raw, routeInfo);
        if (norm) allNormalized.push(norm);
      }

      const liveMemoryRows = updateLiveBoardMemory(allNormalized, nowMs);
      const merged = mergeNclTimetable(scheduleData, allNormalized, nowMs, liveMemoryRows);

      // Keep radar focused on 60 NM sector plus any live NCL arrivals/departures up to 150 NM
      const radarAircraft = allNormalized
        .filter((ac) => ac.distHomeNm <= SECTOR_RADIUS_NM || ac.movement === "arrival" || ac.movement === "departure")
        .sort((a, b) => a.distHomeNm - b.distHomeNm);

      return {
        ok: true,
        source,
        updatedAt: new Date(nowMs).toISOString(),
        origin: DEFAULT_ORIGIN,
        airport: NCL_AIRPORT,
        radiusNm: SECTOR_RADIUS_NM,
        nclSweepNm: NCL_SWEEP_RADIUS_NM,
        aircraft: radarAircraft,
        ncl: {
          arrivals: merged.arrivals,
          departures: merged.departures,
          timetableConfigured: Boolean(scheduleData.configured),
          timetableSource: scheduleData.source,
        },
      };
    });
  } catch (err) {
    return {
      ok: false,
      source: "unavailable",
      error: err.message,
      updatedAt: new Date().toISOString(),
      origin: DEFAULT_ORIGIN,
      airport: NCL_AIRPORT,
      radiusNm: SECTOR_RADIUS_NM,
      nclSweepNm: NCL_SWEEP_RADIUS_NM,
      aircraft: [],
      ncl: {
        arrivals: [],
        departures: [],
        timetableConfigured: Boolean(getAeroDataBoxKey() || getAirLabsKey()),
        timetableSource: "error",
      },
    };
  }
}

export function clearAirspaceBoardCache() {
  recentNclBoard.clear();
}

export function startAirspaceBackgroundPoller(intervalMs = 60_000) {
  if (bgPollerTimer) return;
  bgPollerTimer = setInterval(() => {
    getAirspaceTelemetry({ includeTimetable: false }).catch(() => {});
  }, intervalMs);
  bgPollerTimer.unref?.();
}

export function stopAirspaceBackgroundPoller() {
  if (bgPollerTimer) {
    clearInterval(bgPollerTimer);
    bgPollerTimer = null;
  }
}
