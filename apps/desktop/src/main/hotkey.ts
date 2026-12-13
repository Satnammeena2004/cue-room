import { globalShortcut } from 'electron';
import type { HotkeyEventType, HotkeyStatus } from './types';

interface ParsedHotkey {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  keycode: number;
  modifierKeycodes: Set<number>;
}

type UiohookModule = typeof import('uiohook-napi');

export class HotkeyManager {
  private uiohook: UiohookModule | null = null;
  private uiohookStarted = false;
  private supportsHold = false;
  private currentAccelerator = 'Ctrl+Space';
  private parsed: ParsedHotkey | null = null;
  private isPressed = false;
  private fallbackRegistered = false;
  private disposed = false;

  constructor(private readonly onTrigger: (event: HotkeyEventType) => void) {
    this.initUiohook();
  }

  private initUiohook(): void {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('uiohook-napi') as UiohookModule;
      if (mod?.uIOhook && mod?.UiohookKey) {
        this.uiohook = mod;
        this.supportsHold = true;

        mod.uIOhook.on('keydown', (e) => {
          if (!this.parsed || this.isPressed) return;
          if (
            e.keycode === this.parsed.keycode &&
            Boolean(e.ctrlKey) === this.parsed.ctrl &&
            Boolean(e.shiftKey) === this.parsed.shift &&
            Boolean(e.altKey) === this.parsed.alt &&
            Boolean(e.metaKey) === this.parsed.meta
          ) {
            this.isPressed = true;
            this.onTrigger('down');
          }
        });

        mod.uIOhook.on('keyup', (e) => {
          if (!this.parsed || !this.isPressed) return;
          if (
            e.keycode === this.parsed.keycode ||
            this.parsed.modifierKeycodes.has(e.keycode)
          ) {
            this.isPressed = false;
            this.onTrigger('up');
          }
        });
      }
    } catch (err) {
      console.warn(
        '[hotkey] uiohook-napi unavailable, falling back to Electron globalShortcut toggle mode:',
        err instanceof Error ? err.message : String(err),
      );
      this.uiohook = null;
      this.supportsHold = false;
    }
  }

  register(accelerator: string): HotkeyStatus {
    this.clearCurrent();
    const cleaned = accelerator.trim() || 'Ctrl+Space';
    this.currentAccelerator = cleaned;

    if (this.uiohook && this.supportsHold) {
      const parsed = this.parseAccelerator(cleaned, this.uiohook.UiohookKey);
      if (parsed) {
        this.parsed = parsed;
        if (!this.uiohookStarted) {
          try {
            this.uiohook.uIOhook.start();
            this.uiohookStarted = true;
          } catch (err) {
            console.warn('[hotkey] Failed to start uiohook:', err);
            this.supportsHold = false;
            this.parsed = null;
            return this.registerElectronFallback(cleaned);
          }
        }
        return {
          accelerator: cleaned,
          supportsHold: true,
          active: true,
        };
      }
    }

    return this.registerElectronFallback(cleaned);
  }

  private registerElectronFallback(accelerator: string): HotkeyStatus {
    const electronAccel = accelerator.replace(/\bCtrl\b/gi, 'CommandOrControl');
    try {
      const ok = globalShortcut.register(electronAccel, () => {
        this.onTrigger('toggle');
      });
      this.fallbackRegistered = ok;
      return {
        accelerator,
        supportsHold: false,
        active: ok,
        error: ok
          ? 'Global key-up unavailable for this shortcut; hotkey uses toggle mode.'
          : `Could not register shortcut "${accelerator}" (it may be in use by another app).`,
      };
    } catch (err) {
      return {
        accelerator,
        supportsHold: false,
        active: false,
        error: err instanceof Error ? err.message : 'Invalid hotkey',
      };
    }
  }

  private clearCurrent(): void {
    this.isPressed = false;
    this.parsed = null;
    if (this.fallbackRegistered) {
      globalShortcut.unregisterAll();
      this.fallbackRegistered = false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearCurrent();
    if (this.uiohook && this.uiohookStarted) {
      try {
        this.uiohook.uIOhook.stop();
      } catch {
        // ignore
      }
      this.uiohookStarted = false;
    }
  }

  getStatus(): HotkeyStatus {
    return {
      accelerator: this.currentAccelerator,
      supportsHold: this.supportsHold,
      active: Boolean(this.parsed) || this.fallbackRegistered,
    };
  }

  private parseAccelerator(
    accelerator: string,
    UiohookKey: UiohookModule['UiohookKey'],
  ): ParsedHotkey | null {
    const parts = accelerator
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length === 0) return null;

    let ctrl = false;
    let shift = false;
    let alt = false;
    let meta = false;
    const modifierKeycodes = new Set<number>();
    let mainKeyToken: string | null = null;

    for (const part of parts) {
      const upper = part.toUpperCase();
      if (upper === 'CTRL' || upper === 'CONTROL' || upper === 'COMMANDORCONTROL') {
        ctrl = true;
        modifierKeycodes.add(UiohookKey.Ctrl);
        modifierKeycodes.add(UiohookKey.CtrlRight);
      } else if (upper === 'SHIFT') {
        shift = true;
        modifierKeycodes.add(UiohookKey.Shift);
        modifierKeycodes.add(UiohookKey.ShiftRight);
      } else if (upper === 'ALT') {
        alt = true;
        modifierKeycodes.add(UiohookKey.Alt);
        modifierKeycodes.add(UiohookKey.AltRight);
      } else if (upper === 'META' || upper === 'SUPER' || upper === 'WIN') {
        meta = true;
        modifierKeycodes.add(UiohookKey.Meta);
        modifierKeycodes.add(UiohookKey.MetaRight);
      } else {
        mainKeyToken = upper;
      }
    }

    if (!mainKeyToken) return null;

    const keyMap: Record<string, number> = {
      SPACE: UiohookKey.Space,
      ENTER: UiohookKey.Enter,
      TAB: UiohookKey.Tab,
      BACKSPACE: UiohookKey.Backspace,
      ESCAPE: UiohookKey.Escape,
      ESC: UiohookKey.Escape,
      UP: UiohookKey.ArrowUp,
      DOWN: UiohookKey.ArrowDown,
      LEFT: UiohookKey.ArrowLeft,
      RIGHT: UiohookKey.ArrowRight,
      BACKQUOTE: UiohookKey.Backquote,
      '`': UiohookKey.Backquote,
      ';': UiohookKey.Semicolon,
      ',': UiohookKey.Comma,
      '.': UiohookKey.Period,
      '/': UiohookKey.Slash,
      '\\': UiohookKey.Backslash,
      '-': UiohookKey.Minus,
      '=': UiohookKey.Equal,
      '[': UiohookKey.BracketLeft,
      ']': UiohookKey.BracketRight,
    };

    for (let i = 1; i <= 12; i++) {
      const fk = `F${i}` as keyof typeof UiohookKey;
      if (typeof UiohookKey[fk] === 'number') {
        keyMap[`F${i}`] = UiohookKey[fk];
      }
    }
    for (let code = 65; code <= 90; code++) {
      const ch = String.fromCharCode(code) as keyof typeof UiohookKey;
      if (typeof UiohookKey[ch] === 'number') {
        keyMap[ch] = UiohookKey[ch];
      }
    }
    for (let d = 0; d <= 9; d++) {
      const dk = String(d) as keyof typeof UiohookKey;
      if (typeof UiohookKey[dk] === 'number') {
        keyMap[String(d)] = UiohookKey[dk];
      }
    }

    const keycode = keyMap[mainKeyToken];
    if (typeof keycode !== 'number') {
      return null;
    }

    return { ctrl, shift, alt, meta, keycode, modifierKeycodes };
  }
}
