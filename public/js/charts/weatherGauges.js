import { rainBand } from "../core/weatherIcons.js";

export function buildHumidityGaugeSvg(humidityVal, cloudVal) {
  const hum = Math.max(0, Math.min(100, Number(humidityVal) || 0));
  const cld = Math.max(0, Math.min(100, Number(cloudVal) || 0));
  // 270-degree arc (r=19 -> circ=119.38 -> 270deg=89.5; inner r=13 -> circ=81.68 -> 270deg=61.3)
  const outerArc = 89.5;
  const innerArc = 61.3;
  const humDash = ((hum / 100) * outerArc).toFixed(1);
  const cldDash = ((cld / 100) * innerArc).toFixed(1);
  return `
    <svg class="wx-gauge-svg" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="19" fill="none" stroke="rgba(153,204,255,0.14)" stroke-width="4.2" stroke-dasharray="${outerArc} 120" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="19" fill="none" stroke="#99ccff" stroke-width="4.2" stroke-dasharray="${humDash} 120" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="13" fill="none" stroke="rgba(204,153,204,0.14)" stroke-width="3.4" stroke-dasharray="${innerArc} 90" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="13" fill="none" stroke="#cc99cc" stroke-width="3.4" stroke-dasharray="${cldDash} 90" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="3" fill="#99ccff" />
    </svg>`;
}

export function buildBarometerDialSvg(pressureVal, pTrend) {
  // Semi-circle 980..1045 hPa mapped to -90deg..+90deg
  const p = Number.isFinite(pressureVal) ? Math.max(980, Math.min(1045, pressureVal)) : 1013;
  const frac = (p - 980) / 65;
  const angleDeg = -90 + frac * 180;
  const trendCol = pTrend === "rising" ? "#99ccff" : pTrend === "falling" ? "#cc6666" : "#ffcc99";
  const trendGlyph = pTrend === "rising" ? "▲" : pTrend === "falling" ? "▼" : "▸";
  return `
    <svg class="wx-gauge-svg wx-baro-svg" viewBox="0 0 54 44" aria-hidden="true">
      <path d="M 6 36 A 21 21 0 0 1 17 17.5" fill="none" stroke="#cc6666" stroke-width="4" stroke-linecap="butt" opacity="0.75" />
      <path d="M 18.5 16.5 A 21 21 0 0 1 35.5 16.5" fill="none" stroke="#ffcc99" stroke-width="4" stroke-linecap="butt" opacity="0.75" />
      <path d="M 37 17.5 A 21 21 0 0 1 48 36" fill="none" stroke="#99ccff" stroke-width="4" stroke-linecap="butt" opacity="0.85" />
      <g transform="translate(27 36) rotate(${angleDeg.toFixed(1)})">
        <line x1="0" y1="0" x2="0" y2="-18" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="0" cy="-18" r="2.2" fill="${trendCol}" />
      </g>
      <circle cx="27" cy="36" r="3.6" fill="${trendCol}" />
      <text x="27" y="10" text-anchor="middle" fill="${trendCol}" font-size="9" font-weight="900" font-family="var(--font-display)">${trendGlyph}</text>
    </svg>`;
}

export function buildCompassRoseSvg(windBlowsToDeg) {
  const hasDir = windBlowsToDeg !== null && Number.isFinite(windBlowsToDeg);
  const rot = hasDir ? windBlowsToDeg : 0;
  return `
    <svg class="wx-gauge-svg" viewBox="0 0 50 50" aria-hidden="true">
      <circle cx="25" cy="25" r="20" fill="rgba(255,153,51,0.06)" stroke="rgba(255,153,51,0.38)" stroke-width="1.5" />
      <circle cx="25" cy="25" r="12" fill="none" stroke="rgba(255,204,153,0.16)" stroke-dasharray="2 2" stroke-width="1" />
      <text x="25" y="9" text-anchor="middle" fill="#ffcc99" font-size="7.5" font-weight="900" font-family="var(--font-display)">N</text>
      <line x1="45" y1="25" x2="41.5" y2="25" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      <line x1="25" y1="45" x2="25" y2="41.5" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      <line x1="5" y1="25" x2="8.5" y2="25" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      ${hasDir ? `
      <g transform="translate(25 25) rotate(${rot})">
        <line x1="0" y1="12" x2="0" y2="-11" stroke="#ff9933" stroke-width="2.4" stroke-linecap="round" />
        <polygon points="0,-16 -5,-6 0,-8.5 5,-6" fill="#ffaa44" />
        <circle cx="0" cy="12" r="2.2" fill="#ffcc99" />
      </g>` : `<circle cx="25" cy="25" r="3" fill="#ff9933" />`}
    </svg>`;
}

export function buildPrecipMiniSvg(hoursFull) {
  const RAIN_COLOURS = ["#1c2233", "#264d73", "#3779bd", "#59aaf2", "#99ddff"];
  const sample = [];
  const step = Math.max(1, Math.floor((hoursFull.length || 12) / 12));
  for (let i = 0; i < hoursFull.length && sample.length < 12; i += step) {
    sample.push(hoursFull[i]);
  }
  while (sample.length < 12) sample.push({ precipitationProbability: 0 });
  const bars = sample.map((h, idx) => {
    const pop = Math.max(0, Math.min(100, Math.round(h.precipitationProbability || 0)));
    const band = rainBand(pop);
    const col = RAIN_COLOURS[band];
    const bh = Math.max(5, Math.round(5 + (pop / 100) * 17));
    const x = idx * 12 + 2;
    const y = 24 - bh;
    return `<rect x="${x}" y="${y}" width="8.5" height="${bh}" rx="2.5" fill="${col}" />`;
  }).join("");
  return `<svg class="wx-wide-gauge" viewBox="0 0 146 25" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`;
}

export function buildUvSpectrumSvg(uvVal) {
  const uv = Number.isFinite(Number(uvVal)) ? Math.max(0, Math.min(11, Number(uvVal))) : 0;
  const cols = ["#3779bd", "#59aaf2", "#7fd4c2", "#ffdd66", "#ffbb44", "#ff9933", "#ff7733", "#e05555", "#cc6666", "#cc99cc"];
  const segs = cols.map((c, idx) => {
    const active = idx <= Math.floor((uv / 11) * 9.99);
    return `<rect x="${idx * 14.5 + 1}" y="9" width="12" height="8" rx="2.5" fill="${c}" opacity="${active ? "1" : "0.24"}" />`;
  }).join("");
  const ptrX = Math.max(6, Math.min(140, (uv / 11) * 140 + 4)).toFixed(1);
  return `
    <svg class="wx-wide-gauge" viewBox="0 0 146 24" preserveAspectRatio="none" aria-hidden="true">
      ${segs}
      <polygon points="${ptrX},8 ${(Number(ptrX) - 4.5).toFixed(1)},1 ${(Number(ptrX) + 4.5).toFixed(1)},1" fill="#ffffff" />
      <circle cx="${ptrX}" cy="20.5" r="2.2" fill="#ffcc99" />
    </svg>`;
}

export function buildSolarArcSvg(sunriseIso, sunsetIso, isToday) {
  const riseMs = Date.parse(sunriseIso);
  const setMs = Date.parse(sunsetIso);
  const nowMs = Date.now();
  let frac = 0.5;
  let isDaylight = true;
  if (isToday && Number.isFinite(riseMs) && Number.isFinite(setMs) && setMs > riseMs) {
    if (nowMs < riseMs) {
      frac = 0;
      isDaylight = false;
    } else if (nowMs > setMs) {
      frac = 1;
      isDaylight = false;
    } else {
      frac = (nowMs - riseMs) / (setMs - riseMs);
      isDaylight = true;
    }
  }
  // Quadratic Bezier from (14, 24) via control (73, -4) to (132, 24)
  const t = Math.max(0, Math.min(1, frac));
  const sunX = (1 - t) * (1 - t) * 14 + 2 * (1 - t) * t * 73 + t * t * 132;
  const sunY = (1 - t) * (1 - t) * 24 + 2 * (1 - t) * t * -4 + t * t * 24;
  return `
    <svg class="wx-wide-gauge wx-solar-svg" viewBox="0 0 146 30" aria-hidden="true">
      <defs>
        <linearGradient id="wxSunArcGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffaa44" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#ffaa44" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      <path d="M 14 24 Q 73 -4 132 24 Z" fill="url(#wxSunArcGrad)" />
      <line x1="4" y1="24" x2="142" y2="24" stroke="rgba(153,204,255,0.32)" stroke-dasharray="3 2" stroke-width="1.2" />
      <path d="M 14 24 Q 73 -4 132 24" fill="none" stroke="#ffaa44" stroke-width="2" stroke-linecap="round" />
      <circle cx="14" cy="24" r="2.2" fill="#ffcc99" />
      <circle cx="132" cy="24" r="2.2" fill="#cc99cc" />
      ${isDaylight
        ? `<circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="6.5" fill="rgba(255,170,68,0.32)" />
           <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="3.8" fill="#ffcc66" stroke="#000" stroke-width="1" />`
        : `<circle cx="${sunX.toFixed(1)}" cy="24" r="3.4" fill="#99ccff" stroke="#000" stroke-width="1" />`}
    </svg>`;
}
