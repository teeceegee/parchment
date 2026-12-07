const TARGET_SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 1280;

class WakeWordCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.outBuffer = new Float32Array(FRAME_SAMPLES);
    this.outIndex = 0;
    this.srcPos = 0;
    this.prevSample = 0;
    this.hasPrev = false;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;

    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    if (Math.abs(ratio - 1) < 0.001) {
      for (let i = 0; i < input.length; i++) {
        this.pushSample(input[i]);
      }
      return true;
    }

    // Linear resampling from AudioContext sampleRate (e.g. 44.1kHz / 48kHz) to 16kHz
    while (this.srcPos < input.length) {
      const idx = Math.floor(this.srcPos);
      const frac = this.srcPos - idx;
      const s0 = idx < 0 ? this.prevSample : input[idx];
      const s1 = idx + 1 < input.length ? input[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      this.pushSample(sample);
      this.srcPos += ratio;
    }

    this.srcPos -= input.length;
    this.prevSample = input[input.length - 1];
    this.hasPrev = true;
    return true;
  }

  pushSample(sample) {
    // Clamp and scale float [-1, 1] to int16-range float [-32768, 32767] for OpenWakeWord
    const clamped = Math.max(-1, Math.min(1, sample));
    this.outBuffer[this.outIndex++] = clamped * 32768.0;

    if (this.outIndex >= FRAME_SAMPLES) {
      let sumSq = 0;
      for (let i = 0; i < FRAME_SAMPLES; i++) {
        const norm = this.outBuffer[i] / 32768.0;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / FRAME_SAMPLES);
      const frame = new Float32Array(this.outBuffer);
      this.port.postMessage({ type: "frame", pcm: frame, rms }, [frame.buffer]);
      this.outIndex = 0;
    }
  }
}

registerProcessor("wakeword-capture-processor", WakeWordCaptureProcessor);
