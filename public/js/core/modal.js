import { buildLcarsHeaderClock } from "./dom.js";
import { buildLcarsNavRail, isAnyRegisteredScreenOpen } from "./screens.js";

export const CARD_ROLLUP_DELAY_MS = 340;
export const SCREEN_CLOSE_MS = 380;

let unrollTimer = null;
let screenSwitching = false;

export function beginScreenSwitch() {
  screenSwitching = true;
}

export function cancelScreenSwitch() {
  screenSwitching = false;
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
  return isAnyRegisteredScreenOpen();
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
    if (!screenSwitching) {
      unrollMainCards();
    }
  }, SCREEN_CLOSE_MS);
}

/**
 * Builds the shared LCARS full-screen modal frame (elbows, header, clock, sub-rule, rail, body, footer).
 */
export function buildLcarsModalFrame({
  frameClass = "",
  elbowTop = "LCARS 47",
  elbowTopClass = "",
  titleHtml = "",
  statsHtml = "",
  lozengeClass = "seg-amber",
  closeId = "",
  subRuleHtml = "",
  activeScreen = "home",
  bodyTag = "div",
  bodyClass = "",
  bodyId = "",
  bodyHtml = "",
  elbowBottom = "NCC-1701",
  elbowBottomClass = "",
  footerLabel = "LCARS TELEMETRY",
  footerStatus = "SYS ONLINE",
  footerSegClass = "seg-lilac",
} = {}) {
  const frameCls = frameClass ? `shuttle-lcars-frame ${frameClass}` : "shuttle-lcars-frame";
  const topElbowCls = elbowTopClass ? `lcars-elbow-top ${elbowTopClass}` : "lcars-elbow-top";
  const bottomElbowCls = elbowBottomClass ? `lcars-elbow-bottom ${elbowBottomClass}` : "lcars-elbow-bottom";
  const subRule =
    subRuleHtml ||
    `<div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
      <span class="sub-seg seg-amber" style="flex:0.8"></span>
      <span class="sub-seg seg-peach" style="flex:0.4"></span>
      <span class="sub-seg seg-sky" style="flex:1.3"></span>
      <span class="sub-seg seg-lilac" style="flex:0.5"></span>
    </div>`;
  const bodyIdAttr = bodyId ? ` id="${bodyId}"` : "";
  const bodyClsAttr = bodyClass ? `shuttle-body ${bodyClass}` : "shuttle-body";
  const closeAttr = closeId ? ` id="${closeId}"` : "";

  return `
    <div class="${frameCls}">
      <div class="${topElbowCls}" aria-hidden="true">
        <span class="rail-code">${elbowTop}</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">${titleHtml}</h2>
          <div class="route-map-stats">${statsHtml}</div>
          <span class="panel-lozenge right ${lozengeClass}" aria-hidden="true"></span>
          ${buildLcarsHeaderClock()}
          <button type="button" class="route-map-close"${closeAttr}>CLOSE</button>
        </div>
        ${subRule}
      </header>

      ${buildLcarsNavRail(activeScreen)}

      <${bodyTag} class="${bodyClsAttr}"${bodyIdAttr}>
        ${bodyHtml}
      </${bodyTag}>

      <div class="${bottomElbowCls}" aria-hidden="true">
        <span class="rail-code">${elbowBottom}</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg ${footerSegClass}"></span>
        <span class="foot-label">${footerLabel}</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">${footerStatus}</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
}
