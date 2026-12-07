import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cityForIata } from "../../config/airports.js";

const NCL_CACHE_PATH = join(process.cwd(), "cache", "ncl-schedules.json");

let memScheduleCache = null;

export function getAirLabsKey() {
  return String(process.env.AIRLABS_API_KEY || "").trim();
}

export function getAeroDataBoxKey() {
  return String(process.env.AERODATABOX_RAPIDAPI_KEY || "").trim();
}

function getAirLabsTtlMs() {
  const mins = Number(process.env.AIRLABS_CACHE_MINUTES);
  const safeMins = Number.isFinite(mins) && mins >= 5 ? mins : 45;
  return safeMins * 60 * 1000;
}

function getAeroDataBoxTtlMs() {
  const hours = Number(process.env.AERODATABOX_CACHE_HOURS);
  const safeHours = Number.isFinite(hours) && hours >= 1 ? hours : 6;
  return safeHours * 60 * 60 * 1000;
}

export async function fetchJsonWithTimeout(url, timeoutMs = 4500, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "Parchment-LCARS/2.0",
        ...extraHeaders,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function formatTimeHhMm(tsMs, fallbackStr) {
  if (Number.isFinite(tsMs) && tsMs > 0) {
    return new Date(tsMs).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (typeof fallbackStr === "string" && fallbackStr.length >= 16) {
    return fallbackStr.slice(11, 16);
  }
  return null;
}

export function parseScheduleTs(tsSec, timeStr) {
  if (Number.isFinite(Number(tsSec)) && Number(tsSec) > 0) {
    return Number(tsSec) * 1000;
  }
  if (typeof timeStr === "string" && timeStr) {
    const parsed = Date.parse(timeStr.replace(" ", "T"));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function normalizeAeroDataBoxSchedule(json) {
  const mapFlight = (f, movement) => {
    const isArr = movement === "arrival";
    const schedStr = f?.movement?.scheduledTime?.utc || f?.movement?.scheduledTime?.local || null;
    const revStr = f?.movement?.revisedTime?.utc || f?.movement?.revisedTime?.local || null;
    const schedTs = schedStr ? Math.floor(Date.parse(schedStr) / 1000) : null;
    const revTs = revStr ? Math.floor(Date.parse(revStr) / 1000) : null;
    const delayedMins = schedTs && revTs && revTs > schedTs ? Math.round((revTs - schedTs) / 60) : 0;

    const cleanNum = String(f?.number || "").replace(/\s+/g, "").toUpperCase();
    const otherAirport = f?.movement?.airport || {};
    const statusRaw = String(f?.status || "Expected").toLowerCase();
    const status = statusRaw.includes("cancel")
      ? "cancelled"
      : statusRaw.includes("arrived") || statusRaw.includes("landed")
        ? "landed"
        : statusRaw.includes("departed") || statusRaw.includes("enroute") || statusRaw.includes("approaching")
          ? "active"
          : "scheduled";

    return {
      flight_iata: cleanNum || null,
      flight_icao: f?.callSign ? String(f.callSign).trim().toUpperCase() : null,
      airline_iata: f?.airline?.name || f?.airline?.iata || null,
      dep_iata: isArr ? otherAirport.iata || null : "NCL",
      dep_icao: isArr ? otherAirport.icao || null : "EGNT",
      dep_gate: isArr ? null : f?.movement?.gate || null,
      dep_time_ts: isArr ? null : schedTs,
      dep_estimated_ts: isArr ? null : revTs,
      dep_delayed: isArr ? 0 : delayedMins,
      arr_iata: isArr ? "NCL" : otherAirport.iata || null,
      arr_icao: isArr ? "EGNT" : otherAirport.icao || null,
      arr_gate: isArr ? f?.movement?.gate || null : null,
      arr_time_ts: isArr ? schedTs : null,
      arr_estimated_ts: isArr ? revTs : null,
      arr_delayed: isArr ? delayedMins : 0,
      status,
      delayed: delayedMins,
      aircraft_icao: f?.aircraft?.model || null,
      aircraft_icao24: f?.aircraft?.modeS ? String(f.aircraft.modeS).toLowerCase() : null,
    };
  };

  return {
    arrivals: (Array.isArray(json?.arrivals) ? json.arrivals : []).map((f) => mapFlight(f, "arrival")),
    departures: (Array.isArray(json?.departures) ? json.departures : []).map((f) => mapFlight(f, "departure")),
  };
}

export function mergeNclTimetable(scheduleData, liveAircraft, nowMs = Date.now(), liveMemoryRows = []) {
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

  for (const row of liveMemoryRows) {
    if (matchedLiveKeys.has(row.key)) continue;
    if (row.movement === "arrival") arrivals.push(row);
    else if (row.movement === "departure") departures.push(row);
  }

  const sortRows = (a, b) => {
    if (a.live !== b.live) return a.live ? -1 : 1;
    if (a.live && b.live) return (a.distNclNm ?? 999) - (b.distNclNm ?? 999);
    return (a.sortTs || 0) - (b.sortTs || 0);
  };
  arrivals.sort(sortRows);
  departures.sort(sortRows);

  return { arrivals, departures };
}

export async function getNclSchedules({ allowFetch = true } = {}) {
  const aeroKey = getAeroDataBoxKey();
  const airLabsKey = getAirLabsKey();
  const configured = Boolean(aeroKey || airLabsKey);
  if (!configured) return { configured: false, source: "adsb-150nm", arrivals: [], departures: [] };

  const ttlMs = aeroKey ? getAeroDataBoxTtlMs() : getAirLabsTtlMs();
  const now = Date.now();

  if (memScheduleCache && now - memScheduleCache.fetchedAt < ttlMs) {
    return { configured: true, source: "timetable-mem", ...memScheduleCache };
  }

  try {
    const rawDisk = await readFile(NCL_CACHE_PATH, "utf8");
    const parsed = JSON.parse(rawDisk);
    if (parsed && now - Number(parsed.fetchedAt || 0) < ttlMs) {
      memScheduleCache = parsed;
      return { configured: true, source: "timetable-disk", ...parsed };
    }
  } catch {
    // Disk cache miss
  }

  if (!allowFetch) {
    return memScheduleCache
      ? { configured: true, source: "timetable-stale", ...memScheduleCache }
      : { configured: true, source: "timetable-deferred", arrivals: [], departures: [] };
  }

  try {
    let payload;
    if (aeroKey) {
      const fromIso = new Date(now - 60 * 60 * 1000).toISOString().slice(0, 16);
      const toIso = new Date(now + 11 * 60 * 60 * 1000).toISOString().slice(0, 16);
      const url = `https://aerodatabox.p.rapidapi.com/flights/airports/iata/NCL/${fromIso}/${toIso}?withLeg=true&direction=Both&withCancelled=true&withCodeshared=false`;
      const json = await fetchJsonWithTimeout(url, 8000, {
        "x-rapidapi-key": aeroKey,
        "x-rapidapi-host": "aerodatabox.p.rapidapi.com",
      });
      payload = { fetchedAt: now, ...normalizeAeroDataBoxSchedule(json) };
    } else {
      const fields =
        "airline_iata,flight_iata,flight_icao,cs_flight_iata,dep_iata,dep_icao,dep_gate,dep_time,dep_time_ts,dep_estimated,dep_estimated_ts,dep_delayed,arr_iata,arr_icao,arr_gate,arr_time,arr_time_ts,arr_estimated,arr_estimated_ts,arr_delayed,status,delayed,aircraft_iata,aircraft_icao,aircraft_icao24";
      const [arrJson, depJson] = await Promise.all([
        fetchJsonWithTimeout(`https://airlabs.co/api/v9/schedules?arr_iata=NCL&_fields=${fields}&api_key=${encodeURIComponent(airLabsKey)}`, 7000),
        fetchJsonWithTimeout(`https://airlabs.co/api/v9/schedules?dep_iata=NCL&_fields=${fields}&api_key=${encodeURIComponent(airLabsKey)}`, 7000),
      ]);
      payload = {
        fetchedAt: now,
        arrivals: Array.isArray(arrJson?.response) ? arrJson.response : [],
        departures: Array.isArray(depJson?.response) ? depJson.response : [],
      };
    }

    memScheduleCache = payload;
    await mkdir(join(process.cwd(), "cache"), { recursive: true });
    await writeFile(NCL_CACHE_PATH, JSON.stringify(payload), "utf8");
    return { configured: true, source: "timetable-live", ...payload };
  } catch {
    if (memScheduleCache) {
      return { configured: true, source: "timetable-stale", ...memScheduleCache };
    }
    return { configured: true, source: "timetable-error", arrivals: [], departures: [] };
  }
}
