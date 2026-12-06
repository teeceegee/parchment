import { $ } from "./dom.js";

export const LCARS_MODAL_CLOSE_MS = 260;

export function hasOpenModal() {
  const zenModal = $("#zen-modal");
  const zenOpen = Boolean(zenModal && !zenModal.hidden && !zenModal.classList.contains("lcars-modal-closing"));
  const routeModal = $("#route-map-modal");
  const shuttleModal = $("#shuttle-modal");
  const weatherModal = $("#weather-modal");
  return Boolean(
    zenOpen ||
      (routeModal && !routeModal.classList.contains("lcars-modal-closing")) ||
      (shuttleModal && !shuttleModal.classList.contains("lcars-modal-closing")) ||
      (weatherModal && !weatherModal.classList.contains("lcars-modal-closing"))
  );
}

export function syncBackdropRecedeState() {
  document.documentElement.classList.toggle("lcars-modal-open", hasOpenModal());
}

/**
 * Sets CSS --origin-x / --origin-y on a modal so it expands from and shrinks back
 * toward the exact card or button the user tapped.
 */
export function applyModalOrigin(modal, triggerEl) {
  if (!modal) return;
  let ox = "50%";
  let oy = "50%";
  if (triggerEl && typeof triggerEl.getBoundingClientRect === "function") {
    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    if (rect.width > 0 && rect.height > 0) {
      const cx = Math.max(8, Math.min(92, ((rect.left + rect.width / 2) / vw) * 100));
      const cy = Math.max(8, Math.min(92, ((rect.top + rect.height / 2) / vh) * 100));
      ox = `${cx.toFixed(1)}%`;
      oy = `${cy.toFixed(1)}%`;
    }
  }
  modal.style.setProperty("--origin-x", ox);
  modal.style.setProperty("--origin-y", oy);
}

/**
 * Collapses a modal with the dynamic shrink-back animation before invoking onDone.
 */
export function closeModalWithCollapse(modal, { immediate = false, onDone } = {}) {
  if (!modal) {
    syncBackdropRecedeState();
    onDone?.();
    return null;
  }
  if (immediate) {
    modal.classList.remove("lcars-modal-closing");
    onDone?.();
    syncBackdropRecedeState();
    return null;
  }
  if (modal.classList.contains("lcars-modal-closing")) return null;
  modal.classList.add("lcars-modal-closing");
  syncBackdropRecedeState();
  return setTimeout(() => {
    modal.classList.remove("lcars-modal-closing");
    onDone?.();
    syncBackdropRecedeState();
  }, LCARS_MODAL_CLOSE_MS);
}
