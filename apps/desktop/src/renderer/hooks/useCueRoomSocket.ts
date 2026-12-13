import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type AckResponse,
  type AuthSessionData,
  type ConnectionStatus,
  type LockQueueItem,
  type LockReleaseReason,
  type LockState,
  type Participant,
  type Role,
  type RoomSettings,
  type RoomSnapshot,
  type TranscriptEntry,
} from '@cueroom/shared';

export interface ActiveSession {
  roomCode: string;
  userId: string;
  name: string;
  role: Role;
  sessionToken: string;
}

export interface RoomUiState {
  connectionStatus: ConnectionStatus;
  latencyMs: number | null;
  session: ActiveSession | null;
  room: RoomSnapshot | null;
  banner: { kind: 'info' | 'warning' | 'error'; message: string } | null;
  isJoining: boolean;
}

const RELEASE_REASON_TEXT: Record<LockReleaseReason, string> = {
  manual: 'Turn finished.',
  silence_timeout: 'Mic auto-released after silence timeout.',
  max_hold_timeout: 'Mic auto-released after max hold duration.',
  lead_override: 'Lead took the floor.',
  lead_revoked: 'Lead revoked the floor.',
  disconnected: 'Holder disconnected.',
  kicked: 'Participant was removed.',
  room_ended: 'Room ended.',
};

export function useCueRoomSocket(serverUrl: string) {
  const socketRef = useRef<Socket | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);

  const [state, setState] = useState<RoomUiState>({
    connectionStatus: 'disconnected',
    latencyMs: null,
    session: null,
    room: null,
    banner: null,
    isJoining: false,
  });

  const setBanner = useCallback(
    (banner: RoomUiState['banner']) => {
      setState((prev) => ({ ...prev, banner }));
    },
    [],
  );

  const clearSession = useCallback((banner?: RoomUiState['banner']) => {
    sessionRef.current = null;
    setState((prev) => ({
      ...prev,
      session: null,
      room: null,
      banner: banner ?? null,
    }));
  }, []);

  useEffect(() => {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) return;

    const socket = io(cleanUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15000,
      randomizationFactor: 0.3,
      timeout: 8000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setState((prev) => ({ ...prev, connectionStatus: 'connected' }));

      // Rejoin automatically if we were already in a room before disconnect
      const active = sessionRef.current;
      if (active) {
        socket.emit(
          SOCKET_EVENTS.ROOM_JOIN,
          {
            roomCode: active.roomCode,
            name: active.name,
            sessionToken: active.sessionToken,
          },
          (res: AckResponse<AuthSessionData>) => {
            if (res.ok) {
              const nextSession: ActiveSession = {
                roomCode: res.data.roomCode,
                userId: res.data.userId,
                name: active.name,
                role: res.data.role,
                sessionToken: res.data.sessionToken,
              };
              sessionRef.current = nextSession;
              setState((prev) => ({
                ...prev,
                session: nextSession,
                room: res.data.room,
                banner: { kind: 'info', message: 'Reconnected to room.' },
              }));
            } else {
              clearSession({ kind: 'error', message: res.error.message });
            }
          },
        );
      }
    });

    socket.on('disconnect', () => {
      setState((prev) => ({
        ...prev,
        connectionStatus: sessionRef.current ? 'reconnecting' : 'disconnected',
      }));
    });

    socket.io.on('reconnect_attempt', () => {
      setState((prev) => ({ ...prev, connectionStatus: 'reconnecting' }));
    });

    socket.on('connect_error', () => {
      setState((prev) => ({
        ...prev,
        connectionStatus: sessionRef.current ? 'reconnecting' : 'disconnected',
      }));
    });

    socket.on(SOCKET_EVENTS.ROOM_STATE, (snapshot: RoomSnapshot) => {
      setState((prev) => ({ ...prev, room: snapshot }));
    });

    socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, (payload: { participants: Participant[] }) => {
      setState((prev) =>
        prev.room
          ? {
              ...prev,
              room: {
                ...prev.room,
                participants: payload.participants,
              },
            }
          : prev,
      );
    });

    socket.on(
      SOCKET_EVENTS.LOCK_GRANTED,
      (payload: { lock: LockState; queue: LockQueueItem[] }) => {
        setState((prev) =>
          prev.room
            ? {
                ...prev,
                room: {
                  ...prev.room,
                  lock: payload.lock,
                  queue: payload.queue,
                },
              }
            : prev,
        );
      },
    );

    socket.on(
      SOCKET_EVENTS.LOCK_DENIED,
      (payload: { reason: string; queuePosition?: number; lock: LockState; queue: LockQueueItem[] }) => {
        setState((prev) =>
          prev.room
            ? {
                ...prev,
                room: {
                  ...prev.room,
                  lock: payload.lock,
                  queue: payload.queue,
                },
                banner: {
                  kind: 'info',
                  message: payload.queuePosition
                    ? `${payload.reason}. Added to queue (#${payload.queuePosition}).`
                    : payload.reason,
                },
              }
            : prev,
        );
      },
    );

    socket.on(
      SOCKET_EVENTS.LOCK_REVOKED,
      (payload: {
        userId: string;
        reason: LockReleaseReason;
        lock: LockState;
        queue: LockQueueItem[];
      }) => {
        const myId = sessionRef.current?.userId;
        const wasMe = myId && payload.userId === myId;
        setState((prev) =>
          prev.room
            ? {
                ...prev,
                room: {
                  ...prev.room,
                  lock: payload.lock,
                  queue: payload.queue,
                  interim: null,
                },
                banner:
                  wasMe && payload.reason !== 'manual'
                    ? { kind: 'warning', message: RELEASE_REASON_TEXT[payload.reason] }
                    : prev.banner,
              }
            : prev,
        );
      },
    );

    socket.on(SOCKET_EVENTS.LOCK_QUEUE, (payload: { queue: LockQueueItem[] }) => {
      setState((prev) =>
        prev.room
          ? {
              ...prev,
              room: {
                ...prev.room,
                queue: payload.queue,
              },
            }
          : prev,
      );
    });

    socket.on(SOCKET_EVENTS.TRANSCRIPT_INTERIM, (entry: TranscriptEntry) => {
      setState((prev) =>
        prev.room
          ? {
              ...prev,
              room: {
                ...prev.room,
                interim: entry,
              },
            }
          : prev,
      );
    });

    socket.on(SOCKET_EVENTS.TRANSCRIPT_FINAL, (entry: TranscriptEntry) => {
      setState((prev) => {
        if (!prev.room) return prev;
        const alreadyExists = prev.room.transcripts.some((t) => t.id === entry.id && t.text === entry.text);
        const nextTranscripts = alreadyExists
          ? prev.room.transcripts
          : [...prev.room.transcripts, entry];
        return {
          ...prev,
          room: {
            ...prev.room,
            interim: null,
            transcripts: nextTranscripts,
          },
        };
      });
    });

    socket.on(SOCKET_EVENTS.SETTINGS_UPDATE, (settings: RoomSettings) => {
      setState((prev) =>
        prev.room
          ? {
              ...prev,
              room: {
                ...prev.room,
                settings,
              },
            }
          : prev,
      );
    });

    socket.on(SOCKET_EVENTS.MEMBER_KICK, (payload: { reason?: string }) => {
      clearSession({
        kind: 'error',
        message: payload.reason || 'You were removed from the room.',
      });
    });

    socket.on(SOCKET_EVENTS.ROOM_END, (payload: { reason?: string }) => {
      const msg =
        payload.reason === 'expired_idle'
          ? 'Room expired after 6 hours of inactivity.'
          : 'The room was ended by the lead.';
      clearSession({ kind: 'info', message: msg });
    });

    socket.on(SOCKET_EVENTS.ERROR, (err: { code?: string; message: string }) => {
      setState((prev) => ({
        ...prev,
        banner: { kind: 'error', message: err.message },
      }));
    });

    const pingInterval = setInterval(() => {
      if (!socket.connected) return;
      const sentAt = Date.now();
      socket.emit(
        SOCKET_EVENTS.LATENCY_PING,
        { clientSentAt: sentAt },
        (res?: { clientSentAt: number }) => {
          if (res && typeof res.clientSentAt === 'number') {
            setState((prev) => ({ ...prev, latencyMs: Math.max(1, Date.now() - res.clientSentAt) }));
          }
        },
      );
    }, 5000);

    return () => {
      clearInterval(pingInterval);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [serverUrl, clearSession]);

  const createRoom = useCallback(
    (name: string, password?: string): Promise<boolean> =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          setBanner({ kind: 'error', message: 'Cannot reach CueRoom server. Check Server URL.' });
          resolve(false);
          return;
        }
        setState((prev) => ({ ...prev, isJoining: true, banner: null }));
        socket.emit(
          SOCKET_EVENTS.ROOM_CREATE,
          { name, password },
          (res: AckResponse<AuthSessionData>) => {
            if (res.ok) {
              const nextSession: ActiveSession = {
                roomCode: res.data.roomCode,
                userId: res.data.userId,
                name: name.trim(),
                role: res.data.role,
                sessionToken: res.data.sessionToken,
              };
              sessionRef.current = nextSession;
              setState((prev) => ({
                ...prev,
                isJoining: false,
                session: nextSession,
                room: res.data.room,
                banner: null,
              }));
              resolve(true);
            } else {
              setState((prev) => ({
                ...prev,
                isJoining: false,
                banner: { kind: 'error', message: res.error.message },
              }));
              resolve(false);
            }
          },
        );
      }),
    [setBanner],
  );

  const joinRoom = useCallback(
    (roomCode: string, name: string, password?: string): Promise<boolean> =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          setBanner({ kind: 'error', message: 'Cannot reach CueRoom server. Check Server URL.' });
          resolve(false);
          return;
        }
        setState((prev) => ({ ...prev, isJoining: true, banner: null }));
        socket.emit(
          SOCKET_EVENTS.ROOM_JOIN,
          { roomCode, name, password },
          (res: AckResponse<AuthSessionData>) => {
            if (res.ok) {
              const nextSession: ActiveSession = {
                roomCode: res.data.roomCode,
                userId: res.data.userId,
                name: name.trim(),
                role: res.data.role,
                sessionToken: res.data.sessionToken,
              };
              sessionRef.current = nextSession;
              setState((prev) => ({
                ...prev,
                isJoining: false,
                session: nextSession,
                room: res.data.room,
                banner: null,
              }));
              resolve(true);
            } else {
              setState((prev) => ({
                ...prev,
                isJoining: false,
                banner: { kind: 'error', message: res.error.message },
              }));
              resolve(false);
            }
          },
        );
      }),
    [setBanner],
  );

  const leaveRoom = useCallback(() => {
    socketRef.current?.emit(SOCKET_EVENTS.ROOM_LEAVE);
    clearSession();
  }, [clearSession]);

  const endRoom = useCallback(() => {
    socketRef.current?.emit(SOCKET_EVENTS.ROOM_END, {});
  }, []);

  const kickMember = useCallback((targetUserId: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.MEMBER_KICK, { targetUserId });
  }, []);

  const requestLock = useCallback((force = false) => {
    socketRef.current?.emit(SOCKET_EVENTS.LOCK_REQUEST, { force });
  }, []);

  const releaseLock = useCallback((targetUserId?: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.LOCK_RELEASE, targetUserId ? { targetUserId } : {});
  }, []);

  const revokeLock = useCallback((targetUserId?: string) => {
    socketRef.current?.emit(SOCKET_EVENTS.LOCK_REVOKE, targetUserId ? { targetUserId } : {});
  }, []);

  const updateRoomSettings = useCallback(
    (settings: RoomSettings): Promise<boolean> =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket) {
          resolve(false);
          return;
        }
        socket.emit(SOCKET_EVENTS.SETTINGS_UPDATE, settings, (res: AckResponse<unknown>) => {
          if (!res.ok) {
            setBanner({ kind: 'error', message: res.error.message });
          }
          resolve(res.ok);
        });
      }),
    [setBanner],
  );

  return {
    ...state,
    setBanner,
    createRoom,
    joinRoom,
    leaveRoom,
    endRoom,
    kickMember,
    requestLock,
    releaseLock,
    revokeLock,
    updateRoomSettings,
  };
}
