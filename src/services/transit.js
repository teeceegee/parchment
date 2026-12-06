import { NEXUS_KML_URL, YELLOW_TO_CITY_MINS, YELLOW_TO_COAST_MINS } from "../../config/household.js";
import { createAsyncCache } from "../lib/cache.js";

const metroKmlCache = createAsyncCache(45 * 1000);

function decodeTransitXml(value = "") {
  return String(value)
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#0*39;|&#x0*27;/gi, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function matchStationMinutes(text, table, monumentPlatform) {
  const lower = String(text || "").toLowerCase();
  if (!lower) return null;
  const ordered = [...table].sort((a, b) => b[0].length - a[0].length);
  for (const [station, mins] of ordered) {
    if (!lower.includes(station)) continue;
    if (station === "monument" && !lower.includes(`platform ${monumentPlatform}`)) {
      return null;
    }
    return { station, mins };
  }
  return null;
}

function londonHHMM(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function parseNexusMetroKml(xml) {
  const now = new Date();
  const departures = [];
  const placemarks = [...xml.matchAll(/<Placemark\b[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/Placemark>/gi)];

  for (const [, trn, block] of placemarks) {
    const destMatch = block.match(/data-title="Destination">([^<]+)</i);
    const seenMatch = block.match(/data-title="Last seen">([^<]+)</i);
    const etaMatch = block.match(/data-title="([^"]+?) ETA">([^<]+)</i);
    const dest = decodeTransitXml(destMatch?.[1] || "").trim();
    const lastSeen = decodeTransitXml(seenMatch?.[1] || "").trim();
    const etaStation = decodeTransitXml(etaMatch?.[1] || "").trim();
    if (!dest) continue;

    const destLower = dest.toLowerCase();
    if (/(airport|regent centre|south hylton|sunderland|park lane)/i.test(destLower)) continue;

    const isToCity = /(south shields|pelaw|central station|monument|heworth)/i.test(destLower);
    const isToCoast = /(st james|monkseaton|whitley bay|north shields|wallsend|tynemouth)/i.test(destLower);

    let matched = null;
    let platform = null;

    if (isToCity) {
      matched =
        matchStationMinutes(etaStation ? `${etaStation} ${lastSeen}` : "", YELLOW_TO_CITY_MINS, 3) ||
        matchStationMinutes(lastSeen, YELLOW_TO_CITY_MINS, 3);
      platform = "1";
    } else if (isToCoast) {
      matched =
        matchStationMinutes(etaStation ? `${etaStation} ${lastSeen}` : "", YELLOW_TO_COAST_MINS, 2) ||
        matchStationMinutes(lastSeen, YELLOW_TO_COAST_MINS, 2);
      platform = "2";
    }

    if (!matched) continue;
    if (matched.station === "northumberland park" && /departed\s+northumberland\s+park/i.test(lastSeen)) {
      continue;
    }

    let minsRemaining = matched.mins;
    if (matched.mins > 0 && /approaching/i.test(lastSeen)) {
      minsRemaining = Math.max(1, matched.mins + 1);
    }

    const isDue = minsRemaining === 0;
    const estDate = new Date(now.getTime() + minsRemaining * 60 * 1000);
    const expStr = isDue ? "Due / Arrived" : londonHHMM(estDate);

    departures.push({
      mode: "metro",
      line: "Yellow Line",
      operator: "Tyne and Wear Metro (Nexus)",
      destination: dest,
      scheduled_time: expStr,
      expected_time: expStr,
      platform,
      status: isDue ? "ON_TIME" : "ESTIMATED",
      status_detail: `TRN ${trn}: ${lastSeen}`,
      service_id: trn,
      mins_away: minsRemaining,
    });
  }

  departures.sort((a, b) => a.mins_away - b.mins_away);
  return departures;
}

export async function getLiveMetroDepartures() {
  return metroKmlCache.get(async () => {
    const response = await fetch(NEXUS_KML_URL, {
      headers: { "user-agent": "Parchment/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Nexus KML ${response.status}`);
    return parseNexusMetroKml(await response.text());
  });
}

export async function getPraxisTrains() {
  const token = (process.env.PRAXIS_API_TOKEN || "").trim();
  if (!token) return { train_departures: [], alerts: [] };
  const praxisUrl = (process.env.PRAXIS_URL || "http://192.168.1.2:8780").replace(/\/+$/, "");
  const response = await fetch(`${praxisUrl}/api/v1/transit/nop-to-ncl`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Praxis ${response.status}`);
  const payload = await response.json();
  return {
    train_departures: Array.isArray(payload.train_departures) ? payload.train_departures : [],
    alerts: Array.isArray(payload.alerts) ? payload.alerts : [],
  };
}

export async function getCommuteTransit() {
  const [metroResult, praxisResult] = await Promise.allSettled([
    getLiveMetroDepartures(),
    getPraxisTrains(),
  ]);
  const metroDepartures = metroResult.status === "fulfilled"
    ? metroResult.value
    : (metroKmlCache.cached || []);
  const trainDepartures = praxisResult.status === "fulfilled"
    ? praxisResult.value.train_departures
    : [];
  const alerts = praxisResult.status === "fulfilled"
    ? praxisResult.value.alerts
    : [];
  const transitError = metroResult.status === "rejected" && praxisResult.status === "rejected"
    ? "Live transit temporarily unavailable"
    : undefined;

  return {
    generatedAt: new Date().toISOString(),
    ...(transitError ? { transitError } : {}),
    transit: {
      metro_departures: metroDepartures,
      train_departures: trainDepartures,
      alerts,
    },
  };
}
