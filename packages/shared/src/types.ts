export type Role = 'lead' | 'member';

export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export type InputMode = 'hold' | 'toggle';

export type LockReleaseReason =
  | 'manual'
  | 'silence_timeout'
  | 'max_hold_timeout'
  | 'lead_override'
  | 'lead_revoked'
  | 'disconnected'
  | 'kicked'
  | 'room_ended';

export interface RoomSettings {
  silenceTimeoutSec: number; // default 7
  maxHoldSec: number;        // default 60
}

export interface Participant {
  userId: string;
  name: string;
  role: Role;
  connectionStatus: ConnectionStatus;
  isSpeaking: boolean;
  joinedAt: number;
}

export type LockState =
  | { status: 'IDLE' }
  | {
      status: 'HELD';
      userId: string;
      userName: string;
      since: number;
      expiresAt: number;
    };

export interface LockQueueItem {
  userId: string;
  name: string;
  requestedAt: number;
}

export interface TranscriptEntry {
  id: string;
  userId: string;
  speakerName: string;
  text: string;
  isFinal: boolean;
  timestamp: number;
}

export interface RoomSnapshot {
  roomCode: string;
  createdAt: number;
  settings: RoomSettings;
  participants: Participant[];
  lock: LockState;
  queue: LockQueueItem[];
  transcripts: TranscriptEntry[];
  interim: TranscriptEntry | null;
}

export interface AuthSessionData {
  roomCode: string;
  userId: string;
  role: Role;
  sessionToken: string;
  room: RoomSnapshot;
}

export interface ErrorPayload {
  code: string;
  message: string;
}

export type AckResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ErrorPayload };
