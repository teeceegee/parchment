import { buildTngShuttleSvg } from "../charts/shuttleSvg.js";
import { $, escapeHtml, formatDate, pulseClass, updateClock } from "../core/dom.js";
import { addLcarsBeacon, createLcarsNightMap } from "../core/map.js";
import { buildLcarsModalFrame, closeScreenWithRollup, consumeOpenDelayMs, rollupMainCards } from "../core/modal.js";
import { registerScreen, switchWithRollup } from "../core/screens.js";

let latestVehicles = [];
let activeShuttleName = null;
let shuttleKeyHandler = null;

export function isShuttleModalOpen() {
  const m = $("#shuttle-modal");
  return Boolean(m && !m.classList.contains("lcars-screen-closing"));
}

export function toggleNextShuttle() {
  if (!latestVehicles.length) return false;
  const curIdx = latestVehicles.findIndex((v) => v.name === activeShuttleName);
  const nextIdx = curIdx >= 0 ? (curIdx + 1) % latestVehicles.length : 0;
  return switchWithRollup(() => openShuttleModal(latestVehicles[nextIdx]));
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
  if (shuttleKeyHandler) {
    document.removeEventListener("keydown", shuttleKeyHandler);
    shuttleKeyHandler = null;
  }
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
  modal.innerHTML = buildLcarsModalFrame({
    elbowTop: "BAY-06",
    elbowTopClass: "shuttle-elbow-top",
    titleHtml: `LCARS SHUTTLE BAY · ${escapeHtml(ev.name.toUpperCase())}`,
    statsHtml: `
      <span class="period-pill seg-sky-text">${escapeHtml(ev.registry || "NCC-1701")}</span>
      <span class="period-pill seg-peach-text">${escapeHtml((ev.model || "IONIQ 5").toUpperCase())}</span>
    `,
    lozengeClass: "seg-amber",
    closeId: "shuttle-modal-close",
    subRuleHtml: `
      <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
        <span class="sub-seg seg-amber" style="flex:0.8"></span>
        <span class="sub-seg seg-peach" style="flex:0.35"></span>
        <span class="sub-seg seg-blue" style="flex:1.4"></span>
        <span class="sub-seg seg-lilac" style="flex:0.45"></span>
      </div>`,
    activeScreen: "shuttles",
    bodyTag: "div",
    bodyHtml: `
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
      </div>`,
    elbowBottom: "NCC-1701",
    elbowBottomClass: "shuttle-elbow-bottom",
    footerLabel: "LCARS SHUTTLE TELEMETRY",
    footerStatus: `${escapeHtml(ev.name.toUpperCase())} · ${escapeHtml(ev.registry || "")}`,
  });
  document.body.appendChild(modal);
  updateClock();

  if (ev.location && window.L) {
    const mapEl = $("#shuttle-scan-map");
    if (mapEl) {
      shuttleScanMap = createLcarsNightMap(mapEl, [ev.location.lat, ev.location.lon], 15, { maxZoom: 19 });
      addLcarsBeacon(shuttleScanMap, ev.location.lat, ev.location.lon, ev.name.toUpperCase());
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
  if (shuttleKeyHandler) {
    document.removeEventListener("keydown", shuttleKeyHandler);
  }
  shuttleKeyHandler = (event) => {
    if (event.key === "Escape") {
      closeShuttleModal();
    }
  };
  document.addEventListener("keydown", shuttleKeyHandler);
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
