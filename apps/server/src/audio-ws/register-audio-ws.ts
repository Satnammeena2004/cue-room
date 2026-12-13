import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifySessionToken } from '../auth/jwt.js';
import type { RoomManager } from '../rooms/room-manager.js';
import type { SttBridge } from '../stt/stt-bridge.js';

const MAX_AUDIO_CHUNK_BYTES = 32_768; // 1s of 16kHz PCM16 mono

export function registerAudioWebSocket(
  httpServer: HttpServer,
  roomManager: RoomManager,
  sttBridge: SttBridge,
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_AUDIO_CHUNK_BYTES,
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== '/audio') {
      return;
    }

    const token =
      reqUrl.searchParams.get('token') ??
      extractBearerToken(req.headers.authorization);

    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const participant = roomManager.getParticipant(payload.roomCode, payload.userId);
    if (!participant) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, payload);
    });
  });

  wss.on(
    'connection',
    (
      ws: WebSocket,
      _req: IncomingMessage,
      session: { roomCode: string; userId: string },
    ) => {
      ws.on('message', (data, isBinary) => {
        if (!isBinary) return;
        const buf = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);

        if (buf.length === 0 || buf.length > MAX_AUDIO_CHUNK_BYTES) {
          return;
        }

        sttBridge.handleAudioFrame(session.roomCode, session.userId, buf);
      });

      ws.on('error', (err) => {
        console.warn('[audio-ws] Socket error:', err.message);
      });
    },
  );

  return wss;
}

function extractBearerToken(header?: string): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() === 'bearer' && token) {
    return token;
  }
  return null;
}
