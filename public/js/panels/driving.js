import { $, escapeHtml, pulseClass } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";
import { commuteState } from "./transit.js";

let activeRouteMap = null;
let routeMapOpenTimer = null;
let latestDrivingRoutes = [];

export function closeRouteMap(immediate = false) {
  if (routeMapOpenTimer) {
    clearTimeout(routeMapOpenTimer);
    routeMapOpenTimer = null;
  }
  const existing = $("#route-map-modal");
  closeScreenWithRollup(existing, {
    immediate: immediate === true,
    onDone: () => {
      if (activeRouteMap) {
        activeRouteMap.remove();
        activeRouteMap = null;
      }
      if (existing) existing.remove();
    },
  });
}

function delayStyleForSection(section) {
  const cat = String(section.category || "").toUpperCase();
  const mag = Number(section.magnitude || 1);
  if (cat === "ROAD_CLOSED" || mag >= 3) {
    return { color: "#ff3b3b", label: cat === "ROAD_CLOSED" ? "CLOSED" : "MAJOR DELAY", cls: "major" };
  }
  if (mag === 2) {
    return { color: "#ff6b1a", label: "MODERATE", cls: "moderate" };
  }
  return { color: "#ffaa44", label: cat === "ROAD_WORK" ? "ROADWORKS" : "SLOW TRAFFIC", cls: "minor" };
}

export async function openDrivingMap(routeId, routeName, triggerEl = null) {
  closeRouteMap(true);
  rollupMainCards();
  await new Promise((resolve) => {
    routeMapOpenTimer = setTimeout(() => {
      routeMapOpenTimer = null;
      resolve();
    }, CARD_ROLLUP_DELAY_MS);
  });
  const modal = document.createElement("div");
  modal.id = "route-map-modal";
  modal.className = "route-map-modal lcars-screen-slidein";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", `Route map to ${routeName}`);
  modal.innerHTML = `
    <div class="route-map-header">
      <span class="panel-lozenge left seg-coral" aria-hidden="true"></span>
      <h2 class="route-map-title">${escapeHtml(routeName)}</h2>
      <span class="panel-lozenge right seg-coral" aria-hidden="true"></span>
      <div class="route-map-stats" id="route-map-stats">
        <span class="period-pill seg-peach-text">LOADING ROUTE…</span>
      </div>
      <button type="button" class="route-map-close" id="route-map-close">CLOSE</button>
    </div>
    <div class="route-map-canvas-wrap">
      <div id="route-map-canvas" class="route-map-canvas"></div>
    </div>
    <div class="route-map-footer">
      <div class="route-map-legend">
        <span><span class="legend-dot" style="background:#66ccff"></span>Route</span>
        <span><span class="legend-dot" style="background:#ffaa44"></span>Minor Delay</span>
        <span><span class="legend-dot" style="background:#ff6b1a"></span>Moderate</span>
        <span><span class="legend-dot" style="background:#ff3b3b"></span>Major / Closed</span>
      </div>
      <span class="route-map-summary" id="route-map-summary">Live TomTom Traffic Overlay</span>
    </div>
  `;
  document.body.append(modal);

  $("#route-map-close").addEventListener("click", () => closeRouteMap());

  try {
    const response = await fetch(`/api/driving/route?id=${encodeURIComponent(routeId)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!$("#route-map-modal")) return;

    const statsEl = $("#route-map-stats");
    if (statsEl) {
      const delayed = Boolean(data.delayed);
      const delayPill = delayed
        ? `<span class="period-pill route-delay-pill delayed-flash">+${data.delayMinutes}M DELAY</span>`
        : data.delayMinutes > 0
          ? `<span class="period-pill seg-amber-text">+${data.delayMinutes}M</span>`
          : `<span class="period-pill seg-sky-text">ON TIME</span>`;
      statsEl.innerHTML = `
        <span class="period-pill seg-peach-text">${data.minutes} MIN</span>
        <span class="period-pill seg-sky-text">NORMAL ${data.expectedMinutes}M</span>
        <span class="period-pill seg-lilac-text">${data.distanceMiles} MI</span>
        ${delayPill}
      `;
    }

    const summaryEl = $("#route-map-summary");
    const sections = Array.isArray(data.trafficSections) ? data.trafficSections : [];
    if (summaryEl) {
      if (sections.length) {
        const totalDelayMin = Math.max(1, Math.round(sections.reduce((acc, s) => acc + (s.delaySeconds || 0), 0) / 60));
        summaryEl.textContent = `${sections.length} traffic delay section${sections.length === 1 ? "" : "s"} (~${totalDelayMin}m total) · ${data.source}`;
      } else {
        summaryEl.textContent = `No active delay sections on route · ${data.source}`;
      }
    }

    const L = window.L;
    if (!L) throw new Error("Map library failed to load");

    const map = L.map("route-map-canvas", {
      zoomControl: true,
      attributionControl: false,
    });
    activeRouteMap = map;

    L.tileLayer(data.liveTraffic ? "/api/map-tile/{z}/{x}/{y}.png" : "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);

    if (data.liveTraffic) {
      L.tileLayer("/api/traffic-tile/{z}/{x}/{y}.png", {
        maxZoom: 18,
        opacity: 0.72,
      }).addTo(map);
    }

    const points = Array.isArray(data.points) ? data.points : [];
    if (points.length) {
      // Soft outer glow + crisp LCARS sky route line
      L.polyline(points, { color: "#66ccff", weight: 10, opacity: 0.22, lineJoin: "round" }).addTo(map);
      const mainLine = L.polyline(points, { color: "#66ccff", weight: 5, opacity: 0.92, lineJoin: "round" }).addTo(map);

      // Highlight each live traffic delay section along the route
      for (const section of sections) {
        const start = Math.max(0, Number(section.startIndex) || 0);
        const end = Math.min(points.length - 1, Number(section.endIndex) || start);
        if (end <= start) continue;
        const segPts = points.slice(start, end + 1);
        const style = delayStyleForSection(section);
        L.polyline(segPts, { color: style.color, weight: 12, opacity: 0.35, lineJoin: "round" }).addTo(map);
        L.polyline(segPts, { color: style.color, weight: 7, opacity: 1, lineJoin: "round" }).addTo(map);

        const midPt = segPts[Math.floor(segPts.length / 2)];
        const mins = Math.max(1, Math.round((section.delaySeconds || 0) / 60));
        const speedTxt = Number.isFinite(section.speedMph) ? ` · ${section.speedMph} mph` : "";
        const icon = L.divIcon({
          className: `lcars-delay-pin ${style.cls}`,
          html: `<span>${escapeHtml(style.label)} +${mins}m${escapeHtml(speedTxt)}</span>`,
          iconSize: null,
        });
        L.marker(midPt, { icon }).addTo(map);
      }

      // Origin & Destination markers
      const homeIcon = L.divIcon({
        className: "lcars-map-pin home",
        html: "<span>HOME</span>",
        iconSize: null,
      });
      const destIcon = L.divIcon({
        className: "lcars-map-pin dest",
        html: `<span>${escapeHtml(data.name)}</span>`,
        iconSize: null,
      });
      L.marker(points[0], { icon: homeIcon }).addTo(map);
      L.marker(points[points.length - 1], { icon: destIcon }).addTo(map);

      map.fitBounds(mainLine.getBounds(), { padding: [52, 52] });
    } else if (data.origin && data.destination) {
      map.fitBounds(
        [
          [data.origin.lat, data.origin.lon],
          [data.destination.lat, data.destination.lon],
        ],
        { padding: [52, 52] }
      );
    }
  } catch (err) {
    const canvas = $("#route-map-canvas");
    if (canvas) {
      canvas.innerHTML = `<div class="driving-empty">Unable to load route map (${escapeHtml(err.message)}).</div>`;
    }
  }
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeRouteMap();
});


export async function loadDriving() {
  const container = $("#driving-body");
  if (!container) return;
  try {
    const response = await fetch("/api/driving");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    commuteState.drivingLabel = data.liveTraffic ? "LIVE TRAFFIC" : "TYPICAL";
    if (commuteState.active === "driving") {
      const pill = $("#commute-pill");
      if (pill) pill.textContent = commuteState.drivingLabel;
    }
    const routes = Array.isArray(data.routes) ? data.routes : [];
    latestDrivingRoutes = routes;
    if (!routes.length) {
      container.innerHTML = '<div class="driving-empty">Driving times unavailable.</div>';
      return;
    }
    const rowsHtml = routes.map((route, idx) => {
      const delayed = Boolean(route.delayed || (Number.isFinite(route.delayMinutes) && route.delayMinutes >= 5));
      const delayBadge = delayed && Number.isFinite(route.delayMinutes)
        ? `<span class="driving-delay-badge">+${route.delayMinutes}m</span>`
        : "";
      const timeText = Number.isFinite(route.minutes) ? `${route.minutes} min` : "—";
      const subParts = [];
      if (route.routeHint) subParts.push(route.routeHint);
      if (Number.isFinite(route.distanceMiles)) subParts.push(`${route.distanceMiles} mi`);
      if (Number.isFinite(route.expectedMinutes) && delayed) subParts.push(`Normal ${route.expectedMinutes}m`);
      return `
        <button type="button" class="driving-row${delayed ? " delayed-flash" : ""}" style="--row-i:${idx}" data-route="${escapeHtml(route.id || route.name)}" data-name="${escapeHtml(route.name)}" aria-label="View route map to ${escapeHtml(route.name)}">
          <span class="driving-bar${delayed ? " delayed" : ""}" aria-hidden="true"></span>
          <div class="driving-info">
            <span class="driving-dest">${escapeHtml(route.name)}</span>
            <small class="driving-meta">${escapeHtml(subParts.join(" · "))}</small>
          </div>
          <div class="driving-times">
            ${delayBadge}
            <span class="driving-duration${delayed ? " delayed" : ""}">${escapeHtml(timeText)}</span>
          </div>
        </button>
      `;
    }).join("");
    const footNote = data.liveTraffic
      ? `<div class="driving-legend"><span><span class="legend-dot" style="background:var(--lcars-gold)"></span>Normal</span><span><span class="legend-dot" style="background:#ff3b3b"></span>+5m Delay</span><span style="margin-left:auto;color:var(--lcars-sky)">Tap for map</span></div>`
      : `<div class="driving-legend"><span><span class="legend-dot" style="background:var(--lcars-gold)"></span>Baseline · Tap route for map</span></div>`;
    container.innerHTML = `<div class="driving-list">${rowsHtml}</div>${footNote}`;
    if (commuteState.active === "driving") {
      pulseClass($("#commute-pill"), "lcars-ack");
      pulseClass($("#commute-bar"), "lcars-sweep");
      pulseClass(container, "lcars-enter");
    }
    container.querySelectorAll(".driving-row").forEach((btn) => {
      btn.addEventListener("click", () => openDrivingMap(btn.dataset.route, btn.dataset.name, btn));
    });
  } catch {
    container.innerHTML = '<div class="driving-empty">Driving times temporarily unavailable.</div>';
  }
}

registerScreen({
  id: "driving-routes",
  label: "ROUTES",
  order: 40,
  close: closeRouteMap,
  isOpen: () => {
    const m = $("#route-map-modal");
    return Boolean(m && !m.classList.contains("lcars-screen-closing"));
  },
  getDemoSteps: () =>
    latestDrivingRoutes.map((route) => ({
      key: `route:${route.id || route.name}`,
      label: route.name,
      open: () => openDrivingMap(route.id || route.name, route.name),
    })),
});

const HOME_CONTROL_SCRIPTS = [
  { id: "script.extension_evening", label: "EXTENSION", accent: "var(--lcars-amber)" },
  { id: "script.living_room_calm", label: "LIVING ROOM", accent: "var(--lcars-lilac)" },
  { id: "script.cabinets_dim", label: "KITCHEN", accent: "var(--lcars-sky)" },
];

const EXTRA_HOME_ROOM_IDS = new Set(["office", "study"]);
