export const RAIN_COLOURS = ["#1c2233", "#264d73", "#3779bd", "#59aaf2", "#99ddff"];
export const WIND_COLOURS = ["#26201c", "#663d14", "#b36319", "#ff9933", "#ffcc66"];

export function isNightHour(isoTime, sunriseIso, sunsetIso) {
  const hourNum = Number(String(isoTime || "").slice(11, 13));
  const riseHour = sunriseIso
    ? Number(String(sunriseIso).slice(11, 13)) + Number(String(sunriseIso).slice(14, 16)) / 60
    : 7.5;
  const setHour = sunsetIso
    ? Number(String(sunsetIso).slice(11, 13)) + Number(String(sunsetIso).slice(14, 16)) / 60
    : 16.5;
  if (!Number.isFinite(hourNum)) return false;
  return hourNum < riseHour || hourNum >= setHour;
}

export function weatherIconHref(condition, isNight = false) {
  const name = String(condition || "").toLowerCase();
  const slug = name.includes("partly")
    ? isNight
      ? "partly-cloudy-night"
      : "partly-cloudy-day"
    : name.includes("thunder")
      ? "thunderstorms"
      : name.includes("snow")
        ? "snow"
        : name.includes("drizzle")
          ? "drizzle"
          : name.includes("rain") || name.includes("showers")
            ? "rain"
            : name.includes("fog")
              ? "fog"
              : name.includes("cloud")
                ? "cloudy"
                : isNight
                  ? "clear-night"
                  : "clear-day";
  return `/weather-icons/${slug}.svg`;
}

export function weatherIcon(condition, small = false, isNight = false) {
  return `<img class="weather-icon${small ? " weather-icon-small" : ""}" src="${weatherIconHref(condition, isNight)}" alt="" aria-hidden="true">`;
}

export function rainBand(percent) {
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 20) return 0;
  if (value < 40) return 1;
  if (value < 60) return 2;
  if (value < 80) return 3;
  return 4;
}

export function windBand(mph) {
  const value = Number(mph);
  if (!Number.isFinite(value) || value < 8) return 0;
  if (value < 15) return 1;
  if (value < 23) return 2;
  if (value < 32) return 3;
  return 4;
}

export function uvBandLabel(uv) {
  const val = Number(uv);
  if (!Number.isFinite(val)) return "NOMINAL";
  if (val < 3) return "LOW";
  if (val < 6) return "MODERATE";
  if (val < 8) return "HIGH";
  if (val < 11) return "VERY HIGH";
  return "EXTREME";
}

export function formatDaylight(sunriseIso, sunsetIso) {
  const ms = Date.parse(sunsetIso) - Date.parse(sunriseIso);
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}H ${String(m).padStart(2, "0")}M`;
}
