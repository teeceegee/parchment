const screenMap = new Map();
let nextSeq = 0;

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
 * Clears all registered screens (intended for unit tests).
 */
export function clearRegisteredScreens() {
  screenMap.clear();
  nextSeq = 0;
}
