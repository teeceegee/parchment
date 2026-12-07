import { $, pulseClass } from "./dom.js";
import { createFeatureBuffers } from "./wakewordFeatures.js";

const DEFAULT_CONFIG = {
  model: "/vendor/wakeword/hey_jarvis_v0.1.onnx",
  label: "HEY JARVIS",
  threshold: 0.5,
  cooldownMs: 2500,
};

let ort = null;
let config = { ...DEFAULT_CONFIG };
let melSession = null;
let embSession = null;
let kwSession = null;
let modelLoadPromise = null;

let audioContext = null;
let workletLoaded = false;
let micStream = null;
let micSource = null;
let workletNode = null;
let silentGain = null;

let armed = false;
let state = "off"; // off | loading | listening | paused | triggered | error
let busyInference = false;
let lastTriggerAt = 0;
let onWakeCallback = null;
let onArmCallback = null;

const features = createFeatureBuffers();

export function getWakeWordState() {
  return { armed, state, label: config.label };
}

function updateVoxButtonUI(statusText = null) {
  const btn = $("#vox-button");
  if (!btn) return;
  btn.classList.remove("is-loading", "is-listening", "is-paused", "is-triggered", "is-error");
  if (state === "loading") btn.classList.add("is-loading");
  else if (state === "listening") btn.classList.add("is-listening");
  else if (state === "paused") btn.classList.add("is-paused");
  else if (state === "triggered") btn.classList.add("is-triggered");
  else if (state === "error") btn.classList.add("is-error");

  const labelEl = btn.querySelector(".vox-label");
  if (labelEl) {
    if (statusText) labelEl.textContent = statusText;
    else if (state === "loading") labelEl.textContent = "VOX …";
    else if (state === "listening") labelEl.textContent = "VOX ON";
    else if (state === "paused") labelEl.textContent = "VOX ZEN";
    else if (state === "triggered") labelEl.textContent = "VOX HIT";
    else if (state === "error") labelEl.textContent = "VOX ERR";
    else labelEl.textContent = "VOX";
  }

  btn.setAttribute("aria-pressed", String(armed));
  btn.title = armed
    ? `Wake word active (${config.label}) — tap to disable`
    : `Enable on-device wake word (${config.label})`;
}

function playWakeChirp() {
  if (!audioContext || audioContext.state !== "running") return;
  try {
    const now = audioContext.currentTime;
    const tones = [
      { freq: 880, start: 0, dur: 0.065 },
      { freq: 1318.5, start: 0.075, dur: 0.095 },
    ];
    for (const t of tones) {
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(t.freq, now + t.start);
      gain.gain.setValueAtTime(0.001, now + t.start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + t.start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t.start + t.dur);
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start(now + t.start);
      osc.stop(now + t.start + t.dur + 0.01);
      osc.onended = () => {
        try { osc.disconnect(); } catch {}
        try { gain.disconnect(); } catch {}
      };
    }
  } catch {
    // Non-fatal if AudioContext cannot play chirp
  }
}

async function ensureModelsLoaded() {
  if (melSession && embSession && kwSession) return;
  if (modelLoadPromise) return modelLoadPromise;

  modelLoadPromise = (async () => {
    try {
      const cfgRes = await fetch("/vendor/wakeword/config.json", { cache: "no-store" });
      if (cfgRes.ok) {
        config = { ...DEFAULT_CONFIG, ...(await cfgRes.json()) };
      }
    } catch {
      // Keep default config
    }

    ort = await import("/vendor/wakeword/ort.wasm.min.mjs");
    ort.env.wasm.wasmPaths = "/vendor/wakeword/";
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;

    const sessionOpts = { executionProviders: ["wasm"] };
    [melSession, embSession, kwSession] = await Promise.all([
      ort.InferenceSession.create("/vendor/wakeword/melspectrogram.onnx", sessionOpts),
      ort.InferenceSession.create("/vendor/wakeword/embedding_model.onnx", sessionOpts),
      ort.InferenceSession.create(config.model, sessionOpts),
    ]);
  })();

  try {
    await modelLoadPromise;
  } catch (err) {
    modelLoadPromise = null;
    throw err;
  }
}

async function processAudioFrame(pcm1280) {
  if (!armed || state !== "listening" || busyInference) return;
  busyInference = true;
  const tensorsToDispose = [];
  try {
    const rawWindow = features.pushRawFrame(pcm1280);
    const melIn = new ort.Tensor("float32", rawWindow, [1, rawWindow.length]);
    tensorsToDispose.push(melIn);
    const melOutMap = await melSession.run({ [melSession.inputNames[0]]: melIn });
    const melTensor = melOutMap[melSession.outputNames[0]];
    tensorsToDispose.push(melTensor);

    const melReady = features.pushMelFrames(melTensor.data);
    if (!melReady) return;

    const embIn = new ort.Tensor("float32", features.melBuffer, [1, 76, 32, 1]);
    tensorsToDispose.push(embIn);
    const embOutMap = await embSession.run({ [embSession.inputNames[0]]: embIn });
    const embTensor = embOutMap[embSession.outputNames[0]];
    tensorsToDispose.push(embTensor);

    const embReady = features.pushEmbedding(embTensor.data);
    if (!embReady) return;

    const kwIn = new ort.Tensor("float32", features.embBuffer, [1, 16, 96]);
    tensorsToDispose.push(kwIn);
    const kwOutMap = await kwSession.run({ [kwSession.inputNames[0]]: kwIn });
    const kwTensor = kwOutMap[kwSession.outputNames[0]];
    tensorsToDispose.push(kwTensor);
    const score = Number(kwTensor.data?.[0] || 0);

    const now = performance.now();
    if (score >= config.threshold && now - lastTriggerAt >= config.cooldownMs) {
      lastTriggerAt = now;
      state = "triggered";
      updateVoxButtonUI();
      pulseClass($("#vox-button"), "lcars-btn-ack");
      playWakeChirp();
      features.reset();
      pauseWakeWord();
      onWakeCallback?.({ score, label: config.label });
    }
  } catch (err) {
    console.warn("Wake-word inference error:", err);
  } finally {
    for (const tensor of tensorsToDispose) {
      try {
        tensor?.dispose?.();
      } catch {}
    }
    busyInference = false;
  }
}

async function startMicCapture() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    state = "error";
    armed = false;
    updateVoxButtonUI("VOX HTTPS");
    return false;
  }

  if (!audioContext) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioContext = new AudioCtx();
  }
  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }
  if (!workletLoaded) {
    await audioContext.audioWorklet.addModule("/js/core/wakeword-worklet.js");
    workletLoaded = true;
  }

  micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  micSource = audioContext.createMediaStreamSource(micStream);
  workletNode = new AudioWorkletNode(audioContext, "wakeword-capture-processor");
  silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  workletNode.port.onmessage = (event) => {
    if (event.data?.type === "frame" && event.data.pcm) {
      void processAudioFrame(event.data.pcm);
    }
  };

  micSource.connect(workletNode);
  workletNode.connect(silentGain);
  silentGain.connect(audioContext.destination);

  features.reset();
  state = "listening";
  updateVoxButtonUI();
  return true;
}

function stopMicCapture() {
  if (workletNode) {
    workletNode.port.onmessage = null;
    try {
      workletNode.disconnect();
    } catch {}
    workletNode = null;
  }
  if (micSource) {
    try {
      micSource.disconnect();
    } catch {}
    micSource = null;
  }
  if (silentGain) {
    try {
      silentGain.disconnect();
    } catch {}
    silentGain = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((track) => track.stop());
    micStream = null;
  }
}

export function pauseWakeWord() {
  if (!armed) return;
  stopMicCapture();
  state = "paused";
  updateVoxButtonUI();
}

export async function resumeWakeWord() {
  if (!armed || state !== "paused") return;
  try {
    await ensureModelsLoaded();
    await startMicCapture();
  } catch (err) {
    console.warn("Failed to resume wake-word listener:", err);
    state = "error";
    armed = false;
    updateVoxButtonUI();
  }
}

export async function toggleWakeWord() {
  if (state === "loading") return;
  if (armed) {
    armed = false;
    stopMicCapture();
    if (audioContext && audioContext.state === "running") {
      audioContext.suspend().catch(() => {});
    }
    features.reset();
    state = "off";
    updateVoxButtonUI();
    return;
  }

  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    state = "error";
    updateVoxButtonUI("VOX HTTPS");
    return;
  }

  armed = true;
  state = "loading";
  updateVoxButtonUI();
  onArmCallback?.();

  try {
    await ensureModelsLoaded();
    if (!armed) return;
    await startMicCapture();
  } catch (err) {
    console.warn("Wake-word startup failed:", err);
    stopMicCapture();
    armed = false;
    state = "error";
    updateVoxButtonUI();
  }
}

export function initWakeWord({ onWake, onArm } = {}) {
  onWakeCallback = typeof onWake === "function" ? onWake : null;
  onArmCallback = typeof onArm === "function" ? onArm : null;
  const btn = $("#vox-button");
  if (!btn) return;
  btn.addEventListener("click", () => {
    pulseClass(btn, "lcars-btn-ack");
    void toggleWakeWord();
  });
  updateVoxButtonUI();
}
