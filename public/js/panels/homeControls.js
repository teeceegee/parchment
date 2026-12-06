import { $, escapeHtml, pulseClass } from "../core/dom.js";
import { openLifeSupportModal } from "./lifeSupport.js";

const HOME_CONTROL_SCRIPTS = [
  { id: "script.extension_evening", label: "EXTENSION", accent: "var(--lcars-amber)" },
  { id: "script.living_room_calm", label: "LIVING ROOM", accent: "var(--lcars-lilac)" },
  { id: "script.cabinets_dim", label: "KITCHEN", accent: "var(--lcars-sky)" },
];

const EXTRA_HOME_ROOM_IDS = new Set(["office", "study"]);

const homeControlsState = {
  rooms: [],
  boilerHeating: false,
  activeScenes: new Set(),
  showExtraRooms: false,
  initialized: false,
  draggingRoom: null,
  lastCommitAt: 0,
};

const HC_TEMP_MIN = 12;
const HC_TEMP_MAX = 28;

function tempToPercent(temp) {
  if (!Number.isFinite(temp)) return 0;
  return Math.max(0, Math.min(100, ((temp - HC_TEMP_MIN) / (HC_TEMP_MAX - HC_TEMP_MIN)) * 100));
}

function renderHomeControls(animate = false) {
  const container = $("#home-controls-body");
  if (!container) return;
  const heading = $("#home-controls-heading");
  if (heading) {
    heading.classList.remove("is-boiler-heating");
  }
  const pill = $("#home-controls-pill");
  if (pill) {
    pill.classList.toggle("is-boiler-active", Boolean(homeControlsState.boilerHeating));
    pill.classList.toggle("is-expanded", Boolean(homeControlsState.showExtraRooms));
    pill.setAttribute("role", "button");
    pill.setAttribute("tabindex", "0");
    pill.setAttribute("aria-pressed", String(Boolean(homeControlsState.showExtraRooms)));
    pill.title = "Tap to show/hide Office & Study";
    if (!pill.dataset.bound) {
      pill.dataset.bound = "1";
      const toggleExtra = (event) => {
        event?.stopPropagation?.();
        homeControlsState.showExtraRooms = !homeControlsState.showExtraRooms;
        pulseClass(pill, "lcars-ack");
        renderHomeControls(false);
      };
      pill.addEventListener("click", toggleExtra);
      pill.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleExtra(event);
        }
      });
    }
  }
  const envBar = $("#home-controls-panel .panel-bar");
  if (envBar && !envBar.dataset.lsBound) {
    envBar.dataset.lsBound = "1";
    envBar.classList.add("is-clickable-bar");
    envBar.setAttribute("role", "button");
    envBar.setAttribute("tabindex", "0");
    envBar.title = "Open Life Support screen";
    envBar.addEventListener("click", (event) => {
      if (event.target.closest("#home-controls-pill")) return;
      openLifeSupportModal();
    });
    envBar.addEventListener("keydown", (event) => {
      if (event.target.closest("#home-controls-pill")) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openLifeSupportModal();
      }
    });
  }
  const visibleRooms = homeControlsState.showExtraRooms
    ? homeControlsState.rooms
    : homeControlsState.rooms.filter((r) => !EXTRA_HOME_ROOM_IDS.has(r.id));
  const roomsHtml = visibleRooms.map((room, idx) => {
    const curTxt = Number.isFinite(room.currentTemp) ? `${room.currentTemp.toFixed(1)}°` : "—";
    const targetVal = Number.isFinite(room.targetTemp)
      ? Math.max(HC_TEMP_MIN, Math.min(HC_TEMP_MAX, room.targetTemp))
      : 18;
    const targetTxt = Number.isFinite(room.targetTemp) ? `${room.targetTemp.toFixed(1)}°` : "—";
    const fillPct = tempToPercent(targetVal);
    const curPct = tempToPercent(room.currentTemp);
    const showCurPip = Number.isFinite(room.currentTemp);
    return `
      <div class="hc-room${room.heating ? " is-heating" : ""}" style="--hc-i:${idx}" data-room="${escapeHtml(room.id)}">
        <div class="hc-room-head">
          <span class="hc-room-name">${escapeHtml(room.label)}</span>
          <small class="hc-room-cur">${escapeHtml(curTxt)}</small>
        </div>
        <div class="hc-slider-wrap" data-room="${escapeHtml(room.id)}" role="slider" tabindex="0" aria-label="${escapeHtml(room.label)} target temperature" aria-valuemin="${HC_TEMP_MIN}" aria-valuemax="${HC_TEMP_MAX}" aria-valuenow="${targetVal}">
          <div class="hc-slider-track" aria-hidden="true">
            <div class="hc-slider-bg"></div>
            <div class="hc-slider-fill" style="height:${fillPct}%"></div>
            ${showCurPip ? `<span class="hc-slider-cur-pip" style="bottom:${curPct}%"></span>` : ""}
            <span class="hc-slider-thumb" style="bottom:clamp(13px, ${fillPct}%, calc(100% - 13px))">${escapeHtml(targetTxt)}</span>
          </div>
        </div>
      </div>
    `;
  }).join("");

  const scenesHtml = HOME_CONTROL_SCRIPTS.map((s) => {
    const isActive = homeControlsState.activeScenes.has(s.id);
    return `
      <button type="button" class="hc-scene-btn${isActive ? " is-active" : ""}" style="--scene-accent:${s.accent}" data-script="${escapeHtml(s.id)}" aria-pressed="${isActive}">
        ${escapeHtml(s.label)}
      </button>
    `;
  }).join("");

  const hasExtra = homeControlsState.showExtraRooms && visibleRooms.length > 3;
  container.innerHTML = `
    <div class="hc-rooms${hasExtra ? " has-extra" : ""}">${roomsHtml}</div>
    <div class="hc-lcars-divider" aria-hidden="true">
      <span class="hc-div-cap seg-amber"></span>
      <span class="hc-div-seg seg-peach"></span>
      <span class="hc-div-label">LIGHTING</span>
      <span class="hc-div-bar seg-lilac"></span>
      <span class="hc-div-cap end seg-sky"></span>
    </div>
    <div class="hc-scenes">${scenesHtml}</div>
  `;

  if (animate) {
    pulseClass($("#home-controls-pill"), "lcars-ack");
    pulseClass($("#home-controls-bar"), "lcars-sweep");
    pulseClass($("#rail-sys"), "lcars-pulse");
    pulseClass(container, "lcars-enter");
  }

  container.querySelectorAll(".hc-slider-wrap").forEach((slider) => {
    const roomId = slider.dataset.room;

    const updateVisuals = (val) => {
      const room = homeControlsState.rooms.find((r) => r.id === roomId);
      if (!room) return;
      room.targetTemp = val;
      room.heating = Number.isFinite(room.currentTemp) ? val > room.currentTemp : room.heating;
      slider.setAttribute("aria-valuenow", String(val));
      const row = slider.closest(".hc-room");
      if (row) {
        row.classList.toggle("is-heating", Boolean(room.heating));
        const pct = tempToPercent(val);
        const fill = row.querySelector(".hc-slider-fill");
        const thumb = row.querySelector(".hc-slider-thumb");
        if (fill) fill.style.height = `${pct}%`;
        if (thumb) {
          thumb.style.bottom = `clamp(13px, ${pct}%, calc(100% - 13px))`;
          thumb.textContent = `${val.toFixed(1)}°`;
        }
      }
    };

    const tempFromClientY = (clientY) => {
      const track = slider.querySelector(".hc-slider-track") || slider;
      const rect = track.getBoundingClientRect();
      if (!rect.height) return 18;
      const ratio = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
      const raw = HC_TEMP_MIN + ratio * (HC_TEMP_MAX - HC_TEMP_MIN);
      return Math.round(raw * 2) / 2;
    };

    const commitTemp = async (next) => {
      homeControlsState.lastCommitAt = Date.now();
      pulseClass($("#home-controls-pill"), "lcars-ack");
      try {
        const res = await fetch("/api/home-controls/temperature", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ room: roomId, temperature: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setTimeout(() => loadHomeControls(false), 1800);
      } catch {
        loadHomeControls(false);
      }
    };

    let activePointerId = null;

    slider.addEventListener("pointerdown", (event) => {
      activePointerId = event.pointerId;
      homeControlsState.draggingRoom = roomId;
      slider.setPointerCapture(event.pointerId);
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
    });

    slider.addEventListener("pointermove", (event) => {
      if (activePointerId !== event.pointerId) return;
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
    });

    const finishDrag = (event) => {
      if (activePointerId !== event.pointerId) return;
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
      activePointerId = null;
      homeControlsState.draggingRoom = null;
      commitTemp(next);
    };

    slider.addEventListener("pointerup", finishDrag);
    slider.addEventListener("pointercancel", () => {
      activePointerId = null;
      homeControlsState.draggingRoom = null;
    });

    slider.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const room = homeControlsState.rooms.find((r) => r.id === roomId);
      const cur = Number.isFinite(room?.targetTemp) ? room.targetTemp : 18;
      const delta = event.key === "ArrowUp" || event.key === "ArrowRight" ? 0.5 : -0.5;
      const next = Math.max(HC_TEMP_MIN, Math.min(HC_TEMP_MAX, cur + delta));
      updateVisuals(next);
      commitTemp(next);
    });
  });

  container.querySelectorAll(".hc-scene-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const scriptId = btn.dataset.script;
      const wasActive = homeControlsState.activeScenes.has(scriptId);
      const action = wasActive ? "off" : "on";
      if (wasActive) {
        homeControlsState.activeScenes.delete(scriptId);
        btn.classList.remove("is-active");
        btn.setAttribute("aria-pressed", "false");
      } else {
        homeControlsState.activeScenes.add(scriptId);
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
      }
      btn.classList.add("is-firing");
      pulseClass($("#home-controls-pill"), "lcars-ack");
      pulseClass($("#home-controls-bar"), "lcars-sweep");
      try {
        const res = await fetch("/api/home-controls/script", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ script: scriptId, action }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setTimeout(() => loadHomeControls(false), 2500);
      } catch {
        if (wasActive) {
          homeControlsState.activeScenes.add(scriptId);
          btn.classList.add("is-active");
          btn.setAttribute("aria-pressed", "true");
        } else {
          homeControlsState.activeScenes.delete(scriptId);
          btn.classList.remove("is-active");
          btn.setAttribute("aria-pressed", "false");
        }
      } finally {
        setTimeout(() => btn.classList.remove("is-firing"), 650);
      }
    });
  });
}

export async function loadHomeControls(animateOnFirst = true) {
  const container = $("#home-controls-body");
  if (!container) return;
  if (homeControlsState.draggingRoom || Date.now() - homeControlsState.lastCommitAt < 3000) return;
  try {
    const response = await fetch("/api/home-controls");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data.configured || !Array.isArray(data.rooms) || !data.rooms.length) {
      container.innerHTML = `<div class="ev-empty">${escapeHtml(data.error || "Home controls unavailable.")}</div>`;
      return;
    }
    homeControlsState.rooms = data.rooms;
    homeControlsState.boilerHeating = Boolean(data.boilerHeating);
    homeControlsState.activeScenes = new Set(Array.isArray(data.activeScenes) ? data.activeScenes : []);
    const shouldAnimate = !homeControlsState.initialized && animateOnFirst;
    homeControlsState.initialized = true;
    renderHomeControls(shouldAnimate);
  } catch {
    if (!homeControlsState.initialized) {
      container.innerHTML = '<div class="ev-empty">Home controls unavailable.</div>';
    }
  }
}
