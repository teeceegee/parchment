import { $, buildLcarsHeaderClock, escapeHtml, pulseClass, updateClock } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";
import { commuteState } from "./transit.js";

let activeRouteMap = null;
let routeMapOpenTimer = null;
let routeScanRaf = null;
let latestDrivingRoutes = [];

function stopRouteScan() {
  if (routeScanRaf !== null) {
    cancelAnimationFrame(routeScanRaf);
    routeScanRaf = null;
  }
}

export function closeRouteMap(immediate = false) {
  stopRouteScan();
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

function startRouteScan(map, homeLatLng, destLatLng, destMarker) {
  stopRouteScan();
  if (!map || !homeLatLng || !destLatLng) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const fillEl = $("#route-scan-fill");
  const ringInnerEl = $("#route-scan-ring-inner");
  const ringEl = $("#route-scan-ring");
  const ping1El = $("#route-dest-ping-1");
  const ping2El = $("#route-dest-ping-2");
  if (!fillEl || !ringInnerEl || !ringEl || !ping1El || !ping2El) return;

  const SWEEP_MS = 3000;
  const CYCLE_MS = 4400;
  const PING_MS = 1100;
  const startTime = performance.now();
  let lastElapsed = -1;
  let pingedThisCycle = false;
  let pingStart = 0;

  const setCircle = (el, x, y, r, opacity) => {
    el.setAttribute("cx", x.toFixed(1));
    el.setAttribute("cy", y.toFixed(1));
    el.setAttribute("r", Math.max(0, r).toFixed(1));
    el.setAttribute("opacity", opacity.toFixed(3));
  };

  const frame = (now) => {
    if (!activeRouteMap || activeRouteMap !== map || !$("#route-map-modal")) {
      routeScanRaf = null;
      return;
    }

    const homePt = map.latLngToContainerPoint(homeLatLng);
    const destPt = map.latLngToContainerPoint(destLatLng);
    const distPx = Math.hypot(destPt.x - homePt.x, destPt.y - homePt.y);
    const maxR = Math.max(distPx * 1.28, distPx + 90);

    const elapsed = (now - startTime) % CYCLE_MS;
    if (elapsed < lastElapsed) {
      pingedThisCycle = false;
    }
    lastElapsed = elapsed;

    if (elapsed < SWEEP_MS) {
      const t = elapsed / SWEEP_MS;
      const radius = maxR * t;
      let opacity = 1;
      if (t < 0.08) opacity = t / 0.08;
      else if (t > 0.72) opacity = Math.max(0, (1 - t) / 0.28);

      setCircle(fillEl, homePt.x, homePt.y, radius, opacity);
      setCircle(ringInnerEl, homePt.x, homePt.y, radius * 0.88, opacity * 0.6);
      setCircle(ringEl, homePt.x, homePt.y, radius, opacity * 0.92);

      if (!pingedThisCycle && radius >= distPx && distPx > 4) {
        pingedThisCycle = true;
        pingStart = now;
        const destEl = destMarker?.getElement?.();
        if (destEl) pulseClass(destEl, "is-pinged");
      }
    } else {
      fillEl.setAttribute("opacity", "0");
      ringInnerEl.setAttribute("opacity", "0");
      ringEl.setAttribute("opacity", "0");
    }

    if (pingStart > 0 && now - pingStart < PING_MS) {
      const p = (now - pingStart) / PING_MS;
      const easeOut = 1 - (1 - p) * (1 - p);
      setCircle(ping1El, destPt.x, destPt.y, 8 + 54 * easeOut, (1 - p) * 0.95);
      if (p > 0.16) {
        const p2 = (p - 0.16) / 0.84;
        const ease2 = 1 - (1 - p2) * (1 - p2);
        setCircle(ping2El, destPt.x, destPt.y, 6 + 40 * ease2, (1 - p2) * 0.7);
      } else {
        ping2El.setAttribute("opacity", "0");
      }
    } else {
      ping1El.setAttribute("opacity", "0");
      ping2El.setAttribute("opacity", "0");
    }

    routeScanRaf = requestAnimationFrame(frame);
  };

  routeScanRaf = requestAnimationFrame(frame);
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
      ${buildLcarsHeaderClock()}
      <button type="button" class="route-map-close" id="route-map-close">CLOSE</button>
    </div>
    <div class="route-map-canvas-wrap">
      <div id="route-map-canvas" class="route-map-canvas"></div>
      <svg class="route-scan-overlay" id="route-scan-overlay" aria-hidden="true">
        <defs>
          <radialGradient id="route-scan-grad" cx="50%" cy="50%" r="50%">
            <stop offset="68%" stop-color="rgba(102, 204, 255, 0)" />
            <stop offset="94%" stop-color="rgba(102, 204, 255, 0.14)" />
            <stop offset="100%" stop-color="rgba(102, 204, 255, 0.34)" />
          </radialGradient>
        </defs>
        <circle class="route-scan-fill" id="route-scan-fill" cx="0" cy="0" r="0" fill="url(#route-scan-grad)" opacity="0" />
        <circle class="route-scan-ring-inner" id="route-scan-ring-inner" cx="0" cy="0" r="0" opacity="0" />
        <circle class="route-scan-ring" id="route-scan-ring" cx="0" cy="0" r="0" opacity="0" />
        <circle class="route-dest-ping" id="route-dest-ping-1" cx="0" cy="0" r="0" opacity="0" />
        <circle class="route-dest-ping route-dest-ping-2" id="route-dest-ping-2" cx="0" cy="0" r="0" opacity="0" />
      </svg>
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
  updateClock();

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
      const homeLatLng = points[0];
      const destLatLng = points[points.length - 1];
      L.marker(homeLatLng, { icon: homeIcon }).addTo(map);
      const destMarker = L.marker(destLatLng, { icon: destIcon }).addTo(map);

      map.fitBounds(mainLine.getBounds(), { padding: [52, 52] });
      startRouteScan(map, homeLatLng, destLatLng, destMarker);
    } else if (data.origin && data.destination) {
      const homeLatLng = [data.origin.lat, data.origin.lon];
      const destLatLng = [data.destination.lat, data.destination.lon];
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
      L.marker(homeLatLng, { icon: homeIcon }).addTo(map);
      const destMarker = L.marker(destLatLng, { icon: destIcon }).addTo(map);
      map.fitBounds([homeLatLng, destLatLng], { padding: [52, 52] });
      startRouteScan(map, homeLatLng, destLatLng, destMarker);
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
