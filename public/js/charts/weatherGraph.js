import { escapeHtml, formatDate } from "../core/dom.js";
import { isNightHour, rainBand, weatherIconHref, windBand } from "../core/weatherIcons.js";

function smoothSvgPath(points) {
  if (points.length < 2) return "";
  let d = `M ${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

export function build24HourSvgGraph(hoursFull, customW = 0, customH = 0, meta = {}) {
  if (!Array.isArray(hoursFull) || hoursFull.length < 2) {
    return '<div class="shuttle-scan-empty">INSUFFICIENT FORECAST DATA</div>';
  }
  const W = customW >= 260 ? Math.round(customW) : 760;
  const H = customH >= 150 ? Math.round(customH) : 280;
  const padL = 68;
  const padR = 22;
  const padTop = 38;
  const barsStripH = 26;
  const bandGap = 10;
  const padBot = 24;
  const tempH = Math.max(74, H - padTop - barsStripH - bandGap - padBot);
  const tempBottomY = padTop + tempH;
  const rainRowY = tempBottomY + bandGap;
  const windRowY = rainRowY + 13;
  const rainBottomY = windRowY + 9;
  const plotW = W - padL - padR;

  const temps = hoursFull.map((h) => Number(h.temperature) || 0);
  const feels = hoursFull.map((h, i) => (Number.isFinite(Number(h.feelsLike)) ? Number(h.feelsLike) : temps[i]));
  const allVals = [...temps, ...feels];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const yMin = Math.floor(rawMin - 1.5);
  const yMax = Math.ceil(rawMax + 1.5);
  const ySpan = Math.max(4, yMax - yMin);

  const n = hoursFull.length;
  const xAt = (i) => padL + (i / (n - 1)) * plotW;
  const yAt = (v) => padTop + (1 - (v - yMin) / ySpan) * tempH;

  let maxIdx = 0;
  let minIdx = 0;
  for (let i = 1; i < n; i++) {
    if (temps[i] > temps[maxIdx]) maxIdx = i;
    if (temps[i] < temps[minIdx]) minIdx = i;
  }

  // Intuitive Day vs Night background:
  // Night hours = darkened deep space; Daylight hours (sunrise..sunset) = warm sunlit glow + sunrise/sunset markers!
  let dayNightBands = "";
  let prevNight = null;
  for (let i = 0; i < n - 1; i++) {
    const night = isNightHour(hoursFull[i].time, meta.sunrise, meta.sunset);
    const x1 = xAt(i);
    const x2 = xAt(i + 1);
    const fill = night ? "rgba(0,0,0,0.38)" : "url(#wxDaylightGlow)";
    dayNightBands += `<rect x="${x1.toFixed(1)}" y="${padTop}" width="${(x2 - x1 + 0.6).toFixed(1)}" height="${tempH}" fill="${fill}" />`;
    if (prevNight !== null && prevNight !== night) {
      const symbol = night ? "☾" : "☀";
      const col = night ? "rgba(153,204,255,0.42)" : "rgba(255,185,80,0.5)";
      dayNightBands += `
        <line x1="${x1.toFixed(1)}" y1="${padTop}" x2="${x1.toFixed(1)}" y2="${tempBottomY}" stroke="${col}" stroke-dasharray="2 3" stroke-width="1" />
        <text x="${(x1 + 5).toFixed(1)}" y="${padTop + 12}" class="wx-svg-solar" fill="${col}">${symbol}</text>`;
    }
    prevNight = night;
  }

  // Ice / Frost Risk Zone (<= 2°C frost, <= 0°C freeze) with clean Y-axis labels
  let iceOverlay = "";
  const reservedAxisYs = [];
  if (yMin < 2.2) {
    const frostTopVal = Math.min(yMax, 2);
    const frostY = Math.max(padTop, yAt(frostTopVal));
    const frostH = Math.max(0, tempBottomY - frostY);
    if (frostH > 2) {
      iceOverlay += `<rect x="${padL}" y="${frostY.toFixed(1)}" width="${plotW}" height="${frostH.toFixed(1)}" fill="url(#wxIcePattern)" />`;
      if (yMax >= 2) {
        reservedAxisYs.push(frostY);
        iceOverlay += `
          <line x1="${padL}" y1="${frostY.toFixed(1)}" x2="${W - padR}" y2="${frostY.toFixed(1)}" stroke="rgba(102,224,255,0.42)" stroke-dasharray="6 4" stroke-width="1" />
          <text x="${padL - 8}" y="${(frostY + 4).toFixed(1)}" text-anchor="end" class="wx-svg-ice-lbl">2° FROST</text>`;
      }
    }
    if (yMin <= 0 && yMax >= 0) {
      const zeroY = yAt(0);
      reservedAxisYs.push(zeroY);
      iceOverlay += `
        <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#66e0ff" stroke-dasharray="3 3" stroke-width="1.3" />
        <text x="${padL - 8}" y="${(zeroY + 4).toFixed(1)}" text-anchor="end" class="wx-svg-ice-lbl">0° FREEZE</text>`;
    }
  }

  // Per-hour ice risk markers where air temp <= 2°C (or feels <= 0°C with moisture)
  const iceMarkers = hoursFull.map((h, i) => {
    const t = Number(h.temperature);
    const hum = Number(h.humidity ?? 80);
    const pop = Number(h.precipitationProbability || 0);
    const icy = t <= 0.5 || (t <= 2.0 && (hum >= 75 || pop >= 15));
    if (!icy) return "";
    const cx = xAt(i).toFixed(1);
    return `<text x="${cx}" y="${(tempBottomY - 4).toFixed(1)}" text-anchor="middle" class="wx-svg-flake">❄</text>`;
  }).join("");

  // Midnight day-change vertical marker
  let midnightMarker = "";
  for (let i = 1; i < n - 1; i++) {
    if (String(hoursFull[i].time).slice(11, 16) === "00:00") {
      const mx = xAt(i).toFixed(1);
      const nextDayLabel = formatDate(new Date(hoursFull[i].time), { weekday: "short" }).toUpperCase();
      midnightMarker = `
        <line x1="${mx}" y1="${padTop - 4}" x2="${mx}" y2="${rainBottomY}" stroke="rgba(204,153,204,0.45)" stroke-dasharray="4 3" stroke-width="1.2" />
        <rect x="${(Number(mx) - 24).toFixed(1)}" y="${padTop + 3}" width="48" height="15" rx="7" fill="#1b1626" stroke="rgba(204,153,204,0.55)" stroke-width="0.9" />
        <text x="${mx}" y="${padTop + 14}" text-anchor="middle" class="wx-svg-mid">${escapeHtml(nextDayLabel)} 00:00</text>`;
      break;
    }
  }

  // Temperature horizontal grid lines (min, mid, max), skipping any tick that collides with 0° FREEZE or 2° FROST
  const midVal = Math.round((yMin + yMax) / 2);
  const gridTicks = [yMin, midVal, yMax];
  const gridLines = gridTicks.map((val) => {
    const yNum = yAt(val);
    if (reservedAxisYs.some((ry) => Math.abs(ry - yNum) < 16)) return "";
    const y = yNum.toFixed(1);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(153,204,255,0.12)" stroke-dasharray="3 4" stroke-width="1" />
      <text x="${padL - 8}" y="${(yNum + 4).toFixed(1)}" text-anchor="end" class="wx-svg-axis">${val}°C</text>`;
  }).join("");

  // Smooth curves for Temperature (solid amber) & Feels-Like (dashed lilac-peach)
  const tempPts = temps.map((v, i) => [xAt(i), yAt(v)]);
  const feelsPts = feels.map((v, i) => [xAt(i), yAt(v)]);
  const tempLine = smoothSvgPath(tempPts);
  const feelsLine = smoothSvgPath(feelsPts);
  const areaPath = `${tempLine} L ${xAt(n - 1).toFixed(1)},${tempBottomY.toFixed(1)} L ${xAt(0).toFixed(1)},${tempBottomY.toFixed(1)} Z`;

  // Exact 5-step Rain & Wind colour band bars matching the main Weather Card
  const RAIN_COLOURS = ["#1c2233", "#264d73", "#3779bd", "#59aaf2", "#99ddff"];
  const WIND_COLOURS = ["#26201c", "#663d14", "#b36319", "#ff9933", "#ffcc66"];
  const slotStep = plotW / (n - 1);
  const segW = Math.max(8, Math.floor(slotStep * 0.78));
  const rainWindBars = hoursFull.map((h, i) => {
    const rainIdx = rainBand(Math.round(h.precipitationProbability || 0));
    const windIdx = windBand(Math.round(h.windSpeed || 0));
    const bx = (xAt(i) - segW / 2).toFixed(1);
    const rCol = RAIN_COLOURS[rainIdx];
    const wCol = WIND_COLOURS[windIdx];
    return `
      <rect x="${bx}" y="${rainRowY.toFixed(1)}" width="${segW}" height="8" rx="4" fill="${rCol}" />
      <rect x="${bx}" y="${windRowY.toFixed(1)}" width="${segW}" height="8" rx="4" fill="${wCol}" />`;
  }).join("");

  const step = 3;
  const markers = hoursFull.map((h, i) => {
    const cx = xAt(i);
    const cy = yAt(temps[i]);
    const isTick = i % step === 0;
    const isHigh = i === maxIdx;
    const isLow = i === minIdx && minIdx !== maxIdx;
    const night = isNightHour(h.time, meta.sunrise, meta.sunset);
    const tLabel = i === 0 && meta.isToday
      ? "NOW"
      : formatDate(new Date(h.time), { hour: "2-digit", minute: "2-digit", hour12: false });

    const iconSvg = isTick
      ? `<image href="${weatherIconHref(h.condition, night)}" x="${(cx - 11).toFixed(1)}" y="6" width="22" height="22" />`
      : "";
    const timeSvg = isTick
      ? `<line x1="${cx.toFixed(1)}" y1="${padTop}" x2="${cx.toFixed(1)}" y2="${tempBottomY}" stroke="rgba(255,153,51,0.06)" stroke-width="1" />
         <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" class="wx-svg-time${i === 0 && meta.isToday ? " now" : ""}">${tLabel}</text>`
      : "";

    let callout = "";
    if (isHigh) {
      const tx = Math.min(W - padR - 26, Math.max(padL + 26, cx));
      callout = `<text x="${tx.toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="middle" class="wx-svg-val hi">HIGH ${Math.round(temps[i])}°</text>`;
    } else if (isLow) {
      const tx = Math.min(W - padR - 24, Math.max(padL + 24, cx));
      const lowY = cy + 17 < tempBottomY - 10 ? cy + 17 : cy - 10;
      callout = `<text x="${tx.toFixed(1)}" y="${lowY.toFixed(1)}" text-anchor="middle" class="wx-svg-val lo">LOW ${Math.round(temps[i])}°</text>`;
    } else if (isTick && Math.abs(i - maxIdx) >= 2 && Math.abs(i - minIdx) >= 2) {
      callout = `<text x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" text-anchor="middle" class="wx-svg-val">${Math.round(temps[i])}°</text>`;
    }

    const dotR = isHigh || isLow ? "4.5" : isTick ? "3" : "0";
    const dotFill = temps[i] <= 2 ? "#66e0ff" : isHigh ? "#ffcc99" : "#ff9933";
    const dotSvg = dotR !== "0"
      ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${dotR}" fill="${dotFill}" stroke="#000" stroke-width="1.3" />`
      : "";
    return `${iconSvg}${timeSvg}${dotSvg}${callout}`;
  }).join("");

  return `
    <svg class="wx-temp-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="24-hour temperature, feels-like, ice risk, and rain chance chart">
      <defs>
        <linearGradient id="wxTempFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ff9933" stop-opacity="0.34" />
          <stop offset="85%" stop-color="#ff9933" stop-opacity="0.04" />
          <stop offset="100%" stop-color="#ff9933" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="wxDaylightGlow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffcc80" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#ffcc80" stop-opacity="0.03" />
        </linearGradient>
        <linearGradient id="wxIcePattern" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#66e0ff" stop-opacity="0.07" />
          <stop offset="100%" stop-color="#66e0ff" stop-opacity="0.20" />
        </linearGradient>
      </defs>
      ${dayNightBands}
      ${iceOverlay}
      ${gridLines}
      <path d="${areaPath}" fill="url(#wxTempFill)" />
      <path d="${feelsLine}" fill="none" stroke="#e0b3ff" stroke-opacity="0.82" stroke-width="2" stroke-dasharray="6 4" stroke-linecap="round" />
      <path d="${tempLine}" fill="none" stroke="#ff9933" stroke-width="3" stroke-linecap="round" />
      ${iceMarkers}
      <text x="${padL - 12}" y="${(rainRowY + 7).toFixed(1)}" text-anchor="end" class="wx-svg-rain-axis">RAIN</text>
      <text x="${padL - 12}" y="${(windRowY + 7).toFixed(1)}" text-anchor="end" class="wx-svg-wind-axis">WIND</text>
      ${rainWindBars}
      ${midnightMarker}
      ${markers}
    </svg>`;
}
