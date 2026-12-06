import { $, dateKey, escapeHtml, formatDate, pulseClass } from "../core/dom.js";
import { createLcarsNightMap, addLcarsBeacon } from "../core/map.js";
import { applyModalOrigin, closeModalWithCollapse, syncBackdropRecedeState } from "../core/modal.js";
import { formatDaylight, rainBand, uvBandLabel, weatherIcon, windBand } from "../core/weatherIcons.js";
import { build24HourSvgGraph } from "../charts/weatherGraph.js";
import {
  buildBarometerDialSvg,
  buildCompassRoseSvg,
  buildHumidityGaugeSvg,
  buildPrecipMiniSvg,
  buildSolarArcSvg,
  buildUvSpectrumSvg,
} from "../charts/weatherGauges.js";

let getWeatherDate = () => dateKey(new Date());

let latestWeather = null;

export async function loadWeather(selectedDateOverride = null) {
  try {
    const selectedDate = selectedDateOverride || getWeatherDate();
    const today = dateKey(new Date());
    const response = await fetch(`/api/weather?date=${selectedDate}`);
    const data = await response.json();
    if (data.configured && data.available) latestWeather = data;
    if (!data.configured) {
      $("#weather").innerHTML = '<p class="panel-placeholder">Weather location not configured.</p>';
      return;
    }
    if (!data.available) {
      $("#weather-period").textContent = "· NO FORECAST AVAILABLE";
      const iconEl = $("#weather-icon");
      if (iconEl) iconEl.innerHTML = "";
      $("#weather").innerHTML = "";
      return;
    }
    if (selectedDate === today) {
      $("#weather-period").textContent = "· NOW";
    } else {
      const forecastDate = formatDate(new Date(`${selectedDate}T00:00:00`), { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
      $("#weather-period").innerHTML = `· FORECAST FOR <strong class="forecast-date">${forecastDate}</strong>`;
    }
    const hourly = data.hours.map((item, tileIdx) => {
      const rainPct = Math.round(item.precipitationProbability || 0);
      const windMph = Math.round(item.windSpeed || 0);
      return `<div class="weather-hour" style="--tile-i:${tileIdx}"><span>${formatDate(new Date(item.time), { hour: "2-digit", minute: "2-digit", hour12: false })}</span>${weatherIcon(item.condition, true)}<strong>${Math.round(item.temperature)}°</strong><div class="weather-bars"><div class="rain-bar rain-band-${rainBand(rainPct)}" title="Rain ${rainPct}%" aria-label="Rain ${rainPct}%"></div><div class="wind-bar wind-band-${windBand(windMph)}" title="Wind ${windMph} mph" aria-label="Wind ${windMph} mph"></div></div></div>`;
    }).join("");
    const sunrise = formatDate(new Date(data.sunrise), { hour: "2-digit", minute: "2-digit", hour12: false });
    const sunset = formatDate(new Date(data.sunset), { hour: "2-digit", minute: "2-digit", hour12: false });
    const iconEl = $("#weather-icon");
    if (iconEl) iconEl.innerHTML = weatherIcon(data.condition);
    const warning = data.warnings?.[0];
    const warningText = typeof warning === "string" ? warning : warning?.text || "Weather warning";
    const warningColour = typeof warning === "object" && warning?.colour ? warning.colour : "#c65b3d";
    const temperature = warning
      ? `<button class="temperature warning-temperature" style="--warning-colour:${escapeHtml(warningColour)}" type="button" aria-label="Show weather warning">${Math.round(data.maxTemperature)}°</button>`
      : `<strong class="temperature">${Math.round(data.maxTemperature)}°</strong>`;
    const weatherEl = $("#weather");
    weatherEl.innerHTML = `<div class="current-weather">${temperature}<div class="current-weather-icon" aria-hidden="true">${weatherIcon(data.condition)}</div><div class="current-weather-meta"><span class="condition-name">${escapeHtml(data.condition)}</span><small>Low ${Math.round(data.minTemperature)}° · Wind ${Math.round(data.windSpeed)} mph</small></div><div class="weather-stats"><span>Sunrise <strong>${sunrise}</strong></span><span>Sunset <strong>${sunset}</strong></span></div></div><div class="weather-hours">${hourly}</div>`;
    pulseClass($("#weather-period"), "lcars-ack");
    pulseClass($("#weather-bar"), "lcars-sweep");
    pulseClass($("#rail-met"), "lcars-pulse");
    pulseClass(weatherEl, "lcars-enter");
    if (warning) {
      $(".warning-temperature").addEventListener("click", (event) => {
        event.stopPropagation();
        const viewer = document.createElement("div");
        viewer.className = "warning-viewer";
        viewer.innerHTML = `<div class="warning-box" style="--warning-colour:${escapeHtml(warningColour)}"><h3>Weather warning</h3><p>${escapeHtml(warningText)}</p></div>`;
        viewer.addEventListener("click", () => viewer.remove());
        document.body.append(viewer);
      });
    }
  } catch {
    $("#weather-period").textContent = "· NO FORECAST AVAILABLE";
    const iconEl = $("#weather-icon");
    if (iconEl) iconEl.innerHTML = "";
    $("#weather").innerHTML = '<p class="panel-placeholder">Weather temporarily unavailable.</p>';
  }
}

const WALK_TO_STATION_MINS = 10;

let weatherModalKeyHandler = null;
let weatherRadarMap = null;
let weatherRadarLayer = null;
let weatherRadarTimer = null;
let weatherOpenTimer = null;
let weatherUnrollTimer = null;

function stopWeatherRadarLoop() {
  if (weatherRadarTimer) {
    clearInterval(weatherRadarTimer);
    weatherRadarTimer = null;
  }
}

function destroyWeatherRadarMap() {
  stopWeatherRadarLoop();
  if (weatherRadarMap) {
    weatherRadarMap.remove();
    weatherRadarMap = null;
  }
  weatherRadarLayer = null;
}

export function closeWeatherModal(immediate = false) {
  const modal = $("#weather-modal");
  if (weatherOpenTimer) {
    clearTimeout(weatherOpenTimer);
    weatherOpenTimer = null;
  }
  if (weatherModalKeyHandler) {
    document.removeEventListener("keydown", weatherModalKeyHandler);
    weatherModalKeyHandler = null;
  }
  if (!modal) {
    document.documentElement.classList.remove("lcars-cards-rollup");
    destroyWeatherRadarMap();
    return;
  }
  if (immediate === true) {
    document.documentElement.classList.remove("lcars-cards-rollup");
    destroyWeatherRadarMap();
    modal.remove();
    return;
  }
  if (modal.classList.contains("lcars-weather-closing")) return;
  stopWeatherRadarLoop();
  modal.classList.remove("lcars-weather-slidein");
  modal.classList.add("lcars-weather-closing");
  setTimeout(() => {
    destroyWeatherRadarMap();
    modal.remove();
    document.documentElement.classList.remove("lcars-cards-rollup");
    document.documentElement.classList.remove("lcars-cards-unroll");
    void document.documentElement.offsetWidth;
    document.documentElement.classList.add("lcars-cards-unroll");
    if (weatherUnrollTimer) clearTimeout(weatherUnrollTimer);
    weatherUnrollTimer = setTimeout(() => {
      document.documentElement.classList.remove("lcars-cards-unroll");
      weatherUnrollTimer = null;
    }, 760);
  }, 390);
}

function buildWeatherLeftHtml(data) {
  const todayStr = data.today || dateKey(new Date());
  const isToday = data.date === todayStr;
  const cur = data.current || {};
  const heroTemp = isToday && Number.isFinite(cur.temperature)
    ? `${Math.round(cur.temperature)}°`
    : `${Math.round(data.maxTemperature)}°`;
  const feelsVal = isToday && Number.isFinite(cur.feelsLike)
    ? Math.round(cur.feelsLike)
    : Number.isFinite(data.feelsLikeMax)
      ? Math.round(data.feelsLikeMax)
      : null;
  const heroCondition = isToday && cur.condition ? cur.condition : data.condition;

  const hoursFull = Array.isArray(data.hourlyFull) ? data.hourlyFull : data.hours || [];
  const avgHumidity = hoursFull.length
    ? Math.round(hoursFull.reduce((acc, h) => acc + (Number(h.humidity) || 0), 0) / hoursFull.length)
    : null;
  const humidityVal = isToday && Number.isFinite(cur.humidity) ? Math.round(cur.humidity) : avgHumidity;

  const pressVals = hoursFull.map((h) => Number(h.pressure)).filter(Number.isFinite);
  const avgPressure = pressVals.length
    ? Math.round(pressVals.reduce((a, b) => a + b, 0) / pressVals.length)
    : null;
  const cloudVals = hoursFull.map((h) => Number(h.cloudCover)).filter(Number.isFinite);
  const avgCloud = cloudVals.length
    ? Math.round(cloudVals.reduce((a, b) => a + b, 0) / cloudVals.length)
    : null;
  const pressureVal = isToday && Number.isFinite(cur.pressure) ? Math.round(cur.pressure) : avgPressure;
  const cloudVal = isToday && Number.isFinite(cur.cloudCover) ? Math.round(cur.cloudCover) : avgCloud;
  const pTrend = data.pressureTrend || "steady";
  const pTrendLabel = pTrend === "rising" ? "RISING" : pTrend === "falling" ? "FALLING" : "STEADY";
  const pZone = pressureVal === null ? "" : pressureVal >= 1023 ? " · HIGH" : pressureVal <= 1003 ? " · LOW" : " · NORM";
  const pressureText = pressureVal !== null ? `${pressureVal}` : "—";

  const windDirDeg = isToday && Number.isFinite(cur.windDirection) ? Number(cur.windDirection) : Number(data.windDirection);
  const windComp = (isToday ? cur.windCompass : data.windCompass) || "VAR";
  const windBlowsToDeg = Number.isFinite(windDirDeg) ? Math.round((windDirDeg + 180) % 360) : null;
  const windSpeedVal = isToday && Number.isFinite(cur.windSpeed) ? Math.round(cur.windSpeed) : Math.round(data.windSpeed || 0);
  const gustVal = isToday && Number.isFinite(cur.windGusts) ? cur.windGusts : data.windGustsMax;
  const windSub = Number.isFinite(gustVal) ? `GUST ${Math.round(gustVal)} MPH` : "STEADY";

  const rainProb = Math.round(data.precipitationProbabilityMax ?? 0);
  const rainSum = Number(data.precipitationSum ?? 0).toFixed(1);
  const uvMax = Number.isFinite(data.uvIndexMax) ? Number(data.uvIndexMax).toFixed(1) : "0.0";
  const sunrise = formatDate(new Date(data.sunrise), { hour: "2-digit", minute: "2-digit", hour12: false });
  const sunset = formatDate(new Date(data.sunset), { hour: "2-digit", minute: "2-digit", hour12: false });
  const daylight = formatDaylight(data.sunrise, data.sunset);

  const warning = data.warnings?.[0];
  const warningBanner = warning
    ? `<div class="wx-warning-banner"><span>ALERT</span><p>${escapeHtml(typeof warning === "string" ? warning : warning.text || "Weather warning")}</p></div>`
    : "";

  return `
    <section class="lcars-bracket bracket-sky wx-atmo-card">
      <div class="lcars-bracket-head">
        <span class="lcars-head-title">ATMOSPHERIC TELEMETRY</span>
        <div class="wx-head-actions">
          ${!isToday ? `<button type="button" class="wx-today-pill" id="wx-reset-today">RETURN TO LIVE</button>` : ""}
          <span class="lcars-head-pill seg-sky">${isToday ? "LIVE" : "FORECAST"}</span>
        </div>
      </div>
      ${warningBanner}
      <div class="wx-atmo-split">
        <div class="wx-hero-cluster">
          <div class="wx-hero-top">
            <div class="wx-hero-icon">${weatherIcon(heroCondition)}</div>
            <div class="wx-hero-temp">${heroTemp}</div>
          </div>
          <div class="wx-hero-sub">
            <strong>${escapeHtml(heroCondition.toUpperCase())}</strong>
            <span>HI ${Math.round(data.maxTemperature)}° · LO ${Math.round(data.minTemperature)}°${feelsVal !== null ? ` · FEELS ${feelsVal}°` : ""}</span>
          </div>
        </div>
        <div class="wx-sensor-grid">
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildHumidityGaugeSvg(humidityVal, cloudVal)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">HUMIDITY · SKY</span>
              <strong class="wx-sensor-val">${humidityVal !== null ? `${humidityVal}%` : "—"}</strong>
              <span class="wx-sensor-sub wx-sub-lilac">CLOUD ${cloudVal !== null ? `${cloudVal}%` : "—"}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildBarometerDialSvg(pressureVal, pTrend)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">BAROMETER</span>
              <strong class="wx-sensor-val">${escapeHtml(pressureText)} <small>HPA</small></strong>
              <span class="wx-sensor-sub">${escapeHtml(pTrendLabel + pZone)}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildCompassRoseSvg(windBlowsToDeg)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">WIND · ${escapeHtml(windComp)}</span>
              <strong class="wx-sensor-val">${windSpeedVal} <small>MPH</small></strong>
              <span class="wx-sensor-sub">${escapeHtml(windSub)}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">PRECIPITATION</span>
              <strong class="wx-bar-stat">${rainProb}% · <span>${rainSum}MM</span></strong>
            </div>
            ${buildPrecipMiniSvg(hoursFull)}
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">SOLAR UV</span>
              <strong class="wx-bar-stat">UV ${uvMax} · <span>${uvBandLabel(data.uvIndexMax)}</span></strong>
            </div>
            ${buildUvSpectrumSvg(data.uvIndexMax)}
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">SOLAR ARC</span>
              <strong class="wx-bar-stat">${sunrise}–${sunset} · <span>${daylight}</span></strong>
            </div>
            ${buildSolarArcSvg(data.sunrise, data.sunset, isToday)}
          </div>
        </div>
      </div>
    </section>

    <section class="lcars-bracket bracket-amber wx-chrono-card">
      <div class="lcars-bracket-head">
        <span class="lcars-head-title">${isToday ? "NEXT 24 HOURS · TEMPERATURE, RAIN & WIND" : "24-HOUR TEMPERATURE, RAIN & WIND"}</span>
        <div class="wx-chart-legend">
          ${hoursFull.some((h) => Number(h.temperature) <= 2) ? '<span class="wx-ice-badge">❄ ICE RISK</span>' : ""}
          <span class="wx-leg-item"><i class="wx-leg-swatch amber"></i>TEMP</span>
          <span class="wx-leg-item"><i class="wx-leg-dashed"></i>FEELS LIKE</span>
          <span class="wx-leg-item"><i class="wx-leg-pill rain"></i>RAIN</span>
          <span class="wx-leg-item"><i class="wx-leg-pill wind"></i>WIND</span>
        </div>
      </div>
      <div class="wx-chart-wrap">${build24HourSvgGraph(hoursFull, 0, 0, { sunrise: data.sunrise, sunset: data.sunset, isToday })}</div>
    </section>`;
}

function buildWeatherDailyRowsHtml(data) {
  const todayStr = data.today || dateKey(new Date());
  const daily = Array.isArray(data.dailyForecast) ? data.dailyForecast : [];
  const allMins = daily.map((d) => d.minTemperature).filter(Number.isFinite);
  const allMaxs = daily.map((d) => d.maxTemperature).filter(Number.isFinite);
  const globalMin = allMins.length ? Math.min(...allMins) : 0;
  const globalMax = allMaxs.length ? Math.max(...allMaxs) : 20;
  const tempSpan = Math.max(1, globalMax - globalMin);

  return daily.map((d, idx) => {
    const isRowToday = d.date === todayStr;
    const isSelected = d.date === data.date;
    const dayLabel = isRowToday
      ? "TODAY"
      : formatDate(new Date(`${d.date}T00:00:00`), { weekday: "short", day: "numeric" }).toUpperCase();
    const leftPct = Math.max(0, Math.min(100, ((d.minTemperature - globalMin) / tempSpan) * 100));
    const widthPct = Math.max(8, Math.min(100 - leftPct, ((d.maxTemperature - d.minTemperature) / tempSpan) * 100));
    const pop = Math.round(d.precipitationProbabilityMax || 0);
    return `
      <button type="button" class="wx-day-row${isSelected ? " active" : ""}" data-wx-date="${escapeHtml(d.date)}" style="--row-i:${idx}">
        <span class="wx-day-name">${escapeHtml(dayLabel)}</span>
        <span class="wx-day-cond">
          ${weatherIcon(d.condition, true)}
          <small class="wx-day-pop${pop >= 25 ? " wet" : ""}">${pop >= 10 ? `${pop}%` : ""}</small>
        </span>
        <span class="wx-day-min">${Math.round(d.minTemperature)}°</span>
        <span class="wx-temp-track" aria-hidden="true">
          <span class="wx-temp-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%"></span>
        </span>
        <span class="wx-day-max">${Math.round(d.maxTemperature)}°</span>
        <span class="wx-day-wind">${Math.round(d.windSpeedMax || 0)} MPH</span>
      </button>`;
  }).join("");
}

function activeDatePillText(data) {
  const todayStr = data.today || dateKey(new Date());
  return data.date === todayStr
    ? "TODAY · LIVE SENSOR FEED"
    : formatDate(new Date(`${data.date}T00:00:00`), { weekday: "long", day: "numeric", month: "short" }).toUpperCase();
}

function buildWeatherModalMarkup(data) {
  const todayStr = data.today || dateKey(new Date());
  const isToday = data.date === todayStr;
  const heroCondition = isToday && data.current?.condition ? data.current.condition : data.condition;

  return `
    <div class="shuttle-lcars-frame weather-lcars-frame">
      <div class="lcars-elbow-top wx-elbow-top" aria-hidden="true">
        <span class="rail-code">MET-06</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">LCARS METEOROLOGICAL ARRAY · WEST ALLOTMENT</h2>
          <div class="route-map-stats">
            <span class="period-pill seg-sky-text" id="wx-modal-date-pill">${escapeHtml(activeDatePillText(data))}</span>
            <span class="period-pill seg-peach-text" id="wx-modal-cond-pill">${escapeHtml(heroCondition.toUpperCase())}</span>
          </div>
          <span class="panel-lozenge right seg-sky" aria-hidden="true"></span>
          <button type="button" class="route-map-close" id="weather-modal-close">CLOSE</button>
        </div>
        <div class="lcars-sub-rule" aria-hidden="true">
          <span class="rule-seg seg-sky rule-main"></span>
          <span class="rule-seg seg-amber rule-mid"></span>
          <span class="rule-seg seg-lilac rule-side"></span>
          <span class="rule-seg seg-blue rule-cap"></span>
        </div>
      </header>

      <aside class="lcars-rail" aria-hidden="true">
        <div class="rail-block shuttle-rail-block seg-sky"><span>MET-06</span></div>
        <div class="rail-block shuttle-rail-block seg-amber"><span>ATM-01</span></div>
        <div class="rail-block shuttle-rail-block seg-peach"><span>CHR-24</span></div>
        <div class="rail-block shuttle-rail-block seg-blue"><span>RDR-09</span></div>
        <div class="rail-block shuttle-rail-block seg-lilac"><span>OUT-10</span></div>
      </aside>

      <div class="shuttle-body weather-modal-body" id="weather-modal-body">
        <div class="shuttle-left-col weather-modal-left" id="weather-modal-left">
          ${buildWeatherLeftHtml(data)}
        </div>

        <div class="shuttle-right-col weather-modal-right">
          <section class="lcars-bracket bracket-blue wx-radar-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">DOPPLER PRECIPITATION RADAR</span>
              <div class="wx-head-actions">
                <button type="button" class="wx-radar-play" id="wx-radar-play">▶ LOOP 2H</button>
                <span class="lcars-head-pill seg-blue" id="wx-radar-pill">LIVE</span>
              </div>
            </div>
            <div class="shuttle-scan-wrap wx-radar-wrap">
              <div id="wx-radar-map" class="shuttle-scan-map wx-radar-map"></div>
              <div class="shuttle-scan-coords" id="wx-radar-time">RADAR INITIALIZING…</div>
            </div>
          </section>

          <section class="lcars-bracket bracket-lilac wx-outlook-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">10-DAY PLANETARY OUTLOOK</span>
              <span class="lcars-head-pill seg-lilac">TAP DAY</span>
            </div>
            <div class="wx-daily-list" id="wx-daily-list">${buildWeatherDailyRowsHtml(data)}</div>
          </section>
        </div>
      </div>

      <div class="lcars-elbow-bottom" aria-hidden="true">
        <span class="rail-code">SOL-47</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg seg-sky"></span>
        <span class="foot-label">LCARS ATMOSPHERIC TELEMETRY</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">TYNESIDE DOPPLER SECTOR</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
}

function initWeatherRadarMap(data) {
  destroyWeatherRadarMap();
  const mapEl = $("#wx-radar-map");
  if (!mapEl || !window.L) return;

  const lat = Number.isFinite(Number(data.latitude)) ? Number(data.latitude) : 55.0272;
  const lon = Number.isFinite(Number(data.longitude)) ? Number(data.longitude) : -1.5189;
  const frames = Array.isArray(data.radarFrames) ? data.radarFrames : [];

  weatherRadarMap = window.L.map(mapEl, {
    zoomControl: false,
    attributionControl: false,
  }).setView([lat, lon], 7);

  window.L.tileLayer("/api/map-tile/{z}/{x}/{y}.png", {
    maxZoom: 14,
    minZoom: 4,
  }).addTo(weatherRadarMap);

  const beaconIcon = window.L.divIcon({
    className: "shuttle-beacon-wrap",
    html: '<span class="shuttle-beacon-ring"></span><span class="shuttle-beacon-dot"></span><span class="shuttle-beacon-tag">HOME</span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
  window.L.marker([lat, lon], { icon: beaconIcon }).addTo(weatherRadarMap);

  const timeEl = $("#wx-radar-time");
  const pillEl = $("#wx-radar-pill");
  const playBtn = $("#wx-radar-play");

  let currentFrameIdx = frames.length - 1;

  const showFrame = (idx) => {
    if (!weatherRadarMap || !frames.length) {
      if (timeEl) timeEl.textContent = "RADAR STANDBY";
      return;
    }
    const frame = frames[idx];
    if (!frame) return;
    const nextLayer = window.L.tileLayer(`/api/radar-tile/${encodeURIComponent(frame.id)}/{z}/{x}/{y}.png`, {
      opacity: 0.78,
      maxNativeZoom: 7,
      maxZoom: 14,
      zIndex: 320,
    });
    nextLayer.addTo(weatherRadarMap);
    const prevLayer = weatherRadarLayer;
    weatherRadarLayer = nextLayer;
    if (prevLayer) {
      setTimeout(() => {
        if (weatherRadarMap && prevLayer !== weatherRadarLayer) {
          weatherRadarMap.removeLayer(prevLayer);
        }
      }, 180);
    }
    const stamp = formatDate(new Date(frame.time * 1000), { hour: "2-digit", minute: "2-digit", hour12: false });
    const isLatest = idx === frames.length - 1;
    if (timeEl) timeEl.textContent = `DOPPLER ${stamp}${isLatest ? " · LATEST" : ""}`;
    if (pillEl) pillEl.textContent = isLatest && !weatherRadarTimer ? "LIVE" : stamp;
  };

  if (frames.length) {
    showFrame(currentFrameIdx);
  } else if (timeEl) {
    timeEl.textContent = "RADAR CLEAR";
  }

  if (playBtn) {
    if (frames.length < 2) {
      playBtn.hidden = true;
    } else {
      playBtn.addEventListener("click", () => {
        if (weatherRadarTimer) {
          stopWeatherRadarLoop();
          currentFrameIdx = frames.length - 1;
          showFrame(currentFrameIdx);
          playBtn.textContent = "▶ LOOP 2H";
          playBtn.classList.remove("is-playing");
          if (pillEl) pillEl.textContent = "LIVE";
        } else {
          playBtn.textContent = "⏹ LIVE";
          playBtn.classList.add("is-playing");
          currentFrameIdx = 0;
          showFrame(currentFrameIdx);
          weatherRadarTimer = setInterval(() => {
            currentFrameIdx = (currentFrameIdx + 1) % frames.length;
            showFrame(currentFrameIdx);
          }, 650);
        }
      });
    }
  }

  setTimeout(() => weatherRadarMap?.invalidateSize(), 70);
}

function fitWeatherGraphToBox(modal, data) {
  const wrap = modal?.querySelector(".wx-chart-wrap");
  if (!wrap) return;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (w >= 260 && h >= 140) {
    const hoursFull = Array.isArray(data.hourlyFull) ? data.hourlyFull : data.hours || [];
    const todayStr = data.today || dateKey(new Date());
    wrap.innerHTML = build24HourSvgGraph(hoursFull, w - 12, h - 6, {
      sunrise: data.sunrise,
      sunset: data.sunset,
      isToday: data.date === todayStr,
    });
  }
}

function wireWeatherDynamicEvents(modal, data) {
  requestAnimationFrame(() => fitWeatherGraphToBox(modal, data));
  modal.querySelector("#wx-reset-today")?.addEventListener("click", () => openWeatherModal(dateKey(new Date()), true));
  modal.querySelectorAll(".wx-day-row").forEach((row) => {
    row.addEventListener("click", () => {
      pulseClass(row, "lcars-btn-ack");
      openWeatherModal(row.dataset.wxDate, true);
    });
  });
}

export async function openWeatherModal(requestedDate = null, inPlace = false) {
  const targetDate = requestedDate || getWeatherDate();
  let data = latestWeather && latestWeather.date === targetDate && Array.isArray(latestWeather.dailyForecast) && Array.isArray(latestWeather.radarFrames)
    ? latestWeather
    : null;

  if (!data) {
    try {
      const res = await fetch(`/api/weather?date=${encodeURIComponent(targetDate)}`);
      const fetched = await res.json();
      if (fetched.configured && fetched.available) {
        data = fetched;
        if (targetDate === getWeatherDate()) latestWeather = fetched;
      }
    } catch {
      return;
    }
  }
  if (!data) return;

  let modal = $("#weather-modal");
  if (modal && inPlace) {
    const leftEl = modal.querySelector("#weather-modal-left");
    const listEl = modal.querySelector("#wx-daily-list");
    const datePill = modal.querySelector("#wx-modal-date-pill");
    const condPill = modal.querySelector("#wx-modal-cond-pill");
    const todayStr = data.today || dateKey(new Date());
    const heroCondition = data.date === todayStr && data.current?.condition ? data.current.condition : data.condition;
    if (leftEl) {
      leftEl.innerHTML = buildWeatherLeftHtml(data);
      pulseClass(leftEl, "lcars-wx-switch");
    }
    if (listEl) listEl.innerHTML = buildWeatherDailyRowsHtml(data);
    if (datePill) datePill.textContent = activeDatePillText(data);
    if (condPill) condPill.textContent = heroCondition.toUpperCase();
    wireWeatherDynamicEvents(modal, data);
    return;
  }

  closeWeatherModal(true);
  if (weatherUnrollTimer) {
    clearTimeout(weatherUnrollTimer);
    weatherUnrollTimer = null;
  }
  document.documentElement.classList.remove("lcars-cards-unroll");
  document.documentElement.classList.add("lcars-cards-rollup");

  weatherOpenTimer = setTimeout(() => {
    weatherOpenTimer = null;
    const wxModal = document.createElement("div");
    wxModal.id = "weather-modal";
    wxModal.className = "shuttle-modal weather-modal lcars-weather-slidein";
    wxModal.setAttribute("role", "dialog");
    wxModal.setAttribute("aria-modal", "true");
    wxModal.setAttribute("aria-label", "Detailed weather forecast");
    wxModal.innerHTML = buildWeatherModalMarkup(data);
    document.body.appendChild(wxModal);

    wxModal.querySelector("#weather-modal-close")?.addEventListener("click", () => closeWeatherModal());
    wireWeatherDynamicEvents(wxModal, data);
    initWeatherRadarMap(data);

    weatherModalKeyHandler = (event) => {
      if (event.key === "Escape") closeWeatherModal();
    };
    document.addEventListener("keydown", weatherModalKeyHandler);
  }, 260);
}

export function initWeatherPanel(dateProvider) {
  if (typeof dateProvider === "function") getWeatherDate = dateProvider;
  const weatherCardEl = $("#weather-card");
  if (weatherCardEl) {
    weatherCardEl.addEventListener("click", () => openWeatherModal());
    weatherCardEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openWeatherModal();
      }
    });
  }
}

