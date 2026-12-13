import type { LockState, TranscriptEntry } from '@cueroom/shared';

export type HotkeyEventType = 'down' | 'up' | 'toggle';

export interface HotkeyStatus {
  accelerator: string;
  supportsHold: boolean;
  active: boolean;
  error?: string;
}

export interface LeadOverlayState {
  roomCode: string | null;
  lock: LockState;
  interim: TranscriptEntry | null;
  transcripts: TranscriptEntry[];
  fontSize: number;
  theme: 'dark' | 'high-contrast';
}
