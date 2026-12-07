import { $, escapeHtml, pulseClass } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";

const LIFE_SUPPORT_SCRIPTS = [
  { id: "script.extension_evening", label: "EXTENSION", accent: "var(--lcars-amber)" },
  { id: "script.living_room_calm", label: "LIVING", accent: "var(--lcars-lilac)" },
  { id: "script.cabinets_dim", label: "KITCHEN", accent: "var(--lcars-sky)" },
];

const TEMP_MIN = 12;
const TEMP_MAX = 28;

let lifeOpenTimer = null;
let lifeRefreshTimer = null;
let lifeKeyHandler = null;
let lifeState = null;

function formatGbp(val) {
  return Number.isFinite(val) ? `£${val.toFixed(2)}` : "—";
}

function formatPenceRate(gbpPerKwh) {
  return Number.isFinite(gbpPerKwh) ? `${(gbpPerKwh * 100).toFixed(1)}P` : "—";
}

function tempToPct(temp) {
  if (!Number.isFinite(temp)) return 0;
  return Math.max(0, Math.min(100, ((temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)) * 100));
}

function buildBiobedWaveSvg(heating, idx = 0) {
  const path = "M 0 12 L 18 12 L 23 12 L 27 4 L 31 19 L 35 9 L 39 12 L 58 12 L 63 12 L 67 5 L 71 18 L 75 10 L 79 12 L 96 12";
  const speed = heating ? "1.6s" : "2.8s";
  const delay = `${(idx * 0.28).toFixed(2)}s`;
  return `
    <svg class="ls-bio-wave${heating ? " is-heating" : ""}" style="--bio-speed:${speed};--bio-delay:${delay}" viewBox="0 0 96 22" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="12" x2="96" y2="12" stroke="rgba(76,224,179,0.14)" stroke-width="0.7" />
      <path d="${path}" fill="none" stroke="rgba(76,224,179,0.18)" stroke-width="1.3" stroke-linejoin="round" />
      <path d="${path}" fill="none" class="ls-bio-trace" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

function buildBiobedMeterHtml(roomId, currentTemp, targetTemp, heating) {
  const totalSegs = 14;
  const curPct = tempToPct(currentTemp);
  const tgtPct = tempToPct(targetTemp);
  const litSegs = Number.isFinite(currentTemp) ? Math.max(1, Math.round((curPct / 100) * totalSegs)) : 0;
  const segs = Array.from({ length: totalSegs }, (_, i) => {
    const lit = i < litSegs;
    const zone = heating && i >= litSegs - 3
      ? "z-coral"
      : i >= 10
        ? "z-amber"
        : "z-teal";
    return `<span class="ls-bio-seg${lit ? ` lit ${zone}` : ""}"></span>`;
  }).join("");
  const showSetpoint = Number.isFinite(targetTemp);
  return `
    <div class="ls-bio-meter" aria-hidden="true">
      ${segs}
      ${showSetpoint ? `<span class="ls-bio-setpoint" data-ls-setpoint="${escapeHtml(roomId)}" style="bottom:${tgtPct.toFixed(1)}%"></span>` : ""}
    </div>
  `;
}

function buildZonesHtml(data) {
  const zones = Array.isArray(data?.zones) ? data.zones : [];
  const ambient = Array.isArray(data?.ambient) ? data.ambient : [];

  const zoneCols = zones.map((z, idx) => {
    const curTxt = Number.isFinite(z.currentTemp) ? `${z.currentTemp.toFixed(1)}°` : "—";
    const tgtTxt = Number.isFinite(z.targetTemp) ? `${z.targetTemp.toFixed(1)}°` : "—";
    const humTxt = Number.isFinite(z.humidity) ? `${z.humidity}% RH` : "— RH";
    const shortName = z.label.replace("/Extension", "").replace("Living Room", "LIVING").toUpperCase();
    const icons = [
      z.heating
        ? '<span class="ls-micro-badge hot" title="Heating"><svg viewBox="0 0 12 12"><path d="M6 1c1.8 2.1 3.2 3.8 3.2 5.9a3.2 3.2 0 1 1-6.4 0c0-1.3.7-2.6 1.6-3.7.1.9.6 1.5 1.2 1.7C5.4 3.5 5.6 2.1 6 1z" fill="currentColor"/></svg></span>'
        : "",
      z.windowOpen
        ? '<span class="ls-micro-badge warn" title="Window Open"><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="6" y1="1.5" x2="6" y2="10.5" stroke="currentColor" stroke-width="1.2"/></svg></span>'
        : "",
    ].filter(Boolean).join("");

    return `
      <div class="ls-biobed-col${z.heating ? " is-heating" : ""}${z.windowOpen ? " is-window-open" : ""}" data-ls-zone="${escapeHtml(z.id)}">
        <div class="ls-bio-head">
          <span class="ls-tile-name">${escapeHtml(shortName)}</span>
          <span class="ls-tile-icons">${icons}</span>
        </div>
        ${buildBiobedWaveSvg(z.heating, idx)}
        <div class="ls-bio-body">
          ${buildBiobedMeterHtml(z.id, z.currentTemp, z.targetTemp, z.heating)}
          <div class="ls-bio-readout">
            <strong class="ls-bio-temp${z.heating ? " is-heating" : ""}">${escapeHtml(curTxt)}</strong>
            <span class="ls-bio-hum">${escapeHtml(humTxt)}</span>
          </div>
        </div>
        <div class="ls-zone-stepper" role="group" aria-label="${escapeHtml(z.label)} target temperature">
          <button type="button" class="ls-step-btn" data-ls-step="-0.5" data-ls-room="${escapeHtml(z.id)}" aria-label="Decrease ${escapeHtml(z.label)} temperature">−</button>
          <span class="ls-step-val" data-ls-target="${escapeHtml(z.id)}">${escapeHtml(tgtTxt)}</span>
          <button type="button" class="ls-step-btn" data-ls-step="0.5" data-ls-room="${escapeHtml(z.id)}" aria-label="Increase ${escapeHtml(z.label)} temperature">+</button>
        </div>
      </div>
    `;
  }).join("");

  const ambientHtml = ambient.map((a) => {
    const shortLabel = a.label.replace("Shuttle Bay (Garage)", "GARAGE").toUpperCase();
    return `
      <div class="ls-ambient-pill">
        <span class="ls-ambient-label-wrap">
          <span class="ls-ambient-dot" aria-hidden="true"></span>
          <span class="ls-ambient-name">${escapeHtml(shortLabel)}</span>
        </span>
        <strong class="ls-ambient-val">${Number.isFinite(a.temp) ? `${a.temp.toFixed(1)}°` : "—"}${Number.isFinite(a.humidity) ? ` · ${a.humidity}%` : ""}</strong>
      </div>
    `;
  }).join("");

  return `
    <div class="ls-biobed-grid">${zoneCols}</div>
    <div class="ls-ambient-strip">${ambientHtml}</div>
  `;
}

const LIGHT_ZONE_ACCENTS = {
  "light.living_room": "var(--lcars-amber)",
  "light.kitchen": "var(--lcars-amber)",
  "light.extension": "var(--lcars-amber)",
  "light.bedroom": "var(--lcars-lilac)",
  "light.hall": "var(--lcars-lilac)",
  "light.landing": "var(--lcars-lilac)",
  "light.tonys_office": "var(--lcars-sky)",
  "light.outdoors": "var(--lcars-sky)",
  "light.patio": "var(--lcars-sky)",
};

function buildLightDialSvg(on, brightnessPct, accentColor) {
  const pct = on ? Math.max(1, Math.min(100, brightnessPct || 100)) : 0;
  const r = 17;
  const c = 2 * Math.PI * r;
  const dash = ((pct / 100) * c).toFixed(2);
  const gap = c.toFixed(2);
  const ringColor = on ? accentColor : "rgba(255,255,255,0.12)";
  const coreColor = on ? accentColor : "rgba(255,255,255,0.16)";
  return `
    <svg class="ls-light-dial" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="4.5" />
      ${on ? `<circle cx="24" cy="24" r="${r}" fill="none" stroke="${ringColor}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${dash} ${gap}" transform="rotate(-90 24 24)" />` : ""}
      <circle cx="24" cy="24" r="7.5" fill="${coreColor}" opacity="${on ? "0.92" : "0.35"}" />
      ${on ? `<circle cx="24" cy="24" r="3.5" fill="#fff" opacity="0.85" />` : ""}
    </svg>
  `;
}

function buildLightingHtml(data) {
  const activeScenes = new Set(Array.isArray(data?.activeScenes) ? data.activeScenes : []);
  const lights = Array.isArray(data?.lights) ? data.lights : [];

  const scenesHtml = LIFE_SUPPORT_SCRIPTS.map((s) => {
    const active = activeScenes.has(s.id);
    return `
      <button type="button" class="ls-scene-btn${active ? " is-active" : ""}" style="--scene-accent:${s.accent}" data-ls-script="${escapeHtml(s.id)}" aria-pressed="${active}">
        ${escapeHtml(s.label)}
      </button>
    `;
  }).join("");

  const lightsHtml = lights.map((l) => {
    const bri = l.on ? (l.brightnessPct || 100) : 0;
    const statusTxt = !l.available ? "OFFLINE" : l.on ? `${bri}%` : "OFF";
    const accent = LIGHT_ZONE_ACCENTS[l.id] || "var(--lcars-amber)";
    return `
      <button type="button" class="ls-light-tile${l.on ? " is-on" : ""}${!l.available ? " is-unavailable" : ""}" style="--light-accent:${accent}" data-ls-light="${escapeHtml(l.id)}" aria-pressed="${l.on}" ${!l.available ? "disabled" : ""}>
        <span class="ls-light-dial-wrap">${buildLightDialSvg(l.on, bri, accent)}</span>
        <span class="ls-light-meta">
          <span class="ls-light-name">${escapeHtml(l.label.toUpperCase())}</span>
          <strong class="ls-light-state">${escapeHtml(statusTxt)}</strong>
        </span>
      </button>
    `;
  }).join("");

  return `
    <div class="ls-scenes-row">${scenesHtml}</div>
    <div class="ls-lights-grid">${lightsHtml}</div>
  `;
}

function buildWarpCoreSvg(heating, trvDemand, demandW) {
  const active = Boolean(heating || trvDemand);
  const coreTone = active ? "is-firing" : "is-standby";
  const ringSpeed = active ? "1.1s" : Number.isFinite(demandW) && demandW > 1200 ? "1.8s" : "2.8s";
  const rings = [34, 52, 70, 108, 126, 144]
    .map((y, idx) => `<rect x="26" y="${y}" width="32" height="7" rx="3.5" class="ls-warp-ring" style="animation-delay:${idx * 0.16}s" />`)
    .join("");

  return `
    <svg class="ls-warp-svg ${coreTone}" style="--warp-speed:${ringSpeed}" viewBox="0 0 84 180" aria-hidden="true">
      <defs>
        <linearGradient id="lsCoreBeam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${active ? "#ff7766" : "#66ccff"}" stop-opacity="0.2" />
          <stop offset="50%" stop-color="${active ? "#ffaa44" : "#99ccff"}" stop-opacity="0.95" />
          <stop offset="100%" stop-color="${active ? "#ff7766" : "#66ccff"}" stop-opacity="0.2" />
        </linearGradient>
      </defs>
      <!-- Matter / Antimatter Side Conduits -->
      <rect x="8" y="18" width="8" height="144" rx="4" fill="rgba(255,255,255,0.08)" />
      <rect x="68" y="18" width="8" height="144" rx="4" fill="rgba(255,255,255,0.08)" />
      <rect x="10" y="26" width="4" height="128" rx="2" fill="${active ? "var(--lcars-coral)" : "var(--lcars-sky)"}" opacity="0.55" />
      <rect x="70" y="26" width="4" height="128" rx="2" fill="${active ? "var(--lcars-amber)" : "var(--lcars-lilac)"}" opacity="0.55" />
      <!-- Upper & Lower Magnetic Constrictors -->
      <path d="M18 10 h48 l-6 14 h-36 z" fill="var(--lcars-amber)" opacity="0.88" />
      <path d="M18 170 h48 l-6 -14 h-36 z" fill="var(--lcars-amber)" opacity="0.88" />
      <!-- Central Plasma Chamber -->
      <rect x="24" y="24" width="36" height="132" rx="8" fill="#070c16" stroke="rgba(153,204,255,0.28)" stroke-width="1.5" />
      <rect x="35" y="26" width="14" height="128" rx="7" fill="url(#lsCoreBeam)" />
      ${rings}
      <!-- Dilithium Reaction Chamber -->
      <polygon points="42,76 58,90 42,104 26,90" class="ls-warp-crystal" />
      <circle cx="42" cy="90" r="5" fill="#fff" opacity="0.9" />
    </svg>
  `;
}

function buildSpendChartHtml(spend30d) {
  const daily = Array.isArray(spend30d?.daily) ? spend30d.daily : [];
  if (!daily.length) return "";
  const maxDay = Math.max(1, ...daily.map((d) => (d.elecGbp || 0) + (d.gasGbp || 0)));
  const bars = daily.map((d) => {
    const elec = d.elecGbp || 0;
    const gas = d.gasGbp || 0;
    const total = elec + gas;
    const elecPct = Math.round((elec / maxDay) * 100);
    const gasPct = Math.round((gas / maxDay) * 100);
    return `<div class="ls-spend-col" title="${escapeHtml(d.date)}: £${total.toFixed(2)} (Elec £${elec.toFixed(2)} · Gas £${gas.toFixed(2)})"><span class="ls-spend-seg gas" style="height:${gasPct}%"></span><span class="ls-spend-seg elec" style="height:${elecPct}%"></span></div>`;
  }).join("");
  return `
    <div class="ls-spend-panel">
      <div class="ls-spend-head">
        <span class="ls-power-label">30-DAY ENERGY</span>
        <div class="ls-spend-kpis">
          <span class="ls-spend-kpi"><i class="ls-dot sky"></i>${formatGbp(spend30d.electricityGbp)}</span>
          <span class="ls-spend-kpi"><i class="ls-dot amber"></i>${formatGbp(spend30d.gasGbp)}</span>
          <strong class="ls-spend-total">${formatGbp(spend30d.totalGbp)}</strong>
        </div>
      </div>
      <div class="ls-spend-bars" aria-label="Daily electricity and gas spend over the last 30 days">${bars}</div>
    </div>
  `;
}

function buildReactorHtml(data) {
  const boiler = data?.boiler || {};
  const elec = data?.energy?.electricity || {};
  const gas = data?.energy?.gas || {};
  const spend30d = data?.energy?.spend30d || null;
  const appliances = Array.isArray(data?.appliances) ? data.appliances : [];

  const demandW = Number.isFinite(elec.demandW) ? Math.round(elec.demandW) : null;
  const loadCells = 12;
  const litCells = demandW !== null ? Math.max(1, Math.min(loadCells, Math.ceil((demandW / 4000) * loadCells))) : 0;
  const meterHtml = Array.from({ length: loadCells }, (_, i) => {
    const lit = i < litCells;
    const tone = i >= 9 ? "z-coral" : i >= 5 ? "z-amber" : "z-sky";
    return `<span class="ls-load-cell${lit ? ` lit ${tone}` : ""}"></span>`;
  }).join("");

  const appHtml = appliances.map((a) => `
    <span class="ls-app-pill${a.active ? " is-active" : ""}">
      ${escapeHtml(a.label.toUpperCase())}: <strong>${a.active ? (Number(a.powerW) > 0 ? `${Math.round(a.powerW)}W` : "ON") : "IDLE"}</strong>
    </span>
  `).join("");

  return `
    <div class="ls-warp-layout">
      <div class="ls-warp-graphic-wrap">
        ${buildWarpCoreSvg(boiler.heating, boiler.trvDemand, demandW)}
      </div>
      <div class="ls-warp-stats-col">
        <div class="ls-boiler-strip">
          <div class="ls-stat-chip${boiler.heating ? " is-hot" : ""}">
            <span class="ls-chip-k">CORE</span>
            <strong class="ls-chip-v">${boiler.heating ? "FIRING" : "STANDBY"}</strong>
          </div>
          <div class="ls-stat-chip">
            <span class="ls-chip-k">H₂O</span>
            <strong class="ls-chip-v">${escapeHtml((boiler.waterHeater || "—").toUpperCase())}</strong>
          </div>
          <div class="ls-stat-chip${elec.offPeak ? " is-ok" : ""}">
            <span class="ls-chip-k">TARIFF</span>
            <strong class="ls-chip-v">${elec.offPeak ? "OFF-PEAK" : formatPenceRate(elec.rateGbp)}</strong>
          </div>
          <div class="ls-stat-chip${boiler.trvDemand ? " is-hot" : ""}">
            <span class="ls-chip-k">VALVES</span>
            <strong class="ls-chip-v">${boiler.trvDemand ? "DEMAND" : "IDLE"}</strong>
          </div>
        </div>

        <div class="ls-power-meter">
          <div class="ls-power-head">
            <span class="ls-power-label">GRID LOAD</span>
            <strong class="ls-power-val">${demandW !== null ? `${demandW.toLocaleString("en-GB")} W` : "— W"}</strong>
          </div>
          <div class="ls-load-bar" aria-hidden="true">${meterHtml}</div>
        </div>

        <div class="ls-app-row">
          <span class="ls-app-pill">YEST ⚡ <strong>${formatGbp(elec.yesterdayGbp)}</strong></span>
          <span class="ls-app-pill">YEST 🔥 <strong>${formatGbp(gas.yesterdayGbp)}</strong></span>
          ${appHtml}
        </div>
      </div>
    </div>

    ${buildSpendChartHtml(spend30d)}
  `;
}

function buildBatterySvg(pct, critical) {
  const tone = critical ? "var(--lcars-coral)" : "var(--lcars-amber)";
  const litBars = Number.isFinite(pct) ? Math.max(1, Math.min(5, Math.ceil(pct / 20))) : 1;
  const bars = Array.from({ length: 5 }, (_, i) => {
    const lit = i < litBars;
    const x = 4 + i * 6.4;
    return `<rect x="${x.toFixed(1)}" y="4.5" width="4.8" height="11" rx="1" fill="${lit ? tone : "rgba(255,255,255,0.12)"}" />`;
  }).join("");
  return `
    <svg class="ls-bat-svg" viewBox="0 0 42 20" aria-hidden="true">
      <rect x="1.5" y="2" width="35.5" height="16" rx="2.5" fill="none" stroke="${tone}" stroke-width="1.8" />
      <rect x="38" y="6.5" width="3" height="7" rx="1" fill="${tone}" />
      ${bars}
    </svg>
  `;
}

function buildSecurityHtml(data) {
  const sec = data?.security || {};
  const alarmRaw = String(sec.alarmState || "unknown").toUpperCase().replace(/_/g, " ");
  const isArmed = alarmRaw.includes("ARMED") && !alarmRaw.includes("DISARMED");
  const crew = Array.isArray(sec.crew) ? sec.crew : [];
  const zones = Array.isArray(data?.zones) ? data.zones : [];
  const openWindows = zones.filter((z) => z.windowOpen).map((z) => z.label.toUpperCase());
  const batteries = data?.batteries || { totalMonitored: 0, attention: [] };
  const lowList = Array.isArray(batteries.attention) ? batteries.attention : [];

  const crewHtml = crew.map((c) => `
    <div class="ls-crew-pill${c.home ? " is-home" : ""}">
      <svg class="ls-combadge-svg" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M9 2 L14 15 L9 12 L4 15 Z" fill="currentColor" />
      </svg>
      <span class="ls-crew-name">${escapeHtml(c.label.toUpperCase())}</span>
      <strong class="ls-crew-status">${c.home ? "HOME" : "AWAY"}</strong>
    </div>
  `).join("");

  const totalCells = Math.max(lowList.length, batteries.totalMonitored || 0);

  const batteryHtml = lowList.length
    ? `<div class="ls-battery-grid">${lowList.map((b) => `
        <div class="ls-battery-chip${b.critical ? " is-critical" : " is-warn"}">
          ${buildBatterySvg(b.pct, b.critical)}
          <span class="ls-bat-meta">
            <span class="ls-bat-name">${escapeHtml(b.label.toUpperCase())}</span>
            <span class="ls-bat-sub">${b.critical ? "REPLACE NOW" : "LOW POWER CELL"}</span>
          </span>
          <strong class="ls-bat-pct">${Number.isFinite(b.pct) ? `${b.pct}%` : "LOW"}</strong>
        </div>
      `).join("")}</div>`
    : `<div class="ls-battery-ok">
        <span class="ls-bat-ok-dot" aria-hidden="true"></span>
        <span>ALL ${totalCells} POWER CELLS HEALTHY</span>
      </div>`;

  return `
    <div class="ls-deck-badges">
      ${crewHtml}
      <div class="ls-crew-pill${isArmed ? " is-alert" : ""}">
        <svg class="ls-combadge-svg" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M9 2 L15 4.5 V9.5 C15 13 12.2 15.6 9 16.5 C5.8 15.6 3 13 3 9.5 V4.5 Z" fill="none" stroke="currentColor" stroke-width="1.6" />
        </svg>
        <span class="ls-crew-name">ALARM</span>
        <strong class="ls-crew-status">${escapeHtml(alarmRaw)}</strong>
      </div>
      <div class="ls-crew-pill${openWindows.length ? " is-alert" : " is-ok"}">
        <svg class="ls-combadge-svg" viewBox="0 0 18 18" aria-hidden="true">
          <rect x="3" y="3" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6" />
          <line x1="9" y1="3" x2="9" y2="15" stroke="currentColor" stroke-width="1.4" />
        </svg>
        <span class="ls-crew-name">WINDOWS</span>
        <strong class="ls-crew-status">${openWindows.length ? escapeHtml(openWindows.join(", ")) : "ALL CLOSED"}</strong>
      </div>
    </div>

    <div class="ls-battery-section">
      <div class="ls-battery-head">
        <span class="ls-power-label">LOW POWER CELLS</span>
        <strong class="ls-bat-count${lowList.length ? " is-warn" : ""}">${lowList.length ? `${lowList.length} NEED ATTENTION` : `ALL ${totalCells} OK`}</strong>
      </div>
      ${batteryHtml}
    </div>
  `;
}

function renderLifeSupportContent(modal, data) {
  lifeState = data;
  const zonesEl = modal.querySelector("#ls-zones-body");
  const lightingEl = modal.querySelector("#ls-lighting-body");
  const reactorEl = modal.querySelector("#ls-reactor-body");
  const securityEl = modal.querySelector("#ls-security-body");
  const statusPill = modal.querySelector("#ls-header-status");
  const lightsPill = modal.querySelector("#ls-lights-pill");

  if (zonesEl) zonesEl.innerHTML = buildZonesHtml(data);
  if (lightingEl) lightingEl.innerHTML = buildLightingHtml(data);
  if (reactorEl) reactorEl.innerHTML = buildReactorHtml(data);
  if (securityEl) securityEl.innerHTML = buildSecurityHtml(data);
  if (statusPill) {
    statusPill.textContent = data?.boiler?.heating ? "WARP CORE FIRING" : "NOMINAL";
  }
  if (lightsPill) {
    const lights = Array.isArray(data?.lights) ? data.lights.filter((l) => l.available) : [];
    const onCount = lights.filter((l) => l.on).length;
    lightsPill.textContent = `${onCount} / ${lights.length} ACTIVE`;
  }
  wireLifeSupportInteractions(modal);
}

function wireLifeSupportInteractions(modal) {
  modal.querySelectorAll(".ls-step-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const roomId = btn.dataset.lsRoom;
      const step = Number(btn.dataset.lsStep);
      const zone = lifeState?.zones?.find((z) => z.id === roomId);
      if (!zone || !Number.isFinite(step)) return;
      const currentTarget = Number.isFinite(zone.targetTemp) ? zone.targetTemp : 18;
      const next = Math.max(12, Math.min(28, Math.round((currentTarget + step) * 2) / 2));
      zone.targetTemp = next;
      zone.heating = Number.isFinite(zone.currentTemp) ? next > zone.currentTemp : zone.heating;

      const valEl = modal.querySelector(`[data-ls-target="${roomId}"]`);
      if (valEl) valEl.textContent = `${next.toFixed(1)}°`;
      const spEl = modal.querySelector(`[data-ls-setpoint="${roomId}"]`);
      if (spEl) spEl.style.bottom = `${tempToPct(next).toFixed(1)}%`;
      const tileEl = modal.querySelector(`[data-ls-zone="${roomId}"]`);
      if (tileEl) tileEl.classList.toggle("is-heating", Boolean(zone.heating));
      pulseClass(btn, "lcars-btn-ack");

      try {
        await fetch("/api/home-controls/temperature", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ room: roomId, temperature: next }),
        });
      } catch {
        // Refresh cycle reconciles state
      }
    });
  });

  modal.querySelectorAll(".ls-scene-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const scriptId = btn.dataset.lsScript;
      const activeSet = new Set(lifeState?.activeScenes || []);
      const wasActive = activeSet.has(scriptId);
      const action = wasActive ? "off" : "on";
      if (wasActive) activeSet.delete(scriptId);
      else activeSet.add(scriptId);
      if (lifeState) lifeState.activeScenes = [...activeSet];
      btn.classList.toggle("is-active", !wasActive);
      btn.setAttribute("aria-pressed", String(!wasActive));
      pulseClass(btn, "lcars-btn-ack");

      try {
        await fetch("/api/home-controls/script", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ script: scriptId, action }),
        });
        setTimeout(() => refreshLifeSupportInPlace(), 1800);
      } catch {
        refreshLifeSupportInPlace();
      }
    });
  });

  modal.querySelectorAll(".ls-light-tile").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const entityId = btn.dataset.lsLight;
      const light = lifeState?.lights?.find((l) => l.id === entityId);
      if (!light || !light.available) return;
      const nextOn = !light.on;
      light.on = nextOn;
      const bri = nextOn ? (light.brightnessPct || 100) : 0;
      const accent = LIGHT_ZONE_ACCENTS[entityId] || "var(--lcars-amber)";
      btn.classList.toggle("is-on", nextOn);
      btn.setAttribute("aria-pressed", String(nextOn));
      const dialWrap = btn.querySelector(".ls-light-dial-wrap");
      if (dialWrap) dialWrap.innerHTML = buildLightDialSvg(nextOn, bri, accent);
      const stateEl = btn.querySelector(".ls-light-state");
      if (stateEl) stateEl.textContent = nextOn ? `${bri}%` : "OFF";
      const lightsPill = modal.querySelector("#ls-lights-pill");
      if (lightsPill && Array.isArray(lifeState?.lights)) {
        const avail = lifeState.lights.filter((l) => l.available);
        lightsPill.textContent = `${avail.filter((l) => l.on).length} / ${avail.length} ACTIVE`;
      }
      pulseClass(btn, "lcars-btn-ack");

      try {
        await fetch("/api/life-support/light", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ entityId, on: nextOn }),
        });
        setTimeout(() => refreshLifeSupportInPlace(), 1200);
      } catch {
        refreshLifeSupportInPlace();
      }
    });
  });
}

async function refreshLifeSupportInPlace() {
  const modal = $("#life-support-modal");
  if (!modal || modal.classList.contains("lcars-screen-closing")) return;
  try {
    const res = await fetch("/api/life-support");
    if (!res.ok) return;
    const data = await res.json();
    if (data?.configured) {
      modal.classList.remove("lcars-screen-slidein");
      renderLifeSupportContent(modal, data);
    }
  } catch {
    // Keep existing telemetry
  }
}

export function closeLifeSupportModal(immediate = false) {
  if (lifeOpenTimer) {
    clearTimeout(lifeOpenTimer);
    lifeOpenTimer = null;
  }
  if (lifeRefreshTimer) {
    clearInterval(lifeRefreshTimer);
    lifeRefreshTimer = null;
  }
  if (lifeKeyHandler) {
    document.removeEventListener("keydown", lifeKeyHandler);
    lifeKeyHandler = null;
  }
  const modal = $("#life-support-modal");
  closeScreenWithRollup(modal, {
    immediate: immediate === true,
    onDone: () => {
      if (modal) modal.remove();
    },
  });
}

export function openLifeSupportModal() {
  closeLifeSupportModal(true);
  rollupMainCards();

  const dataPromise = fetch("/api/life-support")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  lifeOpenTimer = setTimeout(async () => {
    lifeOpenTimer = null;
    const modal = document.createElement("div");
    modal.id = "life-support-modal";
    modal.className = "shuttle-modal life-support-modal lcars-screen-slidein";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Engineering & Life Support");
    modal.innerHTML = `
      <div class="shuttle-lcars-frame">
        <div class="lcars-elbow-top" aria-hidden="true">
          <span class="rail-code">DECK-04</span>
        </div>
        <header class="shuttle-lcars-header">
          <div class="route-map-header">
            <h2 class="route-map-title">ENGINEERING</h2>
            <div class="route-map-stats">
              <span class="period-pill seg-coral-text" id="ls-header-status">SYNCING…</span>
              <span class="period-pill seg-sky-text">HOME ASSISTANT</span>
            </div>
            <span class="panel-lozenge right seg-amber" aria-hidden="true"></span>
            <button type="button" class="route-map-close" id="ls-modal-close">CLOSE</button>
          </div>
          <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
            <span class="sub-seg seg-amber" style="flex:0.8"></span>
            <span class="sub-seg seg-peach" style="flex:0.4"></span>
            <span class="sub-seg seg-sky" style="flex:1.3"></span>
            <span class="sub-seg seg-lilac" style="flex:0.5"></span>
          </div>
        </header>

        <aside class="lcars-rail" aria-hidden="true">
          <div class="rail-block shuttle-rail-block seg-coral"><span>LIFE-1</span></div>
          <div class="rail-block shuttle-rail-block seg-amber"><span>TEMP-2</span></div>
          <div class="rail-block shuttle-rail-block seg-sky"><span>CORE-3</span></div>
          <div class="rail-block shuttle-rail-block seg-lilac"><span>CELL-4</span></div>
          <div class="rail-block shuttle-rail-block seg-peach"><span>DECK-5</span></div>
        </aside>

        <main class="shuttle-body ls-body">
          <div class="shuttle-left-col ls-left-col">
            <section class="lcars-bracket bracket-coral ls-climate-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">LIFE SUPPORT</span>
                <span class="lcars-head-pill seg-coral">5 CHANNELS</span>
              </div>
              <div id="ls-zones-body" class="ls-card-body">
                <p class="panel-placeholder">Scanning thermal sensors…</p>
              </div>
            </section>

            <section class="lcars-bracket bracket-amber ls-lighting-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">ILLUMINATION</span>
                <span class="lcars-head-pill seg-amber" id="ls-lights-pill">SCENES &amp; LIGHTS</span>
              </div>
              <div id="ls-lighting-body" class="ls-card-body">
                <p class="panel-placeholder">Querying lighting bus…</p>
              </div>
            </section>
          </div>

          <div class="shuttle-right-col ls-right-col">
            <section class="lcars-bracket bracket-sky ls-reactor-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">WARP CORE</span>
                <span class="lcars-head-pill seg-sky">INTERMIX · ENERGY</span>
              </div>
              <div id="ls-reactor-body" class="ls-card-body">
                <p class="panel-placeholder">Initializing warp core telemetry…</p>
              </div>
            </section>

            <section class="lcars-bracket bracket-lilac ls-crew-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">DECK STATUS &amp; POWER CELLS</span>
                <span class="lcars-head-pill seg-lilac">HOME · SECURITY</span>
              </div>
              <div id="ls-security-body" class="ls-card-body">
                <p class="panel-placeholder">Scanning deck sensors…</p>
              </div>
            </section>
          </div>
        </main>

        <div class="lcars-elbow-bottom" aria-hidden="true">
          <span class="rail-code">ENG-04</span>
        </div>
        <footer class="lcars-footer shuttle-footer" aria-hidden="true">
          <span class="foot-seg seg-blue"></span>
          <span class="foot-seg seg-lilac"></span>
          <span class="foot-label">ENGINEERING TELEMETRY</span>
          <span class="foot-seg seg-amber foot-mid"></span>
          <span class="foot-label foot-status">DECK 04 ACTIVE</span>
          <span class="foot-seg seg-amber foot-grow"></span>
          <span class="foot-cap seg-peach"></span>
        </footer>
      </div>
    `;
    document.body.append(modal);
    modal.querySelector("#ls-modal-close")?.addEventListener("click", () => closeLifeSupportModal());

    lifeKeyHandler = (event) => {
      if (event.key === "Escape") closeLifeSupportModal();
    };
    document.addEventListener("keydown", lifeKeyHandler);

    const data = await dataPromise;
    if (data?.configured && $("#life-support-modal")) {
      renderLifeSupportContent(modal, data);
    }
    lifeRefreshTimer = setInterval(refreshLifeSupportInPlace, 15000);
  }, CARD_ROLLUP_DELAY_MS);
}

registerScreen({
  id: "life-support",
  label: "ENGINEERING",
  order: 20,
  open: () => openLifeSupportModal(),
  close: closeLifeSupportModal,
  isOpen: () => {
    const m = $("#life-support-modal");
    return Boolean(m && !m.classList.contains("lcars-screen-closing"));
  },
});
