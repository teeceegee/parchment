import { $ } from "./dom.js";

export const LCARS_MODAL_CLOSE_MS = 155;

export function hasOpenModal() {
  const zenModal = $("#zen-modal");
  const zenOpen = Boolean(zenModal && !zenModal.hidden);
  return Boolean(zenOpen || $("#route-map-modal") || $("#shuttle-modal") || $("#weather-modal"));
}

/**
 * Collapses a modal with the TNG 4-step bus-collapse animation before invoking onDone.
 */
export function closeModalWithCollapse(modal, { immediate = false, onDone } = {}) {
  if (!modal) {
    onDone?.();
    return null;
  }
  if (immediate) {
    onDone?.();
    return null;
  }
  if (modal.classList.contains("lcars-modal-closing")) return null;
  modal.classList.add("lcars-modal-closing");
  return setTimeout(() => {
    modal.classList.remove("lcars-modal-closing");
    onDone?.();
  }, LCARS_MODAL_CLOSE_MS);
}
