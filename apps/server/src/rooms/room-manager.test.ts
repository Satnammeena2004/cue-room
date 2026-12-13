import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROOM_CODE_REGEX } from '@cueroom/shared';
import { MAX_PARTICIPANTS, ROOM_IDLE_TTL_MS, RoomError, RoomManager } from './room-manager.js';

function createTestRoomManager() {
  const events: string[] = [];
  const rm = new RoomManager({
    onLockGranted: (code, lock) => events.push(`grant:${code}:${lock.userId}`),
    onLockRevoked: (code, userId, reason) => events.push(`revoke:${code}:${userId}:${reason}`),
    onLockQueueChanged: (code, queue) => events.push(`queue:${code}:${queue.length}`),
    onRoomExpired: (code) => events.push(`expired:${code}`),
  });
  return { rm, events };
}

describe('RoomManager', () => {
  const managers: RoomManager[] = [];

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()?.dispose();
    }
    vi.useRealTimers();
  });

  it('creates room with unambiguous 6-char code and Lead role', () => {
    const { rm } = createTestRoomManager();
    managers.push(rm);

    const session = rm.createRoom({ name: 'Rohan', socketId: 'sock-1' });
    expect(session.roomCode).toMatch(ROOM_CODE_REGEX);
    expect(session.role).toBe('lead');
    expect(session.sessionToken.length).toBeGreaterThan(20);
    expect(session.room.participants).toHaveLength(1);
    expect(session.room.participants[0]?.role).toBe('lead');
  });

  it('enforces password and max 8 participants, and restores identity on reconnect', () => {
    const { rm } = createTestRoomManager();
    managers.push(rm);

    const lead = rm.createRoom({ name: 'Rohan', password: 'secret', socketId: 'sock-lead' });

    expect(() =>
      rm.joinRoom({
        roomCode: lead.roomCode,
        name: 'Priya',
        password: 'wrong',
        socketId: 'sock-2',
      }),
    ).toThrow(RoomError);

    // Join 7 members (total 8 with lead)
    const memberSessions = [];
    for (let i = 1; i <= MAX_PARTICIPANTS - 1; i++) {
      const joined = rm.joinRoom({
        roomCode: lead.roomCode,
        name: `Member ${i}`,
        password: 'secret',
        socketId: `sock-m-${i}`,
      });
      memberSessions.push(joined.session);
    }

    // 9th participant rejected
    expect(() =>
      rm.joinRoom({
        roomCode: lead.roomCode,
        name: 'Overflow',
        password: 'secret',
        socketId: 'sock-9',
      }),
    ).toThrow(/full/i);

    // Lead disconnects and reconnects with sessionToken -> succeeds and keeps Lead role
    rm.handleDisconnect('sock-lead');
    const reconnected = rm.joinRoom({
      roomCode: lead.roomCode,
      name: 'Rohan',
      sessionToken: lead.sessionToken,
      socketId: 'sock-lead-2',
    });
    expect(reconnected.isReconnect).toBe(true);
    expect(reconnected.session.userId).toBe(lead.userId);
    expect(reconnected.session.role).toBe('lead');
  });

  it('kicks member and expires idle rooms after 6 hours', () => {
    vi.useFakeTimers();
    const start = Date.now();
    vi.setSystemTime(start);

    const { rm, events } = createTestRoomManager();
    managers.push(rm);

    const lead = rm.createRoom({ name: 'Lead', socketId: 's1' });
    const member = rm.joinRoom({ roomCode: lead.roomCode, name: 'Priya', socketId: 's2' });

    const room = rm.getRoom(lead.roomCode)!;
    room.lockManager.request(member.session.userId, 'Priya');
    expect(room.lockManager.getHolderId()).toBe(member.session.userId);

    const kickRes = rm.kickMember(lead.roomCode, lead.userId, member.session.userId);
    expect(kickRes.targetSocketId).toBe('s2');
    expect(room.lockManager.getHolderId()).toBeNull();
    expect(rm.getParticipantsPublic(lead.roomCode)).toHaveLength(1);

    // Sweep after 6 hours
    const expired = rm.sweepIdleRooms(start + ROOM_IDLE_TTL_MS + 1);
    expect(expired).toEqual([lead.roomCode]);
    expect(rm.getRoomCount()).toBe(0);
    expect(events).toContain(`expired:${lead.roomCode}`);
  });
});
