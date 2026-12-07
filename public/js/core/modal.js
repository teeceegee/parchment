import { $ } from "./dom.js";
import { isAnyRegisteredScreenOpen } from "./screens.js";

export const CARD_ROLLUP_DELAY_MS = 260;
export const SCREEN_CLOSE_MS = 390;

let unrollTimer = null;
let screenSwitching = false;

export function beginScreenSwitch() {
  screenSwitching = true;
}

export function isScreenSwitching() {
  return screenSwitching;
}

export function consumeOpenDelayMs() {
  if (screenSwitching) {
    screenSwitching = false;
    return 0;
  }
  return CARD_ROLLUP_DELAY_MS;
}

export function hasOpenModal() {
  const zenModal = $("#zen-modal");
  const zenOpen = Boolean(zenModal && !zenModal.hidden && !zenModal.classList.contains("lcars-screen-closing"));
  const routeModal = $("#route-map-modal");
  const shuttleModal = $("#shuttle-modal");
  const weatherModal = $("#weather-modal");
  const lifeSupportModal = $("#life-support-modal");
  return Boolean(
    isAnyRegisteredScreenOpen() ||
      zenOpen ||
      (routeModal && !routeModal.classList.contains("lcars-screen-closing")) ||
      (shuttleModal && !shuttleModal.classList.contains("lcars-screen-closing")) ||
      (weatherModal && !weatherModal.classList.contains("lcars-screen-closing")) ||
      (lifeSupportModal && !lifeSupportModal.classList.contains("lcars-screen-closing"))
  );
}

export function rollupMainCards() {
  if (unrollTimer) {
    clearTimeout(unrollTimer);
    unrollTimer = null;
  }
  document.documentElement.classList.remove("lcars-cards-unroll");
  document.documentElement.classList.add("lcars-cards-rollup");
}

export function unrollMainCards() {
  document.documentElement.classList.remove("lcars-cards-rollup", "lcars-cards-unroll");
  void document.documentElement.offsetWidth;
  document.documentElement.classList.add("lcars-cards-unroll");
  if (unrollTimer) clearTimeout(unrollTimer);
  unrollTimer = setTimeout(() => {
    document.documentElement.classList.remove("lcars-cards-unroll");
    unrollTimer = null;
  }, 760);
}

export function clearCardRollup() {
  if (unrollTimer) {
    clearTimeout(unrollTimer);
    unrollTimer = null;
  }
  document.documentElement.classList.remove("lcars-cards-rollup", "lcars-cards-unroll");
}

/**
 * Rolls up a screen's cards before calling onDone and unrolling the main dashboard cards.
 */
export function closeScreenWithRollup(modal, { immediate = false, onDone } = {}) {
  if (!modal) {
    clearCardRollup();
    onDone?.();
    return null;
  }
  if (immediate === true) {
    modal.classList.remove("lcars-screen-slidein", "lcars-screen-closing");
    onDone?.();
    if (!screenSwitching) clearCardRollup();
    return null;
  }
  if (modal.classList.contains("lcars-screen-closing")) return null;
  modal.classList.remove("lcars-screen-slidein");
  modal.classList.add("lcars-screen-closing");
  return setTimeout(() => {
    modal.classList.remove("lcars-screen-closing");
    onDone?.();
    unrollMainCards();
  }, SCREEN_CLOSE_MS);
}
