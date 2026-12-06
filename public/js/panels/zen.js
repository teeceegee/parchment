import { $, pulseClass } from "../core/dom.js";
import { applyModalOrigin, closeModalWithCollapse, syncBackdropRecedeState } from "../core/modal.js";

let zenCloseTimer = null;

export function openZenModal() {
  const modal = $("#zen-modal");
  const iframe = $("#zen-iframe");
  if (!modal || !iframe) return;
  if (zenCloseTimer) {
    clearTimeout(zenCloseTimer);
    zenCloseTimer = null;
  }
  if (!iframe.src && iframe.dataset.src) {
    iframe.src = iframe.dataset.src;
  }
  applyModalOrigin(modal, $("#zen-button"));
  modal.classList.remove("lcars-modal-closing");
  modal.hidden = false;
  syncBackdropRecedeState();
  pulseClass(modal.querySelector(".zen-lcars-frame"), "lcars-frame-poweron");
  $("#zen-modal-close")?.focus();
}

export function closeZenModal() {
  const modal = $("#zen-modal");
  if (!modal || modal.hidden) return;
  zenCloseTimer = closeModalWithCollapse(modal, {
    onDone: () => {
      modal.hidden = true;
      zenCloseTimer = null;
    },
  });
}

export function initZenModal() {
  $("#zen-button")?.addEventListener("click", openZenModal);
  $("#zen-modal-close")?.addEventListener("click", closeZenModal);
  $("#zen-modal")?.addEventListener("click", (event) => {
    if (event.target === $("#zen-modal")) closeZenModal();
  });
  document.addEventListener("keydown", (event) => {
    const zenModal = $("#zen-modal");
    if (zenModal && !zenModal.hidden && event.key === "Escape") {
      closeZenModal();
    }
  });
}
