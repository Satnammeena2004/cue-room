const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 2400; // 150ms at 16kHz (within 100-250ms spec)

class Pcm16Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.outBuffer = new Int16Array(CHUNK_SAMPLES);
    this.outIndex = 0;
    this.resamplePhase = 0;
    this.lastSample = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel || channel.length === 0) return true;

    const srcRate = sampleRate || TARGET_SAMPLE_RATE;

    if (srcRate === TARGET_SAMPLE_RATE) {
      for (let i = 0; i < channel.length; i++) {
        this.pushSample(channel[i]);
      }
    } else {
      const ratio = srcRate / TARGET_SAMPLE_RATE;
      while (this.resamplePhase < channel.length) {
        const idx = Math.floor(this.resamplePhase);
        const frac = this.resamplePhase - idx;
        const s0 = idx === 0 ? this.lastSample : channel[idx - 1];
        const s1 = channel[idx];
        const interpolated = s0 + (s1 - s0) * frac;
        this.pushSample(interpolated);
        this.resamplePhase += ratio;
      }
      this.resamplePhase -= channel.length;
      this.lastSample = channel[channel.length - 1];
    }

    return true;
  }

  pushSample(floatVal) {
    const clamped = Math.max(-1, Math.min(1, floatVal));
    this.outBuffer[this.outIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

    if (this.outIndex >= CHUNK_SAMPLES) {
      let sumSq = 0;
      for (let i = 0; i < CHUNK_SAMPLES; i++) {
        const norm = this.outBuffer[i] / 32768;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / CHUNK_SAMPLES);
      const copy = new Int16Array(this.outBuffer);
      this.port.postMessage(
        {
          pcm16: copy.buffer,
          level: Math.min(1, rms * 4),
        },
        [copy.buffer],
      );
      this.outIndex = 0;
    }
  }
}

registerProcessor('pcm16-processor', Pcm16Processor);
