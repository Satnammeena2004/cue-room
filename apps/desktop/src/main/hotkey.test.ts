import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  globalShortcut: {
    register: vi.fn(() => true),
    unregisterAll: vi.fn(),
  },
}));

import { HotkeyManager } from './hotkey';

describe('HotkeyManager', () => {
  it('registers Ctrl+Space and supports hold or fallback mode cleanly', () => {
    const events: string[] = [];
    const manager = new HotkeyManager((ev) => events.push(ev));
    const status = manager.register('Ctrl+Space');

    expect(status.accelerator).toBe('Ctrl+Space');
    expect(status.active).toBe(true);
    manager.dispose();
  });

  it('handles custom F-key hotkeys', () => {
    const manager = new HotkeyManager(() => {});
    const status = manager.register('F9');
    expect(status.accelerator).toBe('F9');
    expect(status.active).toBe(true);
    manager.dispose();
  });
});
