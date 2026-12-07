import { buildLcarsHeaderClock, escapeHtml } from "./dom.js";
import { buildLcarsNavRail, isAnyRegisteredScreenOpen } from "./screens.js";

export * from "./transitions.js";

export function hasOpenModal() {
  return isAnyRegisteredScreenOpen();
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
  const frameCls = frameClass ? `shuttle-lcars-frame ${escapeHtml(frameClass)}` : "shuttle-lcars-frame";
  const topElbowCls = elbowTopClass ? `lcars-elbow-top ${escapeHtml(elbowTopClass)}` : "lcars-elbow-top";
  const bottomElbowCls = elbowBottomClass ? `lcars-elbow-bottom ${escapeHtml(elbowBottomClass)}` : "lcars-elbow-bottom";
  const subRule =
    subRuleHtml ||
    `<div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
      <span class="sub-seg seg-amber" style="flex:0.8"></span>
      <span class="sub-seg seg-peach" style="flex:0.4"></span>
      <span class="sub-seg seg-sky" style="flex:1.3"></span>
      <span class="sub-seg seg-lilac" style="flex:0.5"></span>
    </div>`;
  const bodyIdAttr = bodyId ? ` id="${escapeHtml(bodyId)}"` : "";
  const bodyClsAttr = bodyClass ? `shuttle-body ${escapeHtml(bodyClass)}` : "shuttle-body";
  const closeAttr = closeId ? ` id="${escapeHtml(closeId)}"` : "";

  return `
    <div class="${frameCls}">
      <div class="${topElbowCls}" aria-hidden="true">
        <span class="rail-code">${escapeHtml(elbowTop)}</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">${titleHtml}</h2>
          <div class="route-map-stats">${statsHtml}</div>
          <span class="panel-lozenge right ${escapeHtml(lozengeClass)}" aria-hidden="true"></span>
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
        <span class="rail-code">${escapeHtml(elbowBottom)}</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg ${escapeHtml(footerSegClass)}"></span>
        <span class="foot-label">${escapeHtml(footerLabel)}</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">${escapeHtml(footerStatus)}</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
}
