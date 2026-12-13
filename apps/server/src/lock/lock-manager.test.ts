import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LockManager } from './lock-manager.js';

describe('LockManager', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves two simultaneous lock requests serially so only one user holds the lock', async () => {
    const granted: string[] = [];
    const manager = new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 60 },
      {
        onGranted: (lock) => granted.push(lock.userId),
      },
    );

    const [resA, resB] = await Promise.all([
      manager.serialize(() => manager.request('u1', 'Priya')),
      manager.serialize(() => manager.request('u2', 'Amit')),
    ]);

    expect(resA.outcome).toBe('granted');
    expect(resB.outcome).toBe('queued');
    if (resB.outcome === 'queued') {
      expect(resB.position).toBe(1);
    }
    expect(granted).toEqual(['u1']);
    expect(manager.getHolderId()).toBe('u1');
    expect(manager.getState().queue.map((q) => q.userId)).toEqual(['u2']);

    manager.dispose();
  });

  it('maintains FIFO queue order without duplicates and promotes on release', () => {
    const events: string[] = [];
    const manager = new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 60 },
      {
        onGranted: (lock) => events.push(`granted:${lock.userId}`),
        onRevoked: (userId, reason) => events.push(`revoked:${userId}:${reason}`),
      },
    );

    manager.request('u1', 'Priya');
    const r2 = manager.request('u2', 'Amit');
    const r2Dup = manager.request('u2', 'Amit');
    const r3 = manager.request('u3', 'Neha');

    expect(r2.outcome).toBe('queued');
    expect(r2Dup.outcome).toBe('queued');
    if (r2Dup.outcome === 'queued') {
      expect(r2Dup.alreadyQueued).toBe(true);
      expect(r2Dup.position).toBe(1);
    }
    expect(r3.outcome).toBe('queued');
    expect(manager.getState().queue.map((q) => q.userId)).toEqual(['u2', 'u3']);

    manager.release('u1');
    expect(manager.getHolderId()).toBe('u2');
    expect(manager.getState().queue.map((q) => q.userId)).toEqual(['u3']);

    manager.release('u2');
    expect(manager.getHolderId()).toBe('u3');
    expect(manager.getState().queue).toEqual([]);

    manager.release('u3');
    expect(manager.getHolderId()).toBeNull();
    expect(manager.getState().lock.status).toBe('IDLE');

    expect(events).toEqual([
      'granted:u1',
      'revoked:u1:manual',
      'granted:u2',
      'revoked:u2:manual',
      'granted:u3',
      'revoked:u3:manual',
    ]);

    manager.dispose();
  });

  it('auto-releases after silence timeout unless speech activity resets it, and enforces max hold timeout', () => {
    const reasons: string[] = [];
    const manager = new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 20 },
      {
        onRevoked: (userId, reason) => reasons.push(`${userId}:${reason}`),
      },
    );

    manager.request('u1', 'Priya');
    // Speech at 5s resets 7s silence timer
    vi.advanceTimersByTime(5000);
    expect(manager.getHolderId()).toBe('u1');
    manager.notifySpeechActivity('u1');

    // Still held at 10s (5s after speech)
    vi.advanceTimersByTime(5000);
    expect(manager.getHolderId()).toBe('u1');

    // No speech for 7s -> silence timeout at 12s
    vi.advanceTimersByTime(2100);
    expect(manager.getHolderId()).toBeNull();
    expect(reasons).toEqual(['u1:silence_timeout']);

    // Now test maxHoldSec (20s) even with continuous speech every 4s
    manager.request('u2', 'Amit');
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(4000);
      expect(manager.getHolderId()).toBe('u2');
      manager.notifySpeechActivity('u2');
    }
    // 16s elapsed; advance 4.1s -> hits 20s maxHoldSec
    vi.advanceTimersByTime(4100);
    expect(manager.getHolderId()).toBeNull();
    expect(reasons).toEqual(['u1:silence_timeout', 'u2:max_hold_timeout']);

    manager.dispose();
  });

  it('supports lead override and revokes previous holder immediately', () => {
    const revoked: Array<{ userId: string; reason: string }> = [];
    const manager = new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 60 },
      {
        onRevoked: (userId, reason) => revoked.push({ userId, reason }),
      },
    );

    manager.request('u1', 'Priya');
    manager.request('u2', 'Amit'); // queued

    const overrideRes = manager.request('lead-1', 'Lead', { force: true, isLead: true });
    expect(overrideRes.outcome).toBe('granted');
    expect(manager.getHolderId()).toBe('lead-1');
    expect(revoked).toEqual([{ userId: 'u1', reason: 'lead_override' }]);
    expect(manager.getState().queue.map((q) => q.userId)).toEqual(['u2']);

    manager.dispose();
  });

  it('releases immediately on disconnect and skips disconnected users in queue', () => {
    const connected = new Set(['u1', 'u3']);
    const revoked: string[] = [];
    const manager = new LockManager(
      { silenceTimeoutSec: 7, maxHoldSec: 60 },
      {
        canHold: (userId) => connected.has(userId),
        onRevoked: (userId, reason) => revoked.push(`${userId}:${reason}`),
      },
    );

    manager.request('u1', 'Priya');
    manager.request('u2', 'Amit'); // u2 is disconnected
    manager.request('u3', 'Neha');

    manager.revoke('disconnected', 'u1');
    expect(revoked).toEqual(['u1:disconnected']);
    // u2 skipped because not connected, u3 granted
    expect(manager.getHolderId()).toBe('u3');

    manager.dispose();
  });
});
