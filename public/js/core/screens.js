import { SCREEN_CLOSE_MS, beginScreenSwitch, cancelScreenSwitch } from "./transitions.js";

const screenMap = new Map();
let nextSeq = 0;
let pendingSwitchTimer = null;

function clearPendingSwitch() {
  if (pendingSwitchTimer) {
    clearTimeout(pendingSwitchTimer);
    pendingSwitchTimer = null;
  }
}

/**
 * Registers (or replaces by id) a screen definition in the central registry.
 * @param {object} def
 * @param {string} def.id
 * @param {string} def.label
 * @param {number} [def.order=100]
 * @param {boolean} [def.demo=true]
 * @param {() => boolean} [def.isOpen]
 * @param {() => void | Promise<void>} [def.open]
 * @param {(immediate?: boolean) => void} def.close
 * @param {() => Array<{ key: string, label: string, open: () => void | Promise<void> }>} [def.getDemoSteps]
 */
export function registerScreen(def) {
  if (!def || typeof def.id !== "string" || !def.id.trim()) {
    throw new Error("registerScreen requires a non-empty string id");
  }
  if (typeof def.label !== "string" || !def.label.trim()) {
    throw new Error(`registerScreen(${def.id}) requires a non-empty string label`);
  }
  if (typeof def.close !== "function") {
    throw new Error(`registerScreen(${def.id}) requires a close(immediate) function`);
  }

  const existing = screenMap.get(def.id);
  const seq = existing ? existing.seq : nextSeq++;
  const entry = {
    id: def.id,
    label: def.label,
    order: Number.isFinite(def.order) ? def.order : 100,
    demo: def.demo !== false,
    isOpen: typeof def.isOpen === "function" ? def.isOpen : undefined,
    open: typeof def.open === "function" ? def.open : undefined,
    close: def.close,
    getDemoSteps: typeof def.getDemoSteps === "function" ? def.getDemoSteps : undefined,
    seq,
  };
  screenMap.set(def.id, entry);
  return entry;
}

/**
 * Returns registered screens sorted by order ascending, then registration sequence.
 */
export function getRegisteredScreens() {
  return [...screenMap.values()].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.seq - b.seq;
  });
}

/**
 * Returns true if any registered screen currently reports itself as open.
 */
export function isAnyRegisteredScreenOpen() {
  for (const screen of screenMap.values()) {
    if (screen.isOpen?.()) return true;
  }
  return false;
}

/**
 * Closes every registered screen.
 */
export function closeAllScreens(immediate = false) {
  for (const screen of getRegisteredScreens()) {
    screen.close(immediate);
  }
}

/**
 * Resolves all demo-eligible registered screens into a flat ordered cycle ending at HOME.
 */
export function getDemoCycleSteps() {
  const steps = [];
  for (const screen of getRegisteredScreens()) {
    if (!screen.demo) continue;
    if (screen.getDemoSteps) {
      const subSteps = screen.getDemoSteps() || [];
      for (const sub of subSteps) {
        if (!sub || typeof sub.open !== "function") continue;
        steps.push({
          id: screen.id,
          key: sub.key || `${screen.id}:${sub.label || steps.length}`,
          label: sub.label || screen.label,
          isHome: false,
          open: sub.open,
        });
      }
    } else if (screen.open) {
      steps.push({
        id: screen.id,
        key: screen.id,
        label: screen.label,
        isHome: false,
        open: screen.open,
      });
    }
  }
  steps.push({
    id: "home",
    key: "home",
    label: "HOME",
    isHome: true,
    open: () => {},
  });
  return steps;
}

export const NAV_RAIL_ITEMS = [
  { id: "home", code: "CAL-01", color: "seg-amber", title: "Home / Calendar" },
  { id: "weather", code: "MET-06", color: "seg-sky", title: "Weather Forecast" },
  { id: "airspace", code: "AIR-09", color: "seg-lilac", title: "Airspace & NCL Radar" },
  { id: "life-support", code: "ENG-04", color: "seg-coral", title: "Engineering & Life Support" },
  { id: "shuttles", code: "OPS-12", color: "seg-blue", title: "Shuttles" },
  { id: "zen", code: "ZEN-07", color: "seg-peach", title: "Project Zen" },
];

/**
 * Builds the inner button markup for the shared LCARS vertical navigation rail.
 */
export function buildLcarsNavButtons(activeId = "home") {
  return NAV_RAIL_ITEMS.map((item) => {
    const activeCls = item.id === activeId ? " is-active" : "";
    const ariaCur = item.id === activeId ? ' aria-current="page"' : "";
    return `<button type="button" class="rail-block rail-nav-btn ${item.color}${activeCls}" data-screen="${item.id}" title="${item.title}"${ariaCur}><span>${item.code}</span></button>`;
  }).join("");
}

/**
 * Builds the shared LCARS vertical navigation rail markup for any full-screen view.
 */
export function buildLcarsNavRail(activeId = "home") {
  return `<nav class="lcars-rail" aria-label="LCARS screen navigation">${buildLcarsNavButtons(activeId)}</nav>`;
}

/**
 * Hydrates static <nav class="lcars-rail" data-active-screen="..."> shells from NAV_RAIL_ITEMS.
 */
export function hydrateLcarsRails(root = document) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll("nav.lcars-rail[data-active-screen]").forEach((nav) => {
    nav.innerHTML = buildLcarsNavButtons(nav.dataset.activeScreen || "home");
  });
}

/**
 * Opens a registered screen by id (or its first demo step for multi-instance screens).
 */
export function openScreenById(id) {
  const screen = screenMap.get(id);
  if (!screen) return false;
  if (screen.open) {
    void screen.open();
    return true;
  }
  if (screen.getDemoSteps) {
    const steps = screen.getDemoSteps() || [];
    if (steps[0]?.open) {
      void steps[0].open();
      return true;
    }
  }
  return false;
}

/**
 * Rolls up any currently open screen before invoking openFn(), keeping Home cards rolled up.
 */
export function switchWithRollup(openFn, { immediate = false } = {}) {
  clearPendingSwitch();
  if (isAnyRegisteredScreenOpen()) {
    beginScreenSwitch();
    if (!immediate) {
      closeAllScreens(false);
      pendingSwitchTimer = setTimeout(() => {
        pendingSwitchTimer = null;
        openFn();
      }, SCREEN_CLOSE_MS);
      return true;
    }
    closeAllScreens(true);
  }
  openFn();
  return true;
}

/**
 * Switches cleanly from any screen (or Home) to the requested target screen or Home.
 */
export function switchToScreen(id, { immediate = false } = {}) {
  clearPendingSwitch();
  if (id === "home") {
    cancelScreenSwitch();
    closeAllScreens(false);
    return true;
  }
  const target = screenMap.get(id);
  if (!target) return false;
  if (target.isOpen?.()) return false;
  return switchWithRollup(() => openScreenById(id), { immediate });
}

/**
 * Clears all registered screens (intended for unit tests).
 */
export function clearRegisteredScreens() {
  clearPendingSwitch();
  screenMap.clear();
  nextSeq = 0;
}
