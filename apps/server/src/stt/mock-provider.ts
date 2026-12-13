import type { SttProvider, SttSession, SttSessionCallbacks } from './types.js';

const DEMO_PHRASES = [
  'Tell the client we can ship the API update by Thursday.',
  'Latency is under 200 milliseconds on our staging cluster.',
  'Yes, role-based access control is already included in Phase 2.',
  'Let us share the timeline breakdown right after this call.',
  'Haan, production deployment Friday subah schedule ho sakta hai.',
];

function computeRms(pcm16: Buffer): number {
  const sampleCount = Math.floor(pcm16.length / 2);
  if (sampleCount === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcm16.readInt16LE(i * 2);
    sumSquares += sample * sample;
  }
  return Math.sqrt(sumSquares / sampleCount);
}

class MockSttSession implements SttSession {
  private closed = false;
  private activeChunks = 0;
  private phraseIndex: number;
  private silenceFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private hasPendingSpeech = false;

  constructor(
    private readonly callbacks: SttSessionCallbacks,
    private readonly rmsThreshold: number,
    initialPhraseIndex: number,
  ) {
    this.phraseIndex = initialPhraseIndex;
  }

  sendAudio(pcm16Chunk: Buffer): void {
    if (this.closed || pcm16Chunk.length === 0) return;

    const rms = computeRms(pcm16Chunk);
    if (rms < this.rmsThreshold) {
      return;
    }

    if (!this.hasPendingSpeech) {
      this.callbacks.onSpeechStarted?.();
      this.hasPendingSpeech = true;
    }

    this.activeChunks += 1;
    const phrase = DEMO_PHRASES[this.phraseIndex % DEMO_PHRASES.length]!;
    const words = phrase.split(' ');
    const revealedCount = Math.min(words.length, Math.max(2, this.activeChunks * 2));
    const partial = words.slice(0, revealedCount).join(' ');

    this.callbacks.onTranscript({
      text: partial,
      isFinal: false,
    });

    if (this.silenceFlushTimer) {
      clearTimeout(this.silenceFlushTimer);
    }

    if (revealedCount >= words.length) {
      this.flushCurrentPhrase();
    } else {
      this.silenceFlushTimer = setTimeout(() => {
        this.flushCurrentPhrase();
      }, 650);
    }
  }

  finalize(): void {
    if (this.closed) return;
    if (this.hasPendingSpeech) {
      this.flushCurrentPhrase();
    }
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.silenceFlushTimer) {
      clearTimeout(this.silenceFlushTimer);
      this.silenceFlushTimer = null;
    }
    this.callbacks.onClose?.();
  }

  private flushCurrentPhrase(): void {
    if (this.silenceFlushTimer) {
      clearTimeout(this.silenceFlushTimer);
      this.silenceFlushTimer = null;
    }
    if (!this.hasPendingSpeech || this.closed) return;
    const phrase = DEMO_PHRASES[this.phraseIndex % DEMO_PHRASES.length]!;
    this.hasPendingSpeech = false;
    this.activeChunks = 0;
    this.phraseIndex += 1;
    this.callbacks.onTranscript({
      text: phrase,
      isFinal: true,
    });
  }
}

export class MockSttProvider implements SttProvider {
  readonly name = 'mock';
  private nextPhraseIndex = 0;

  constructor(private readonly rmsThreshold = 250) {}

  createSession(callbacks: SttSessionCallbacks): SttSession {
    const idx = this.nextPhraseIndex++;
    return new MockSttSession(callbacks, this.rmsThreshold, idx);
  }
}
