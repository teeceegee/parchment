import { createAsyncCache } from "../lib/cache.js";

const weatherCache = createAsyncCache(15 * 60 * 1000);
const radarCache = createAsyncCache(5 * 60 * 1000);

export function weatherCodeLabel(code) {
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

export function compassDirection(degrees) {
  const deg = Number(degrees);
  if (!Number.isFinite(deg)) return null;
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

export async function getRadarFrames() {
  try {
    return await radarCache.get(async () => {
      const res = await fetch("https://api.rainviewer.com/public/weather-maps.json", {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
      const json = await res.json();
      const past = Array.isArray(json?.radar?.past) ? json.radar.past : [];
      return past
        .slice(-12)
        .map((f) => ({ time: f.time, id: String(f.path || "").split("/").pop() }))
        .filter((f) => /^[a-z0-9_-]+$/i.test(f.id));
    });
  } catch (err) {
    console.error("Radar metadata fetch failed:", err.message);
    return radarCache.cached || [];
  }
}

export function computeBarometricTendency({ requestedDate, today, currentPressure, dayHours }) {
  let pDelta = 0;
  if (requestedDate === today && Number.isFinite(currentPressure)) {
    const nowMs = Date.now();
    let closestIdx = 0;
    for (let i = 1; i < dayHours.length; i++) {
      if (Math.abs(Date.parse(dayHours[i].time) - nowMs) < Math.abs(Date.parse(dayHours[closestIdx].time) - nowMs)) {
        closestIdx = i;
      }
    }
    if (closestIdx >= 3 && Number.isFinite(dayHours[closestIdx - 3]?.pressure)) {
      pDelta = currentPressure - dayHours[closestIdx - 3].pressure;
    } else if (closestIdx + 3 < dayHours.length && Number.isFinite(dayHours[closestIdx + 3]?.pressure)) {
      pDelta = dayHours[closestIdx + 3].pressure - currentPressure;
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
  return { pressureTrend, pressureDelta: Number(pDelta.toFixed(1)) };
}

export async function getWeather(requestedDate) {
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
  if (requestedDate < today || requestedDate > latestDate) {
    return { configured: true, available: false, date: requestedDate };
  }

  const data = await weatherCache.get(async () => {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude,
      longitude,
      timezone,
      forecast_days: "16",
      current: "temperature_2m,apparent_temperature,relative_humidity_2m,surface_pressure,cloud_cover,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m",
      hourly: "temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,surface_pressure,cloud_cover,uv_index",
      daily: "temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,weather_code,sunrise,sunset,wind_speed_10m_max,wind_gusts_10m_max,precipitation_sum,precipitation_probability_max,uv_index_max",
    });
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Weather ${response.status} ${response.statusText}`);
    return response.json();
  });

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
    condition: weatherCodeLabel(data.hourly.weather_code[index]),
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
      sunset: data.daily.sunset[idx],
    };
  });

  let peakHour = dayHours[12] || dayHours[0] || null;
  for (const h of dayHours) {
    if ((h.windSpeed ?? -1) > (peakHour?.windSpeed ?? -1)) peakHour = h;
  }

  const { pressureTrend, pressureDelta } = computeBarometricTendency({
    requestedDate,
    today,
    currentPressure: current.surface_pressure,
    dayHours,
  });

  const radarFrames = await getRadarFrames();
  const warnings = requestedDate === today && testWarning ? [{ text: testWarning, colour: "#d68b00" }] : [];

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
      windCompass: compassDirection(current.wind_direction_10m),
    },
    condition: weatherCodeLabel(data.daily.weather_code[dayIndex]),
    maxTemperature: data.daily.temperature_2m_max[dayIndex],
    minTemperature: data.daily.temperature_2m_min[dayIndex],
    feelsLikeMax: data.daily.apparent_temperature_max?.[dayIndex] ?? null,
    feelsLikeMin: data.daily.apparent_temperature_min?.[dayIndex] ?? null,
    pressureTrend,
    pressureDelta,
    windDirection: peakHour?.windDirection ?? null,
    windCompass: peakHour?.windCompass ?? null,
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
    dailyForecast,
  };
}
