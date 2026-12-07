/**
 * Pure feature-buffer helpers for OpenWakeWord (zero DOM dependencies).
 */

export function normalizeMelFrame(rawValue) {
  return rawValue / 10 + 2;
}

export function createFeatureBuffers({
  frameSamples = 1280,
  overlapSamples = 480,
  melFrames = 76,
  melBins = 32,
  embFrames = 16,
  embDim = 96,
} = {}) {
  const rawWindowLen = overlapSamples + frameSamples;
  const rawWindow = new Float32Array(rawWindowLen);
  const rawTail = new Float32Array(overlapSamples);

  const melCapacity = melFrames * melBins;
  const melBuffer = new Float32Array(melCapacity);
  let melCount = 0;

  const embCapacity = embFrames * embDim;
  const embBuffer = new Float32Array(embCapacity);
  let embCount = 0;

  function pushRawFrame(pcm1280) {
    rawWindow.set(rawTail, 0);
    rawWindow.set(pcm1280.subarray(0, frameSamples), overlapSamples);
    rawTail.set(rawWindow.subarray(rawWindowLen - overlapSamples));
    return rawWindow;
  }

  function pushMelFrames(melFlat) {
    const incomingFrames = Math.floor(melFlat.length / melBins);
    if (incomingFrames <= 0) return melCount >= melFrames;

    if (incomingFrames >= melFrames) {
      const start = (incomingFrames - melFrames) * melBins;
      for (let i = 0; i < melCapacity; i++) {
        melBuffer[i] = normalizeMelFrame(melFlat[start + i]);
      }
      melCount = melFrames;
      return true;
    }

    const totalFrames = melCount + incomingFrames;
    if (totalFrames > melFrames) {
      const dropFrames = totalFrames - melFrames;
      melBuffer.copyWithin(0, dropFrames * melBins, melCount * melBins);
      melCount -= dropFrames;
    }

    const offset = melCount * melBins;
    const count = incomingFrames * melBins;
    for (let i = 0; i < count; i++) {
      melBuffer[offset + i] = normalizeMelFrame(melFlat[i]);
    }
    melCount += incomingFrames;
    return melCount >= melFrames;
  }

  function pushEmbedding(emb96) {
    if (emb96.length < embDim) return embCount >= embFrames;
    if (embCount >= embFrames) {
      embBuffer.copyWithin(0, embDim, embCapacity);
      embCount = embFrames - 1;
    }
    embBuffer.set(emb96.subarray(0, embDim), embCount * embDim);
    embCount += 1;
    return embCount >= embFrames;
  }

  function reset() {
    rawWindow.fill(0);
    rawTail.fill(0);
    melBuffer.fill(0);
    embBuffer.fill(0);
    melCount = 0;
    embCount = 0;
  }

  return {
    melBuffer,
    embBuffer,
    pushRawFrame,
    pushMelFrames,
    pushEmbedding,
    reset,
    getMelCount: () => melCount,
    getEmbCount: () => embCount,
  };
}
