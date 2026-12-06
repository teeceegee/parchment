import { DEFAULT_ORIGIN, DRIVING_DESTINATIONS } from "../../config/household.js";
import { createAsyncCache, LruCache } from "../lib/cache.js";

const drivingCache = createAsyncCache(4 * 60 * 1000);
const drivingRouteCache = new LruCache(20);

function getOrigin() {
  return {
    lat: Number(process.env.WEATHER_LATITUDE || DEFAULT_ORIGIN.latitude),
    lon: Number(process.env.WEATHER_LONGITUDE || DEFAULT_ORIGIN.longitude),
  };
}

function timeOfDayPeriod(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: process.env.WEATHER_TIMEZONE || DEFAULT_ORIGIN.timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const weekday = parts.find((p) => p.type === "weekday")?.value || "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  const mins = hour * 60 + minute;
  const isWeekend = weekday === "Sat" || weekday === "Sun";
  if (isWeekend) return "offpeak";
  if (mins >= 7 * 60 + 30 && mins <= 9 * 60 + 15) return "am";
  if (mins >= 16 * 60 + 15 && mins <= 18 * 60 + 15) return "pm";
  return "offpeak";
}

async function fetchTomTomDrive(originLat, originLon, dest, apiKey) {
  const coords = `${originLat},${originLon}:${dest.lat},${dest.lon}`;
  try {
    const base = `https://api.tomtom.com/maps/orbis/routing/calculateRoute/${coords}/json?apiVersion=2&key=${encodeURIComponent(apiKey)}&travelMode=car`;
    const [liveRes, histRes] = await Promise.all([
      fetch(`${base}&traffic=live`, { signal: AbortSignal.timeout(10000) }),
      fetch(`${base}&traffic=historical`, { signal: AbortSignal.timeout(10000) }).catch(() => null),
    ]);
    if (liveRes.ok) {
      const livePayload = await liveRes.json();
      const summary = livePayload.routes?.[0]?.summary;
      if (summary) {
        const liveSeconds = summary.travelTimeInSeconds;
        let expectedSeconds = liveSeconds - (summary.trafficDelayInSeconds || 0);
        if (histRes && histRes.ok) {
          const histPayload = await histRes.json();
          const histSecs = histPayload.routes?.[0]?.summary?.travelTimeInSeconds;
          if (Number.isFinite(histSecs) && histSecs > 0) expectedSeconds = histSecs;
        }
        const liveMinutes = Math.round(liveSeconds / 60);
        const expectedMinutes = Math.round(expectedSeconds / 60);
        const delayMinutes = liveMinutes - expectedMinutes;
        return {
          id: dest.id,
          name: dest.name,
          routeHint: dest.routeHint,
          minutes: liveMinutes,
          expectedMinutes,
          delayMinutes,
          delayed: delayMinutes >= 5,
          distanceMiles: Number((summary.lengthInMeters / 1609.344).toFixed(1)),
          liveTraffic: true,
          source: "TomTom Orbis Live",
        };
      }
    }
  } catch {
    // Fall back to TomTom Routing v1 below
  }

  const url = `https://api.tomtom.com/routing/1/calculateRoute/${coords}/json?key=${encodeURIComponent(apiKey)}&traffic=true&travelMode=car&computeTravelTimeFor=all`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`TomTom ${response.status}`);
  const payload = await response.json();
  const summary = payload.routes?.[0]?.summary;
  if (!summary) throw new Error("No TomTom route");
  const liveMinutes = Math.round(summary.travelTimeInSeconds / 60);
  const historicSeconds = summary.historicTrafficTravelTimeInSeconds || summary.noTrafficTravelTimeInSeconds || summary.travelTimeInSeconds;
  const expectedMinutes = Math.round(historicSeconds / 60);
  const delayMinutes = liveMinutes - expectedMinutes;
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: liveMinutes,
    expectedMinutes,
    delayMinutes,
    delayed: delayMinutes >= 5,
    distanceMiles: Number((summary.lengthInMeters / 1609.344).toFixed(1)),
    liveTraffic: true,
    source: "TomTom Live",
  };
}

async function fetchGoogleDrive(originLat, originLon, dest, apiKey) {
  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters",
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: originLat, longitude: originLon } } },
      destination: { location: { latLng: { latitude: dest.lat, longitude: dest.lon } } },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_AWARE",
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Google Routes ${response.status}`);
  const payload = await response.json();
  const route = payload.routes?.[0];
  if (!route) throw new Error("No Google route");
  const parseSecs = (val) => Number(String(val || "0").replace(/s$/, "")) || 0;
  const liveMinutes = Math.round(parseSecs(route.duration) / 60);
  const staticMinutes = Math.round(parseSecs(route.staticDuration) / 60);
  const period = timeOfDayPeriod();
  const expectedMinutes = staticMinutes + (period === "am" ? dest.peakAddMins.am : period === "pm" ? dest.peakAddMins.pm : 0);
  const delayMinutes = liveMinutes - expectedMinutes;
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: liveMinutes,
    expectedMinutes,
    delayMinutes,
    delayed: delayMinutes >= 5,
    distanceMiles: Number(((route.distanceMeters || 0) / 1609.344).toFixed(1)),
    liveTraffic: true,
    source: "Google Live",
  };
}

async function fetchOsrmDrive(originLat, originLon, dest) {
  const url = `https://router.project-osrm.org/route/v1/driving/${originLon},${originLat};${dest.lon},${dest.lat}?overview=false`;
  const response = await fetch(url, {
    headers: { "user-agent": "Parchment/1.0" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`OSRM ${response.status}`);
  const payload = await response.json();
  const route = payload.routes?.[0];
  if (!route) throw new Error("No OSRM route");
  const freeFlowMinutes = Math.round(route.duration / 60);
  const period = timeOfDayPeriod();
  const expectedMinutes = freeFlowMinutes + (period === "am" ? dest.peakAddMins.am : period === "pm" ? dest.peakAddMins.pm : 0);
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: expectedMinutes,
    expectedMinutes,
    delayMinutes: 0,
    delayed: false,
    distanceMiles: Number((route.distance / 1609.344).toFixed(1)),
    liveTraffic: false,
    source: "OSRM Baseline",
  };
}

export async function getDrivingTimes() {
  return drivingCache.get(async () => {
    const { lat: originLat, lon: originLon } = getOrigin();
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    const googleKey = (process.env.GOOGLE_MAPS_API_KEY || "").trim();

    const results = await Promise.all(
      DRIVING_DESTINATIONS.map(async (dest) => {
        try {
          if (tomtomKey) return await fetchTomTomDrive(originLat, originLon, dest, tomtomKey);
          if (googleKey) return await fetchGoogleDrive(originLat, originLon, dest, googleKey);
          return await fetchOsrmDrive(originLat, originLon, dest);
        } catch (err) {
          if (tomtomKey || googleKey) {
            try {
              return await fetchOsrmDrive(originLat, originLon, dest);
            } catch {
              // fall through
            }
          }
          return {
            id: dest.id,
            name: dest.name,
            routeHint: dest.routeHint,
            minutes: null,
            expectedMinutes: null,
            delayMinutes: 0,
            delayed: false,
            distanceMiles: null,
            liveTraffic: false,
            error: err.message,
          };
        }
      })
    );

    const liveTraffic = results.some((r) => r.liveTraffic);
    return {
      generatedAt: new Date().toISOString(),
      liveTraffic,
      source: liveTraffic ? (tomtomKey ? "TomTom Live" : "Google Live") : "Baseline (no traffic key)",
      routes: results,
    };
  });
}

export async function getDrivingRouteDetail(destId) {
  const dest = DRIVING_DESTINATIONS.find((d) => d.id === destId);
  if (!dest) return null;

  return drivingRouteCache.getOrLoad(destId, 2 * 60 * 1000, async () => {
    const { lat: originLat, lon: originLon } = getOrigin();
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    const coords = `${originLat},${originLon}:${dest.lat},${dest.lon}`;

    if (tomtomKey) {
      try {
        const base = `https://api.tomtom.com/maps/orbis/routing/calculateRoute/${coords}/json?apiVersion=2&key=${encodeURIComponent(tomtomKey)}&travelMode=car`;
        const [liveRes, histRes] = await Promise.all([
          fetch(`${base}&traffic=live&sectionType=traffic`, { signal: AbortSignal.timeout(12000) }),
          fetch(`${base}&traffic=historical`, { signal: AbortSignal.timeout(10000) }).catch(() => null),
        ]);
        if (liveRes.ok) {
          const livePayload = await liveRes.json();
          const route = livePayload.routes?.[0];
          if (route) {
            const summary = route.summary || {};
            const liveSeconds = summary.travelTimeInSeconds || 0;
            let expectedSeconds = liveSeconds - (summary.trafficDelayInSeconds || 0);
            if (histRes && histRes.ok) {
              const histPayload = await histRes.json();
              const histSecs = histPayload.routes?.[0]?.summary?.travelTimeInSeconds;
              if (Number.isFinite(histSecs) && histSecs > 0) expectedSeconds = histSecs;
            }
            const liveMinutes = Math.round(liveSeconds / 60);
            const expectedMinutes = Math.round(expectedSeconds / 60);
            const delayMinutes = liveMinutes - expectedMinutes;
            const points = (route.legs || [])
              .flatMap((leg) => leg.points || [])
              .map((p) => [p.latitude, p.longitude]);
            const trafficSections = (route.sections || [])
              .filter((s) => s.sectionType === "TRAFFIC")
              .map((s) => ({
                startIndex: s.startPointIndex,
                endIndex: s.endPointIndex,
                category: s.simpleCategory || "DELAY",
                magnitude: Number(s.magnitudeOfDelay || 1),
                delaySeconds: Number(s.delayInSeconds || 0),
                speedMph: Number.isFinite(s.effectiveSpeedInKmh) ? Math.round(s.effectiveSpeedInKmh * 0.621371) : null,
              }));
            return {
              id: dest.id,
              name: dest.name,
              routeHint: dest.routeHint,
              origin: { lat: originLat, lon: originLon },
              destination: { lat: dest.lat, lon: dest.lon },
              minutes: liveMinutes,
              expectedMinutes,
              delayMinutes,
              delayed: delayMinutes >= 5,
              distanceMiles: Number(((summary.lengthInMeters || 0) / 1609.344).toFixed(1)),
              liveTraffic: true,
              source: "TomTom Orbis Live",
              points,
              trafficSections,
            };
          }
        }
      } catch {
        // fall through to OSRM
      }
    }

    const url = `https://router.project-osrm.org/route/v1/driving/${originLon},${originLat};${dest.lon},${dest.lat}?overview=full&geometries=geojson`;
    const response = await fetch(url, {
      headers: { "user-agent": "Parchment/1.0" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`OSRM ${response.status}`);
    const payload = await response.json();
    const route = payload.routes?.[0];
    if (!route) throw new Error("No route found");
    const freeFlowMinutes = Math.round(route.duration / 60);
    const period = timeOfDayPeriod();
    const expectedMinutes = freeFlowMinutes + (period === "am" ? dest.peakAddMins.am : period === "pm" ? dest.peakAddMins.pm : 0);
    const points = (route.geometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
    return {
      id: dest.id,
      name: dest.name,
      routeHint: dest.routeHint,
      origin: { lat: originLat, lon: originLon },
      destination: { lat: dest.lat, lon: dest.lon },
      minutes: expectedMinutes,
      expectedMinutes,
      delayMinutes: 0,
      delayed: false,
      distanceMiles: Number((route.distance / 1609.344).toFixed(1)),
      liveTraffic: false,
      source: "OSRM Baseline",
      points,
      trafficSections: [],
    };
  });
}
