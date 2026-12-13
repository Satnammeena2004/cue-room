import crypto from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  type AuthSessionData,
  type LockQueueItem,
  type LockReleaseReason,
  type LockState,
  type Participant,
  type Role,
  type RoomSettings,
  type RoomSnapshot,
  type TranscriptEntry,
} from '@cueroom/shared';
import { signSessionToken, verifySessionToken } from '../auth/jwt.js';
import { LockManager } from '../lock/lock-manager.js';

export const MAX_PARTICIPANTS = 8;
export const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_TRANSCRIPT_HISTORY = 2000;

export interface ParticipantRecord extends Participant {
  socketId: string | null;
  disconnectedAt: number | null;
}

export interface RoomEventCallbacks {
  onLockGranted: (
    roomCode: string,
    lock: Extract<LockState, { status: 'HELD' }>,
    queue: LockQueueItem[],
  ) => void;
  onLockRevoked: (
    roomCode: string,
    revokedUserId: string,
    reason: LockReleaseReason,
    lock: LockState,
    queue: LockQueueItem[],
  ) => void;
  onLockQueueChanged: (
    roomCode: string,
    queue: LockQueueItem[],
    lock: LockState,
  ) => void;
  onRoomExpired: (roomCode: string) => void;
}

export interface RoomRecord {
  roomCode: string;
  passwordSalt: string | null;
  passwordHash: string | null;
  createdAt: number;
  lastActivityAt: number;
  participants: Map<string, ParticipantRecord>;
  lockManager: LockManager;
  transcripts: TranscriptEntry[];
  interim: TranscriptEntry | null;
}

export class RoomError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RoomError';
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly socketIndex = new Map<string, { roomCode: string; userId: string }>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly callbacks: RoomEventCallbacks) {
    this.sweepTimer = setInterval(() => this.sweepIdleRooms(), 60_000);
    this.sweepTimer.unref?.();
  }

  createRoom(params: {
    name: string;
    password?: string;
    socketId: string;
  }): AuthSessionData {
    const roomCode = this.generateUniqueCode();
    const userId = crypto.randomUUID();
    const now = Date.now();

    let passwordSalt: string | null = null;
    let passwordHash: string | null = null;
    if (params.password) {
      passwordSalt = crypto.randomBytes(16).toString('hex');
      passwordHash = this.hashPassword(params.password, passwordSalt);
    }

    const participants = new Map<string, ParticipantRecord>();
    participants.set(userId, {
      userId,
      name: params.name,
      role: 'lead',
      connectionStatus: 'connected',
      isSpeaking: false,
      joinedAt: now,
      socketId: params.socketId,
      disconnectedAt: null,
    });

    const lockManager = this.createLockManager(roomCode, participants);

    const room: RoomRecord = {
      roomCode,
      passwordSalt,
      passwordHash,
      createdAt: now,
      lastActivityAt: now,
      participants,
      lockManager,
      transcripts: [],
      interim: null,
    };

    this.rooms.set(roomCode, room);
    this.socketIndex.set(params.socketId, { roomCode, userId });

    const sessionToken = signSessionToken({
      roomCode,
      userId,
      role: 'lead',
      name: params.name,
    });

    return {
      roomCode,
      userId,
      role: 'lead',
      sessionToken,
      room: this.toSnapshot(room),
    };
  }

  joinRoom(params: {
    roomCode: string;
    name: string;
    password?: string;
    sessionToken?: string;
    socketId: string;
  }): { session: AuthSessionData; replacedSocketId: string | null; isReconnect: boolean } {
    const room = this.rooms.get(params.roomCode);
    if (!room) {
      throw new RoomError('ROOM_NOT_FOUND', 'Room does not exist or has ended');
    }

    const now = Date.now();
    room.lastActivityAt = now;

    // Check if reconnecting with a valid session token for this room
    if (params.sessionToken) {
      const tokenPayload = verifySessionToken(params.sessionToken);
      if (tokenPayload && tokenPayload.roomCode === params.roomCode) {
        const existing = room.participants.get(tokenPayload.userId);
        if (existing) {
          const oldSocketId = existing.socketId;
          if (oldSocketId && oldSocketId !== params.socketId) {
            this.socketIndex.delete(oldSocketId);
          }
          existing.socketId = params.socketId;
          existing.connectionStatus = 'connected';
          existing.disconnectedAt = null;
          if (params.name.trim()) {
            existing.name = params.name.trim();
          }
          this.socketIndex.set(params.socketId, {
            roomCode: room.roomCode,
            userId: existing.userId,
          });

          const refreshedToken = signSessionToken({
            roomCode: room.roomCode,
            userId: existing.userId,
            role: existing.role,
            name: existing.name,
          });

          return {
            session: {
              roomCode: room.roomCode,
              userId: existing.userId,
              role: existing.role,
              sessionToken: refreshedToken,
              room: this.toSnapshot(room),
            },
            replacedSocketId: oldSocketId && oldSocketId !== params.socketId ? oldSocketId : null,
            isReconnect: true,
          };
        }
      }
    }

    // Verify password if protected
    if (room.passwordHash && room.passwordSalt) {
      if (!params.password || !this.verifyPassword(params.password, room.passwordSalt, room.passwordHash)) {
        throw new RoomError('INVALID_PASSWORD', 'Incorrect room password');
      }
    }

    if (room.participants.size >= MAX_PARTICIPANTS) {
      throw new RoomError('ROOM_FULL', `Room is full (max ${MAX_PARTICIPANTS} participants)`);
    }

    const userId = crypto.randomUUID();
    const role: Role = 'member';
    room.participants.set(userId, {
      userId,
      name: params.name,
      role,
      connectionStatus: 'connected',
      isSpeaking: false,
      joinedAt: now,
      socketId: params.socketId,
      disconnectedAt: null,
    });
    this.socketIndex.set(params.socketId, { roomCode: room.roomCode, userId });

    const sessionToken = signSessionToken({
      roomCode: room.roomCode,
      userId,
      role,
      name: params.name,
    });

    return {
      session: {
        roomCode: room.roomCode,
        userId,
        role,
        sessionToken,
        room: this.toSnapshot(room),
      },
      replacedSocketId: null,
      isReconnect: false,
    };
  }

  handleDisconnect(socketId: string): { roomCode: string; userId: string } | null {
    const membership = this.socketIndex.get(socketId);
    if (!membership) return null;
    this.socketIndex.delete(socketId);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return null;

    const participant = room.participants.get(membership.userId);
    if (!participant || participant.socketId !== socketId) {
      return null;
    }

    participant.socketId = null;
    participant.connectionStatus = 'disconnected';
    participant.isSpeaking = false;
    participant.disconnectedAt = Date.now();

    room.lockManager.revoke('disconnected', participant.userId);
    return membership;
  }

  leaveRoom(socketId: string): { roomCode: string; userId: string } | null {
    const membership = this.socketIndex.get(socketId);
    if (!membership) return null;
    this.socketIndex.delete(socketId);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return null;

    const participant = room.participants.get(membership.userId);
    if (!participant) return null;

    room.lockManager.revoke('disconnected', participant.userId);
    if (participant.role === 'member') {
      room.participants.delete(participant.userId);
    } else {
      participant.socketId = null;
      participant.connectionStatus = 'disconnected';
      participant.isSpeaking = false;
      participant.disconnectedAt = Date.now();
    }
    room.lastActivityAt = Date.now();
    return membership;
  }

  kickMember(
    roomCode: string,
    actorUserId: string,
    targetUserId: string,
  ): { targetSocketId: string | null } {
    const room = this.requireRoom(roomCode);
    this.requireLead(room, actorUserId);

    if (actorUserId === targetUserId) {
      throw new RoomError('INVALID_ACTION', 'Lead cannot kick themselves');
    }

    const target = room.participants.get(targetUserId);
    if (!target) {
      throw new RoomError('NOT_FOUND', 'Participant not found');
    }

    const targetSocketId = target.socketId;
    if (targetSocketId) {
      this.socketIndex.delete(targetSocketId);
    }

    room.lockManager.revoke('kicked', targetUserId);
    room.participants.delete(targetUserId);
    room.lastActivityAt = Date.now();

    return { targetSocketId };
  }

  endRoom(roomCode: string, actorUserId: string): void {
    const room = this.requireRoom(roomCode);
    this.requireLead(room, actorUserId);
    this.destroyRoom(roomCode);
  }

  updateSettings(roomCode: string, actorUserId: string, settings: RoomSettings): RoomSettings {
    const room = this.requireRoom(roomCode);
    this.requireLead(room, actorUserId);
    room.lockManager.updateSettings(settings);
    room.lastActivityAt = Date.now();
    return room.lockManager.getState().settings;
  }

  addTranscript(roomCode: string, entry: TranscriptEntry): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    room.lastActivityAt = Date.now();

    if (entry.isFinal) {
      room.interim = null;
      if (entry.text.trim().length > 0) {
        room.transcripts.push(entry);
        if (room.transcripts.length > MAX_TRANSCRIPT_HISTORY) {
          room.transcripts.splice(0, room.transcripts.length - MAX_TRANSCRIPT_HISTORY);
        }
      }
    } else {
      room.interim = entry;
    }
  }

  clearInterim(roomCode: string, userId?: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (!userId || room.interim?.userId === userId) {
      room.interim = null;
    }
  }

  setSpeaking(roomCode: string, userId: string, isSpeaking: boolean): boolean {
    const room = this.rooms.get(roomCode);
    if (!room) return false;
    const p = room.participants.get(userId);
    if (!p || p.isSpeaking === isSpeaking) return false;
    p.isSpeaking = isSpeaking;
    return true;
  }

  touch(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (room) {
      room.lastActivityAt = Date.now();
    }
  }

  getRoom(roomCode: string): RoomRecord | undefined {
    return this.rooms.get(roomCode);
  }

  getMembershipBySocket(socketId: string): { roomCode: string; userId: string } | undefined {
    return this.socketIndex.get(socketId);
  }

  getParticipant(roomCode: string, userId: string): ParticipantRecord | undefined {
    return this.rooms.get(roomCode)?.participants.get(userId);
  }

  getParticipantsPublic(roomCode: string): Participant[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    return Array.from(room.participants.values()).map((p) => ({
      userId: p.userId,
      name: p.name,
      role: p.role,
      connectionStatus: p.connectionStatus,
      isSpeaking: p.isSpeaking,
      joinedAt: p.joinedAt,
    }));
  }

  getSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(roomCode);
    return room ? this.toSnapshot(room) : null;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  destroyRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    for (const participant of room.participants.values()) {
      if (participant.socketId) {
        this.socketIndex.delete(participant.socketId);
      }
    }
    room.lockManager.dispose();
    room.transcripts = [];
    room.interim = null;
    room.participants.clear();
    this.rooms.delete(roomCode);
  }

  sweepIdleRooms(now = Date.now()): string[] {
    const expired: string[] = [];
    for (const [roomCode, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt >= ROOM_IDLE_TTL_MS) {
        expired.push(roomCode);
      }
    }
    for (const roomCode of expired) {
      this.callbacks.onRoomExpired(roomCode);
      this.destroyRoom(roomCode);
    }
    return expired;
  }

  dispose(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    for (const roomCode of Array.from(this.rooms.keys())) {
      this.destroyRoom(roomCode);
    }
  }

  private createLockManager(
    roomCode: string,
    participants: Map<string, ParticipantRecord>,
  ): LockManager {
    return new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 60 },
      {
        canHold: (userId) => {
          const p = participants.get(userId);
          return Boolean(p && p.connectionStatus === 'connected');
        },
        onGranted: (lock, queue) => {
          this.callbacks.onLockGranted(roomCode, lock, queue);
        },
        onRevoked: (revokedUserId, reason, lock, queue) => {
          const p = participants.get(revokedUserId);
          if (p) p.isSpeaking = false;
          this.callbacks.onLockRevoked(roomCode, revokedUserId, reason, lock, queue);
        },
        onQueueChanged: (queue, lock) => {
          this.callbacks.onLockQueueChanged(roomCode, queue, lock);
        },
      },
    );
  }

  private requireRoom(roomCode: string): RoomRecord {
    const room = this.rooms.get(roomCode);
    if (!room) {
      throw new RoomError('ROOM_NOT_FOUND', 'Room does not exist');
    }
    return room;
  }

  private requireLead(room: RoomRecord, userId: string): ParticipantRecord {
    const actor = room.participants.get(userId);
    if (!actor || actor.role !== 'lead') {
      throw new RoomError('FORBIDDEN', 'Only the room lead can perform this action');
    }
    return actor;
  }

  private toSnapshot(room: RoomRecord): RoomSnapshot {
    const { lock, queue, settings } = room.lockManager.getState();
    return {
      roomCode: room.roomCode,
      createdAt: room.createdAt,
      settings,
      participants: Array.from(room.participants.values()).map((p) => ({
        userId: p.userId,
        name: p.name,
        role: p.role,
        connectionStatus: p.connectionStatus,
        isSpeaking: p.isSpeaking,
        joinedAt: p.joinedAt,
      })),
      lock,
      queue,
      transcripts: room.transcripts.slice(),
      interim: room.interim ? { ...room.interim } : null,
    };
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new RoomError('INTERNAL_ERROR', 'Unable to allocate unique room code');
  }

  private hashPassword(password: string, salt: string): string {
    return crypto.scryptSync(password, salt, 32).toString('hex');
  }

  private verifyPassword(password: string, salt: string, expectedHex: string): boolean {
    const actual = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }
}
