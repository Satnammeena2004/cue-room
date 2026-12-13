import crypto from 'node:crypto';
import type { Server as SocketIOServer } from 'socket.io';
import { SOCKET_EVENTS, type TranscriptEntry } from '@cueroom/shared';
import type { RoomManager } from '../rooms/room-manager.js';
import type { SttProvider, SttSession } from './types.js';

interface ActiveSession {
  roomCode: string;
  userId: string;
  speakerName: string;
  currentUtteranceId: string;
  sttSession: SttSession;
  finalized: boolean;
}

export class SttBridge {
  private readonly sessions = new Map<string, ActiveSession>();

  constructor(
    private readonly provider: SttProvider,
    private readonly roomManager: RoomManager,
    private readonly io: SocketIOServer,
  ) {}

  handleAudioFrame(roomCode: string, userId: string, pcm16Chunk: Buffer): void {
    const room = this.roomManager.getRoom(roomCode);
    if (!room) return;

    // Strict lock enforcement: drop audio from anyone who does not hold the lock
    if (room.lockManager.getHolderId() !== userId) {
      return;
    }

    const participant = room.participants.get(userId);
    if (!participant) return;

    const key = this.sessionKey(roomCode, userId);
    let active = this.sessions.get(key);
    if (!active || active.finalized) {
      active = this.openSession(roomCode, userId, participant.name);
      this.sessions.set(key, active);
    }

    active.sttSession.sendAudio(pcm16Chunk);
  }

  finalizeSession(roomCode: string, userId: string): void {
    const key = this.sessionKey(roomCode, userId);
    const active = this.sessions.get(key);
    if (!active) return;

    active.finalized = true;
    active.sttSession.finalize();
    // Remove from active map after a brief grace window for final results
    setTimeout(() => {
      if (this.sessions.get(key) === active) {
        this.sessions.delete(key);
      }
    }, 1500);
  }

  closeRoomSessions(roomCode: string): void {
    for (const [key, active] of this.sessions.entries()) {
      if (active.roomCode === roomCode) {
        active.finalized = true;
        active.sttSession.close();
        this.sessions.delete(key);
      }
    }
  }

  dispose(): void {
    for (const active of this.sessions.values()) {
      active.finalized = true;
      active.sttSession.close();
    }
    this.sessions.clear();
  }

  private openSession(roomCode: string, userId: string, speakerName: string): ActiveSession {
    const active: ActiveSession = {
      roomCode,
      userId,
      speakerName,
      currentUtteranceId: crypto.randomUUID(),
      finalized: false,
      sttSession: null as unknown as SttSession,
    };

    const key = this.sessionKey(roomCode, userId);

    active.sttSession = this.provider.createSession({
      onSpeechStarted: () => {
        const room = this.roomManager.getRoom(roomCode);
        if (!room || room.lockManager.getHolderId() !== userId) return;
        room.lockManager.notifySpeechActivity(userId);
        if (this.roomManager.setSpeaking(roomCode, userId, true)) {
          this.io.to(roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
            participants: this.roomManager.getParticipantsPublic(roomCode),
          });
        }
      },
      onTranscript: ({ text, isFinal }) => {
        const room = this.roomManager.getRoom(roomCode);
        if (!room) return;

        // Allow final flush shortly after lock release, otherwise require lock holder
        const isHolder = room.lockManager.getHolderId() === userId;
        if (!isHolder && !(active.finalized && isFinal)) {
          return;
        }

        if (isHolder) {
          room.lockManager.notifySpeechActivity(userId);
        }

        const entry: TranscriptEntry = {
          id: active.currentUtteranceId,
          userId,
          speakerName: active.speakerName,
          text,
          isFinal,
          timestamp: Date.now(),
        };

        this.roomManager.addTranscript(roomCode, entry);
        this.io
          .to(roomCode)
          .emit(
            isFinal ? SOCKET_EVENTS.TRANSCRIPT_FINAL : SOCKET_EVENTS.TRANSCRIPT_INTERIM,
            entry,
          );

        if (isFinal) {
          active.currentUtteranceId = crypto.randomUUID();
        }

        const nextSpeaking = isHolder && !isFinal;
        if (this.roomManager.setSpeaking(roomCode, userId, nextSpeaking)) {
          this.io.to(roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
            participants: this.roomManager.getParticipantsPublic(roomCode),
          });
        }
      },
      onError: (err) => {
        console.error(`[stt] Error for room=${roomCode} user=${userId}:`, err.message);
        if (this.sessions.get(key) === active) {
          this.sessions.delete(key);
        }
        const room = this.roomManager.getRoom(roomCode);
        const participant = room?.participants.get(userId);
        if (participant?.socketId) {
          this.io.to(participant.socketId).emit(SOCKET_EVENTS.ERROR, {
            code: 'STT_ERROR',
            message: 'Speech transcription error. Reconnecting stream automatically...',
          });
        }
      },
      onClose: () => {
        if (this.sessions.get(key) === active) {
          this.sessions.delete(key);
        }
      },
    });

    return active;
  }

  private sessionKey(roomCode: string, userId: string): string {
    return `${roomCode}:${userId}`;
  }
}
