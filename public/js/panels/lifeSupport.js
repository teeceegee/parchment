import { $, escapeHtml, pulseClass } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";

const LIFE_SUPPORT_SCRIPTS = [
  { id: "script.extension_evening", label: "EXTENSION EVENING", accent: "var(--lcars-amber)" },
  { id: "script.living_room_calm", label: "LIVING ROOM CALM", accent: "var(--lcars-lilac)" },
  { id: "script.cabinets_dim", label: "KITCHEN CABINETS", accent: "var(--lcars-sky)" },
];

let lifeOpenTimer = null;
let lifeRefreshTimer = null;
let lifeKeyHandler = null;
let lifeState = null;

function formatGbp(val) {
  return Number.isFinite(val) ? `£${val.toFixed(2)}` : "—";
}

function formatPenceRate(gbpPerKwh) {
  return Number.isFinite(gbpPerKwh) ? `${(gbpPerKwh * 100).toFixed(1)}P/KWH` : "—";
}

function buildZonesHtml(data) {
  const zones = Array.isArray(data?.zones) ? data.zones : [];
  const ambient = Array.isArray(data?.ambient) ? data.ambient : [];

  const zoneRows = zones.map((z) => {
    const curTxt = Number.isFinite(z.currentTemp) ? `${z.currentTemp.toFixed(1)}°` : "—";
    const tgtTxt = Number.isFinite(z.targetTemp) ? `${z.targetTemp.toFixed(1)}°` : "—";
    const humTxt = Number.isFinite(z.humidity) ? `${z.humidity}% RH` : "";
    const batLow = Number.isFinite(z.minBattery) && z.minBattery < 25;
    const batTxt = Number.isFinite(z.minBattery) ? `BAT ${z.minBattery}%` : "";
    return `
      <div class="ls-zone-row${z.heating ? " is-heating" : ""}${z.windowOpen ? " is-window-open" : ""}" data-ls-zone="${escapeHtml(z.id)}">
        <div class="ls-zone-info">
          <div class="ls-zone-title-row">
            <span class="ls-zone-name">${escapeHtml(z.label.toUpperCase())}</span>
            ${z.heating ? '<span class="ls-badge heating">HEATING</span>' : ""}
            ${z.windowOpen ? '<span class="ls-badge alert">WINDOW OPEN</span>' : ""}
          </div>
          <div class="ls-zone-meta">
            <span>NOW <strong>${escapeHtml(curTxt)}</strong></span>
            ${humTxt ? `<span>${escapeHtml(humTxt)}</span>` : ""}
            ${batTxt ? `<span class="${batLow ? "ls-meta-alert" : "ls-meta-dim"}">${escapeHtml(batTxt)}</span>` : ""}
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

  const ambientHtml = ambient.map((a) => `
    <div class="ls-ambient-pill">
      <span class="ls-ambient-name">${escapeHtml(a.label.toUpperCase())}</span>
      <strong class="ls-ambient-val">${Number.isFinite(a.temp) ? `${a.temp.toFixed(1)}°` : "—"}${Number.isFinite(a.humidity) ? ` · ${a.humidity}%` : ""}</strong>
    </div>
  `).join("");

  return `
    <div class="ls-zone-list">${zoneRows}</div>
    <div class="ls-ambient-strip">${ambientHtml}</div>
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
    const statusTxt = !l.available ? "OFFLINE" : l.on ? `${l.brightnessPct}%` : "OFF";
    return `
      <button type="button" class="ls-light-tile${l.on ? " is-on" : ""}${!l.available ? " is-unavailable" : ""}" data-ls-light="${escapeHtml(l.id)}" aria-pressed="${l.on}" ${!l.available ? "disabled" : ""}>
        <span class="ls-light-dot" aria-hidden="true"></span>
        <span class="ls-light-name">${escapeHtml(l.label.toUpperCase())}</span>
        <span class="ls-light-state">${escapeHtml(statusTxt)}</span>
      </button>
    `;
  }).join("");

  return `
    <div class="ls-scenes-row">${scenesHtml}</div>
    <div class="ls-lights-grid">${lightsHtml}</div>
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
        <span class="ls-power-label">30-DAY SPEND · COMBINED</span>
        <strong class="ls-spend-total">${formatGbp(spend30d.totalGbp)}</strong>
      </div>
      <div class="ls-spend-kpis">
        <span class="ls-spend-kpi"><i class="ls-dot sky"></i>ELEC <strong>${formatGbp(spend30d.electricityGbp)}</strong></span>
        <span class="ls-spend-kpi"><i class="ls-dot amber"></i>GAS <strong>${formatGbp(spend30d.gasGbp)}</strong> (${Math.round(spend30d.gasKwh || 0).toLocaleString("en-GB")} KWH)</span>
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
      ${escapeHtml(a.label.toUpperCase())}: <strong>${a.active ? `${Math.round(a.powerW || 0)}W` : "IDLE"}</strong>
    </span>
  `).join("");

  return `
    <div class="ls-boiler-strip">
      <div class="ls-stat-chip${boiler.heating ? " is-hot" : ""}">
        <span class="ls-chip-k">BOILER</span>
        <strong class="ls-chip-v">${boiler.heating ? "FIRING" : "STANDBY"}</strong>
      </div>
      <div class="ls-stat-chip${boiler.trvDemand ? " is-hot" : ""}">
        <span class="ls-chip-k">TRV DEMAND</span>
        <strong class="ls-chip-v">${boiler.trvDemand ? "CALLING" : "IDLE"}</strong>
      </div>
      <div class="ls-stat-chip">
        <span class="ls-chip-k">HOT WATER</span>
        <strong class="ls-chip-v">${escapeHtml((boiler.waterHeater || "—").toUpperCase())}</strong>
      </div>
      <div class="ls-stat-chip${elec.offPeak ? " is-ok" : ""}">
        <span class="ls-chip-k">TARIFF</span>
        <strong class="ls-chip-v">${elec.offPeak ? "OFF-PEAK" : formatPenceRate(elec.rateGbp)}</strong>
      </div>
    </div>

    <div class="ls-power-meter">
      <div class="ls-power-head">
        <span class="ls-power-label">GRID LOAD · LIVE DEMAND</span>
        <strong class="ls-power-val">${demandW !== null ? `${demandW.toLocaleString("en-GB")} W` : "— W"}</strong>
      </div>
      <div class="ls-load-bar" aria-hidden="true">${meterHtml}</div>
    </div>

    ${buildSpendChartHtml(spend30d)}

    <div class="ls-energy-totals">
      <div class="ls-energy-box">
        <span class="ls-energy-k seg-sky">ELEC YESTERDAY</span>
        <strong class="ls-energy-v">${Number.isFinite(elec.yesterdayKwh) ? `${elec.yesterdayKwh.toFixed(1)} KWH` : "—"} · ${formatGbp(elec.yesterdayGbp)}</strong>
      </div>
      <div class="ls-energy-box">
        <span class="ls-energy-k seg-amber">GAS YESTERDAY</span>
        <strong class="ls-energy-v">${Number.isFinite(gas.yesterdayKwh) ? `${gas.yesterdayKwh.toFixed(1)} KWH` : "—"} · ${formatGbp(gas.yesterdayGbp)}</strong>
      </div>
    </div>

    <div class="ls-app-row">${appHtml}</div>
  `;
}

function buildSecurityHtml(data) {
  const sec = data?.security || {};
  const alarm = String(sec.alarmState || "unknown").toUpperCase().replace(/_/g, " ");
  const crew = Array.isArray(sec.crew) ? sec.crew : [];
  const zones = Array.isArray(data?.zones) ? data.zones : [];
  const openWindows = zones.filter((z) => z.windowOpen).map((z) => z.label.toUpperCase());

  const crewHtml = crew.map((c) => `
    <div class="ls-crew-pill${c.home ? " is-home" : ""}">
      <span class="ls-crew-dot" aria-hidden="true"></span>
      <span class="ls-crew-name">${escapeHtml(c.label.toUpperCase())}</span>
      <strong class="ls-crew-status">${c.home ? "ON DECK" : "AWAY"}</strong>
    </div>
  `).join("");

  return `
    <div class="ls-crew-grid">${crewHtml}</div>
    <div class="shuttle-lcars-rows">
      <div class="lcars-row-pair">
        <span class="lcars-row-key seg-lilac">PERIMETER ALARM</span>
        <strong class="lcars-row-val">${escapeHtml(alarm)}</strong>
      </div>
      <div class="lcars-row-pair">
        <span class="lcars-row-key seg-coral">HULL VENTS</span>
        <strong class="lcars-row-val${openWindows.length ? " is-alert" : ""}">${openWindows.length ? escapeHtml(openWindows.join(", ")) : "ALL SEALED"}</strong>
      </div>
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

  if (zonesEl) zonesEl.innerHTML = buildZonesHtml(data);
  if (lightingEl) lightingEl.innerHTML = buildLightingHtml(data);
  if (reactorEl) reactorEl.innerHTML = buildReactorHtml(data);
  if (securityEl) securityEl.innerHTML = buildSecurityHtml(data);
  if (statusPill) {
    statusPill.textContent = data?.boiler?.heating ? "BOILER FIRING" : "NOMINAL";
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
      const rowEl = modal.querySelector(`[data-ls-zone="${roomId}"]`);
      if (rowEl) rowEl.classList.toggle("is-heating", Boolean(zone.heating));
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
      btn.classList.toggle("is-on", nextOn);
      btn.setAttribute("aria-pressed", String(nextOn));
      const stateEl = btn.querySelector(".ls-light-state");
      if (stateEl) stateEl.textContent = nextOn ? `${light.brightnessPct || 100}%` : "OFF";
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
    modal.setAttribute("aria-label", "Life Support & Environmental Systems");
    modal.innerHTML = `
      <div class="shuttle-lcars-frame">
        <div class="lcars-elbow-top" aria-hidden="true">
          <span class="rail-code">DECK-04</span>
        </div>
        <header class="shuttle-lcars-header">
          <div class="route-map-header">
            <h2 class="route-map-title">LIFE SUPPORT · ENVIRONMENTAL DECK</h2>
            <div class="route-map-stats">
              <span class="period-pill seg-coral-text" id="ls-header-status">SYNCING…</span>
              <span class="period-pill seg-sky-text">HOME ASSISTANT</span>
            </div>
            <span class="panel-lozenge right seg-coral" aria-hidden="true"></span>
            <button type="button" class="route-map-close" id="ls-modal-close">CLOSE</button>
          </div>
          <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
            <span class="sub-seg seg-coral" style="flex:0.8"></span>
            <span class="sub-seg seg-amber" style="flex:0.45"></span>
            <span class="sub-seg seg-sky" style="flex:1.3"></span>
            <span class="sub-seg seg-lilac" style="flex:0.45"></span>
          </div>
        </header>

        <aside class="lcars-rail" aria-hidden="true">
          <div class="rail-block shuttle-rail-block seg-coral"><span>LIFE-1</span></div>
          <div class="rail-block shuttle-rail-block seg-amber"><span>TEMP-2</span></div>
          <div class="rail-block shuttle-rail-block seg-sky"><span>PWR-03</span></div>
          <div class="rail-block shuttle-rail-block seg-lilac"><span>SEC-04</span></div>
          <div class="rail-block shuttle-rail-block seg-peach"><span>DECK-5</span></div>
        </aside>

        <main class="shuttle-body ls-body">
          <div class="shuttle-left-col ls-left-col">
            <section class="lcars-bracket bracket-coral ls-climate-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">THERMAL ZONES &amp; ATMOSPHERE</span>
                <span class="lcars-head-pill seg-coral">5 ZONES</span>
              </div>
              <div id="ls-zones-body" class="ls-card-body">
                <p class="panel-placeholder">Scanning thermal sensors…</p>
              </div>
            </section>

            <section class="lcars-bracket bracket-amber ls-lighting-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">ILLUMINATION DECK</span>
                <span class="lcars-head-pill seg-amber">SCENES &amp; LIGHTS</span>
              </div>
              <div id="ls-lighting-body" class="ls-card-body">
                <p class="panel-placeholder">Querying lighting bus…</p>
              </div>
            </section>
          </div>

          <div class="shuttle-right-col ls-right-col">
            <section class="lcars-bracket bracket-sky ls-reactor-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">POWER CORE &amp; BOILER</span>
                <span class="lcars-head-pill seg-sky">ENERGY</span>
              </div>
              <div id="ls-reactor-body" class="ls-card-body">
                <p class="panel-placeholder">Reading smart meters…</p>
              </div>
            </section>

            <section class="lcars-bracket bracket-lilac ls-crew-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">CREW MANIFEST &amp; HULL SECURITY</span>
                <span class="lcars-head-pill seg-lilac">DECK STATUS</span>
              </div>
              <div id="ls-security-body" class="ls-card-body">
                <p class="panel-placeholder">Scanning deck sensors…</p>
              </div>
            </section>
          </div>
        </main>

        <div class="lcars-elbow-bottom" aria-hidden="true">
          <span class="rail-code">ENV-04</span>
        </div>
        <footer class="lcars-footer shuttle-footer" aria-hidden="true">
          <span class="foot-seg seg-coral"></span>
          <span class="foot-seg seg-amber"></span>
          <span class="foot-label">LIFE SUPPORT TELEMETRY</span>
          <span class="foot-seg seg-sky foot-mid"></span>
          <span class="foot-label foot-status">DECK 04 ACTIVE</span>
          <span class="foot-seg seg-lilac foot-grow"></span>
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
