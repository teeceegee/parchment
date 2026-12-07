import { $ } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";

let zenOpenTimer = null;

export function openZenModal() {
  const modal = $("#zen-modal");
  const iframe = $("#zen-iframe");
  if (!modal || !iframe) return;
  if (zenOpenTimer) {
    clearTimeout(zenOpenTimer);
    zenOpenTimer = null;
  }
  if (!iframe.src && iframe.dataset.src) {
    iframe.src = iframe.dataset.src;
  }
  rollupMainCards();
  zenOpenTimer = setTimeout(() => {
    zenOpenTimer = null;
    modal.classList.remove("lcars-screen-closing");
    modal.classList.add("lcars-screen-slidein");
    modal.hidden = false;
    $("#zen-modal-close")?.focus();
  }, CARD_ROLLUP_DELAY_MS);
}

export function closeZenModal(immediate = false) {
  if (zenOpenTimer) {
    clearTimeout(zenOpenTimer);
    zenOpenTimer = null;
  }
  const modal = $("#zen-modal");
  if (!modal || modal.hidden) return;
  closeScreenWithRollup(modal, {
    immediate: immediate === true,
    onDone: () => {
      modal.hidden = true;
    },
  });
}

export function initZenModal() {
  $("#zen-button")?.addEventListener("click", openZenModal);
  $("#zen-modal-close")?.addEventListener("click", () => closeZenModal());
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

registerScreen({
  id: "zen",
  label: "PROJECT ZEN",
  order: 50,
  demo: false,
  open: () => openZenModal(),
  close: closeZenModal,
  isOpen: () => {
    const m = $("#zen-modal");
    return Boolean(m && !m.hidden && !m.classList.contains("lcars-screen-closing"));
  },
});
