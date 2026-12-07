import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_ORIGIN } from "../../config/household.js";
import { createAsyncCache, LruCache } from "../lib/cache.js";

export const NCL_AIRPORT = {
  icao: "EGNT",
  iata: "NCL",
  name: "Newcastle International",
  lat: 55.0375,
  lon: -1.6917,
};

export const SECTOR_RADIUS_NM = 60;

const AIRSPACE_CACHE_TTL_MS = 12_000;
const ROUTE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RECENT_BOARD_TTL_MS = 2 * 60 * 60 * 1000;
const NCL_CACHE_PATH = join(process.cwd(), "cache", "ncl-schedules.json");

const AIRPORT_CITIES = {
  LHR: "London Heathrow",
  LGW: "London Gatwick",
  BRS: "Bristol",
  SOU: "Southampton",
  EXT: "Exeter",
  BHD: "Belfast City",
  BFS: "Belfast Intl",
  DUB: "Dublin",
  ABZ: "Aberdeen",
  JER: "Jersey",
  GCI: "Guernsey",
  IOM: "Isle of Man",
  AMS: "Amsterdam",
  CDG: "Paris CDG",
  DXB: "Dubai",
  ALC: "Alicante",
  AGP: "Malaga",
  PMI: "Palma de Mallorca",
  TFS: "Tenerife South",
  LPA: "Gran Canaria",
  ACE: "Lanzarote",
  FAO: "Faro",
  KRK: "Krakow",
  GDN: "Gdansk",
  WRO: "Wroclaw",
  BGO: "Bergen",
  SVG: "Stavanger",
  CPH: "Copenhagen",
  DUS: "Dusseldorf",
  FRA: "Frankfurt",
  GVA: "Geneva",
  FCO: "Rome",
  MLA: "Malta",
  PFO: "Paphos",
  LCA: "Larnaca",
  AYT: "Antalya",
  DLM: "Dalaman",
  BJV: "Bodrum",
  HRG: "Hurghada",
  SSH: "Sharm el-Sheikh",
  CUN: "Cancun",
  MCO: "Orlando",
  REU: "Reus",
  IBZ: "Ibiza",
  MAH: "Menorca",
  FUE: "Fuerteventura",
  CFU: "Corfu",
  RHO: "Rhodes",
  HER: "Heraklion",
  ZTH: "Zakynthos",
  EWR: "Newark",
};

const airspaceCache = createAsyncCache(AIRSPACE_CACHE_TTL_MS);
const routeCache = new LruCache(400);
const recentNclBoard = new Map();

let memScheduleCache = null;

function getAirLabsKey() {
  return String(process.env.AIRLABS_API_KEY || "").trim();
}

function getAirLabsTtlMs() {
  const mins = Number(process.env.AIRLABS_CACHE_MINUTES);
  const safeMins = Number.isFinite(mins) && mins >= 5 ? mins : 45;
  return safeMins * 60 * 1000;
}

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

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "Parchment-LCARS/2.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function lookupCallsignRoute(callsign) {
  const clean = String(callsign || "").trim().toUpperCase();
  if (!clean || !/^[A-Z0-9]{3,8}$/.test(clean)) return null;

  return routeCache.getOrLoad(clean, ROUTE_CACHE_TTL_MS, async () => {
    try {
      const data = await fetchJsonWithTimeout(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(clean)}`, 3000);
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
      url: `https://opendata.adsb.fi/api/v2/lat/${NCL_AIRPORT.lat}/lon/${NCL_AIRPORT.lon}/dist/${SECTOR_RADIUS_NM}`,
    },
    {
      name: "adsb.lol",
      url: `https://api.adsb.lol/v2/point/${NCL_AIRPORT.lat}/${NCL_AIRPORT.lon}/${SECTOR_RADIUS_NM}`,
    },
  ];

  let lastError = null;
  for (const src of sources) {
    try {
      const data = await fetchJsonWithTimeout(src.url, 5000);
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
      if (entry.movement === "arrival" && entry.status !== "LANDED") {
        entry.status = `LANDED ${entry.seenTimeText}`;
      } else if (entry.movement === "departure" && entry.status !== "DEPARTED") {
        entry.status = `DEPARTED ${entry.seenTimeText}`;
      }
    }
  }

  return [...recentNclBoard.values()];
}

function formatTimeHhMm(tsMs, fallbackStr) {
  if (Number.isFinite(tsMs) && tsMs > 0) {
    return new Date(tsMs).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (typeof fallbackStr === "string" && fallbackStr.length >= 16) {
    return fallbackStr.slice(11, 16);
  }
  return null;
}

function parseScheduleTs(tsSec, timeStr) {
  if (Number.isFinite(Number(tsSec)) && Number(tsSec) > 0) {
    return Number(tsSec) * 1000;
  }
  if (typeof timeStr === "string" && timeStr) {
    const parsed = Date.parse(timeStr.replace(" ", "T"));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function cityForIata(iata) {
  const code = String(iata || "").toUpperCase();
  return AIRPORT_CITIES[code] || code || null;
}

export function mergeNclTimetable(scheduleData, liveAircraft, nowMs = Date.now()) {
  const rawArr = Array.isArray(scheduleData?.arrivals) ? scheduleData.arrivals : [];
  const rawDep = Array.isArray(scheduleData?.departures) ? scheduleData.departures : [];

  const liveByHex = new Map();
  const liveByIcao = new Map();
  const liveByIata = new Map();
  for (const ac of liveAircraft) {
    if (ac.hex) liveByHex.set(ac.hex.toLowerCase(), ac);
    if (ac.callsign) liveByIcao.set(ac.callsign.toUpperCase(), ac);
    if (ac.iataFlight) liveByIata.set(ac.iataFlight.toUpperCase(), ac);
  }

  const matchedLiveKeys = new Set();
  const windowStart = nowMs - 90 * 60 * 1000;
  const windowEnd = nowMs + 12 * 60 * 60 * 1000;

  const mapScheduleList = (list, movement) => {
    const seenFlights = new Set();
    const rows = [];

    for (const item of list) {
      // Skip codeshare marketing rows so we keep the operating flight
      if (item.cs_flight_iata) continue;

      const flightIata = String(item.flight_iata || "").trim().toUpperCase() || null;
      const flightIcao = String(item.flight_icao || "").trim().toUpperCase() || null;
      const dedupeId = `${movement}:${flightIata || flightIcao || ""}`;
      if (!flightIata && !flightIcao) continue;
      if (seenFlights.has(dedupeId)) continue;
      seenFlights.add(dedupeId);

      const isArr = movement === "arrival";
      const schedTs = parseScheduleTs(isArr ? item.arr_time_ts : item.dep_time_ts, isArr ? item.arr_time : item.dep_time);
      const estTs = parseScheduleTs(isArr ? item.arr_estimated_ts : item.dep_estimated_ts, isArr ? item.arr_estimated : item.dep_estimated);
      const sortTs = estTs || schedTs || nowMs;

      const rawStatus = String(item.status || "scheduled").toLowerCase();
      if (rawStatus !== "active" && schedTs && (sortTs < windowStart || sortTs > windowEnd)) {
        continue;
      }

      const hexMatch = item.aircraft_icao24 ? liveByHex.get(String(item.aircraft_icao24).toLowerCase()) : null;
      const icaoMatch = flightIcao ? liveByIcao.get(flightIcao) : null;
      const iataMatch = flightIata ? liveByIata.get(flightIata) : null;
      const liveAc = hexMatch || icaoMatch || iataMatch || null;

      if (liveAc) {
        matchedLiveKeys.add(`${liveAc.movement}:${liveAc.callsign || liveAc.hex}`);
      }

      const delayedMins = Number(isArr ? item.arr_delayed ?? item.delayed : item.dep_delayed ?? item.delayed) || 0;
      const scheduledTime = formatTimeHhMm(schedTs, isArr ? item.arr_time : item.dep_time);
      const estimatedTime = estTs && schedTs && Math.abs(estTs - schedTs) >= 60_000
        ? formatTimeHhMm(estTs, isArr ? item.arr_estimated : item.dep_estimated)
        : null;

      let status;
      if (liveAc) {
        status = isArr
          ? liveAc.onGround || (liveAc.distNclNm <= 2 && (liveAc.altitudeFt ?? 9999) <= 450)
            ? "LANDED"
            : liveAc.distNclNm <= 12
              ? "APPROACH"
              : `INBOUND · ${liveAc.etaMins ?? "?"}M`
          : liveAc.onGround
            ? "TAXI"
            : liveAc.distNclNm <= 15 && liveAc.verticalRateFpm > 200
              ? "CLIMBING"
              : "AIRBORNE";
      } else if (rawStatus === "cancelled") {
        status = "CANCELLED";
      } else if (rawStatus === "landed") {
        status = "LANDED";
      } else if (rawStatus === "active") {
        status = isArr ? "EN ROUTE" : "DEPARTED";
      } else if (delayedMins >= 5) {
        status = `DELAYED +${delayedMins}M`;
      } else {
        status = "SCHEDULED";
      }

      const orgIata = item.dep_iata ? String(item.dep_iata).toUpperCase() : null;
      const dstIata = item.arr_iata ? String(item.arr_iata).toUpperCase() : null;

      rows.push({
        key: dedupeId,
        hex: liveAc?.hex || (item.aircraft_icao24 ? String(item.aircraft_icao24).toLowerCase() : null),
        callsign: flightIcao || flightIata,
        iataFlight: flightIata,
        airline: liveAc?.airline || item.airline_iata || null,
        type: liveAc?.type || item.aircraft_icao || item.aircraft_iata || null,
        registration: liveAc?.registration || null,
        movement,
        origin: { iata: orgIata, icao: item.dep_icao || null, city: cityForIata(orgIata) },
        destination: { iata: dstIata, icao: item.arr_icao || null, city: cityForIata(dstIata) },
        scheduledTime,
        estimatedTime,
        delayedMins,
        gate: isArr ? item.arr_gate || null : item.dep_gate || null,
        altitudeText: liveAc?.altitudeText || null,
        distNclNm: liveAc?.distNclNm ?? null,
        etaMins: liveAc?.etaMins ?? null,
        status,
        live: Boolean(liveAc),
        sortTs,
      });
    }
    return rows;
  };

  const arrivals = mapScheduleList(rawArr, "arrival");
  const departures = mapScheduleList(rawDep, "departure");

  // Merge any live/recent ADS-B NCL flights not already matched in the schedule
  const liveMemoryRows = updateLiveBoardMemory(liveAircraft, nowMs);
  for (const row of liveMemoryRows) {
    if (matchedLiveKeys.has(row.key)) continue;
    if (row.movement === "arrival") arrivals.push(row);
    else if (row.movement === "departure") departures.push(row);
  }

  const sortRows = (a, b) => (a.sortTs || 0) - (b.sortTs || 0);
  arrivals.sort(sortRows);
  departures.sort(sortRows);

  return { arrivals, departures };
}

async function getNclSchedules() {
  const apiKey = getAirLabsKey();
  if (!apiKey) return { configured: false, source: "adsb-only", arrivals: [], departures: [] };

  const ttlMs = getAirLabsTtlMs();
  const now = Date.now();

  if (memScheduleCache && now - memScheduleCache.fetchedAt < ttlMs) {
    return { configured: true, source: "airlabs-mem", ...memScheduleCache };
  }

  try {
    const rawDisk = await readFile(NCL_CACHE_PATH, "utf8");
    const parsed = JSON.parse(rawDisk);
    if (parsed && now - Number(parsed.fetchedAt || 0) < ttlMs) {
      memScheduleCache = parsed;
      return { configured: true, source: "airlabs-disk", ...parsed };
    }
  } catch {
    // Disk cache miss or unreadable
  }

  try {
    const fields =
      "airline_iata,flight_iata,flight_icao,cs_flight_iata,dep_iata,dep_icao,dep_gate,dep_time,dep_time_ts,dep_estimated,dep_estimated_ts,dep_delayed,arr_iata,arr_icao,arr_gate,arr_time,arr_time_ts,arr_estimated,arr_estimated_ts,arr_delayed,status,delayed,aircraft_iata,aircraft_icao,aircraft_icao24";
    const [arrJson, depJson] = await Promise.all([
      fetchJsonWithTimeout(`https://airlabs.co/api/v9/schedules?arr_iata=NCL&_fields=${fields}&api_key=${encodeURIComponent(apiKey)}`, 7000),
      fetchJsonWithTimeout(`https://airlabs.co/api/v9/schedules?dep_iata=NCL&_fields=${fields}&api_key=${encodeURIComponent(apiKey)}`, 7000),
    ]);

    const payload = {
      fetchedAt: now,
      arrivals: Array.isArray(arrJson?.response) ? arrJson.response : [],
      departures: Array.isArray(depJson?.response) ? depJson.response : [],
    };
    memScheduleCache = payload;
    await mkdir(join(process.cwd(), "cache"), { recursive: true });
    await writeFile(NCL_CACHE_PATH, JSON.stringify(payload), "utf8");
    return { configured: true, source: "airlabs-live", ...payload };
  } catch {
    if (memScheduleCache) {
      return { configured: true, source: "airlabs-stale", ...memScheduleCache };
    }
    return { configured: true, source: "airlabs-error", arrivals: [], departures: [] };
  }
}

export async function getAirspaceTelemetry() {
  try {
    return await airspaceCache.get(async () => {
      const nowMs = Date.now();
      const [{ source, list }, scheduleData] = await Promise.all([
        fetchRawAdsb(),
        getNclSchedules(),
      ]);

      const validRaw = list.filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)));
      const uncachedCallsigns = [];
      for (const r of validRaw) {
        const cs = String(r.flight || "").trim().toUpperCase();
        if (cs && !routeCache.get(cs) && !uncachedCallsigns.includes(cs)) {
          uncachedCallsigns.push(cs);
        }
        if (uncachedCallsigns.length >= 16) break;
      }

      await Promise.allSettled(uncachedCallsigns.map((cs) => lookupCallsignRoute(cs)));

      const aircraft = [];
      for (const r of validRaw) {
        const cs = String(r.flight || "").trim().toUpperCase();
        const routeInfo = cs ? routeCache.get(cs) || null : null;
        const norm = normalizeAircraft(r, routeInfo);
        if (norm) aircraft.push(norm);
      }

      aircraft.sort((a, b) => a.distHomeNm - b.distHomeNm);
      const merged = mergeNclTimetable(scheduleData, aircraft, nowMs);

      return {
        ok: true,
        source,
        updatedAt: new Date(nowMs).toISOString(),
        origin: DEFAULT_ORIGIN,
        airport: NCL_AIRPORT,
        radiusNm: SECTOR_RADIUS_NM,
        aircraft,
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
      aircraft: [],
      ncl: { arrivals: [], departures: [], timetableConfigured: Boolean(getAirLabsKey()), timetableSource: "error" },
    };
  }
}
