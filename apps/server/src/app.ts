import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { Server as SocketIOServer } from 'socket.io';
import { SOCKET_EVENTS } from '@cueroom/shared';
import { getConfig, type ServerConfig } from './config.js';
import { RoomManager } from './rooms/room-manager.js';
import { createSttProvider, type SttProvider } from './stt/index.js';
import { SttBridge } from './stt/stt-bridge.js';
import { registerSocketHandlers } from './socket/register-socket.js';
import { registerAudioWebSocket } from './audio-ws/register-audio-ws.js';

export interface CueRoomServer {
  fastify: FastifyInstance;
  io: SocketIOServer;
  roomManager: RoomManager;
  sttProvider: SttProvider;
  close: () => Promise<void>;
}

export async function createCueRoomServer(
  overrides: Partial<ServerConfig> & { sttProviderInstance?: SttProvider } = {},
): Promise<CueRoomServer> {
  const config: ServerConfig = { ...getConfig(), ...overrides };

  const fastify = Fastify({ logger: process.env.NODE_ENV !== 'test' });
  const corsOrigin =
    config.corsOrigin === '*'
      ? true
      : config.corsOrigin.split(',').map((s) => s.trim());

  await fastify.register(cors, { origin: corsOrigin });

  const io = new SocketIOServer(fastify.server, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  let sttBridge: SttBridge;

  const roomManager = new RoomManager({
    onLockGranted: (roomCode, lock, queue) => {
      io.to(roomCode).emit(SOCKET_EVENTS.LOCK_GRANTED, { lock, queue });
    },
    onLockRevoked: (roomCode, revokedUserId, reason, lock, queue) => {
      sttBridge.finalizeSession(roomCode, revokedUserId);
      io.to(roomCode).emit(SOCKET_EVENTS.LOCK_REVOKED, {
        userId: revokedUserId,
        reason,
        lock,
        queue,
      });
      io.to(roomCode).emit(SOCKET_EVENTS.PRESENCE_UPDATE, {
        participants: roomManager.getParticipantsPublic(roomCode),
      });
    },
    onLockQueueChanged: (roomCode, queue) => {
      io.to(roomCode).emit(SOCKET_EVENTS.LOCK_QUEUE, { queue });
    },
    onRoomExpired: (roomCode) => {
      sttBridge.closeRoomSessions(roomCode);
      io.to(roomCode).emit(SOCKET_EVENTS.ROOM_END, {
        roomCode,
        reason: 'expired_idle',
      });
      io.in(roomCode).socketsLeave(roomCode);
    },
  });

  const sttProvider = overrides.sttProviderInstance ?? createSttProvider(config);
  sttBridge = new SttBridge(sttProvider, roomManager, io);

  const socketHandlers = registerSocketHandlers(io, roomManager);
  const wss = registerAudioWebSocket(fastify.server, roomManager, sttBridge);

  fastify.get('/health', async () => {
    return {
      status: 'ok',
      service: 'cueroom-server',
      sttProvider: sttProvider.name,
      rooms: roomManager.getRoomCount(),
      timestamp: Date.now(),
    };
  });

  const close = async (): Promise<void> => {
    socketHandlers.dispose();
    sttBridge.dispose();
    roomManager.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await fastify.close();
  };

  return { fastify, io, roomManager, sttProvider, close };
}
