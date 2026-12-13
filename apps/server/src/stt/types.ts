export interface SttTranscriptEvent {
  text: string;
  isFinal: boolean;
}

export interface SttSessionCallbacks {
  onTranscript: (event: SttTranscriptEvent) => void;
  onSpeechStarted?: () => void;
  onError: (error: Error) => void;
  onClose?: () => void;
}

export interface SttSession {
  sendAudio(pcm16Chunk: Buffer): void;
  finalize(): void;
  close(): void;
}

export interface SttProvider {
  readonly name: string;
  createSession(callbacks: SttSessionCallbacks): SttSession;
}
