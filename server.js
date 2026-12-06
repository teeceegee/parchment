import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const cacheDir = join(root, "cache");
const photoMetadataPath = join(cacheDir, "natgeo.json");
const photoImagePath = join(cacheDir, "natgeo-image");
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

const configuredCalendars = loadCalendarSources();
const calendarCache = new Map();
const calendarRefreshIntervalMs = 5 * 60 * 1000;
let calendarRefreshPromise = null;
const weatherCache = { data: null, fetchedAt: 0, promise: null };
const photoCache = { value: null, fetchedAt: 0 };
const photoImageCache = { body: null, contentType: "image/jpeg", fetchedAt: 0 };
let photoHydrationPromise = null;

const colours = {
  Home: "#3867d6",
  Work: "#b04a36",
  Family: "#2d8a62"
};

function loadCalendarSources() {
  if (!process.env.CALENDAR_SOURCES_JSON) return [];
  try {
    const sources = JSON.parse(process.env.CALENDAR_SOURCES_JSON);
    return Array.isArray(sources) ? sources.filter((source) => source && source.url && source.name) : [];
  } catch (error) {
    console.error("Invalid CALENDAR_SOURCES_JSON:", error.message);
    return [];
  }
}

function weatherCodeLabel(code) {
  if (code === 0) return "Clear sky";
  if ([1, 2, 3].includes(code)) return "Partly cloudy";
  if ([45, 48].includes(code)) return "Foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
  if ([61, 63, 65, 66, 67].includes(code)) return "Rain";
  if ([71, 73, 75, 77].includes(code)) return "Snow";
  if ([80, 81, 82].includes(code)) return "Showers";
  if ([95, 96, 99].includes(code)) return "Thunderstorms";
  return "Mixed conditions";
}

const radarCache = { frames: null, fetchedAt: 0, promise: null };

async function getRadarFrames() {
  if (radarCache.frames && Date.now() - radarCache.fetchedAt < 5 * 60 * 1000) {
    return radarCache.frames;
  }
  if (!radarCache.promise) {
    radarCache.promise = fetch("https://api.rainviewer.com/public/weather-maps.json", {
      signal: AbortSignal.timeout(8000),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
        const json = await res.json();
        const past = Array.isArray(json?.radar?.past) ? json.radar.past : [];
        const frames = past.slice(-12).map((f) => ({
          time: f.time,
          id: String(f.path || "").split("/").pop(),
        })).filter((f) => /^[a-z0-9_-]+$/i.test(f.id));
        radarCache.frames = frames;
        radarCache.fetchedAt = Date.now();
        return frames;
      })
      .catch((err) => {
        console.error("Radar metadata fetch failed:", err.message);
        return radarCache.frames || [];
      })
      .finally(() => {
        radarCache.promise = null;
      });
  }
  return radarCache.promise;
}

function compassDirection(degrees) {
  const deg = Number(degrees);
  if (!Number.isFinite(deg)) return null;
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

async function getWeather(requestedDate) {
  const latitude = Number(process.env.WEATHER_LATITUDE);
  const longitude = Number(process.env.WEATHER_LONGITUDE);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { configured: false };
  const timezone = process.env.WEATHER_TIMEZONE || "auto";
  const testWarning = process.env.WEATHER_TEST_WARNING?.trim();
  requestedDate ||= new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  const forecastEnd = new Date(`${today}T00:00:00Z`);
  forecastEnd.setUTCDate(forecastEnd.getUTCDate() + 15);
  const latestDate = forecastEnd.toISOString().slice(0, 10);
  if (requestedDate < today || requestedDate > latestDate) return { configured: true, available: false, date: requestedDate };
  if (!weatherCache.data || Date.now() - weatherCache.fetchedAt >= 15 * 60 * 1000) {
    if (!weatherCache.promise) {
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.search = new URLSearchParams({
        latitude,
        longitude,
        timezone,
        forecast_days: "16",
        current: "temperature_2m,apparent_temperature,relative_humidity_2m,surface_pressure,cloud_cover,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m",
        hourly: "temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,surface_pressure,cloud_cover,uv_index",
        daily: "temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,weather_code,sunrise,sunset,wind_speed_10m_max,wind_gusts_10m_max,precipitation_sum,precipitation_probability_max,uv_index_max"
      });
      weatherCache.promise = fetch(url, { signal: AbortSignal.timeout(15000) }).then(async (response) => {
        if (!response.ok) throw new Error(`Weather ${response.status} ${response.statusText}`);
        weatherCache.data = await response.json();
        weatherCache.fetchedAt = Date.now();
        return weatherCache.data;
      }).finally(() => { weatherCache.promise = null; });
    }
    await weatherCache.promise;
  }
  const data = weatherCache.data;
  const dayIndex = data.daily.time.indexOf(requestedDate);
  if (dayIndex < 0) return { configured: true, available: false, date: requestedDate };
  const current = data.current;
  const toMph = (speed) => (Number.isFinite(Number(speed)) ? Number(speed) * 0.621371 : null);
  const allHours = data.hourly.time.map((time, index) => ({
    time,
    temperature: data.hourly.temperature_2m[index],
    feelsLike: data.hourly.apparent_temperature?.[index] ?? null,
    precipitationProbability: data.hourly.precipitation_probability[index],
    precipitation: data.hourly.precipitation?.[index] ?? 0,
    windSpeed: toMph(data.hourly.wind_speed_10m[index]),
    windGusts: toMph(data.hourly.wind_gusts_10m?.[index]),
    humidity: data.hourly.relative_humidity_2m?.[index] ?? null,
    pressure: data.hourly.surface_pressure?.[index] ?? null,
    cloudCover: data.hourly.cloud_cover?.[index] ?? null,
    windDirection: data.hourly.wind_direction_10m?.[index] ?? null,
    windCompass: compassDirection(data.hourly.wind_direction_10m?.[index]),
    uvIndex: data.hourly.uv_index?.[index] ?? null,
    condition: weatherCodeLabel(data.hourly.weather_code[index])
  }));
  const dayHours = allHours.filter((item) => item.time.startsWith(requestedDate));
  const nowHourThreshold = Date.now() - 30 * 60 * 1000;
  const hours = requestedDate === today
    ? dayHours.filter((item) => Date.parse(item.time) >= nowHourThreshold).slice(0, 6)
    : [6, 9, 12, 15, 18, 21].map((hour) => dayHours.find((item) => Number(item.time.slice(11, 13)) === hour)).filter(Boolean);
  const hourlyFull = requestedDate === today
    ? allHours.filter((item) => Date.parse(item.time) >= nowHourThreshold).slice(0, 24)
    : dayHours;
  const todayIdx = Math.max(0, data.daily.time.indexOf(today));
  const dailyForecast = data.daily.time.slice(todayIdx, todayIdx + 10).map((d, offset) => {
    const idx = todayIdx + offset;
    return {
      date: d,
      condition: weatherCodeLabel(data.daily.weather_code[idx]),
      maxTemperature: data.daily.temperature_2m_max[idx],
      minTemperature: data.daily.temperature_2m_min[idx],
      feelsLikeMax: data.daily.apparent_temperature_max?.[idx] ?? null,
      feelsLikeMin: data.daily.apparent_temperature_min?.[idx] ?? null,
      precipitationProbabilityMax: data.daily.precipitation_probability_max?.[idx] ?? 0,
      precipitationSum: data.daily.precipitation_sum?.[idx] ?? 0,
      windSpeedMax: toMph(data.daily.wind_speed_10m_max[idx]),
      windGustsMax: toMph(data.daily.wind_gusts_10m_max?.[idx]),
      uvIndexMax: data.daily.uv_index_max?.[idx] ?? null,
      sunrise: data.daily.sunrise[idx],
      sunset: data.daily.sunset[idx]
    };
  });
  const warnings = requestedDate === today && testWarning
    ? [{ text: testWarning, colour: "#d68b00" }]
    : [];
  const radarFrames = await getRadarFrames();
  return {
    configured: true,
    available: true,
    date: requestedDate,
    today,
    latitude,
    longitude,
    radarFrames,
    timezone: data.timezone,
    current: {
      temperature: current.temperature_2m,
      feelsLike: current.apparent_temperature ?? null,
      humidity: current.relative_humidity_2m ?? null,
      pressure: current.surface_pressure ?? null,
      cloudCover: current.cloud_cover ?? null,
      precipitation: current.precipitation ?? 0,
      condition: weatherCodeLabel(current.weather_code),
      windSpeed: toMph(current.wind_speed_10m),
      windGusts: toMph(current.wind_gusts_10m),
      windDirection: current.wind_direction_10m ?? null,
      windCompass: compassDirection(current.wind_direction_10m)
    },
    condition: weatherCodeLabel(data.daily.weather_code[dayIndex]),
    maxTemperature: data.daily.temperature_2m_max[dayIndex],
    minTemperature: data.daily.temperature_2m_min[dayIndex],
    feelsLikeMax: data.daily.apparent_temperature_max?.[dayIndex] ?? null,
    feelsLikeMin: data.daily.apparent_temperature_min?.[dayIndex] ?? null,
    ...(() => {
      // Peak-wind hour direction for forecast days
      let peakHour = dayHours[12] || dayHours[0] || null;
      for (const h of dayHours) {
        if ((h.windSpeed ?? -1) > (peakHour?.windSpeed ?? -1)) peakHour = h;
      }
      // Barometric pressure tendency (3h WMO delta for Today; morning->evening delta for forecast days)
      let pDelta = 0;
      if (requestedDate === today && Number.isFinite(current.surface_pressure)) {
        const nowMs = Date.now();
        let closestIdx = 0;
        for (let i = 1; i < dayHours.length; i++) {
          if (Math.abs(Date.parse(dayHours[i].time) - nowMs) < Math.abs(Date.parse(dayHours[closestIdx].time) - nowMs)) {
            closestIdx = i;
          }
        }
        if (closestIdx >= 3 && Number.isFinite(dayHours[closestIdx - 3]?.pressure)) {
          pDelta = current.surface_pressure - dayHours[closestIdx - 3].pressure;
        } else if (closestIdx + 3 < dayHours.length && Number.isFinite(dayHours[closestIdx + 3]?.pressure)) {
          pDelta = dayHours[closestIdx + 3].pressure - current.surface_pressure;
        }
      } else if (dayHours.length >= 12) {
        const pMorning = dayHours[6]?.pressure ?? dayHours[0]?.pressure;
        const pEvening = dayHours[18]?.pressure ?? dayHours[dayHours.length - 1]?.pressure;
        if (Number.isFinite(pMorning) && Number.isFinite(pEvening)) {
          pDelta = pEvening - pMorning;
        }
      }
      const threshold = requestedDate === today ? 0.8 : 1.2;
      const pressureTrend = pDelta >= threshold ? "rising" : pDelta <= -threshold ? "falling" : "steady";
      return {
        pressureTrend,
        pressureDelta: Number(pDelta.toFixed(1)),
        windDirection: peakHour?.windDirection ?? null,
        windCompass: peakHour?.windCompass ?? null,
      };
    })(),
    windSpeed: toMph(data.daily.wind_speed_10m_max[dayIndex]),
    windGustsMax: toMph(data.daily.wind_gusts_10m_max?.[dayIndex]),
    precipitationSum: data.daily.precipitation_sum?.[dayIndex] ?? 0,
    precipitationProbabilityMax: data.daily.precipitation_probability_max?.[dayIndex] ?? 0,
    uvIndexMax: data.daily.uv_index_max?.[dayIndex] ?? null,
    sunrise: data.daily.sunrise[dayIndex],
    sunset: data.daily.sunset[dayIndex],
    warnings,
    hours,
    hourlyFull,
    dailyForecast
  };
}

function metaContent(html, property) {
  const pattern = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, "i");
  const match = html.match(pattern);
  return match?.[1] || match?.[2] || "";
}

async function getNationalGeographicPhoto() {
  await hydratePhotoCache();
  if (photoCache.value && Date.now() - photoCache.fetchedAt < 24 * 60 * 60 * 1000) return photoCache.value;
  const sourceUrl = process.env.NATGEO_URL || "https://www.nationalgeographic.com/photo-of-the-day";
  const response = await fetch(sourceUrl, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`National Geographic ${response.status} ${response.statusText}`);
  const html = await response.text();
  const image = metaContent(html, "og:image");
  const value = { configured: Boolean(image), sourceUrl, image: "/api/natgeo-image", imageUrl: image.startsWith("//") ? `https:${image}` : image, title: metaContent(html, "og:title"), description: metaContent(html, "og:description") };
  photoCache.value = value;
  photoCache.fetchedAt = Date.now();
  persistPhotoCache().catch((error) => console.error("NatGeo cache write failed:", error.message));
  return value;
}

async function hydratePhotoCache() {
  if (photoCache.value) return;
  if (!photoHydrationPromise) {
    photoHydrationPromise = (async () => {
      try {
        const cached = JSON.parse(await readFile(photoMetadataPath, "utf8"));
        if (cached.value && cached.fetchedAt && Date.now() - cached.fetchedAt < 24 * 60 * 60 * 1000) {
          photoCache.value = cached.value;
          photoCache.fetchedAt = cached.fetchedAt;
          photoImageCache.body = await readFile(photoImagePath);
          photoImageCache.contentType = cached.contentType || "image/jpeg";
          photoImageCache.fetchedAt = cached.fetchedAt;
        }
      } catch {
        // A missing or incomplete cache is repopulated from the source below.
      }
    })().finally(() => { photoHydrationPromise = null; });
  }
  await photoHydrationPromise;
}

async function persistPhotoCache() {
  await mkdir(cacheDir, { recursive: true });
  await writeFile(photoMetadataPath, JSON.stringify({ value: photoCache.value, fetchedAt: photoCache.fetchedAt, contentType: photoImageCache.contentType }));
}

async function getNationalGeographicImage() {
  const photo = await getNationalGeographicPhoto();
  if (!photo.configured) return null;
  if (photoImageCache.body && Date.now() - photoImageCache.fetchedAt < 24 * 60 * 60 * 1000) return photoImageCache;
  const response = await fetch(photo.imageUrl, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`National Geographic image ${response.status} ${response.statusText}`);
  photoImageCache.body = Buffer.from(await response.arrayBuffer());
  photoImageCache.contentType = response.headers.get("content-type") || "image/jpeg";
  photoImageCache.fetchedAt = Date.now();
  await mkdir(cacheDir, { recursive: true });
  await writeFile(photoImagePath, photoImageCache.body);
  await persistPhotoCache();
  return photoImageCache;
}

function dateAt(dayOffset, hour, minute = 0) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date;
}

function event(id, title, start, end, calendar, location = "") {
  return { id, title, start: start.toISOString(), end: end.toISOString(), calendar, colour: colours[calendar] || "#607080", location };
}

function demoEvents() {
  return [
    event("demo-1", "School run", dateAt(0, 8, 15), dateAt(0, 8, 45), "Family"),
    event("demo-2", "Project check-in", dateAt(0, 10), dateAt(0, 10, 45), "Work", "Study"),
    event("demo-3", "Lunch", dateAt(0, 12, 30), dateAt(0, 13, 15), "Home"),
    event("demo-4", "Dinner", dateAt(0, 18, 30), dateAt(0, 19, 30), "Family"),
    event("demo-5", "Bin collection", dateAt(1, 7), dateAt(1, 7, 15), "Home"),
    event("demo-6", "Dentist", dateAt(2, 15), dateAt(2, 15, 45), "Family", "Town centre")
  ];
}

function unfoldIcs(text) {
  return text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).filter(Boolean);
}

function unescapeIcs(value = "") {
  return value.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

function zonedDateToUtc(year, month, day, hour, minute, second, timeZone) {
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, second);
  const fixedOffset = timeZone.match(/^GMT([+-])(\d{2})(?::?(\d{2}))?$/i);
  if (fixedOffset) {
    const offsetMinutes = Number(fixedOffset[2]) * 60 + Number(fixedOffset[3] || 0);
    const sign = fixedOffset[1] === "+" ? 1 : -1;
    return new Date(wallClock - sign * offsetMinutes * 60000);
  }
  let guess = wallClock;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
    const rendered = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    guess = wallClock - (rendered - guess);
  }
  return new Date(guess);
}

function parseIcsDate(value, parameters = "") {
  if (!value || typeof value !== "string") return null;
  const raw = value.trim();
  if (/^\d{8}$/.test(raw)) {
    return { date: new Date(Date.UTC(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)) - 1, Number(raw.slice(6, 8)))), allDay: true };
  }
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  const timeZone = parameters.match(/(?:^|;)TZID="?([^";]+)"?/i)?.[1];
  const date = utc
    ? new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`)
    : timeZone
      ? zonedDateToUtc(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second), timeZone)
      : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return { date, allDay: parameters.includes("VALUE=DATE") };
}

function parseIcs(text, source) {
  const lines = unfoldIcs(text);
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = {};
    if (!current) continue;
    if (line === "END:VEVENT") {
      const start = parseIcsDate(current.dtstart?.value, current.dtstart?.parameters);
      const end = parseIcsDate(current.dtend?.value, current.dtend?.parameters) || (start ? { date: new Date(start.date.getTime() + (start.allDay ? 86400000 : 3600000)), allDay: start.allDay } : null);
      if (start && end && current.summary) {
        events.push({
          id: `${source.name}-${current.uid || `${start.date.toISOString()}-${current.summary}`}`,
          title: unescapeIcs(current.summary),
          start: start.date.toISOString(),
          end: end.date.toISOString(),
          allDay: start.allDay,
          calendar: source.name,
          colour: source.colour || "#3867d6",
          location: unescapeIcs(current.location || "")
        });
      }
      current = null;
      continue;
    }
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const left = line.slice(0, separator);
    const value = line.slice(separator + 1);
    const [key, ...parameters] = left.split(";");
    const entry = { value, parameters: parameters.join(";") };
    if (key === "DTSTART" || key === "DTEND") current[key.toLowerCase()] = entry;
    else current[key.toLowerCase()] = unescapeIcs(value);
  }
  return events;
}

async function fetchSource(source) {
  const url = source.url.replace(/^webcal:/i, "https:");
  const response = await fetch(url, { headers: { accept: "text/calendar,text/plain" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return parseIcs(await response.text(), source);
}

async function refreshCalendarSources() {
  if (!configuredCalendars.length || calendarRefreshPromise) return calendarRefreshPromise;
  calendarRefreshPromise = Promise.all(configuredCalendars.map(async (source) => {
    const cached = calendarCache.get(source.name);
    try {
      const events = await fetchSource(source);
      calendarCache.set(source.name, { events, fetchedAt: Date.now(), status: "ok" });
    } catch (error) {
      calendarCache.set(source.name, { events: cached?.events || [], fetchedAt: cached?.fetchedAt || 0, status: "stale", error: error.message });
      console.error(`Calendar source ${source.name} failed:`, error.message);
    }
  })).finally(() => {
    calendarRefreshPromise = null;
  });
  return calendarRefreshPromise;
}

function dedupeAndSortEvents(events) {
  const seen = new Map();
  for (const item of events) {
    const startMs = Date.parse(item.start);
    const endMs = Date.parse(item.end);
    const normTitle = String(item.title || "").trim().toLowerCase().replace(/\s+/g, " ");
    const key = `${normTitle}|${Number.isFinite(startMs) ? startMs : item.start}|${Number.isFinite(endMs) ? endMs : item.end}|${Boolean(item.allDay)}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else {
      const existingLoc = String(existing.location || "").trim();
      const candidateLoc = String(item.location || "").trim();
      if (candidateLoc.length > existingLoc.length) {
        seen.set(key, item);
      }
    }
  }
  return [...seen.values()].sort((a, b) => {
    const startDiff = Date.parse(a.start) - Date.parse(b.start);
    if (startDiff !== 0) return startDiff;
    const endDiff = Date.parse(a.end) - Date.parse(b.end);
    if (endDiff !== 0) return endDiff;
    return String(a.title || "").localeCompare(String(b.title || ""));
  });
}

function cachedCalendarEvents() {
  const events = [];
  const statuses = [];
  for (const source of configuredCalendars) {
    const cached = calendarCache.get(source.name);
    if (cached) events.push(...cached.events);
    statuses.push({ name: source.name, status: cached?.status || "loading", ...(cached?.error ? { error: cached.error } : {}) });
  }
  return { events: dedupeAndSortEvents(events), source: "configured", statuses };
}

async function getCalendarEvents() {
  if (!configuredCalendars.length) return { events: demoEvents(), source: "demo" };
  const cacheIsEmpty = calendarCache.size === 0;
  const cacheIsStale = [...calendarCache.values()].some((entry) => Date.now() - entry.fetchedAt >= calendarRefreshIntervalMs);
  if (cacheIsEmpty) await refreshCalendarSources();
  else if (cacheIsStale) refreshCalendarSources();
  return cachedCalendarEvents();
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

const NEXUS_KML_URL = "https://metro-rti.nexus.org.uk/api/geo/trainstatuses.kml";
const metroKmlCache = { departures: null, fetchedAt: 0, promise: null };

// Approximate Yellow Line run time (minutes) to Northumberland Park
const YELLOW_TO_CITY_MINS = [
  ["st james", 42],
  ["monument", 40], // platform 3 only (eastbound out of St James)
  ["manors", 38],
  ["byker", 36],
  ["chillingham road", 34],
  ["walkergate", 32],
  ["wallsend", 30],
  ["hadrian road", 27],
  ["howdon", 25],
  ["percy main", 22],
  ["meadow well", 20],
  ["north shields", 17],
  ["tynemouth", 14],
  ["cullercoats", 12],
  ["whitley bay", 10],
  ["monkseaton", 7],
  ["west monkseaton", 5],
  ["shiremoor", 2],
  ["northumberland park", 0],
];

const YELLOW_TO_COAST_MINS = [
  ["south shields", 46],
  ["chichester", 44],
  ["tyne dock", 41],
  ["simonside", 39],
  ["bede", 37],
  ["jarrow", 34],
  ["hebburn", 31],
  ["pelaw", 28],
  ["heworth", 26],
  ["felling", 24],
  ["gateshead stadium", 22],
  ["gateshead", 20],
  ["central station", 18],
  ["monument", 16], // platform 2 only (northbound out of Central)
  ["haymarket", 15],
  ["jesmond", 13],
  ["west jesmond", 11],
  ["ilford road", 9],
  ["south gosforth", 8],
  ["longbenton", 5],
  ["four lane ends", 4],
  ["benton", 2],
  ["palmersville", 1],
  ["northumberland park", 0],
];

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

function parseNexusMetroKml(xml) {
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
    // Skip Green Line destinations (Airport, Regent Centre, South Hylton, Sunderland)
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

    // Exclude trains that already departed Northumberland Park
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

async function getLiveMetroDepartures() {
  if (metroKmlCache.departures && Date.now() - metroKmlCache.fetchedAt < 45 * 1000) {
    return metroKmlCache.departures;
  }
  if (!metroKmlCache.promise) {
    metroKmlCache.promise = (async () => {
      const response = await fetch(NEXUS_KML_URL, {
        headers: { "user-agent": "Parchment/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`Nexus KML ${response.status}`);
      const xml = await response.text();
      const parsed = parseNexusMetroKml(xml);
      metroKmlCache.departures = parsed;
      metroKmlCache.fetchedAt = Date.now();
      return parsed;
    })().finally(() => {
      metroKmlCache.promise = null;
    });
  }
  return metroKmlCache.promise;
}

const DRIVING_DESTINATIONS = [
  {
    id: "stella-house",
    name: "Stella House",
    lat: 54.969,
    lon: -1.713,
    routeHint: "Newburn Riverside",
    peakAddMins: { am: 10, pm: 11 },
  },
  {
    id: "dukes-academy",
    name: "Duke's Academy",
    lat: 55.1758,
    lon: -1.5477,
    routeHint: "Ashington · A189",
    peakAddMins: { am: 5, pm: 6 },
  },
  {
    id: "newcastle-city-centre",
    name: "Newcastle City Centre",
    lat: 54.978252,
    lon: -1.613157,
    routeHint: "A1058 Coast Rd",
    peakAddMins: { am: 9, pm: 10 },
  },
];

async function getPraxisTrains() {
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

const drivingCache = { data: null, fetchedAt: 0, promise: null };

function timeOfDayPeriod(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: process.env.WEATHER_TIMEZONE || "Europe/London",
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
  // Try TomTom Orbis Routing API v2 first (live + historical for exact time-of-day baseline)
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
        const distanceMiles = Number((summary.lengthInMeters / 1609.344).toFixed(1));
        return {
          id: dest.id,
          name: dest.name,
          routeHint: dest.routeHint,
          minutes: liveMinutes,
          expectedMinutes,
          delayMinutes,
          delayed: delayMinutes >= 5,
          distanceMiles,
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
  const distanceMiles = Number((summary.lengthInMeters / 1609.344).toFixed(1));
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: liveMinutes,
    expectedMinutes,
    delayMinutes,
    delayed: delayMinutes >= 5,
    distanceMiles,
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
  const distanceMiles = Number(((route.distanceMeters || 0) / 1609.344).toFixed(1));
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: liveMinutes,
    expectedMinutes,
    delayMinutes,
    delayed: delayMinutes >= 5,
    distanceMiles,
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
  const distanceMiles = Number((route.distance / 1609.344).toFixed(1));
  return {
    id: dest.id,
    name: dest.name,
    routeHint: dest.routeHint,
    minutes: expectedMinutes,
    expectedMinutes,
    delayMinutes: 0,
    delayed: false,
    distanceMiles,
    liveTraffic: false,
    source: "OSRM Baseline",
  };
}

async function getDrivingTimes() {
  if (drivingCache.data && Date.now() - drivingCache.fetchedAt < 4 * 60 * 1000) {
    return drivingCache.data;
  }
  if (!drivingCache.promise) {
    drivingCache.promise = (async () => {
      const originLat = Number(process.env.WEATHER_LATITUDE || 55.027203);
      const originLon = Number(process.env.WEATHER_LONGITUDE || -1.518937);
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
      const data = {
        generatedAt: new Date().toISOString(),
        liveTraffic,
        source: liveTraffic ? (tomtomKey ? "TomTom Live" : "Google Live") : "Baseline (no traffic key)",
        routes: results,
      };
      drivingCache.data = data;
      drivingCache.fetchedAt = Date.now();
      return data;
    })().finally(() => {
      drivingCache.promise = null;
    });
  }
  return drivingCache.promise;
}

const drivingRouteCache = new Map();

async function getDrivingRouteDetail(destId) {
  const dest = DRIVING_DESTINATIONS.find((d) => d.id === destId);
  if (!dest) return null;

  const cached = drivingRouteCache.get(destId);
  if (cached && Date.now() - cached.fetchedAt < 2 * 60 * 1000) {
    return cached.data;
  }

  const originLat = Number(process.env.WEATHER_LATITUDE || 55.027203);
  const originLon = Number(process.env.WEATHER_LONGITUDE || -1.518937);
  const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
  const coords = `${originLat},${originLon}:${dest.lat},${dest.lon}`;

  let result = null;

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
          result = {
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

  if (!result) {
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
    result = {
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
  }

  drivingRouteCache.set(destId, { data: result, fetchedAt: Date.now() });
  return result;
}

const vehiclesCache = { data: null, fetchedAt: 0, promise: null };

function haNumericState(byId, entityId) {
  const raw = byId.get(entityId)?.state;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function haBoolState(byId, entityId) {
  return byId.get(entityId)?.state === "on";
}

async function getVehiclesTelemetry() {
  const haUrl = (process.env.HOME_ASSISTANT_URL || "http://192.168.1.20:8123").replace(/\/+$/, "");
  const haToken = (process.env.HOME_ASSISTANT_TOKEN || "").trim();
  if (!haToken) {
    return { configured: false, error: "Home Assistant token not configured.", evs: [] };
  }
  if (vehiclesCache.data && Date.now() - vehiclesCache.fetchedAt < 25 * 1000) {
    return vehiclesCache.data;
  }
  if (!vehiclesCache.promise) {
    vehiclesCache.promise = (async () => {
      const response = await fetch(`${haUrl}/api/states`, {
        headers: { Authorization: `Bearer ${haToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`Home Assistant HTTP ${response.status}`);
      const allStates = await response.json();
      const byId = new Map(allStates.map((s) => [s.entity_id, s]));

      const buildEv = (name, cfg) => {
        const battery = haNumericState(byId, cfg.batteryId);
        const range = haNumericState(byId, cfg.rangeId);
        const lockState = byId.get(cfg.lockId)?.state;
        const odometer = haNumericState(byId, cfg.odometerId);
        const auxBattery = haNumericState(byId, cfg.auxBatteryId);
        const avgEfficiency = haNumericState(byId, cfg.avgEfficiencyId);
        const chargingPower = haNumericState(byId, cfg.chargingPowerId);
        const estChargeMin = haNumericState(byId, cfg.estChargeId);
        const estFastChargeMin = haNumericState(byId, cfg.estFastChargeId);
        const regenWh = haNumericState(byId, cfg.regenId);
        const openings = (cfg.openingChecks || [])
          .filter(([eid]) => haBoolState(byId, eid) === true)
          .map(([, label]) => label);
        const kpaToPsi = (eid) => {
          const val = haNumericState(byId, eid);
          return val !== null ? Math.round(val * 0.145038) : null;
        };
        const tiresPsi = cfg.tireIds
          ? {
              fl: kpaToPsi(cfg.tireIds.fl),
              fr: kpaToPsi(cfg.tireIds.fr),
              rl: kpaToPsi(cfg.tireIds.rl),
              rr: kpaToPsi(cfg.tireIds.rr),
            }
          : null;
        const lastUpdatedRaw = byId.get(cfg.lastUpdatedId)?.state;
        const locState = cfg.locationId ? byId.get(cfg.locationId) : null;
        const lat = Number(locState?.attributes?.latitude);
        const lon = Number(locState?.attributes?.longitude);
        const rawZone = locState?.state;
        const zone = rawZone && !["unknown", "unavailable"].includes(rawZone)
          ? (rawZone === "not_home" ? "AWAY" : rawZone.toUpperCase())
          : null;
        return {
          name,
          registry: cfg.registry,
          model: "Hyundai Ioniq 5",
          battery: battery !== null ? Math.round(battery) : null,
          range: range !== null ? Math.round(range) : null,
          charging: haBoolState(byId, cfg.chargeId),
          plugged: haBoolState(byId, cfg.plugId),
          locked: lockState === "locked" ? true : lockState === "unlocked" ? false : null,
          location: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, zone } : null,
          details: {
            odometerMiles: odometer !== null ? Math.round(odometer) : null,
            auxBattery: auxBattery !== null ? Math.round(auxBattery) : null,
            avgEfficiency: avgEfficiency !== null ? Number(avgEfficiency.toFixed(2)) : null,
            chargingPower: chargingPower !== null ? Number(chargingPower.toFixed(1)) : null,
            estChargeMin: estChargeMin !== null ? Math.round(estChargeMin) : null,
            estFastChargeMin: estFastChargeMin !== null ? Math.round(estFastChargeMin) : null,
            regenKwh: regenWh !== null ? Number((regenWh / 1000).toFixed(1)) : null,
            chargePortOpen: haBoolState(byId, cfg.chargePortId),
            climateOn: haBoolState(byId, cfg.climateId),
            defrostOn: haBoolState(byId, cfg.defrostId),
            tireWarning: haBoolState(byId, cfg.tireWarnId),
            tiresPsi,
            openings,
            lastUpdated: lastUpdatedRaw && !["unknown", "unavailable"].includes(lastUpdatedRaw) ? lastUpdatedRaw : null,
          },
        };
      };

      const data = {
        configured: true,
        generatedAt: new Date().toISOString(),
        evs: [
          buildEv("Poppy", {
            registry: "T50-TCG",
            batteryId: "sensor.poppy_ev_battery_level",
            rangeId: "sensor.poppy_ev_range_miles",
            chargeId: "binary_sensor.poppy_ev_battery_charge",
            plugId: "binary_sensor.poppy_ev_battery_plug",
            lockId: "lock.poppy_door_lock",
            odometerId: "sensor.poppy_ev_odometer_miles",
            auxBatteryId: "sensor.poppy_car_battery_level",
            avgEfficiencyId: "sensor.poppy_average_efficiency",
            chargingPowerId: "sensor.poppy_ev_charging_power",
            estChargeId: "sensor.poppy_estimated_charge_duration",
            estFastChargeId: "sensor.poppy_estimated_fast_charge_duration",
            regenId: "sensor.poppy_total_energy_regeneration",
            chargePortId: "binary_sensor.poppy_ev_charge_port",
            climateId: "binary_sensor.poppy_air_conditioner",
            defrostId: "binary_sensor.poppy_defrost",
            tireWarnId: "binary_sensor.poppy_tire_pressure_all",
            lastUpdatedId: "sensor.poppy_last_updated_at",
            locationId: "device_tracker.poppy_location",
            tireIds: {
              fl: "sensor.poppy_tire_pressure_front_left",
              fr: "sensor.poppy_tire_pressure_front_right",
              rl: "sensor.poppy_tire_pressure_rear_left",
              rr: "sensor.poppy_tire_pressure_rear_right",
            },
            openingChecks: [
              ["binary_sensor.poppy_front_left_door", "Front Left Door"],
              ["binary_sensor.poppy_front_right_door", "Front Right Door"],
              ["binary_sensor.poppy_back_left_door", "Rear Left Door"],
              ["binary_sensor.poppy_back_right_door", "Rear Right Door"],
              ["binary_sensor.poppy_hood", "Bonnet"],
              ["binary_sensor.poppy_trunk", "Boot"],
            ],
          }),
          buildEv("May", {
            registry: "T40-GCG",
            batteryId: "sensor.ioniq_5_ev_battery_level",
            rangeId: "sensor.may_ev_range_miles",
            chargeId: "binary_sensor.ioniq_5_ev_battery_charge",
            plugId: "binary_sensor.ioniq_5_ev_battery_plug",
            lockId: "lock.ioniq_5_door_lock",
            odometerId: "sensor.may_ev_odometer_miles",
            auxBatteryId: "sensor.ioniq_5_car_battery_level",
            avgEfficiencyId: "sensor.may_average_efficiency",
            chargingPowerId: "sensor.ioniq_5_ev_charging_power",
            estChargeId: "sensor.ioniq_5_estimated_charge_duration",
            estFastChargeId: "sensor.ioniq_5_estimated_fast_charge_duration",
            regenId: "sensor.ioniq_5_total_energy_regeneration",
            chargePortId: "binary_sensor.ioniq_5_ev_charge_port",
            climateId: "binary_sensor.ioniq_5_air_conditioner",
            defrostId: "binary_sensor.ioniq_5_defrost",
            tireWarnId: "binary_sensor.ioniq_5_tire_pressure_all",
            lastUpdatedId: "sensor.ioniq_5_last_updated_at",
            locationId: "device_tracker.ioniq_5_location",
            openingChecks: [
              ["binary_sensor.ioniq_5_front_left_door", "Front Left Door"],
              ["binary_sensor.ioniq_5_front_right_door", "Front Right Door"],
              ["binary_sensor.ioniq_5_back_left_door", "Rear Left Door"],
              ["binary_sensor.ioniq_5_back_right_door", "Rear Right Door"],
              ["binary_sensor.ioniq_5_hood", "Bonnet"],
              ["binary_sensor.ioniq_5_trunk", "Boot"],
            ],
          }),
        ],
      };

      vehiclesCache.data = data;
      vehiclesCache.fetchedAt = Date.now();
      return data;
    })().finally(() => {
      vehiclesCache.promise = null;
    });
  }
  return vehiclesCache.promise;
}

const HOME_ROOMS = {
  bedroom: { label: "Bedroom", entities: ["climate.trv_bedroom_front", "climate.trv_bedroom_rear_2"] },
  living_room: { label: "Living Room", entities: ["climate.trv_living_room_front", "climate.trv_living_room_rear"] },
  kitchen: { label: "Kitchen/Extension", entities: ["climate.trv_kitchen"] },
  office: { label: "Office", entities: ["climate.trv_tony_s_office"] },
  study: { label: "Study", entities: ["climate.trv_graeme_study"] },
};

const HOME_SCRIPTS = new Set([
  "script.extension_evening",
  "script.living_room_calm",
  "script.cabinets_dim",
]);

const SCENE_LIGHT_CHECKS = {
  "script.extension_evening": "light.extension",
  "script.living_room_calm": "light.living_room",
  "script.cabinets_dim": "light.kitchen",
};

const SCENE_DIRECT_LIGHTS = {
  "script.extension_evening": [
    { entity_id: "light.extension_lights", brightness: 143 },
    { entity_id: "light.extension_lightstrip", brightness: 165 },
    { entity_id: "light.extension_lamp_top", brightness: 150 },
    { entity_id: "light.extension_lamp_middle", brightness: 165 },
    { entity_id: "light.extension_lamp_bottom", brightness: 92 },
  ],
  "script.living_room_calm": [
    { entity_id: "light.living_room", brightness: 121 },
    { entity_id: "light.smart_rgb_bulb_2010231812886490832448e1e93876ed", brightness: 76 },
  ],
  "script.cabinets_dim": [
    { entity_id: "light.kitchen_lightstrip_right", brightness: 77 },
    { entity_id: "light.kitchen_strip_left_2", brightness: 77 },
    { entity_id: "light.kitchen_lightstrip_corner", brightness: 77 },
  ],
};

const recentSceneTriggers = new Map();
const homeControlsCache = { data: null, fetchedAt: 0, promise: null };

async function getHomeControls(forceRefresh = false) {
  const haUrl = (process.env.HOME_ASSISTANT_URL || "http://192.168.1.20:8123").replace(/\/+$/, "");
  const haToken = (process.env.HOME_ASSISTANT_TOKEN || "").trim();
  if (!haToken) {
    return { configured: false, error: "Home Assistant token not configured.", rooms: [] };
  }
  if (!forceRefresh && homeControlsCache.data && Date.now() - homeControlsCache.fetchedAt < 10 * 1000) {
    return homeControlsCache.data;
  }
  if (!homeControlsCache.promise || forceRefresh) {
    homeControlsCache.promise = (async () => {
      const response = await fetch(`${haUrl}/api/states`, {
        headers: { Authorization: `Bearer ${haToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`Home Assistant HTTP ${response.status}`);
      const allStates = await response.json();
      const byId = new Map(allStates.map((s) => [s.entity_id, s]));

      const rooms = Object.entries(HOME_ROOMS).map(([id, cfg]) => {
        const states = cfg.entities.map((eid) => byId.get(eid)).filter(Boolean);
        const curTemps = states.map((s) => Number(s.attributes?.current_temperature)).filter(Number.isFinite);
        const targets = states.map((s) => Number(s.attributes?.temperature)).filter(Number.isFinite);
        const currentTemp = curTemps.length
          ? Math.round((curTemps.reduce((a, b) => a + b, 0) / curTemps.length) * 2) / 2
          : null;
        const targetTemp = targets.length
          ? Math.round((targets.reduce((a, b) => a + b, 0) / targets.length) * 2) / 2
          : null;
        const heating = states.some((s) => s.attributes?.hvac_action === "heating") ||
          (currentTemp !== null && targetTemp !== null && targetTemp > currentTemp && states.some((s) => s.state !== "off"));
        return { id, label: cfg.label, currentTemp, targetTemp, heating };
      });

      const boilerHeating =
        byId.get("binary_sensor.your_thermostat_state")?.state === "on";

      const activeScenes = [];
      for (const scriptId of HOME_SCRIPTS) {
        const lightId = SCENE_LIGHT_CHECKS[scriptId];
        const lightState = lightId ? byId.get(lightId) : null;
        if (lightState?.state === "on") {
          activeScenes.push(scriptId);
        } else {
          recentSceneTriggers.delete(scriptId);
        }
      }

      const data = { configured: true, generatedAt: new Date().toISOString(), boilerHeating, activeScenes, rooms };
      homeControlsCache.data = data;
      homeControlsCache.fetchedAt = Date.now();
      return data;
    })().finally(() => {
      homeControlsCache.promise = null;
    });
  }
  return homeControlsCache.promise;
}

async function callHomeAssistantService(domain, service, payload) {
  const haUrl = (process.env.HOME_ASSISTANT_URL || "http://192.168.1.20:8123").replace(/\/+$/, "");
  const haToken = (process.env.HOME_ASSISTANT_TOKEN || "").trim();
  if (!haToken) throw new Error("Home Assistant token not configured");
  const response = await fetch(`${haUrl}/api/services/${domain}/${service}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${haToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Home Assistant HTTP ${response.status}`);
  return response.json();
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 16384) reject(new Error("Payload too large"));
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

async function serveStatic(response, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(publicDir, requested));
  if (!filePath.startsWith(publicDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const body = await readFile(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".svg": "image/svg+xml",
      ".woff2": "font/woff2",
      ".woff": "font/woff",
      ".json": "application/json; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
    };
    response.writeHead(200, { "content-type": types[extname(filePath)] || "application/octet-stream", "cache-control": "no-cache" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (url.pathname === "/api/health") {
    sendJson(response, 200, { status: "ok", service: "parchment", time: new Date().toISOString() });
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
      const room = HOME_ROOMS[body.room];
      const temp = Number(body.temperature);
      if (!room || !Number.isFinite(temp) || temp < 5 || temp > 30) {
        sendJson(response, 400, { error: "Invalid room or temperature (5-30)" });
        return;
      }
      const rounded = Math.round(temp * 2) / 2;
      await callHomeAssistantService("climate", "set_temperature", {
        entity_id: room.entities,
        temperature: rounded,
      });
      homeControlsCache.data = null;
      sendJson(response, 200, { ok: true, room: body.room, temperature: rounded });
    } catch (error) {
      sendJson(response, 502, { error: error.message });
    }
    return;
  }

  if (url.pathname === "/api/home-controls/script" && request.method === "POST") {
    try {
      const body = await readJsonBody(request);
      const entityId = String(body.script || "");
      const action = body.action === "off" ? "off" : "on";
      if (!HOME_SCRIPTS.has(entityId)) {
        sendJson(response, 400, { error: "Unknown script" });
        return;
      }
      if (action === "off") {
        const lightId = SCENE_LIGHT_CHECKS[entityId];
        if (lightId) {
          await callHomeAssistantService("light", "turn_off", { entity_id: lightId });
        }
        recentSceneTriggers.delete(entityId);
        if (entityId === "script.extension_evening" || entityId === "script.cabinets_dim") {
          recentSceneTriggers.delete("script.extension_evening");
          recentSceneTriggers.delete("script.cabinets_dim");
        }
      } else {
        const directLights = SCENE_DIRECT_LIGHTS[entityId] || [];
        await Promise.allSettled([
          callHomeAssistantService("script", "turn_on", { entity_id: entityId }),
          ...directLights.map((l) => callHomeAssistantService("light", "turn_on", l)),
        ]);
        recentSceneTriggers.set(entityId, Date.now());
      }
      homeControlsCache.data = null;
      sendJson(response, 200, { ok: true, script: entityId, action });
    } catch (error) {
      sendJson(response, 502, { error: error.message });
    }
    return;
  }

  if (url.pathname === "/api/vehicles") {
    try {
      sendJson(response, 200, await getVehiclesTelemetry());
    } catch (error) {
      sendJson(response, 200, {
        configured: true,
        generatedAt: new Date().toISOString(),
        error: error.message,
        evs: vehiclesCache.data?.evs || [],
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

  const radarTileMatch = /^\/api\/radar-tile\/([a-z0-9_-]+)\/(\d{1,2})\/(\d+)\/(\d+)\.png$/i.exec(url.pathname);
  if (radarTileMatch) {
    const [, frameId, z, x, y] = radarTileMatch;
    try {
      const rUrl = `https://tilecache.rainviewer.com/v2/radar/${encodeURIComponent(frameId)}/256/${z}/${x}/${y}/2/1_1.png`;
      const rRes = await fetch(rUrl, { signal: AbortSignal.timeout(8000) });
      if (!rRes.ok) {
        response.writeHead(rRes.status);
        response.end();
        return;
      }
      const buf = Buffer.from(await rRes.arrayBuffer());
      response.writeHead(200, {
        "content-type": "image/png",
        "cache-control": "public, max-age=1800",
      });
      response.end(buf);
    } catch {
      response.writeHead(502);
      response.end();
    }
    return;
  }

  const mapTileMatch = /^\/api\/map-tile\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
  if (mapTileMatch) {
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    if (!tomtomKey) {
      response.writeHead(404);
      response.end();
      return;
    }
    const [, z, x, y] = mapTileMatch;
    try {
      const tileUrl = `https://api.tomtom.com/map/1/tile/basic/night/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}`;
      const tileRes = await fetch(tileUrl, { signal: AbortSignal.timeout(8000) });
      if (!tileRes.ok) {
        response.writeHead(tileRes.status);
        response.end();
        return;
      }
      const buf = Buffer.from(await tileRes.arrayBuffer());
      response.writeHead(200, {
        "content-type": "image/png",
        "cache-control": "public, max-age=86400",
      });
      response.end(buf);
    } catch {
      response.writeHead(502);
      response.end();
    }
    return;
  }

  const tileMatch = /^\/api\/traffic-tile\/(\d{1,2})\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
  if (tileMatch) {
    const tomtomKey = (process.env.TOMTOM_API_KEY || "").trim();
    if (!tomtomKey) {
      response.writeHead(404);
      response.end();
      return;
    }
    const [, z, x, y] = tileMatch;
    try {
      const tileUrl = `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}`;
      const tileRes = await fetch(tileUrl, { signal: AbortSignal.timeout(8000) });
      if (!tileRes.ok) {
        response.writeHead(tileRes.status);
        response.end();
        return;
      }
      const buf = Buffer.from(await tileRes.arrayBuffer());
      response.writeHead(200, {
        "content-type": "image/png",
        "cache-control": "public, max-age=120",
      });
      response.end(buf);
    } catch {
      response.writeHead(502);
      response.end();
    }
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

  if (url.pathname === "/api/commute") {
    const [metroResult, praxisResult] = await Promise.allSettled([
      getLiveMetroDepartures(),
      getPraxisTrains(),
    ]);
    const metroDepartures = metroResult.status === "fulfilled"
      ? metroResult.value
      : (metroKmlCache.departures || []);
    const trainDepartures = praxisResult.status === "fulfilled"
      ? praxisResult.value.train_departures
      : [];
    const alerts = praxisResult.status === "fulfilled"
      ? praxisResult.value.alerts
      : [];
    const transitError = metroResult.status === "rejected" && praxisResult.status === "rejected"
      ? "Live transit temporarily unavailable"
      : undefined;
    sendJson(response, 200, {
      generatedAt: new Date().toISOString(),
      ...(transitError ? { transitError } : {}),
      transit: {
        metro_departures: metroDepartures,
        train_departures: trainDepartures,
        alerts,
      },
    });
    return;
  }

  if (url.pathname === "/api/natgeo") {
    try {
      const photo = await getNationalGeographicPhoto();
      const { imageUrl, ...publicPhoto } = photo;
      sendJson(response, 200, publicPhoto);
    } catch (error) {
      sendJson(response, 200, { configured: false, error: error.message });
    }
    return;
  }

  if (url.pathname === "/api/natgeo-image") {
    try {
      const image = await getNationalGeographicImage();
      if (!image) {
        response.writeHead(404);
        response.end("Image unavailable");
        return;
      }
      response.writeHead(200, { "content-type": image.contentType, "cache-control": "public, max-age=86400" });
      response.end(image.body);
    } catch (error) {
      response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      response.end(`Image unavailable: ${error.message}`);
    }
    return;
  }

  await serveStatic(response, url.pathname);
});

server.listen(port, host, () => {
  console.log(`Parchment listening on http://${host}:${port}`);
  if (configuredCalendars.length) refreshCalendarSources();
});
