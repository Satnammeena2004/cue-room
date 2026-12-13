import { describe, expect, it, vi } from 'vitest';
import type { Server as SocketIOServer } from 'socket.io';
import { SOCKET_EVENTS } from '@cueroom/shared';
import { RoomManager } from '../rooms/room-manager.js';
import { SttBridge } from './stt-bridge.js';
import type { SttProvider, SttSession, SttSessionCallbacks } from './types.js';

describe('SttBridge', () => {
  it('drops audio from non-holders and forwards audio only from current lock holder', () => {
    const sentChunks: Buffer[] = [];
    let sessionCallbacks: SttSessionCallbacks | null = null;

    const fakeProvider: SttProvider = {
      name: 'fake',
      createSession(callbacks): SttSession {
        sessionCallbacks = callbacks;
        return {
          sendAudio: (chunk) => sentChunks.push(chunk),
          finalize: () => {},
          close: () => {},
        };
      },
    };

    const emitted: Array<{ event: string; payload: unknown }> = [];
    const fakeIo = {
      to: () => ({
        emit: (event: string, payload: unknown) => {
          emitted.push({ event, payload });
        },
      }),
    } as unknown as SocketIOServer;

    const rm = new RoomManager({
      onLockGranted: () => {},
      onLockRevoked: () => {},
      onLockQueueChanged: () => {},
      onRoomExpired: () => {},
    });

    const lead = rm.createRoom({ name: 'Lead', socketId: 's1' });
    const member = rm.joinRoom({ roomCode: lead.roomCode, name: 'Priya', socketId: 's2' });

    const bridge = new SttBridge(fakeProvider, rm, fakeIo);
    const chunk = Buffer.from([1, 2, 3, 4]);

    // Nobody holds lock -> dropped
    bridge.handleAudioFrame(lead.roomCode, member.session.userId, chunk);
    expect(sentChunks).toHaveLength(0);

    // Lead holds lock -> Member's audio is dropped, Lead's audio is forwarded
    const room = rm.getRoom(lead.roomCode)!;
    room.lockManager.request(lead.userId, 'Lead');

    bridge.handleAudioFrame(lead.roomCode, member.session.userId, chunk);
    expect(sentChunks).toHaveLength(0);

    bridge.handleAudioFrame(lead.roomCode, lead.userId, chunk);
    expect(sentChunks).toHaveLength(1);

    // STT emits interim and final transcripts
    expect(sessionCallbacks).not.toBeNull();
    sessionCallbacks!.onTranscript({ text: 'Hello client', isFinal: false });
    sessionCallbacks!.onTranscript({ text: 'Hello client, shipping tomorrow.', isFinal: true });

    const events = emitted.map((e) => e.event);
    expect(events).toContain(SOCKET_EVENTS.TRANSCRIPT_INTERIM);
    expect(events).toContain(SOCKET_EVENTS.TRANSCRIPT_FINAL);
    expect(room.transcripts).toHaveLength(1);
    expect(room.transcripts[0]?.text).toBe('Hello client, shipping tomorrow.');

    bridge.dispose();
    rm.dispose();
  });
});
