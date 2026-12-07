import { $, pulseClass } from "./dom.js";
import { closeAllScreens, getDemoCycleSteps, getRegisteredScreens, isAnyRegisteredScreenOpen } from "./screens.js";

export const DEMO_INTERVAL_MS = 30_000;
const TRIGGER_GUARD_MS = 250;

let active = false;
let sessionId = 0;
let stepTimer = null;
let stepIndex = 0;
let startedAt = 0;
let savedFooterStatus = null;
let keyHandler = null;

export function isDemoMode() {
  return active;
}

function clearStepTimer() {
  if (stepTimer) {
    clearTimeout(stepTimer);
    stepTimer = null;
  }
}

function removeExitShield() {
  const shield = $("#demo-exit-shield");
  if (shield) shield.remove();
}

function createExitShield() {
  removeExitShield();
  const shield = document.createElement("div");
  shield.id = "demo-exit-shield";
  shield.className = "demo-exit-shield";
  shield.setAttribute("role", "button");
  shield.setAttribute("tabindex", "0");
  shield.setAttribute("aria-label", "Exit Demo Mode");
  shield.innerHTML = `<span class="demo-exit-pill">DEMO MODE · TAP ANYWHERE TO EXIT</span>`;
  shield.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (performance.now() - startedAt < TRIGGER_GUARD_MS) return;
    stopDemoMode();
  });
  document.body.appendChild(shield);
}

async function showStep(index, currentSession) {
  if (!active || currentSession !== sessionId) return;
  const steps = getDemoCycleSteps();
  if (!steps.length) return;
  const normalizedIdx = ((index % steps.length) + steps.length) % steps.length;
  stepIndex = normalizedIdx;
  const step = steps[normalizedIdx];

  if (step.isHome) {
    closeAllScreens(false);
  } else {
    closeAllScreens(true);
    try {
      await step.open();
    } catch {
      // Keep demo cycle resilient if an individual screen fails to load
    }
  }

  if (!active || currentSession !== sessionId) return;
  clearStepTimer();
  stepTimer = setTimeout(() => {
    void showStep(stepIndex + 1, currentSession);
  }, DEMO_INTERVAL_MS);
}

export function startDemoMode() {
  if (active) return;
  active = true;
  sessionId += 1;
  const currentSession = sessionId;
  startedAt = performance.now();
  stepIndex = 0;

  document.documentElement.classList.add("lcars-demo-mode");
  const footerStatus = $("#footer-status");
  if (footerStatus) {
    savedFooterStatus = footerStatus.textContent;
    footerStatus.textContent = "DEMO MODE";
  }

  createExitShield();

  keyHandler = (event) => {
    if (!active) return;
    if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      stopDemoMode();
    }
  };
  document.addEventListener("keydown", keyHandler, true);

  void showStep(0, currentSession);
}

export function stopDemoMode() {
  if (!active) return;
  active = false;
  sessionId += 1;
  clearStepTimer();

  if (keyHandler) {
    document.removeEventListener("keydown", keyHandler, true);
    keyHandler = null;
  }

  removeExitShield();
  document.documentElement.classList.remove("lcars-demo-mode");

  const footerStatus = $("#footer-status");
  if (footerStatus && savedFooterStatus !== null) {
    footerStatus.textContent = savedFooterStatus;
    savedFooterStatus = null;
  }

  const anyOpen = isAnyRegisteredScreenOpen();
  for (const screen of getRegisteredScreens()) {
    if (anyOpen && screen.isOpen?.()) {
      screen.close(false);
    } else {
      screen.close(true);
    }
  }
}

export function initDemoMode(triggerSelector = "#demo-mode-trigger") {
  const trigger = $(triggerSelector);
  if (!trigger) return;
  const activate = (event) => {
    event.stopPropagation();
    pulseClass(trigger, "lcars-btn-ack");
    startDemoMode();
  };
  trigger.addEventListener("click", activate);
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(event);
    }
  });
}
