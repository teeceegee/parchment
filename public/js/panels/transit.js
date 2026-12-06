import { $, escapeHtml, pulseClass } from "../core/dom.js";

const COMMUTE_ROTATE_MS = 30000;

const WALK_TO_STATION_MINS = 10;

const transportState = {
  initialized: false,
  prevOrder: [],
  prevMap: new Map(),
};

function formatTransitClock(value) {
  if (!value) return "—";
  if (/^\d{1,2}:\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : formatDate(d, { hour: "2-digit", minute: "2-digit", hour12: false });
}

function minutesFromNow(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!match) return null;
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const targetMins = Number(match[1]) * 60 + Number(match[2]);
  let diff = targetMins - nowMins;
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return diff;
}

function normalizeDestination(dest, mode) {
  const raw = String(dest || "").trim();
  if (/^st\.?\s*james\b/i.test(raw)) return "Coast";
  if (/^south\s+shields\b/i.test(raw)) return "Newcastle";
  return raw || (mode === "train" ? "Newcastle" : "");
}

function parseDeparture(item, mode) {
  const sched = formatTransitClock(item.scheduled_time);
  const rawExp = String(item.expected_time || "").trim();
  const statusRaw = String(item.status || "").toUpperCase();
  const isCancelled = statusRaw === "CANCELLED";
  const isOnTimeText = /^on\s*time$/i.test(rawExp);
  const isDue = /\b(due|arrived|approaching)\b/i.test(rawExp);
  const expTime = isDue ? "DUE" : isOnTimeText || !rawExp ? sched : formatTransitClock(rawExp);
  const isDelayed = !isDue && !isCancelled && (statusRaw === "DELAYED" || (expTime !== sched && expTime !== "—"));
  const showStrike = isDelayed && sched !== "—" && expTime !== "—";
  const minsAway = isDue
    ? 0
    : Number.isFinite(item.mins_away)
      ? Number(item.mins_away)
      : (minutesFromNow(expTime) ?? minutesFromNow(sched));
  const dest = normalizeDestination(item.destination, mode);
  const key = `${mode}:${item.service_id || `${dest}:${sched}`}`;
  return {
    key,
    mode,
    sched,
    expTime,
    isCancelled,
    isDue,
    isDelayed,
    showStrike,
    minsAway,
    dest,
  };
}

function departureSignature(d) {
  return `${d.dest}|${d.sched}|${d.expTime}|${d.isDelayed ? 1 : 0}|${d.isCancelled ? 1 : 0}`;
}

function renderDepartureRow(d, extraClass = "", timeFlashClass = "") {
  const timeCls = `${d.isDelayed ? " delayed" : d.isDue ? " due" : ""}${timeFlashClass ? ` ${timeFlashClass}` : ""}`;
  return `
    <div class="transit-row${extraClass ? ` ${extraClass}` : ""}" data-key="${escapeHtml(d.key)}">
      <span class="transit-bar ${d.mode}" aria-hidden="true"></span>
      <span class="transit-dest">${escapeHtml(d.dest)}</span>
      <div class="transit-times">
        ${d.showStrike ? `<span class="transit-sched struck">${escapeHtml(d.sched)}</span>` : ""}
        ${d.isCancelled ? '<span class="transit-cancelled">CANCELLED</span>' : `<span class="transit-time${timeCls}">${escapeHtml(d.expTime)}</span>`}
      </div>
    </div>
  `;
}

function renderTransport(data) {
  const container = $("#transport-body");
  if (!container) return;

  const transit = data?.transit;
  const metro = (transit?.metro_departures || []).map((item) => parseDeparture(item, "metro"));
  const trains = (transit?.train_departures || []).map((item) => parseDeparture(item, "train"));
  const alerts = Array.isArray(transit?.alerts) ? transit.alerts : [];

  const reachable = [...metro, ...trains]
    .filter((d) => !d.isDue && d.minsAway !== null && d.minsAway >= WALK_TO_STATION_MINS && d.minsAway <= WALK_TO_STATION_MINS + 60)
    .sort((a, b) => (a.minsAway ?? 999) - (b.minsAway ?? 999))
    .slice(0, 6);

  const nextOrder = reachable.map((d) => d.key);
  const nextMap = new Map(reachable.map((d) => [d.key, departureSignature(d)]));

  if (
    transportState.initialized &&
    nextOrder.length === transportState.prevOrder.length &&
    nextOrder.every((k, i) => k === transportState.prevOrder[i] && nextMap.get(k) === transportState.prevMap.get(k))
  ) {
    return;
  }

  const prevMap = transportState.prevMap;
  const isInitial = !transportState.initialized;

  const alertHtml = alerts.length
    ? `<div class="transport-alert">${escapeHtml(typeof alerts[0] === "string" ? alerts[0] : alerts[0]?.message || alerts[0]?.text || "Service alert")}</div>`
    : "";

  const legendHtml = `
    <div class="transport-legend" aria-label="Transport modes">
      <span class="legend-item"><span class="legend-dot" style="background:var(--lcars-gold)"></span>Metro</span>
      <span class="legend-item"><span class="legend-dot" style="background:var(--lcars-sky)"></span>Northern</span>
    </div>
  `;

  const commitRender = (oldRects) => {
    const listHtml = reachable.length
      ? `<div class="transit-list">${reachable
          .map((d) => {
            const isNew = !isInitial && !prevMap.has(d.key);
            const timeChanged = !isInitial && prevMap.has(d.key) && prevMap.get(d.key) !== nextMap.get(d.key);
            const rowCls = isNew ? "lcars-row-enter" : "";
            const flashCls = timeChanged ? (d.isDelayed ? "lcars-flash-delay" : "lcars-flash-ok") : "";
            return renderDepartureRow(d, rowCls, flashCls);
          })
          .join("")}</div>`
      : `<div class="transport-empty">${escapeHtml(data?.transitError || "No reachable services in the next hour.")}</div>`;

    container.innerHTML = `${alertHtml}${listHtml}${legendHtml}`;

    if (!isInitial && oldRects.size) {
      container.querySelectorAll(".transit-row[data-key]").forEach((row) => {
        const key = row.dataset.key;
        const oldTop = oldRects.get(key);
        if (oldTop === undefined) return;
        const newTop = row.getBoundingClientRect().top;
        const deltaY = oldTop - newTop;
        if (Math.abs(deltaY) < 1) return;
        row.style.transition = "none";
        row.style.transform = `translateY(${deltaY}px)`;
        void row.offsetHeight;
        row.style.transition = "transform 260ms cubic-bezier(0.2, 0.85, 0.3, 1)";
        row.style.transform = "translateY(0)";
      });
    }

    transportState.initialized = true;
    transportState.prevOrder = nextOrder;
    transportState.prevMap = nextMap;
  };

  if (!isInitial) {
    if (commuteState.active === "transport") {
      pulseClass($("#commute-bar"), "lcars-sweep");
      pulseClass($("#rail-trn"), "lcars-pulse");
    }

    const oldRects = new Map();
    const exitingRows = [];
    container.querySelectorAll(".transit-row[data-key]").forEach((row) => {
      const key = row.dataset.key;
      oldRects.set(key, row.getBoundingClientRect().top);
      if (!nextMap.has(key)) exitingRows.push(row);
    });
    if (exitingRows.length) {
      exitingRows.forEach((row) => row.classList.add("lcars-row-exit"));
      setTimeout(() => commitRender(oldRects), 190);
      return;
    }
    commitRender(oldRects);
    return;
  }

  commitRender(new Map());
}

export async function loadTransport() {
  try {
    const response = await fetch("/api/commute");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    renderTransport(await response.json());
  } catch {
    const container = $("#transport-body");
    if (container && !transportState.initialized) {
      container.innerHTML = '<p class="panel-placeholder">Transport data temporarily unavailable.</p>';
    }
  }
}

export const commuteState = {
  active: "transport",
  drivingLabel: "FROM HOME",
  timer: null,
};

export function setCommuteSlide(mode, animate = true) {
  commuteState.active = mode;
  const isTransport = mode === "transport";
  const transportEl = $("#transport-body");
  const drivingEl = $("#driving-body");
  if (transportEl) transportEl.hidden = !isTransport;
  if (drivingEl) drivingEl.hidden = isTransport;

  const heading = $("#commute-heading");
  const pill = $("#commute-pill");
  const capLeft = $("#commute-cap-left");
  const bar = $("#commute-bar");
  const fill = $("#commute-cycle-fill");

  if (heading) heading.textContent = isTransport ? "TRANSPORT" : "DRIVING";
  if (pill) {
    pill.textContent = isTransport ? "NORTHUMBERLAND PARK" : commuteState.drivingLabel;
    pill.className = `period-pill ${isTransport ? "seg-lilac-text" : "seg-coral-text"}`;
  }
  if (capLeft) capLeft.className = `panel-lozenge left ${isTransport ? "seg-lilac" : "seg-coral"}`;
  if (bar) bar.className = `panel-lozenge right ${isTransport ? "seg-lilac" : "seg-coral"}`;

  if (fill) {
    fill.classList.remove("running");
    fill.style.background = isTransport ? "var(--lcars-lilac)" : "var(--lcars-coral)";
    void fill.offsetWidth;
    fill.classList.add("running");
  }

  if (animate) {
    pulseClass(pill, "lcars-ack");
    pulseClass(bar, "lcars-sweep");
    pulseClass($("#rail-trn"), "lcars-pulse");
    pulseClass(isTransport ? transportEl : drivingEl, "lcars-enter");
  }
}

export function scheduleCommuteRotation() {
  if (commuteState.timer) clearInterval(commuteState.timer);
  commuteState.timer = setInterval(() => {
    if ($("#route-map-modal")) return;
    setCommuteSlide(commuteState.active === "transport" ? "driving" : "transport", true);
  }, COMMUTE_ROTATE_MS);
}

const commuteToggle = $("#commute-toggle");
if (commuteToggle) {
  const toggleSlide = () => {
    setCommuteSlide(commuteState.active === "transport" ? "driving" : "transport", true);
    scheduleCommuteRotation();
  };
  commuteToggle.addEventListener("click", toggleSlide);
  commuteToggle.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleSlide();
    }
  });
}
