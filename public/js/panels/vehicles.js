import { $, buildLcarsHeaderClock, escapeHtml, formatDate, pulseClass, updateClock } from "../core/dom.js";
import { beginScreenSwitch, closeScreenWithRollup, consumeOpenDelayMs, rollupMainCards } from "../core/modal.js";
import { buildLcarsNavRail, closeAllScreens, isAnyRegisteredScreenOpen, registerScreen } from "../core/screens.js";

let latestVehicles = [];
let activeShuttleName = null;

export function getLoadedVehicles() {
  return latestVehicles;
}

export function isShuttleModalOpen() {
  const m = $("#shuttle-modal");
  return Boolean(m && !m.classList.contains("lcars-screen-closing"));
}

export function openShuttleByIndex(index) {
  const ev = latestVehicles[index];
  if (!ev) return false;
  if (isAnyRegisteredScreenOpen()) {
    beginScreenSwitch();
    closeAllScreens(true);
  }
  openShuttleModal(ev);
  return true;
}

export function toggleNextShuttle() {
  if (!latestVehicles.length) return false;
  const curIdx = latestVehicles.findIndex((v) => v.name === activeShuttleName);
  const nextIdx = curIdx >= 0 ? (curIdx + 1) % latestVehicles.length : 0;
  beginScreenSwitch();
  openShuttleModal(latestVehicles[nextIdx]);
  return true;
}

function formatShuttleSync(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).toUpperCase();
}

function buildTngShuttleSvg(ev) {
  const nameUpper = escapeHtml(String(ev.name || "SHUTTLE").toUpperCase());
  const regUpper = escapeHtml(String(ev.registry || "NCC-1701").toUpperCase());
  const livery = {
    top0: "#e6e9ef",
    top1: "#c4cbd6",
    top2: "#9aa3b2",
    belly0: "#7c8798",
    belly1: "#4e5868",
    nac0: "#d6dbe4",
    nac1: "#a6b0c0",
    nac2: "#737d8f",
    dorsal: "#adb6c4",
    pylon: "#7c8798",
    stroke: "#242c3b",
    panel: "rgba(30,38,52,0.42)",
    textMain: "#18202c",
    textReg: "#232c3d",
    stripe1: "#b83b28",
    stripe2: "#ff9933",
  };
  const mode = ev?.details?.climateMode || "off";
  const climateClass = mode === "heat" ? " is-heating-active" : mode === "cool" ? " is-cooling-active" : "";
  const warpGlow = ev.charging ? "#66d9ff" : ev.plugged ? "#99ccff" : "#3b82b8";
  const bussardGlow = ev.charging ? "#ff6b35" : "#d94e28";
  return `
    <svg class="shuttle-svg${ev.charging ? " is-charging" : ""}${climateClass}" viewBox="0 0 820 290" role="img" aria-label="Starfleet Type-6 Shuttlecraft ${nameUpper}">
      <defs>
        <linearGradient id="bayWallGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3a332b" />
          <stop offset="60%" stop-color="#584e42" />
          <stop offset="100%" stop-color="#36302a" />
        </linearGradient>
        <linearGradient id="bayDeckGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#222326" />
          <stop offset="45%" stop-color="#16171a" />
          <stop offset="100%" stop-color="#0b0c0e" />
        </linearGradient>
        <linearGradient id="bayDoorGlow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(102, 217, 255, 0.16)" />
          <stop offset="50%" stop-color="rgba(153, 204, 255, 0.08)" />
          <stop offset="100%" stop-color="rgba(102, 217, 255, 0.22)" />
        </linearGradient>
        <linearGradient id="bayLightCone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(255, 224, 160, 0.14)" />
          <stop offset="100%" stop-color="rgba(255, 224, 160, 0)" />
        </linearGradient>
        <linearGradient id="hullTopGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.top0}" />
          <stop offset="55%" stop-color="${livery.top1}" />
          <stop offset="100%" stop-color="${livery.top2}" />
        </linearGradient>
        <linearGradient id="hullBellyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.belly0}" />
          <stop offset="100%" stop-color="${livery.belly1}" />
        </linearGradient>
        <linearGradient id="nacelleBodyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.nac0}" />
          <stop offset="50%" stop-color="${livery.nac1}" />
          <stop offset="100%" stop-color="${livery.nac2}" />
        </linearGradient>
        <linearGradient id="cockpitGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4b7599" />
          <stop offset="60%" stop-color="#192a3d" />
          <stop offset="100%" stop-color="#0b131e" />
        </linearGradient>
        <linearGradient id="warpGlowGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${warpGlow}" stop-opacity="0.95" />
          <stop offset="100%" stop-color="#1e4e7a" stop-opacity="0.7" />
        </linearGradient>
        <radialGradient id="bussardGrad" cx="35%" cy="45%" r="65%">
          <stop offset="0%" stop-color="#ffb86c" />
          <stop offset="45%" stop-color="${bussardGlow}" />
          <stop offset="100%" stop-color="#7a1c0c" />
        </radialGradient>
      </defs>

      <!-- TNG NCC-1701-D Main Shuttlebay Interior (Warm Tan/Beige Bulkheads & Charcoal Deck) -->
      <rect width="820" height="214" rx="10" fill="url(#bayWallGrad)" />
      <!-- Ribbed Bulkhead Structural Pillars (Charcoal Framing) -->
      <path d="M 0 0 L 820 0 L 820 214 L 0 214 Z" fill="none" stroke="#2c2b2e" stroke-width="2" />
      <path d="M 38 0 L 66 214 M 112 0 L 130 214 M 708 0 L 690 214 M 782 0 L 754 214" stroke="#2c2a29" stroke-width="7" />
      <!-- Aft Shuttlebay Forcefield Door -->
      <path d="M 185 30 L 635 30 L 668 214 L 152 214 Z" fill="#121317" stroke="#2d2d32" stroke-width="3.5" />
      <path d="M 192 36 L 628 36 L 658 214 L 162 214 Z" fill="url(#bayDoorGlow)" />
      <!-- Bay Door Horizontal Forcefield Ribs -->
      <line x1="186" y1="72" x2="634" y2="72" stroke="rgba(153,204,255,0.14)" stroke-width="1.5" />
      <line x1="178" y1="118" x2="642" y2="118" stroke="rgba(153,204,255,0.12)" stroke-width="1.5" />
      <line x1="170" y1="166" x2="650" y2="166" stroke="rgba(153,204,255,0.1)" stroke-width="1.5" />
      <!-- Overhead Bay Ceiling Light Strips & Cones -->
      <polygon points="220,16 320,16 355,214 185,214" fill="url(#bayLightCone)" />
      <polygon points="500,16 600,16 635,214 465,214" fill="url(#bayLightCone)" />
      <rect x="216" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <rect x="496" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <!-- Bay Wall LCARS Status Panels -->
      <rect x="16" y="72" width="14" height="58" rx="4" fill="#e6a832" opacity="0.82" />
      <rect x="16" y="138" width="14" height="28" rx="4" fill="#6b9ac4" opacity="0.78" />
      <rect x="790" y="72" width="14" height="58" rx="4" fill="#c97b63" opacity="0.82" />
      <rect x="790" y="138" width="14" height="28" rx="4" fill="#e6a832" opacity="0.78" />

      <!-- Shuttlebay Deck Floor (Dark Charcoal & Mustard-Yellow Markings) -->
      <rect x="0" y="214" width="820" height="76" rx="6" fill="url(#bayDeckGrad)" />
      <line x1="0" y1="214" x2="820" y2="214" stroke="#4a4640" stroke-width="2" />
      <!-- Deck Perspective Plating & Mustard-Yellow Landing Pad Lines -->
      <line x1="152" y1="214" x2="54" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <line x1="668" y1="214" x2="766" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <path d="M 150 250 L 670 250" stroke="#e6b830" stroke-width="3" stroke-dasharray="28 12" opacity="0.85" />
      <path d="M 110 274 L 710 274" stroke="rgba(230,184,48,0.45)" stroke-width="2" />
      <text x="64" y="268" fill="#e6b830" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="14" font-weight="800" letter-spacing="2" opacity="0.92">BAY 02</text>

      <!-- Shuttle Deck Shadow -->
      <ellipse cx="400" cy="244" rx="225" ry="12" fill="rgba(0,0,0,0.68)" />

      <!-- Landing Skids -->
      <path d="M 225 224 L 245 242 L 320 242 L 330 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />
      <path d="M 480 224 L 492 242 L 568 242 L 580 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />

      <!-- Aft Impulse Vent & Rear Cowling -->
      <path d="M 556 122 L 626 132 L 634 196 L 560 218 Z" fill="${livery.belly0}" stroke="${livery.stroke}" stroke-width="1.8" />
      <rect x="614" y="144" width="14" height="38" rx="3" fill="#ff7b3b" opacity="0.88" />

      <!-- Lower Hull Belly -->
      <path d="M 106 176 L 154 218 L 574 224 L 610 198 L 570 174 Z" fill="url(#hullBellyGrad)" stroke="${livery.stroke}" stroke-width="1.8" />

      <!-- Main Type-6 Fuselage -->
      <path d="M 96 154 L 166 94 L 268 78 L 538 78 L 586 112 L 598 176 L 562 204 L 146 200 L 96 172 Z" fill="url(#hullTopGrad)" stroke="${livery.stroke}" stroke-width="2" stroke-linejoin="round" />

      <!-- Forward Angled Cockpit Viewport -->
      <path d="M 122 146 L 176 102 L 254 92 L 244 146 Z" fill="url(#cockpitGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
      <path d="M 136 140 L 180 107 L 204 103 L 164 140 Z" fill="rgba(153,204,255,0.32)" />
      <line x1="186" y1="99" x2="178" y2="146" stroke="#3c4b62" stroke-width="2" />

      <!-- Dorsal Ridge & Sensor Strip -->
      <path d="M 278 78 L 294 67 L 482 67 L 500 78 Z" fill="${livery.dorsal}" stroke="${livery.stroke}" stroke-width="1.6" />
      <rect x="330" y="69" width="76" height="5" rx="2" fill="#d9623b" opacity="0.9" />

      <!-- Starfleet Hull Pennant Stripe -->
      <path d="M 244 148 L 572 148 L 568 156 L 238 156 Z" fill="${livery.stripe1}" />
      <path d="M 240 158 L 566 158 L 564 162 L 236 162 Z" fill="${livery.stripe2}" />

      <!-- Hull Panel Lines -->
      <line x1="268" y1="78" x2="254" y2="198" stroke="${livery.panel}" stroke-width="1.5" />
      <line x1="484" y1="78" x2="484" y2="202" stroke="${livery.panel}" stroke-width="1.5" />
      <rect x="284" y="166" width="52" height="24" rx="4" fill="rgba(0,0,0,0.22)" stroke="${livery.panel}" stroke-width="1.2" />

      <!-- Shuttle Name & Starfleet Registry on Hull Side -->
      <text x="368" y="101" text-anchor="middle" fill="${livery.textReg}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="11.5" font-weight="700" letter-spacing="2.8">USS ENTERPRISE · ${regUpper}</text>
      <text x="368" y="138" text-anchor="middle" fill="${livery.textMain}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="38" font-weight="800" letter-spacing="6">${nameUpper}</text>

      <!-- Nacelle Support Pylon -->
      <path d="M 468 176 L 520 176 L 548 214 L 492 214 Z" fill="${livery.pylon}" stroke="${livery.stroke}" stroke-width="1.8" />

      <!-- Port Warp Nacelle -->
      <path d="M 322 192 L 664 192 Q 692 192 702 210 Q 692 228 664 228 L 322 228 Z" fill="url(#nacelleBodyGrad)" stroke="${livery.stroke}" stroke-width="2" />
      <!-- Bussard Collector -->
      <g class="shuttle-bussard">
        <path d="M 322 192 Q 290 192 284 210 Q 290 228 322 228 Z" fill="url(#bussardGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
        <ellipse cx="304" cy="206" rx="9" ry="4" fill="rgba(255,230,190,0.45)" />
      </g>
      <!-- Glowing Warp Plasma Grille -->
      <rect x="358" y="201" width="290" height="11" rx="5.5" fill="url(#warpGlowGrad)" stroke="#141c29" stroke-width="1.5" class="shuttle-warp-grille" />
      <line x1="420" y1="201" x2="420" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="485" y1="201" x2="485" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="550" y1="201" x2="550" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
    </svg>
  `;
}


let shuttleScanMap = null;
let shuttleOpenTimer = null;
let shuttlePollTimer = null;

function syncShuttleClimateUi(modal, ev, { pendingText = null } = {}) {
  if (!modal || !ev) return;
  const d = ev.details || {};
  const mode = d.climateMode || "off";
  const valEl = modal.querySelector("#shuttle-climate-val");
  if (valEl) {
    if (pendingText) {
      valEl.textContent = pendingText;
      valEl.className = "shuttle-climate-val is-pending";
    } else if (mode === "heat") {
      valEl.textContent = `HEATING${Number.isFinite(d.setTemp) ? ` · ${d.setTemp}°C` : ""}`;
      valEl.className = "shuttle-climate-val is-heat";
    } else if (mode === "cool") {
      valEl.textContent = `COOLING${Number.isFinite(d.setTemp) ? ` · ${d.setTemp}°C` : ""}`;
      valEl.className = "shuttle-climate-val is-cool";
    } else {
      valEl.textContent = Number.isFinite(d.cabinTemp)
        ? `${d.cabinTemp}°C · STANDBY`
        : `STANDBY${Number.isFinite(d.setTemp) ? ` · SET ${d.setTemp}°C` : ""}`;
      valEl.className = "shuttle-climate-val";
    }
  }
  const svgEl = modal.querySelector(".shuttle-svg");
  if (svgEl) {
    svgEl.classList.toggle("is-heating-active", mode === "heat");
    svgEl.classList.toggle("is-cooling-active", mode === "cool");
  }
  modal.querySelectorAll("[data-shuttle-climate]").forEach((btn) => {
    const act = btn.dataset.shuttleClimate;
    btn.classList.toggle("is-active", act === mode);
  });
}

export function closeShuttleModal(immediate = false) {
  activeShuttleName = null;
  if (shuttleOpenTimer) {
    clearTimeout(shuttleOpenTimer);
    shuttleOpenTimer = null;
  }
  if (shuttlePollTimer) {
    clearTimeout(shuttlePollTimer);
    shuttlePollTimer = null;
  }
  const modal = $("#shuttle-modal");
  closeScreenWithRollup(modal, {
    immediate: immediate === true,
    onDone: () => {
      if (shuttleScanMap) {
        shuttleScanMap.remove();
        shuttleScanMap = null;
      }
      if (modal) modal.remove();
    },
  });
}

export function openShuttleModal(ev, triggerEl = null) {
  if (!ev) return;
  closeShuttleModal(true);
  activeShuttleName = ev.name;
  const d = ev.details || {};
  const pct = Number.isFinite(ev.battery) ? Math.max(0, Math.min(100, ev.battery)) : 0;
  const litCount = Math.round(pct / 5);
  const cellsHtml = Array.from({ length: 20 }, (_, c) => {
    const isLit = c < litCount;
    const zone = c < 4 ? "z-coral" : c < 10 ? "z-amber" : c < 16 ? "z-peach" : "z-sky";
    const tip = ev.charging && c === Math.min(19, Math.max(0, litCount - 1)) ? " is-charging-tip" : "";
    return `<span class="ev-cell${isLit ? ` lit ${zone}` : ""}${tip}" style="--cell-i:${c}"></span>`;
  }).join("");

  const chargeBadge = ev.charging
    ? '<span class="ev-badge charging">CHARGING</span>'
    : '<span class="ev-badge unplugged">STANDBY</span>';
  const plugBadge = ev.plugged
    ? '<span class="ev-badge plugged">PLUGGED IN</span>'
    : '<span class="ev-badge unplugged">UNPLUGGED</span>';
  const lockBadge = ev.locked === false
    ? '<span class="ev-badge unlocked">UNLOCKED</span>'
    : ev.locked === true
      ? '<span class="ev-badge locked">LOCKED</span>'
      : '<span class="ev-badge unplugged">LOCK ?</span>';

  const openingsText = Array.isArray(d.openings) && d.openings.length
    ? d.openings.join(", ").toUpperCase()
    : "ALL SECURE";
  const auxPct = Number.isFinite(d.auxBattery) ? Math.max(0, Math.min(100, d.auxBattery)) : 0;
  const tyreCols = d.tiresPsi
    ? [
        { code: "FL", val: d.tiresPsi.fl },
        { code: "FR", val: d.tiresPsi.fr },
        { code: "RL", val: d.tiresPsi.rl },
        { code: "RR", val: d.tiresPsi.rr },
      ]
    : null;
  const climateStatusText = Number.isFinite(d.cabinTemp)
    ? `${d.cabinTemp}°C · ${d.climateOn || d.defrostOn ? "ACTIVE" : "STANDBY"}`
    : d.climateOn || d.defrostOn
      ? `ACTIVE${Number.isFinite(d.setTemp) ? ` · ${d.setTemp}°C` : ""}`
      : `STANDBY${Number.isFinite(d.setTemp) ? ` · SET ${d.setTemp}°C` : ""}`;

  const tyreGaugeHtml = tyreCols
    ? `<div class="lcars-tyre-gauge" role="group" aria-label="Tyre pressures in PSI">
        <div class="lcars-gauge-ticks" aria-hidden="true">
          <span>40</span><span>35</span><span>30</span><span>25</span>
        </div>
        <div class="lcars-tyre-bars">
          ${tyreCols.map((t) => {
            const psi = Number.isFinite(t.val) ? t.val : 0;
            const barPct = Number.isFinite(t.val) ? Math.max(8, Math.min(100, ((psi - 20) / 25) * 100)) : 0;
            const tone = !Number.isFinite(t.val) ? "muted" : psi < 29 ? "alert" : psi < 31 ? "warn" : "ok";
            return `
              <div class="lcars-tyre-col ${tone}">
                <div class="lcars-tyre-well">
                  <div class="lcars-tyre-fill" style="height:${barPct}%"></div>
                </div>
                <span class="lcars-tyre-psi">${Number.isFinite(t.val) ? psi : "—"}</span>
                <span class="lcars-tyre-pos">${t.code}</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>`
    : `<div class="lcars-tyre-nominal">
        <div class="lcars-tyre-nominal-bars" aria-hidden="true">
          <span class="seg-sky"></span><span class="seg-sky"></span><span class="seg-sky"></span><span class="seg-sky"></span>
        </div>
        <span class="lcars-tyre-status ${d.tireWarning ? "is-alert" : ""}">${d.tireWarning ? "LOW PRESSURE ALERT" : "ALL 4 TYRES NOMINAL"}</span>
      </div>`;

  rollupMainCards();
  shuttleOpenTimer = setTimeout(() => {
  shuttleOpenTimer = null;
  const modal = document.createElement("div");
  modal.id = "shuttle-modal";
  modal.className = "shuttle-modal lcars-screen-slidein";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", `${ev.name} Shuttlecraft Telemetry`);
  modal.innerHTML = `
    <div class="shuttle-lcars-frame">
      <div class="lcars-elbow-top shuttle-elbow-top" aria-hidden="true">
        <span class="rail-code">BAY-06</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">LCARS SHUTTLE BAY · ${escapeHtml(ev.name.toUpperCase())}</h2>
          <div class="route-map-stats">
            <span class="period-pill seg-sky-text">${escapeHtml(ev.registry || "NCC-1701")}</span>
            <span class="period-pill seg-peach-text">${escapeHtml((ev.model || "IONIQ 5").toUpperCase())}</span>
          </div>
          <span class="panel-lozenge right seg-amber" aria-hidden="true"></span>
          ${buildLcarsHeaderClock()}
          <button type="button" class="route-map-close" id="shuttle-modal-close">CLOSE</button>
        </div>
        <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
          <span class="sub-seg seg-amber" style="flex:0.8"></span>
          <span class="sub-seg seg-peach" style="flex:0.35"></span>
          <span class="sub-seg seg-blue" style="flex:1.4"></span>
          <span class="sub-seg seg-lilac" style="flex:0.45"></span>
        </div>
      </header>

      ${buildLcarsNavRail("shuttles")}

      <div class="shuttle-body">
        <div class="shuttle-left-col">
          <section class="lcars-bracket bracket-sky shuttle-hero-panel">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">TYPE-6 SHUTTLECRAFT SCHEMATIC</span>
              <span class="lcars-head-pill seg-sky">${escapeHtml(ev.registry || "NCC-1701")}</span>
            </div>
            <div class="shuttle-hero">
              ${buildTngShuttleSvg(ev)}
              <div class="shuttle-hero-status">
                ${chargeBadge}${plugBadge}${lockBadge}
              </div>
              <div class="shuttle-climate-dock">
                <div class="shuttle-climate-readout">
                  <span class="shuttle-climate-label">CABIN CLIMATE</span>
                  <strong class="shuttle-climate-val" id="shuttle-climate-val">${escapeHtml(climateStatusText)}</strong>
                </div>
                <div class="shuttle-climate-actions" role="group" aria-label="Cabin climate controls">
                  <button type="button" class="shuttle-clim-btn is-heat" data-shuttle-climate="heat">HEAT 22°</button>
                  <button type="button" class="shuttle-clim-btn is-cool" data-shuttle-climate="cool">COOL 16°</button>
                  <button type="button" class="shuttle-clim-btn is-off" data-shuttle-climate="off">STOP</button>
                </div>
              </div>
            </div>
          </section>

          <section class="lcars-bracket bracket-amber shuttle-propulsion-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">PROPULSION &amp; BATTERY POWER</span>
              <span class="lcars-head-pill seg-amber">${ev.charging ? "CHARGING" : "NOMINAL"}</span>
            </div>
            <div class="shuttle-propulsion-layout">
              <div class="lcars-twin-gauge" aria-label="Main ${pct}% and 12V Aux ${auxPct}%">
                <div class="lcars-twin-col">
                  <div class="lcars-twin-well">
                    <div class="lcars-twin-fill seg-sky" style="height:${pct}%"></div>
                  </div>
                  <span class="lcars-twin-lbl">MAIN</span>
                </div>
                <div class="lcars-twin-col">
                  <div class="lcars-twin-well">
                    <div class="lcars-twin-fill seg-lilac" style="height:${auxPct}%"></div>
                  </div>
                  <span class="lcars-twin-lbl">12V</span>
                </div>
              </div>
              <div class="shuttle-propulsion-data">
                <div class="shuttle-power-head">
                  <span class="shuttle-big-pct">${Number.isFinite(ev.battery) ? `${pct}%` : "—"}</span>
                  <span class="shuttle-big-range">${Number.isFinite(ev.range) ? `${ev.range} MI` : "— MI"}</span>
                </div>
                <div class="ev-cells shuttle-cells">${cellsHtml}</div>
                <div class="shuttle-power-metrics">
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-sky">CHARGE RATE</span><strong class="lcars-block-v">${Number.isFinite(d.chargingPower) ? `${d.chargingPower} KW` : "0.0 KW"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-amber">AC EST.</span><strong class="lcars-block-v">${Number.isFinite(d.estChargeMin) ? `${d.estChargeMin} MIN` : "—"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-peach">FAST EST.</span><strong class="lcars-block-v">${Number.isFinite(d.estFastChargeMin) ? `${d.estFastChargeMin} MIN` : "—"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-lilac">12V AUX</span><strong class="lcars-block-v">${Number.isFinite(d.auxBattery) ? `${d.auxBattery}%` : "—"}</strong></div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div class="shuttle-right-col">
          <section class="lcars-bracket bracket-blue shuttle-scan-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">LONG RANGE SCAN</span>
              <span class="lcars-head-pill seg-blue">${escapeHtml(ev.location?.zone || "SECTOR")}</span>
            </div>
            <div class="shuttle-scan-wrap">
              ${ev.location
                ? `<div id="shuttle-scan-map" class="shuttle-scan-map"></div>
                   <div class="shuttle-scan-coords">${ev.location.lat.toFixed(4)}° N · ${Math.abs(ev.location.lon).toFixed(4)}° ${ev.location.lon < 0 ? "W" : "E"}</div>`
                : `<div class="shuttle-scan-empty">SUBSPACE TELEMETRY UNAVAILABLE</div>`}
            </div>
          </section>

          <section class="lcars-bracket bracket-peach shuttle-mission-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">MISSION &amp; EFFICIENCY LOG</span>
              <span class="lcars-head-pill seg-peach">ACTIVE</span>
            </div>
            <div class="shuttle-lcars-rows">
              <div class="lcars-row-pair"><span class="lcars-row-key seg-amber">ODOMETER</span><strong class="lcars-row-val">${Number.isFinite(d.odometerMiles) ? `${d.odometerMiles.toLocaleString("en-GB")} MI` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-sky">EFFICIENCY</span><strong class="lcars-row-val">${Number.isFinite(d.avgEfficiency) ? `${d.avgEfficiency} MI/KWH` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-peach">TOTAL REGEN</span><strong class="lcars-row-val">${Number.isFinite(d.regenKwh) ? `${d.regenKwh} KWH` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-lilac">LAST SYNC</span><strong class="lcars-row-val">${escapeHtml(formatShuttleSync(d.lastUpdated))}</strong></div>
            </div>
          </section>

          <section class="lcars-bracket bracket-lilac shuttle-hull-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">HULL INTEGRITY &amp; TYRE PRESSURES</span>
              <span class="lcars-head-pill ${openingsText === "ALL SECURE" ? "seg-lilac" : "seg-coral"}">${openingsText === "ALL SECURE" ? "SECURE" : "ALERT"}</span>
            </div>
            <div class="shuttle-lcars-rows">
              <div class="lcars-row-pair"><span class="lcars-row-key seg-lilac">HATCHES</span><strong class="lcars-row-val${openingsText !== "ALL SECURE" ? " is-alert" : ""}">${escapeHtml(openingsText)}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-blue">CHARGE PORT</span><strong class="lcars-row-val">${d.chargePortOpen === true ? "OPEN" : d.chargePortOpen === false ? "CLOSED" : "—"}</strong></div>
            </div>
            <div class="lcars-tyre-section">
              <div class="lcars-tyre-title">TYRE PRESSURES (PSI)</div>
              ${tyreGaugeHtml}
            </div>
          </section>
        </div>
      </div>

      <div class="lcars-elbow-bottom shuttle-elbow-bottom" aria-hidden="true">
        <span class="rail-code">NCC-1701</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg seg-lilac"></span>
        <span class="foot-label">LCARS SHUTTLE TELEMETRY</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">${escapeHtml(ev.name.toUpperCase())} · ${escapeHtml(ev.registry || "")}</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
  document.body.appendChild(modal);
  updateClock();

  if (ev.location && window.L) {
    const mapEl = $("#shuttle-scan-map");
    if (mapEl) {
      shuttleScanMap = window.L.map(mapEl, {
        zoomControl: false,
        attributionControl: false,
      }).setView([ev.location.lat, ev.location.lon], 15);
      window.L.tileLayer("/api/map-tile/{z}/{x}/{y}.png", {
        maxZoom: 19,
      }).addTo(shuttleScanMap);
      const beaconIcon = window.L.divIcon({
        className: "shuttle-beacon-wrap",
        html: `<span class="shuttle-beacon-ring"></span><span class="shuttle-beacon-dot"></span><span class="shuttle-beacon-tag">${escapeHtml(ev.name.toUpperCase())}</span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      window.L.marker([ev.location.lat, ev.location.lon], { icon: beaconIcon }).addTo(shuttleScanMap);
      setTimeout(() => shuttleScanMap?.invalidateSize(), 60);
    }
  }

  syncShuttleClimateUi(modal, ev);

  modal.querySelectorAll("[data-shuttle-climate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.shuttleClimate;
      if (!action) return;
      if (shuttlePollTimer) {
        clearTimeout(shuttlePollTimer);
        shuttlePollTimer = null;
      }
      pulseClass(btn, "lcars-btn-ack");
      const pendingText = action === "heat" ? "STARTING HEAT…" : action === "cool" ? "STARTING COOL…" : "STOPPING…";
      syncShuttleClimateUi(modal, ev, { pendingText });

      try {
        await fetch("/api/vehicles/climate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ vehicle: ev.name, action }),
        });
      } catch {
        // Poll will reconcile state
      }

      let attempts = 0;
      const pollConfirmation = async () => {
        if (!$("#shuttle-modal") || $("#shuttle-modal").classList.contains("lcars-screen-closing")) return;
        attempts += 1;
        try {
          const res = await fetch("/api/vehicles?refresh=1");
          if (res.ok) {
            const payload = await res.json();
            const updated = (payload.evs || []).find((item) => item.name === ev.name);
            if (updated) {
              const confirmedMode = updated.details?.climateMode || "off";
              if (confirmedMode === action || attempts >= 12) {
                syncShuttleClimateUi(modal, updated);
                loadVehicles();
                return;
              }
            }
          }
        } catch {
          // Retry until limit
        }
        if (attempts < 12) {
          shuttlePollTimer = setTimeout(pollConfirmation, 5000);
        }
      };
      shuttlePollTimer = setTimeout(pollConfirmation, 5000);
    });
  });

  $("#shuttle-modal-close")?.addEventListener("click", () => closeShuttleModal());
  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      closeShuttleModal();
      document.removeEventListener("keydown", onKeyDown);
    }
  };
  document.addEventListener("keydown", onKeyDown);
  }, consumeOpenDelayMs());
}

export async function loadVehicles() {
  const container = $("#ev-body");
  if (!container) return;
  try {
    const response = await fetch("/api/vehicles");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const evs = Array.isArray(data.evs) ? data.evs : [];
    latestVehicles = evs;
    if (!evs.length) {
      container.innerHTML = `<div class="ev-empty">${escapeHtml(data.error || "Vehicle telemetry unavailable.")}</div>`;
      return;
    }
    const cardsHtml = evs.map((ev, evIdx) => {
      const pct = Number.isFinite(ev.battery) ? Math.max(0, Math.min(100, ev.battery)) : 0;
      const litCount = Math.round(pct / 5);
      const stubColor = "var(--lcars-blue)";
      const plugBadge = ev.plugged
        ? '<span class="ev-badge plugged">PLUGGED IN</span>'
        : '<span class="ev-badge unplugged">UNPLUGGED</span>';
      const lockBadge = ev.locked === false
        ? '<span class="ev-badge unlocked">UNLOCKED</span>'
        : ev.locked === true
          ? '<span class="ev-badge locked">LOCKED</span>'
          : '<span class="ev-badge unplugged">LOCK ?</span>';
      const chargeBadge = ev.charging ? '<span class="ev-badge charging">CHARGING</span>' : "";
      const cMode = ev.details?.climateMode;
      const cTemp = Number.isFinite(ev.details?.setTemp) ? ` ${ev.details.setTemp}°` : "";
      const climateBadge = cMode === "heat"
        ? `<span class="ev-badge climate-heat">HEATING${cTemp}</span>`
        : cMode === "cool"
          ? `<span class="ev-badge climate-cool">COOLING${cTemp}</span>`
          : "";
      const rangeText = Number.isFinite(ev.range) ? `${ev.range} MI` : "— MI";
      const cellsHtml = Array.from({ length: 20 }, (_, c) => {
        const isLit = c < litCount;
        const zone = c < 4 ? "z-coral" : c < 10 ? "z-amber" : c < 16 ? "z-peach" : "z-sky";
        const tip = ev.charging && c === Math.min(19, Math.max(0, litCount - 1)) ? " is-charging-tip" : "";
        return `<span class="ev-cell${isLit ? ` lit ${zone}` : ""}${tip}" style="--cell-i:${c}"></span>`;
      }).join("");
      return `
        <div class="ev-card" style="--ev-accent:${stubColor};--ev-i:${evIdx}">
          <span class="ev-stub" aria-hidden="true"></span>
          <div class="ev-main">
            <div class="ev-top">
              <button type="button" class="ev-name ev-name-btn" data-ev-index="${evIdx}" aria-label="Open ${escapeHtml(ev.name)} shuttle details">${escapeHtml(ev.name)}</button>
              <div class="ev-nums">
                <span class="ev-range">${escapeHtml(rangeText)}</span>
                <span class="ev-pct">${Number.isFinite(ev.battery) ? `${pct}%` : "—"}</span>
              </div>
            </div>
            <div class="ev-cells" aria-label="${escapeHtml(ev.name)} battery ${pct}%">${cellsHtml}</div>
            <div class="ev-badges">${chargeBadge}${climateBadge}${plugBadge}${lockBadge}</div>
          </div>
        </div>
      `;
    }).join("");
    container.innerHTML = `<div class="ev-stack">${cardsHtml}</div>`;
    container.querySelectorAll(".ev-name-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.evIndex);
        if (Number.isInteger(idx) && latestVehicles[idx]) {
          openShuttleModal(latestVehicles[idx], btn.closest(".ev-card") || btn);
        }
      });
    });
    pulseClass($("#ev-source-pill"), "lcars-ack");
    pulseClass($("#ev-bar"), "lcars-sweep");
    pulseClass($("#rail-ops"), "lcars-pulse");
    pulseClass(container, "lcars-enter");
  } catch {
    container.innerHTML = '<div class="ev-empty">Vehicle telemetry temporarily unavailable.</div>';
  }
}

registerScreen({
  id: "shuttles",
  label: "SHUTTLES",
  order: 30,
  close: closeShuttleModal,
  isOpen: () => {
    const m = $("#shuttle-modal");
    return Boolean(m && !m.classList.contains("lcars-screen-closing"));
  },
  getDemoSteps: () =>
    latestVehicles.map((ev) => ({
      key: `shuttle:${ev.name}`,
      label: ev.name,
      open: () => openShuttleModal(ev),
    })),
});
