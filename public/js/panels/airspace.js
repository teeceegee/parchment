import { $, escapeHtml, pulseClass } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";

const AIRSPACE_POLL_MS = 15_000;
const NM_TO_METERS = 1852;

let airspaceOpenTimer = null;
let airspacePollTimer = null;
let airspaceKeyHandler = null;
let airspaceMap = null;
let aircraftLayerGroup = null;
let rangeLayerGroup = null;
let latestAirspace = null;
let selectedHex = null;
let nclBoardFilter = "all"; // all | arrivals | departures

export function closeAirspaceModal(immediate = false) {
  if (airspaceOpenTimer) {
    clearTimeout(airspaceOpenTimer);
    airspaceOpenTimer = null;
  }
  if (airspacePollTimer) {
    clearInterval(airspacePollTimer);
    airspacePollTimer = null;
  }
  if (airspaceKeyHandler) {
    document.removeEventListener("keydown", airspaceKeyHandler);
    airspaceKeyHandler = null;
  }

  const modal = $("#airspace-modal");
  closeScreenWithRollup(modal, {
    immediate: immediate === true,
    onDone: () => {
      if (airspaceMap) {
        airspaceMap.remove();
        airspaceMap = null;
      }
      aircraftLayerGroup = null;
      rangeLayerGroup = null;
      if (modal) modal.remove();
    },
  });
}

function pickShipClass(hex) {
  const s = String(hex || "0");
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  const bucket = hash % 20;
  if (bucket < 7) return "federation"; // 35%
  if (bucket < 11) return "klingon";   // 20%
  if (bucket < 15) return "romulan";   // 20%
  if (bucket < 18) return "vulcan";    // 15%
  return "cardassian";                 // 10%
}

function buildPlaneSvg(headingDeg, movement, isSelected, hex = "") {
  const color = isSelected
    ? "#ffffff"
    : movement === "arrival"
      ? "#ffaa44"
      : movement === "departure"
        ? "#4ce0b3"
        : "#99ccff";
  const shipClass = pickShipClass(hex);
  let shapeHtml = "";

  if (shipClass === "klingon") {
    // Klingon Bird-of-Prey: forward head, slender neck, swept raptor wings, wingtip disruptors
    shapeHtml = `
      <path d="M12 1.8 L13.8 4.8 L12.9 7.2 L12.8 11.2 L21.4 15.6 L20.4 17.3 L13.4 14.6 L13.1 19.6 L14.8 21.8 L9.2 21.8 L10.9 19.6 L10.6 14.6 L3.6 17.3 L2.6 15.6 L11.2 11.2 L11.1 7.2 L10.2 4.8 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <rect x="2.2" y="13.5" width="1.6" height="4.8" rx="0.7" fill="${color}" stroke="#000" stroke-width="0.7" />
      <rect x="20.2" y="13.5" width="1.6" height="4.8" rx="0.7" fill="${color}" stroke="#000" stroke-width="0.7" />
    `;
  } else if (shipClass === "romulan") {
    // Romulan D'deridex Warbird: beak prow, hollow double-hull crescent wings, outer nacelles
    shapeHtml = `
      <path d="M12 2 L14.4 6.2 L13.2 8.2 L18.6 10.2 L20.8 14.6 L19.6 20.6 L17.6 20.6 L18.2 15.2 L15.4 12.2 L12 11.2 L8.6 12.2 L5.8 15.2 L6.4 20.6 L4.4 20.6 L3.2 14.6 L5.4 10.2 L10.8 8.2 L9.6 6.2 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <path d="M7.6 17.5 Q12 20.8 16.4 17.5" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" />
    `;
  } else if (shipClass === "vulcan") {
    // Vulcan Ring Cruiser: needle-nose spear fuselage + prominent circular warp ring
    shapeHtml = `
      <circle cx="12" cy="14.2" r="7.2" fill="none" stroke="#000" stroke-width="3.6" />
      <circle cx="12" cy="14.2" r="7.2" fill="none" stroke="${color}" stroke-width="2.1" />
      <path d="M12 1.6 L13.7 8.4 L13.4 21.8 L12 22.6 L10.6 21.8 L10.3 8.4 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
    `;
  } else if (shipClass === "cardassian") {
    // Cardassian Galor-class: wide cobra-hood forward hull tapering to a sharp aft spine
    shapeHtml = `
      <path d="M12 2.2 L15.2 4.6 L19.8 7.8 L18.2 11.6 L14.2 12.4 L13.2 21.8 L12 22.4 L10.8 21.8 L9.8 12.4 L5.8 11.6 L4.2 7.8 L8.8 4.6 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <circle cx="12" cy="7.2" r="1.3" fill="#000" opacity="0.55" />
    `;
  } else {
    // Federation Galaxy-class: elliptical saucer, bridge, engineering hull, twin nacelles
    shapeHtml = `
      <ellipse cx="12" cy="7.4" rx="6.6" ry="5.1" fill="${color}" stroke="#000" stroke-width="0.9" />
      <path d="M10.4 11.4 L13.6 11.4 L13.1 17.5 L12 18.7 L10.9 17.5 Z" fill="${color}" stroke="#000" stroke-width="0.8" stroke-linejoin="round" />
      <path d="M10.6 14.2 L7.1 15.8 M13.4 14.2 L16.9 15.8" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />
      <rect x="5.4" y="13.2" width="2.3" height="8.2" rx="1.15" fill="${color}" stroke="#000" stroke-width="0.8" />
      <rect x="16.3" y="13.2" width="2.3" height="8.2" rx="1.15" fill="${color}" stroke="#000" stroke-width="0.8" />
      <circle cx="12" cy="7.2" r="1.2" fill="#000" opacity="0.55" />
    `;
  }

  return `
    <svg class="airspace-plane-svg" data-ship="${shipClass}" viewBox="0 0 24 24" style="transform: rotate(${Math.round(headingDeg || 0)}deg)" aria-hidden="true">
      ${shapeHtml}
    </svg>
  `;
}

function formatRouteText(ac) {
  const org = ac.origin?.iata || ac.origin?.icao || "";
  const dst = ac.destination?.iata || ac.destination?.icao || "";
  if (org && dst) return `${org} → ${dst}`;
  if (org) return `FROM ${org}`;
  if (dst) return `TO ${dst}`;
  return ac.movement === "arrival" ? "INBOUND NCL" : ac.movement === "departure" ? "OUTBOUND NCL" : "SECTOR TRANSIT";
}

function renderSelectedBar(modal, aircraft) {
  const bar = modal.querySelector("#airspace-selected-bar");
  if (!bar) return;

  const target =
    aircraft.find((a) => a.hex === selectedHex) ||
    aircraft.find((a) => a.movement === "arrival" || a.movement === "departure") ||
    aircraft[0];

  if (!target) {
    bar.innerHTML = `<span class="airspace-sel-empty">NO ACTIVE TRANSPONDERS IN 60 NM SECTOR</span>`;
    return;
  }
  selectedHex = target.hex;

  const vTrend =
    target.verticalRateFpm > 200
      ? `↑ ${target.verticalRateFpm}`
      : target.verticalRateFpm < -200
        ? `↓ ${Math.abs(target.verticalRateFpm)}`
        : "LVL";

  bar.innerHTML = `
    <div class="airspace-sel-primary">
      <strong class="airspace-sel-callsign">${escapeHtml(target.callsign || target.hex.toUpperCase())}</strong>
      <span class="airspace-sel-route">${escapeHtml(formatRouteText(target))}</span>
      ${target.airline ? `<span class="airspace-sel-airline">${escapeHtml(target.airline)}</span>` : ""}
    </div>
    <div class="airspace-sel-metrics">
      <span>${escapeHtml(target.type || "ACFT")}${target.registration ? ` · ${escapeHtml(target.registration)}` : ""}</span>
      <span>${escapeHtml(target.altitudeText)}</span>
      <span>${Number.isFinite(target.speedKt) ? `${target.speedKt} KT` : "—"}</span>
      <span>${escapeHtml(vTrend)} FPM</span>
      <span>${target.distHomeNm} NM</span>
      ${target.squawk ? `<span>SQK ${escapeHtml(target.squawk)}</span>` : ""}
    </div>
  `;
}

function renderNclBoard(modal, data) {
  const listEl = modal.querySelector("#airspace-ncl-list");
  const pillEl = modal.querySelector("#airspace-ncl-pill");
  if (!listEl) return;

  const arrivals = data?.ncl?.arrivals || [];
  const departures = data?.ncl?.departures || [];
  if (pillEl) {
    pillEl.textContent = `${arrivals.length} ARR · ${departures.length} DEP`;
  }

  let rows = [];
  if (nclBoardFilter === "arrivals") rows = arrivals;
  else if (nclBoardFilter === "departures") rows = departures;
  else rows = [...arrivals, ...departures].sort((a, b) => {
    if (a.live !== b.live) return a.live ? -1 : 1;
    return (a.sortTs || 0) - (b.sortTs || 0);
  });

  if (!rows.length) {
    listEl.innerHTML = `<p class="panel-placeholder">No Newcastle (NCL) arrivals or departures detected in current window.</p>`;
    return;
  }

  listEl.innerHTML = rows
    .slice(0, 24)
    .map((item) => {
      const isArr = item.movement === "arrival";
      const counterpart = isArr
        ? item.origin?.city || item.origin?.iata || item.origin?.icao || "INBOUND"
        : item.destination?.city || item.destination?.iata || item.destination?.icao || "OUTBOUND";
      const statusText = String(item.status || "");
      const statusCls = item.live
        ? isArr
          ? "is-arrival"
          : "is-departure"
        : statusText.startsWith("DELAYED") || statusText === "CANCELLED"
          ? "is-delayed"
          : statusText === "SCHEDULED"
            ? "is-scheduled"
            : "is-historic";
      const activeCls = item.live && item.hex === selectedHex ? " is-selected" : "";
      const timeHtml = item.scheduledTime
        ? `<div class="airspace-time-col"><strong>${escapeHtml(item.scheduledTime)}</strong>${item.estimatedTime ? `<small>→ ${escapeHtml(item.estimatedTime)}</small>` : ""}</div>`
        : "";
      const gateTag = item.gate ? ` · <span class="airspace-gate-tag">G${escapeHtml(item.gate)}</span>` : "";
      return `
        <button type="button" class="airspace-flight-row${activeCls}" data-hex="${escapeHtml(item.hex || "")}" data-live="${item.live ? "1" : "0"}">
          <span class="airspace-dir-tag ${isArr ? "arr" : "dep"}">${isArr ? "ARR" : "DEP"}</span>
          ${timeHtml}
          <div class="airspace-flight-main">
            <div class="airspace-flight-top">
              <strong>${escapeHtml(item.iataFlight || item.callsign)}</strong>
              <span>${escapeHtml(counterpart)}</span>
            </div>
            <small class="airspace-flight-sub">
              ${escapeHtml(item.airline || item.callsign)}${item.type ? ` · ${escapeHtml(item.type)}` : ""}${item.live && item.altitudeText ? ` · ${escapeHtml(item.altitudeText)}` : ""}${gateTag}
            </small>
          </div>
          <span class="airspace-status-pill ${statusCls}">${escapeHtml(item.status)}</span>
        </button>
      `;
    })
    .join("");
}

function renderSectorContacts(modal, aircraft) {
  const listEl = modal.querySelector("#airspace-contacts-list");
  const pillEl = modal.querySelector("#airspace-contacts-pill");
  if (!listEl) return;

  if (pillEl) {
    pillEl.textContent = `${aircraft.length} TRACKED`;
  }

  if (!aircraft.length) {
    listEl.innerHTML = `<p class="panel-placeholder">No ADS-B contacts in range.</p>`;
    return;
  }

  listEl.innerHTML = aircraft
    .slice(0, 18)
    .map((ac) => {
      const activeCls = ac.hex === selectedHex ? " is-selected" : "";
      const roleCls =
        ac.movement === "arrival"
          ? "is-arrival"
          : ac.movement === "departure"
            ? "is-departure"
            : "is-overflight";
      const vArrow = ac.verticalRateFpm > 200 ? "↑" : ac.verticalRateFpm < -200 ? "↓" : "→";
      return `
        <button type="button" class="airspace-contact-row${activeCls}" data-hex="${escapeHtml(ac.hex)}">
          <span class="airspace-role-dot ${roleCls}" aria-hidden="true"></span>
          <span class="airspace-contact-cs">${escapeHtml(ac.callsign || ac.hex.toUpperCase())}</span>
          <span class="airspace-contact-type">${escapeHtml(ac.type || "—")}</span>
          <span class="airspace-contact-route">${escapeHtml(formatRouteText(ac))}</span>
          <span class="airspace-contact-alt">${escapeHtml(vArrow)} ${escapeHtml(ac.altitudeText)}</span>
          <span class="airspace-contact-dist">${ac.distHomeNm} NM</span>
        </button>
      `;
    })
    .join("");
}

function renderRadarMarkers(aircraft) {
  if (!airspaceMap || !aircraftLayerGroup || !window.L) return;
  const L = window.L;
  aircraftLayerGroup.clearLayers();

  for (const ac of aircraft) {
    const isSelected = ac.hex === selectedHex;
    const roleCls =
      ac.movement === "arrival"
        ? "is-arrival"
        : ac.movement === "departure"
          ? "is-departure"
          : "is-overflight";
    const label = ac.callsign || ac.hex.toUpperCase();
    const altShort = ac.onGround ? "GND" : Number.isFinite(ac.altitudeFt) ? `${Math.round(ac.altitudeFt / 100)}` : "";
    const showTag = isSelected || ac.movement === "arrival" || ac.movement === "departure";
    const tagHtml = showTag
      ? `<span class="airspace-plane-tag">${escapeHtml(label)}${altShort ? ` · ${escapeHtml(altShort)}` : ""}</span>`
      : "";
    const icon = L.divIcon({
      className: `airspace-plane-pin ${roleCls}${isSelected ? " is-selected" : ""}`,
      html: `
        <div class="airspace-plane-wrap">
          ${buildPlaneSvg(ac.headingDeg, ac.movement, isSelected, ac.hex)}
          ${tagHtml}
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
    const marker = L.marker([ac.lat, ac.lon], { icon, zIndexOffset: isSelected ? 500 : 100 });
    marker.on("click", () => {
      focusAircraft(ac.hex, true);
    });
    marker.addTo(aircraftLayerGroup);
  }
}

function focusAircraft(hex, panMap = false) {
  const modal = $("#airspace-modal");
  if (!modal || !latestAirspace) return;
  selectedHex = hex;
  const aircraft = latestAirspace.aircraft || [];
  const target = aircraft.find((a) => a.hex === hex);
  if (panMap && target && airspaceMap) {
    airspaceMap.panTo([target.lat, target.lon], { animate: true });
  }
  renderRadarMarkers(aircraft);
  renderSelectedBar(modal, aircraft);
  renderNclBoard(modal, latestAirspace);
  renderSectorContacts(modal, aircraft);
}

function renderAirspaceData(modal, data) {
  latestAirspace = data;
  const aircraft = Array.isArray(data?.aircraft) ? data.aircraft : [];
  const statusEl = modal.querySelector("#airspace-header-status");
  if (statusEl) {
    const ttLabel = data?.ncl?.timetableConfigured ? "TIMETABLE + ADS-B" : String(data.source || "LIVE").toUpperCase();
    statusEl.textContent = data.ok ? `${aircraft.length} CONTACTS · ${ttLabel}` : "FEED OFFLINE";
  }

  renderRadarMarkers(aircraft);
  renderSelectedBar(modal, aircraft);
  renderNclBoard(modal, data);
  renderSectorContacts(modal, aircraft);
}

function initAirspaceRadarMap(data) {
  const canvas = $("#airspace-radar-canvas");
  if (!canvas || !window.L) return;
  const L = window.L;
  const origin = data?.origin || { latitude: 55.027203, longitude: -1.518937 };
  const airport = data?.airport || { lat: 55.0375, lon: -1.6917 };
  const isPhone = document.documentElement.classList.contains("is-iphone");

  airspaceMap = L.map(canvas, {
    zoomControl: false,
    attributionControl: false,
  }).setView([airport.lat, airport.lon], isPhone ? 8 : 9);
  L.tileLayer("/api/airspace-tile/{z}/{x}/{y}.png", { maxZoom: 13, minZoom: 6 }).addTo(airspaceMap);
  setTimeout(() => airspaceMap?.invalidateSize(), 70);

  rangeLayerGroup = L.layerGroup().addTo(airspaceMap);
  aircraftLayerGroup = L.layerGroup().addTo(airspaceMap);

  for (const nm of [10, 25, 50]) {
    L.circle([airport.lat, airport.lon], {
      radius: nm * NM_TO_METERS,
      color: "rgba(153, 204, 255, 0.22)",
      weight: 1,
      dashArray: "4 6",
      fill: false,
      interactive: false,
    }).addTo(rangeLayerGroup);
  }

  const nclIcon = L.divIcon({
    className: "airspace-ncl-origin",
    html: `<span class="airspace-ncl-cross" aria-hidden="true"></span><span class="airspace-ncl-label">NCL</span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
  const homeIcon = L.divIcon({
    className: "airspace-home-dot",
    html: `<span title="Home"></span>`,
    iconSize: [10, 10],
    iconAnchor: [5, 5],
  });
  L.marker([airport.lat, airport.lon], { icon: nclIcon, interactive: false }).addTo(rangeLayerGroup);
  L.marker([origin.latitude, origin.longitude], { icon: homeIcon, interactive: false }).addTo(rangeLayerGroup);

  const syncSweepToAirport = () => {
    const sweepEl = $("#airspace-radar-sweep");
    if (!sweepEl || !airspaceMap) return;
    const pt = airspaceMap.latLngToContainerPoint([airport.lat, airport.lon]);
    sweepEl.style.left = `${pt.x.toFixed(1)}px`;
    sweepEl.style.top = `${pt.y.toFixed(1)}px`;
  };

  airspaceMap.on("move zoom viewreset resize", syncSweepToAirport);
  syncSweepToAirport();
  setTimeout(syncSweepToAirport, 90);
}

async function refreshAirspaceInPlace() {
  const modal = $("#airspace-modal");
  if (!modal) return;
  try {
    const res = await fetch("/api/airspace");
    if (!res.ok) return;
    const data = await res.json();
    if ($("#airspace-modal")) {
      renderAirspaceData(modal, data);
    }
  } catch {
    // Keep existing telemetry on transient polling error
  }
}

export async function openAirspaceModal() {
  closeAirspaceModal(true);
  rollupMainCards();

  const dataPromise = fetch("/api/airspace")
    .then((r) => r.json())
    .catch(() => ({ ok: false, aircraft: [], ncl: { arrivals: [], departures: [] } }));

  airspaceOpenTimer = setTimeout(async () => {
    airspaceOpenTimer = null;
    const modal = document.createElement("div");
    modal.id = "airspace-modal";
    modal.className = "shuttle-modal airspace-modal lcars-screen-slidein";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Airspace & Newcastle Airport Flight Scanner");
    modal.innerHTML = `
      <div class="shuttle-lcars-frame">
        <div class="lcars-elbow-top" aria-hidden="true">
          <span class="rail-code">ATC-09</span>
        </div>
        <header class="shuttle-lcars-header">
          <div class="route-map-header">
            <h2 class="route-map-title">AIRSPACE · NCL</h2>
            <div class="route-map-stats">
              <span class="period-pill seg-sky-text" id="airspace-header-status">SCANNING SECTOR…</span>
              <span class="period-pill seg-amber-text">60 NM · EGNT</span>
            </div>
            <span class="panel-lozenge right seg-sky" aria-hidden="true"></span>
            <button type="button" class="route-map-close" id="airspace-modal-close">CLOSE</button>
          </div>
          <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
            <span class="sub-seg seg-sky" style="flex:1.1"></span>
            <span class="sub-seg seg-amber" style="flex:0.6"></span>
            <span class="sub-seg seg-lilac" style="flex:0.8"></span>
            <span class="sub-seg seg-peach" style="flex:0.5"></span>
          </div>
        </header>

        <aside class="lcars-rail" aria-hidden="true">
          <div class="rail-block shuttle-rail-block seg-sky"><span>ADS-B</span></div>
          <div class="rail-block shuttle-rail-block seg-amber"><span>NCL-01</span></div>
          <div class="rail-block shuttle-rail-block seg-peach"><span>ARR-2</span></div>
          <div class="rail-block shuttle-rail-block seg-lilac"><span>DEP-3</span></div>
          <div class="rail-block shuttle-rail-block seg-blue"><span>SEC-60</span></div>
        </aside>

        <main class="shuttle-body airspace-body">
          <div class="shuttle-left-col airspace-left-col">
            <section class="lcars-bracket bracket-sky airspace-radar-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">TACTICAL SECTOR RADAR</span>
                <span class="lcars-head-pill seg-sky">10 · 25 · 50 NM</span>
              </div>
              <div class="airspace-radar-wrap">
                <div id="airspace-radar-canvas" class="airspace-radar-canvas"></div>
                <div class="airspace-radar-sweep" id="airspace-radar-sweep" aria-hidden="true"></div>
              </div>
              <div class="airspace-selected-bar" id="airspace-selected-bar">
                <span class="airspace-sel-empty">AWAITING TRANSPONDER LOCK…</span>
              </div>
            </section>
          </div>

          <div class="shuttle-right-col airspace-right-col">
            <section class="lcars-bracket bracket-amber airspace-ncl-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">NEWCASTLE AIRPORT (NCL)</span>
                <span class="lcars-head-pill seg-amber" id="airspace-ncl-pill">0 ARR · 0 DEP</span>
              </div>
              <div class="airspace-ncl-tabs" role="tablist" aria-label="Newcastle Airport flight filter">
                <button type="button" class="airspace-tab-btn is-active" data-ncl-filter="all">ALL</button>
                <button type="button" class="airspace-tab-btn" data-ncl-filter="arrivals">ARRIVALS</button>
                <button type="button" class="airspace-tab-btn" data-ncl-filter="departures">DEPARTURES</button>
              </div>
              <div class="airspace-list" id="airspace-ncl-list">
                <p class="panel-placeholder">Scanning NCL traffic…</p>
              </div>
            </section>

            <section class="lcars-bracket bracket-lilac airspace-contacts-card">
              <div class="lcars-bracket-head">
                <span class="lcars-head-title">SECTOR CONTACTS</span>
                <span class="lcars-head-pill seg-lilac" id="airspace-contacts-pill">0 TRACKED</span>
              </div>
              <div class="airspace-list" id="airspace-contacts-list">
                <p class="panel-placeholder">Scanning 60 NM radius…</p>
              </div>
            </section>
          </div>
        </main>

        <div class="lcars-elbow-bottom" aria-hidden="true">
          <span class="rail-code">EGNT-60</span>
        </div>
        <footer class="lcars-footer shuttle-footer" aria-hidden="true">
          <span class="foot-seg seg-blue"></span>
          <span class="foot-seg seg-lilac"></span>
          <span class="foot-label">AIRSPACE TRANSPONDER SCANNER</span>
          <span class="foot-seg seg-amber foot-mid"></span>
          <span class="foot-label foot-status">SECTOR ACTIVE</span>
          <span class="foot-seg seg-amber foot-grow"></span>
          <span class="foot-cap seg-peach"></span>
        </footer>
      </div>
    `;
    document.body.append(modal);

    modal.querySelector("#airspace-modal-close")?.addEventListener("click", () => closeAirspaceModal());

    modal.querySelectorAll(".airspace-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        nclBoardFilter = btn.dataset.nclFilter || "all";
        modal.querySelectorAll(".airspace-tab-btn").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        pulseClass(btn, "lcars-btn-ack");
        if (latestAirspace) renderNclBoard(modal, latestAirspace);
      });
    });

    modal.addEventListener("click", (event) => {
      const flightBtn = event.target.closest(".airspace-flight-row, .airspace-contact-row");
      if (!flightBtn) return;
      if (flightBtn.dataset.live === "0") return;
      const hex = flightBtn.dataset.hex;
      if (hex) focusAircraft(hex, true);
    });

    airspaceKeyHandler = (event) => {
      if (event.key === "Escape") closeAirspaceModal();
    };
    document.addEventListener("keydown", airspaceKeyHandler);

    const data = await dataPromise;
    if (!$("#airspace-modal")) return;
    initAirspaceRadarMap(data);
    renderAirspaceData(modal, data);
    airspacePollTimer = setInterval(refreshAirspaceInPlace, AIRSPACE_POLL_MS);
  }, CARD_ROLLUP_DELAY_MS);
}

export function initAirspacePanel() {
  $("#airspace-button")?.addEventListener("click", () => {
    pulseClass($("#airspace-button"), "lcars-btn-ack");
    void openAirspaceModal();
  });
}

registerScreen({
  id: "airspace",
  label: "AIRSPACE",
  order: 25,
  open: () => openAirspaceModal(),
  close: closeAirspaceModal,
  isOpen: () => {
    const m = $("#airspace-modal");
    return Boolean(m && !m.classList.contains("lcars-screen-closing"));
  },
});
