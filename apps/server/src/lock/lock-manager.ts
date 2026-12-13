import type {
  LockQueueItem,
  LockReleaseReason,
  LockState,
  RoomSettings,
} from '@cueroom/shared';

export interface LockManagerHooks {
  onGranted?: (lock: Extract<LockState, { status: 'HELD' }>, queue: LockQueueItem[]) => void;
  onRevoked?: (
    revokedUserId: string,
    reason: LockReleaseReason,
    lock: LockState,
    queue: LockQueueItem[],
  ) => void;
  onQueueChanged?: (queue: LockQueueItem[], lock: LockState) => void;
  canHold?: (userId: string) => boolean;
  now?: () => number;
}

export type LockRequestResult =
  | { outcome: 'granted'; lock: Extract<LockState, { status: 'HELD' }>; queue: LockQueueItem[] }
  | { outcome: 'already_held'; lock: Extract<LockState, { status: 'HELD' }>; queue: LockQueueItem[] }
  | {
      outcome: 'queued';
      position: number;
      alreadyQueued: boolean;
      lock: LockState;
      queue: LockQueueItem[];
    };

export class LockManager {
  private lock: LockState = { status: 'IDLE' };
  private queue: LockQueueItem[] = [];
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private settings: RoomSettings;
  private readonly now: () => number;
  private opChain: Promise<unknown> = Promise.resolve();

  constructor(
    initialSettings: RoomSettings = { silenceTimeoutSec: 7, maxHoldSec: 60 },
    private readonly hooks: LockManagerHooks = {},
  ) {
    this.settings = { ...initialSettings };
    this.now = hooks.now ?? (() => Date.now());
  }

  /**
   * Ensures async callers are serialized strictly in arrival order.
   */
  serialize<T>(fn: () => T): Promise<T> {
    const next = this.opChain.then(fn, fn);
    this.opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  getState(): { lock: LockState; queue: LockQueueItem[]; settings: RoomSettings } {
    return {
      lock: this.lock.status === 'HELD' ? { ...this.lock } : { status: 'IDLE' },
      queue: this.queue.map((item) => ({ ...item })),
      settings: { ...this.settings },
    };
  }

  getHolderId(): string | null {
    return this.lock.status === 'HELD' ? this.lock.userId : null;
  }

  request(
    userId: string,
    userName: string,
    options: { force?: boolean; isLead?: boolean } = {},
  ): LockRequestResult {
    const force = Boolean(options.force && options.isLead);

    if (this.lock.status === 'HELD' && this.lock.userId === userId) {
      return {
        outcome: 'already_held',
        lock: { ...this.lock },
        queue: this.cloneQueue(),
      };
    }

    if (force && this.lock.status === 'HELD') {
      const prevHolderId = this.lock.userId;
      this.clearTimers();
      this.queue = this.queue.filter((item) => item.userId !== userId);
      const grantedLock = this.grantInternal(userId, userName);
      const queueSnapshot = this.cloneQueue();
      this.hooks.onRevoked?.(prevHolderId, 'lead_override', { ...grantedLock }, queueSnapshot);
      this.hooks.onGranted?.({ ...grantedLock }, queueSnapshot);
      return {
        outcome: 'granted',
        lock: { ...grantedLock },
        queue: queueSnapshot,
      };
    }

    if (this.lock.status === 'IDLE') {
      this.queue = this.queue.filter((item) => item.userId !== userId);
      const grantedLock = this.grantInternal(userId, userName);
      const queueSnapshot = this.cloneQueue();
      this.hooks.onGranted?.({ ...grantedLock }, queueSnapshot);
      return {
        outcome: 'granted',
        lock: { ...grantedLock },
        queue: queueSnapshot,
      };
    }

    // Currently HELD by another user -> add to FIFO queue without duplicates
    const existingIndex = this.queue.findIndex((item) => item.userId === userId);
    if (existingIndex !== -1) {
      return {
        outcome: 'queued',
        position: existingIndex + 1,
        alreadyQueued: true,
        lock: { ...this.lock },
        queue: this.cloneQueue(),
      };
    }

    this.queue.push({
      userId,
      name: userName,
      requestedAt: this.now(),
    });
    const queueSnapshot = this.cloneQueue();
    this.hooks.onQueueChanged?.(queueSnapshot, { ...this.lock });
    return {
      outcome: 'queued',
      position: this.queue.length,
      alreadyQueued: false,
      lock: { ...this.lock },
      queue: queueSnapshot,
    };
  }

  release(userId: string): { released: boolean; removedFromQueue: boolean } {
    if (this.lock.status === 'HELD' && this.lock.userId === userId) {
      this.revokeCurrent('manual');
      return { released: true, removedFromQueue: false };
    }

    const beforeLen = this.queue.length;
    this.queue = this.queue.filter((item) => item.userId !== userId);
    if (this.queue.length !== beforeLen) {
      this.hooks.onQueueChanged?.(this.cloneQueue(), this.getState().lock);
      return { released: false, removedFromQueue: true };
    }

    return { released: false, removedFromQueue: false };
  }

  revoke(reason: LockReleaseReason, targetUserId?: string): boolean {
    let changed = false;

    if (targetUserId) {
      const beforeLen = this.queue.length;
      this.queue = this.queue.filter((item) => item.userId !== targetUserId);
      if (this.queue.length !== beforeLen) {
        changed = true;
      }
    }

    if (this.lock.status === 'HELD' && (!targetUserId || this.lock.userId === targetUserId)) {
      this.revokeCurrent(reason);
      return true;
    }

    if (changed) {
      this.hooks.onQueueChanged?.(this.cloneQueue(), this.getState().lock);
    }
    return false;
  }

  notifySpeechActivity(userId: string): boolean {
    if (this.lock.status !== 'HELD' || this.lock.userId !== userId) {
      return false;
    }
    this.armSilenceTimer(userId);
    return true;
  }

  updateSettings(nextSettings: RoomSettings): void {
    this.settings = { ...nextSettings };
    if (this.lock.status === 'HELD') {
      const holderId = this.lock.userId;
      const elapsed = this.now() - this.lock.since;
      const maxHoldMs = this.settings.maxHoldSec * 1000;
      const remaining = maxHoldMs - elapsed;

      this.lock = {
        ...this.lock,
        expiresAt: this.lock.since + maxHoldMs,
      };

      this.armSilenceTimer(holderId);

      if (this.maxHoldTimer) {
        clearTimeout(this.maxHoldTimer);
        this.maxHoldTimer = null;
      }
      if (remaining <= 0) {
        this.revokeCurrent('max_hold_timeout');
      } else {
        this.maxHoldTimer = setTimeout(() => {
          if (this.lock.status === 'HELD' && this.lock.userId === holderId) {
            this.revokeCurrent('max_hold_timeout');
          }
        }, remaining);
      }
    }
  }

  dispose(): void {
    this.clearTimers();
    this.queue = [];
    this.lock = { status: 'IDLE' };
  }

  private grantInternal(userId: string, userName: string): Extract<LockState, { status: 'HELD' }> {
    const since = this.now();
    const maxHoldMs = this.settings.maxHoldSec * 1000;
    const held: Extract<LockState, { status: 'HELD' }> = {
      status: 'HELD',
      userId,
      userName,
      since,
      expiresAt: since + maxHoldMs,
    };
    this.lock = held;

    this.armSilenceTimer(userId);
    this.maxHoldTimer = setTimeout(() => {
      if (this.lock.status === 'HELD' && this.lock.userId === userId) {
        this.revokeCurrent('max_hold_timeout');
      }
    }, maxHoldMs);

    return held;
  }

  private armSilenceTimer(userId: string): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
    }
    this.silenceTimer = setTimeout(() => {
      if (this.lock.status === 'HELD' && this.lock.userId === userId) {
        this.revokeCurrent('silence_timeout');
      }
    }, this.settings.silenceTimeoutSec * 1000);
  }

  private revokeCurrent(reason: LockReleaseReason): void {
    if (this.lock.status !== 'HELD') return;
    const prevUserId = this.lock.userId;
    this.clearTimers();
    this.lock = { status: 'IDLE' };

    // Promote the next eligible user in FIFO order, if any
    let nextHolder: LockQueueItem | undefined;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift()!;
      if (!this.hooks.canHold || this.hooks.canHold(candidate.userId)) {
        nextHolder = candidate;
        break;
      }
    }

    if (nextHolder) {
      const grantedLock = this.grantInternal(nextHolder.userId, nextHolder.name);
      const queueSnapshot = this.cloneQueue();
      this.hooks.onRevoked?.(prevUserId, reason, { ...grantedLock }, queueSnapshot);
      this.hooks.onGranted?.({ ...grantedLock }, queueSnapshot);
      return;
    }

    const queueSnapshot = this.cloneQueue();
    this.hooks.onRevoked?.(prevUserId, reason, { status: 'IDLE' }, queueSnapshot);
  }

  private clearTimers(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.maxHoldTimer) {
      clearTimeout(this.maxHoldTimer);
      this.maxHoldTimer = null;
    }
  }

  private cloneQueue(): LockQueueItem[] {
    return this.queue.map((item) => ({ ...item }));
  }
}
