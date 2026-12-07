import { $, escapeHtml, pulseClass, updateClock } from "./js/core/dom.js";
import { initDemoMode, stopDemoMode } from "./js/core/demo.js";
import { hasOpenModal } from "./js/core/modal.js";
import { hydrateLcarsRails, switchToScreen } from "./js/core/screens.js";
import { initWakeWord, pauseWakeWord, resumeWakeWord } from "./js/core/wakeword.js";
import { initCalendarPanel, loadCalendar, shiftView, weatherDateForState } from "./js/panels/calendar.js";
import { initAirspacePanel } from "./js/panels/airspace.js";
import { loadDriving } from "./js/panels/driving.js";
import { loadHomeControls } from "./js/panels/homeControls.js";
import { loadTransport, scheduleCommuteRotation, setCommuteSlide } from "./js/panels/transit.js";
import { getLoadedVehicles, isShuttleModalOpen, loadVehicles, openShuttleByIndex, toggleNextShuttle } from "./js/panels/vehicles.js";
import { initWeatherPanel, loadWeather } from "./js/panels/weather.js";
import { initZenModal, openZenModal, preloadZenIframe } from "./js/panels/zen.js";

// Pull-down reload gesture for iPad kiosk mode
let pullStartY = null;
document.addEventListener("touchstart", (event) => {
  if (event.touches.length === 1 && event.touches[0].clientY <= 32 && window.scrollY === 0) {
    pullStartY = event.touches[0].clientY;
  }
}, { passive: true });
document.addEventListener("touchend", (event) => {
  if (pullStartY !== null && event.changedTouches.length === 1 && event.changedTouches[0].clientY - pullStartY >= 96) {
    window.location.reload();
  }
  pullStartY = null;
}, { passive: true });

// Keyboard navigation for calendar when no modal is open
document.addEventListener("keydown", (event) => {
  if (hasOpenModal()) return;
  if (event.key === "ArrowLeft") shiftView(-1);
  if (event.key === "ArrowRight") shiftView(1);
});

// Clock tap on any screen refreshes full dashboard
document.addEventListener("click", (event) => {
  if (event.target.closest(".clock")) {
    window.location.reload();
  }
});
document.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.closest?.(".clock")) {
    event.preventDefault();
    window.location.reload();
  }
});

// iPhone PADD responsive tab controller
function detectIphoneMode() {
  const uaIphone = /iPhone/i.test(navigator.userAgent) && !/iPad/i.test(navigator.userAgent);
  const narrowPhone = window.matchMedia("(max-width: 600px)").matches;
  const isIphone = uaIphone || narrowPhone;
  document.documentElement.classList.toggle("is-iphone", isIphone);
  return isIphone;
}

const IPHONE_TAB_ORDER = ["calendar", "commute", "env", "vehicles"];
let activeIphoneTabIdx = 0;

function setIphoneTab(tabName, animate = false) {
  const nextIdx = Math.max(0, IPHONE_TAB_ORDER.indexOf(tabName));
  const dirClass = nextIdx >= activeIphoneTabIdx ? "lcars-tab-from-right" : "lcars-tab-from-left";
  activeIphoneTabIdx = nextIdx;
  document.documentElement.dataset.iphoneTab = tabName;
  document.querySelectorAll(".iphone-tab").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    if (animate && active) pulseClass(btn, "lcars-btn-ack");
  });
  const targetPanel =
    tabName === "calendar"
      ? $("#calendar-panel")
      : tabName === "commute"
        ? $(".side-panel")
        : tabName === "env"
          ? $("#home-controls-panel")
          : $("#ev-panel");
  if (targetPanel) {
    targetPanel.classList.remove("lcars-tab-from-right", "lcars-tab-from-left", "lcars-enter");
    void targetPanel.offsetWidth;
    targetPanel.classList.add("lcars-enter", dirClass);
  }
}

detectIphoneMode();
setIphoneTab("calendar");
window.addEventListener("resize", detectIphoneMode);
document.querySelectorAll(".iphone-tab").forEach((btn) => {
  btn.addEventListener("click", () => setIphoneTab(btn.dataset.tab, true));
});

// Initialize interactive panels & modals
hydrateLcarsRails();
initDemoMode();

function closeOpsPopout() {
  const pop = $("#ops-shuttle-popout");
  if (pop) pop.remove();
}

function openOpsPopout(anchorBtn) {
  closeOpsPopout();
  const vehicles = getLoadedVehicles();
  if (!vehicles.length) return;

  const rect = anchorBtn.getBoundingClientRect();
  const pop = document.createElement("div");
  pop.id = "ops-shuttle-popout";
  pop.className = "ops-shuttle-popout";
  pop.setAttribute("role", "menu");
  pop.setAttribute("aria-label", "Select shuttle");
  pop.style.left = `${Math.round(rect.right + 6)}px`;
  pop.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
  pop.innerHTML = vehicles
    .map((ev, idx) => {
      const pct = Number.isFinite(ev.battery) ? `${Math.round(ev.battery)}%` : "—";
      return `
        <button type="button" class="ops-popout-btn" data-shuttle-idx="${idx}" role="menuitem">
          <span class="ops-popout-name">${escapeHtml(String(ev.name || "").toUpperCase())}</span>
          <span class="ops-popout-pct">${escapeHtml(pct)}</span>
        </button>
      `;
    })
    .join("");

  pop.addEventListener("click", (event) => {
    const choice = event.target.closest(".ops-popout-btn[data-shuttle-idx]");
    if (!choice) return;
    event.stopPropagation();
    const idx = Number(choice.dataset.shuttleIdx);
    closeOpsPopout();
    openShuttleByIndex(idx);
  });

  document.body.appendChild(pop);
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeOpsPopout();
});

document.addEventListener("click", (event) => {
  const btn = event.target.closest(".rail-nav-btn[data-screen]");
  if (!btn) {
    if (!event.target.closest("#ops-shuttle-popout")) {
      closeOpsPopout();
    }
    return;
  }

  pulseClass(btn, "lcars-btn-ack");
  const screenId = btn.dataset.screen;

  if (screenId === "shuttles") {
    if (isShuttleModalOpen()) {
      closeOpsPopout();
      toggleNextShuttle();
    } else if ($("#ops-shuttle-popout")) {
      closeOpsPopout();
    } else {
      openOpsPopout(btn);
    }
    return;
  }

  closeOpsPopout();
  if (screenId === "home" && !hasOpenModal()) {
    $(".view-button[data-view='agenda']")?.click();
    return;
  }
  switchToScreen(screenId);
});
initAirspacePanel();
initZenModal({
  onBeforeOpen: () => pauseWakeWord(),
  onAfterClose: () => resumeWakeWord(),
});
initWakeWord({
  onArm: () => preloadZenIframe(),
  onWake: () => {
    stopDemoMode();
    openZenModal({ handsFree: true });
  },
});
initWeatherPanel(weatherDateForState);
initCalendarPanel({ onDateChange: () => loadWeather() });

// Initial load & polling cadence
updateClock();
loadCalendar();
loadWeather();
setCommuteSlide("transport", false);
scheduleCommuteRotation();
loadTransport();
loadDriving();
loadHomeControls();
loadVehicles();

setInterval(updateClock, 1000);
setInterval(loadCalendar, 5 * 60 * 1000);
setInterval(loadWeather, 15 * 60 * 1000);
setInterval(loadTransport, 60 * 1000);
setInterval(loadDriving, 5 * 60 * 1000);
setInterval(() => loadHomeControls(false), 30 * 1000);
setInterval(loadVehicles, 30 * 1000);
