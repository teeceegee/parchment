import { $ } from "../core/dom.js";
import { CARD_ROLLUP_DELAY_MS, closeScreenWithRollup, rollupMainCards } from "../core/modal.js";
import { registerScreen } from "../core/screens.js";

let zenOpenTimer = null;
let zenAutoCloseTimer = null;
let handsFreeSession = false;
let onBeforeOpenHook = null;
let onAfterCloseHook = null;

function postToZen(payload) {
  const iframe = $("#zen-iframe");
  if (!iframe?.contentWindow) return false;
  try {
    iframe.contentWindow.postMessage(payload, window.location.origin);
    return true;
  } catch {
    return false;
  }
}

function sendWhenIframeReady(iframe, payload) {
  if (!iframe) return;
  if (iframe.dataset.loaded === "1") {
    postToZen(payload);
    return;
  }
  const onLoad = () => {
    iframe.dataset.loaded = "1";
    postToZen(payload);
  };
  iframe.addEventListener("load", onLoad, { once: true });
}

export function preloadZenIframe() {
  const iframe = $("#zen-iframe");
  if (!iframe) return;
  if (!iframe.src && iframe.dataset.src) {
    iframe.addEventListener(
      "load",
      () => {
        iframe.dataset.loaded = "1";
        postToZen({ type: "parchment:prime-audio" });
      },
      { once: true }
    );
    iframe.src = iframe.dataset.src;
  } else if (iframe.dataset.loaded === "1") {
    postToZen({ type: "parchment:prime-audio" });
  }
}

export function openZenModal({ handsFree = false } = {}) {
  const modal = $("#zen-modal");
  const iframe = $("#zen-iframe");
  if (!modal || !iframe) return;
  if (zenOpenTimer) {
    clearTimeout(zenOpenTimer);
    zenOpenTimer = null;
  }
  if (zenAutoCloseTimer) {
    clearTimeout(zenAutoCloseTimer);
    zenAutoCloseTimer = null;
  }

  onBeforeOpenHook?.();
  handsFreeSession = Boolean(handsFree);

  if (!iframe.src && iframe.dataset.src) {
    iframe.addEventListener(
      "load",
      () => {
        iframe.dataset.loaded = "1";
      },
      { once: true }
    );
    iframe.src = iframe.dataset.src;
  }

  rollupMainCards();
  zenOpenTimer = setTimeout(() => {
    zenOpenTimer = null;
    modal.classList.remove("lcars-screen-closing");
    modal.classList.add("lcars-screen-slidein");
    modal.hidden = false;
    $("#zen-modal-close")?.focus();
    if (handsFreeSession) {
      sendWhenIframeReady(iframe, { type: "parchment:start-voice", handsFree: true });
    }
  }, CARD_ROLLUP_DELAY_MS);
}

export function closeZenModal(immediate = false) {
  if (zenOpenTimer) {
    clearTimeout(zenOpenTimer);
    zenOpenTimer = null;
  }
  if (zenAutoCloseTimer) {
    clearTimeout(zenAutoCloseTimer);
    zenAutoCloseTimer = null;
  }
  handsFreeSession = false;

  const modal = $("#zen-modal");
  if (!modal || modal.hidden) {
    onAfterCloseHook?.();
    return;
  }
  closeScreenWithRollup(modal, {
    immediate: immediate === true,
    onDone: () => {
      modal.hidden = true;
      onAfterCloseHook?.();
    },
  });
}

export function initZenModal({ onBeforeOpen, onAfterClose } = {}) {
  onBeforeOpenHook = typeof onBeforeOpen === "function" ? onBeforeOpen : null;
  onAfterCloseHook = typeof onAfterClose === "function" ? onAfterClose : null;

  $("#zen-button")?.addEventListener("click", () => openZenModal({ handsFree: false }));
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
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "zen:session-complete" && handsFreeSession) {
      if (zenAutoCloseTimer) clearTimeout(zenAutoCloseTimer);
      zenAutoCloseTimer = setTimeout(() => {
        zenAutoCloseTimer = null;
        closeZenModal();
      }, 900);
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
