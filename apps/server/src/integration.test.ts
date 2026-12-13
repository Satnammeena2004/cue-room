import { afterEach, describe, expect, it } from 'vitest';
import { io as createIoClient, type Socket as ClientSocket } from 'socket.io-client';
import WebSocket from 'ws';
import {
  SOCKET_EVENTS,
  type AckResponse,
  type AuthSessionData,
  type TranscriptEntry,
} from '@cueroom/shared';
import { createCueRoomServer, type CueRoomServer } from './app.js';

function createNonSilentPcm16(samples = 2400): Buffer {
  const buf = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    buf.writeInt16LE(Math.round(Math.sin(i * 0.15) * 8000), i * 2);
  }
  return buf;
}

describe('5-client room & audio streaming integration', () => {
  let server: CueRoomServer | null = null;
  const clients: ClientSocket[] = [];
  const wsClients: WebSocket[] = [];

  afterEach(async () => {
    for (const ws of wsClients) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    wsClients.length = 0;

    for (const c of clients) {
      c.disconnect();
    }
    clients.length = 0;

    if (server) {
      await server.close();
      server = null;
    }
  });

  it('supports 5 clients, single-holder lock race, /audio STT broadcast, and clean room end', async () => {
    server = await createCueRoomServer({
      sttProvider: 'mock',
      jwtSecret: 'test-integration-secret',
    });

    await server.fastify.listen({ port: 0, host: '127.0.0.1' });
    const address = server.fastify.server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected numeric port');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const wsBaseUrl = `ws://127.0.0.1:${address.port}`;

    const connectClient = (): Promise<ClientSocket> =>
      new Promise((resolve, reject) => {
        const s = createIoClient(baseUrl, {
          transports: ['websocket'],
          reconnection: false,
        });
        clients.push(s);
        s.once('connect', () => resolve(s));
        s.once('connect_error', reject);
      });

    const lead = await connectClient();
    const members = await Promise.all([
      connectClient(),
      connectClient(),
      connectClient(),
      connectClient(),
    ]);

    const createAck = await new Promise<AckResponse<AuthSessionData>>((resolve) => {
      lead.emit(SOCKET_EVENTS.ROOM_CREATE, { name: 'Lead' }, resolve);
    });
    expect(createAck.ok).toBe(true);
    if (!createAck.ok) return;

    const roomCode = createAck.data.roomCode;
    const memberTokens: string[] = [];
    for (let i = 0; i < members.length; i++) {
      const m = members[i]!;
      const ack = await new Promise<AckResponse<AuthSessionData>>((resolve) => {
        m.emit(SOCKET_EVENTS.ROOM_JOIN, { roomCode, name: `Member-${i + 1}` }, resolve);
      });
      expect(ack.ok).toBe(true);
      if (ack.ok) {
        memberTokens.push(ack.data.sessionToken);
      }
    }

    // Two members race for the lock simultaneously
    const grantedEvents: string[] = [];
    lead.on(SOCKET_EVENTS.LOCK_GRANTED, (p: { lock: { status: string; userId?: string } }) => {
      if (p.lock.status === 'HELD' && p.lock.userId) {
        grantedEvents.push(p.lock.userId);
      }
    });

    const deniedPromise = new Promise<{ queuePosition?: number }>((resolve) => {
      members[0]!.once(SOCKET_EVENTS.LOCK_DENIED, resolve);
      members[1]!.once(SOCKET_EVENTS.LOCK_DENIED, resolve);
    });

    members[0]!.emit(SOCKET_EVENTS.LOCK_REQUEST, {});
    members[1]!.emit(SOCKET_EVENTS.LOCK_REQUEST, {});

    const denied = await deniedPromise;
    expect(denied.queuePosition).toBe(1);
    expect(grantedEvents).toHaveLength(1);

    const holderId = grantedEvents[0]!;
    const room = server.roomManager.getRoom(roomCode)!;
    const holderIdx = room.participants.get(holderId)?.name === 'Member-1' ? 0 : 1;
    const holderToken = memberTokens[holderIdx]!;

    // Connect /audio WS for the holder and stream non-silent PCM16 chunk
    const interimReceived = new Promise<TranscriptEntry>((resolve) => {
      lead.once(SOCKET_EVENTS.TRANSCRIPT_INTERIM, resolve);
    });
    const finalReceived = new Promise<TranscriptEntry>((resolve) => {
      lead.once(SOCKET_EVENTS.TRANSCRIPT_FINAL, resolve);
    });

    const audioWs = new WebSocket(`${wsBaseUrl}/audio?token=${encodeURIComponent(holderToken)}`);
    wsClients.push(audioWs);
    await new Promise<void>((resolve, reject) => {
      audioWs.once('open', () => resolve());
      audioWs.once('error', reject);
    });

    const chunk = createNonSilentPcm16();
    audioWs.send(chunk);

    const interim = await interimReceived;
    expect(interim.text.length).toBeGreaterThan(0);
    expect(interim.isFinal).toBe(false);

    // Release lock -> triggers finalize -> final transcript broadcast to Lead
    members[holderIdx]!.emit(SOCKET_EVENTS.LOCK_RELEASE, {});
    const finalEntry = await finalReceived;
    expect(finalEntry.isFinal).toBe(true);
    expect(finalEntry.text.length).toBeGreaterThan(0);

    // End room by lead
    const endedPromise = new Promise<void>((resolve) => {
      members[3]!.once(SOCKET_EVENTS.ROOM_END, () => resolve());
    });
    lead.emit(SOCKET_EVENTS.ROOM_END, {});
    await endedPromise;
    expect(server.roomManager.getRoomCount()).toBe(0);
  });
});
