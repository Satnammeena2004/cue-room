import type { Server as SocketIOServer, Socket } from 'socket.io';
import {
  SOCKET_EVENTS,
  latencyPingSchema,
  lockReleaseSchema,
  lockRequestSchema,
  lockRevokeSchema,
  memberKickSchema,
  roomCreateSchema,
  roomEndSchema,
  roomJoinSchema,
  settingsUpdateSchema,
  type AckResponse,
  type AuthSessionData,
} from '@cueroom/shared';
import { SlidingWindowRateLimiter } from '../auth/rate-limit.js';
import { RoomError, type RoomManager } from '../rooms/room-manager.js';

export function registerSocketHandlers(
  io: SocketIOServer,
  roomManager: RoomManager,
): { dispose: () => void } {
  // 10 join/create attempts per minute per IP
  const joinRateLimiter = new SlidingWindowRateLimiter(10, 60_000);
  // 40 control messages per 10 seconds per socket
  const socketRateLimiter = new SlidingWindowRateLimiter(40, 10_000);

  const pruneTimer = setInterval(() => {
    joinRateLimiter.prune();
    socketRateLimiter.prune();
  }, 60_000);
  pruneTimer.unref?.();

  const replyErr = <T>(
    ack: ((res: AckResponse<T>) => void) | undefined,
    socket: Socket,
    code: string,
    message: string,
  ): void => {
    const error = { code, message };
    if (typeof ack === 'function') {
      ack({ ok: false, error });
    } else {
      socket.emit(SOCKET_EVENTS.ERROR, error);
    }
  };

  const checkSocketRate = (socket: Socket): boolean => {
    if (!socketRateLimiter.allow(socket.id)) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down.',
      });
      return false;
    }
    return true;
  };

  const getClientIp = (socket: Socket): string => {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0]!.trim();
    }
    return socket.handshake.address || 'unknown';
  };

  io.on('connection', (socket) => {
    socket.on(
      SOCKET_EVENTS.ROOM_CREATE,
      (rawPayload: unknown, ack?: (res: AckResponse<AuthSessionData>) => void) => {
        const ip = getClientIp(socket);
        if (!joinRateLimiter.allow(ip)) {
          return replyErr(ack, socket, 'RATE_LIMITED', 'Too many room attempts. Try again in a minute.');
        }

        const parsed = roomCreateSchema.safeParse(rawPayload);
        if (!parsed.success) {
          return replyErr(ack, socket, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid input');
        }

        try {
          const prevMembership = roomManager.getMembershipBySocket(socket.id);
          if (prevMembership) {
            socket.leave(prevMembership.roomCode);
            roomManager.leaveRoom(socket.id);
          }

          const session = roomManager.createRoom({
            name: parsed.data.name,
            password: parsed.data.password,
            socketId: socket.id,
          });
          socket.join(session.roomCode);

          if (typeof ack === 'function') {
            ack({ ok: true, data: session });
          }
          socket.emit(SOCKET_EVENTS.ROOM_STATE, session.room);
        } catch (err) {
          const code = err instanceof RoomError ? err.code : 'INTERNAL_ERROR';
          const message = err instanceof Error ? err.message : 'Unable to create room';
          replyErr(ack, socket, code, message);
        }
      },
    );

    socket.on(
      SOCKET_EVENTS.ROOM_JOIN,
      (rawPayload: unknown, ack?: (res: AckResponse<AuthSessionData>) => void) => {
        const ip = getClientIp(socket);
        if (!joinRateLimiter.allow(ip)) {
          return replyErr(ack, socket, 'RATE_LIMITED', 'Too many join attempts. Please wait a minute.');
        }

        const parsed = roomJoinSchema.safeParse(rawPayload);
        if (!parsed.success) {
          return replyErr(ack, socket, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid input');
        }

        try {
          const { session, replacedSocketId } = roomManager.joinRoom({
            roomCode: parsed.data.roomCode,
            name: parsed.data.name,
            password: parsed.data.password,
            sessionToken: parsed.data.sessionToken,
            socketId: socket.id,
          });

          if (replacedSocketId) {
            const oldSocket = io.sockets.sockets.get(replacedSocketId);
            if (oldSocket) {
              oldSocket.leave(session.roomCode);
              oldSocket.disconnect(true);
            }
          }

          socket.join(session.roomCode);

          if (typeof ack === 'function') {
            ack({ ok: true, data: session });
          }

          socket.emit(SOCKET_EVENTS.ROOM_STATE, session.room);
          io.to(session.roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
            participants: roomManager.getParticipantsPublic(session.roomCode),
          });
        } catch (err) {
          const code = err instanceof RoomError ? err.code : 'INTERNAL_ERROR';
          const message = err instanceof Error ? err.message : 'Unable to join room';
          replyErr(ack, socket, code, message);
        }
      },
    );

    socket.on(SOCKET_EVENTS.ROOM_LEAVE, () => {
      const membership = roomManager.leaveRoom(socket.id);
      if (!membership) return;
      socket.leave(membership.roomCode);
      io.to(membership.roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
        participants: roomManager.getParticipantsPublic(membership.roomCode),
      });
    });

    socket.on(SOCKET_EVENTS.ROOM_END, (rawPayload: unknown, ack?: (res: AckResponse<null>) => void) => {
      if (!checkSocketRate(socket)) return;
      const parsed = roomEndSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        return replyErr(ack, socket, 'VALIDATION_ERROR', 'Invalid payload');
      }
      const membership = roomManager.getMembershipBySocket(socket.id);
      if (!membership) {
        return replyErr(ack, socket, 'NOT_IN_ROOM', 'You are not in a room');
      }

      try {
        roomManager.endRoom(membership.roomCode, membership.userId);
        io.to(membership.roomCode).emit(SOCKET_EVENTS.ROOM_END, {
          roomCode: membership.roomCode,
          reason: 'ended_by_lead',
        });
        io.in(membership.roomCode).socketsLeave(membership.roomCode);
        if (typeof ack === 'function') {
          ack({ ok: true, data: null });
        }
      } catch (err) {
        const code = err instanceof RoomError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : 'Unable to end room';
        replyErr(ack, socket, code, message);
      }
    });

    socket.on(SOCKET_EVENTS.MEMBER_KICK, (rawPayload: unknown, ack?: (res: AckResponse<null>) => void) => {
      if (!checkSocketRate(socket)) return;
      const parsed = memberKickSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return replyErr(ack, socket, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid payload');
      }

      const membership = roomManager.getMembershipBySocket(socket.id);
      if (!membership) {
        return replyErr(ack, socket, 'NOT_IN_ROOM', 'You are not in a room');
      }

      try {
        const { targetSocketId } = roomManager.kickMember(
          membership.roomCode,
          membership.userId,
          parsed.data.targetUserId,
        );

        if (targetSocketId) {
          const targetSocket = io.sockets.sockets.get(targetSocketId);
          if (targetSocket) {
            targetSocket.emit(SOCKET_EVENTS.MEMBER_KICK, {
              roomCode: membership.roomCode,
              reason: 'You were removed from the room by the lead.',
            });
            targetSocket.leave(membership.roomCode);
          }
        }

        io.to(membership.roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
          participants: roomManager.getParticipantsPublic(membership.roomCode),
        });

        if (typeof ack === 'function') {
          ack({ ok: true, data: null });
        }
      } catch (err) {
        const code = err instanceof RoomError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : 'Unable to kick member';
        replyErr(ack, socket, code, message);
      }
    });

    socket.on(SOCKET_EVENTS.LOCK_REQUEST, async (rawPayload: unknown) => {
      if (!checkSocketRate(socket)) return;
      const parsed = lockRequestSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) {
        socket.emit(SOCKET_EVENTS.ERROR, {
          code: 'VALIDATION_ERROR',
          message: 'Invalid lock request payload',
        });
        return;
      }

      const membership = roomManager.getMembershipBySocket(socket.id);
      if (!membership) return;

      const room = roomManager.getRoom(membership.roomCode);
      const participant = room?.participants.get(membership.userId);
      if (!room || !participant) return;

      roomManager.touch(membership.roomCode);

      const result = await room.lockManager.serialize(() =>
        room.lockManager.request(participant.userId, participant.name, {
          force: parsed.data.force,
          isLead: participant.role === 'lead',
        }),
      );

      if (result.outcome === 'queued') {
        socket.emit(SOCKET_EVENTS.LOCK_DENIED, {
          reason:
            result.lock.status === 'HELD'
              ? `${result.lock.userName} is currently speaking`
              : 'Lock is held',
          queuePosition: result.position,
          lock: result.lock,
          queue: result.queue,
        });
      } else if (result.outcome === 'already_held') {
        socket.emit(SOCKET_EVENTS.LOCK_GRANTED, {
          lock: result.lock,
          queue: result.queue,
        });
      }
    });

    socket.on(SOCKET_EVENTS.LOCK_RELEASE, async (rawPayload: unknown) => {
      if (!checkSocketRate(socket)) return;
      const parsed = lockReleaseSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) return;

      const membership = roomManager.getMembershipBySocket(socket.id);
      if (!membership) return;

      const room = roomManager.getRoom(membership.roomCode);
      const participant = room?.participants.get(membership.userId);
      if (!room || !participant) return;

      roomManager.touch(membership.roomCode);

      await room.lockManager.serialize(() => {
        // Lead can release another user's lock if targetUserId is passed
        if (
          parsed.data.targetUserId &&
          parsed.data.targetUserId !== participant.userId &&
          participant.role === 'lead'
        ) {
          room.lockManager.revoke('lead_revoked', parsed.data.targetUserId);
          return;
        }
        room.lockManager.release(participant.userId);
      });
    });

    socket.on(SOCKET_EVENTS.LOCK_REVOKE, async (rawPayload: unknown) => {
      if (!checkSocketRate(socket)) return;
      const parsed = lockRevokeSchema.safeParse(rawPayload ?? {});
      if (!parsed.success) return;

      const membership = roomManager.getMembershipBySocket(socket.id);
      if (!membership) return;

      const room = roomManager.getRoom(membership.roomCode);
      const participant = room?.participants.get(membership.userId);
      if (!room || !participant) return;

      if (participant.role !== 'lead') {
        socket.emit(SOCKET_EVENTS.ERROR, {
          code: 'FORBIDDEN',
          message: 'Only the room lead can revoke the lock',
        });
        return;
      }

      roomManager.touch(membership.roomCode);
      await room.lockManager.serialize(() => {
        room.lockManager.revoke('lead_revoked', parsed.data.targetUserId);
      });
    });

    socket.on(
      SOCKET_EVENTS.SETTINGS_UPDATE,
      (rawPayload: unknown, ack?: (res: AckResponse<unknown>) => void) => {
        if (!checkSocketRate(socket)) return;
        const parsed = settingsUpdateSchema.safeParse(rawPayload);
        if (!parsed.success) {
          return replyErr(ack, socket, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid settings');
        }

        const membership = roomManager.getMembershipBySocket(socket.id);
        if (!membership) {
          return replyErr(ack, socket, 'NOT_IN_ROOM', 'You are not in a room');
        }

        try {
          const updated = roomManager.updateSettings(
            membership.roomCode,
            membership.userId,
            parsed.data,
          );
          io.to(membership.roomCode).emit(SOCKET_EVENTS.SETTINGS_UPDATE, updated);
          const snapshot = roomManager.getSnapshot(membership.roomCode);
          if (snapshot) {
            io.to(membership.roomCode).emit(SOCKET_EVENTS.ROOM_STATE, snapshot);
          }
          if (typeof ack === 'function') {
            ack({ ok: true, data: updated });
          }
        } catch (err) {
          const code = err instanceof RoomError ? err.code : 'INTERNAL_ERROR';
          const message = err instanceof Error ? err.message : 'Unable to update settings';
          replyErr(ack, socket, code, message);
        }
      },
    );

    socket.on(
      SOCKET_EVENTS.LATENCY_PING,
      (rawPayload: unknown, ack?: (res: { clientSentAt: number; serverTime: number }) => void) => {
        const parsed = latencyPingSchema.safeParse(rawPayload);
        if (!parsed.success) return;
        const reply = {
          clientSentAt: parsed.data.clientSentAt,
          serverTime: Date.now(),
        };
        if (typeof ack === 'function') {
          ack(reply);
        } else {
          socket.emit(SOCKET_EVENTS.LATENCY_PING, reply);
        }
      },
    );

    socket.on('disconnect', () => {
      socketRateLimiter.clearKey(socket.id);
      const membership = roomManager.handleDisconnect(socket.id);
      if (!membership) return;
      io.to(membership.roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
        participants: roomManager.getParticipantsPublic(membership.roomCode),
      });
    });
  });

  return {
    dispose: () => {
      clearInterval(pruneTimer);
    },
  };
}
