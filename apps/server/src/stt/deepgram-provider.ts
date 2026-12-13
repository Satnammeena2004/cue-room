import WebSocket from 'ws';
import type { SttProvider, SttSession, SttSessionCallbacks } from './types.js';

export interface DeepgramOptions {
  apiKey: string;
  model: string;
  language: string;
}

class DeepgramSttSession implements SttSession {
  private ws: WebSocket | null = null;
  private pendingChunks: Buffer[] = [];
  private closed = false;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private closeTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly options: DeepgramOptions,
    private readonly callbacks: SttSessionCallbacks,
  ) {
    this.connect();
  }

  private connect(): void {
    const params = new URLSearchParams({
      model: this.options.model,
      language: this.options.language,
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      smart_format: 'true',
      punctuate: 'true',
      endpointing: '300',
      vad_events: 'true',
    });

    const url = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
    const ws = new WebSocket(url, {
      headers: {
        Authorization: `Token ${this.options.apiKey}`,
      },
    });
    this.ws = ws;

    ws.on('open', () => {
      if (this.closed) {
        ws.close();
        return;
      }
      while (this.pendingChunks.length > 0) {
        const chunk = this.pendingChunks.shift()!;
        ws.send(chunk);
      }
      this.keepAliveTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          is_final?: boolean;
          channel?: {
            alternatives?: Array<{ transcript?: string }>;
          };
        };

        if (msg.type === 'SpeechStarted') {
          this.callbacks.onSpeechStarted?.();
          return;
        }

        if (msg.type === 'Results') {
          const transcript = msg.channel?.alternatives?.[0]?.transcript ?? '';
          if (transcript.trim().length > 0) {
            this.callbacks.onTranscript({
              text: transcript.trim(),
              isFinal: Boolean(msg.is_final),
            });
          }
        }
      } catch (err) {
        this.callbacks.onError(
          err instanceof Error ? err : new Error('Failed to parse Deepgram message'),
        );
      }
    });

    ws.on('error', (err) => {
      if (!this.closed) {
        this.callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      }
    });

    ws.on('close', () => {
      this.cleanupTimers();
      this.callbacks.onClose?.();
    });
  }

  sendAudio(pcm16Chunk: Buffer): void {
    if (this.closed || pcm16Chunk.length === 0) return;

    if (!this.ws || this.ws.readyState === WebSocket.CONNECTING) {
      // Buffer up to ~5s of audio during handshake
      if (this.pendingChunks.length < 40) {
        this.pendingChunks.push(pcm16Chunk);
      }
      return;
    }

    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(pcm16Chunk);
    }
  }

  finalize(): void {
    if (this.closed) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'CloseStream' }));
      this.closeTimeout = setTimeout(() => this.close(), 1200);
    } else {
      this.close();
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pendingChunks = [];
    this.cleanupTimers();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      try {
        this.ws.close();
      } catch {
        // ignore close errors
      }
    }
    this.ws = null;
  }

  private cleanupTimers(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    if (this.closeTimeout) {
      clearTimeout(this.closeTimeout);
      this.closeTimeout = null;
    }
  }
}

export class DeepgramProvider implements SttProvider {
  readonly name = 'deepgram';

  constructor(private readonly options: DeepgramOptions) {
    if (!options.apiKey) {
      throw new Error('DeepgramProvider requires a non-empty API key');
    }
  }

  createSession(callbacks: SttSessionCallbacks): SttSession {
    return new DeepgramSttSession(this.options, callbacks);
  }
}
