import { useCallback, useState } from 'react';
import type { InputMode } from '@cueroom/shared';

export interface LocalSettings {
  displayName: string;
  serverUrl: string;
  hotkey: string;
  inputMode: InputMode;
  fontSize: number; // px, e.g. 28 - 64
  theme: 'dark' | 'high-contrast';
  micDeviceId: string;
  leadOpacity: number; // 0.3 - 1.0
}

const STORAGE_KEY = 'cueroom_settings_v1';

const DEFAULT_SETTINGS: LocalSettings = {
  displayName: '',
  serverUrl: 'http://localhost:4000',
  hotkey: 'Ctrl+Space',
  inputMode: 'hold',
  fontSize: 42,
  theme: 'dark',
  micDeviceId: '',
  leadOpacity: 0.9,
};

function loadSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LocalSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      fontSize: Math.min(72, Math.max(24, Number(parsed.fontSize ?? DEFAULT_SETTINGS.fontSize))),
      leadOpacity: Math.min(1, Math.max(0.3, Number(parsed.leadOpacity ?? DEFAULT_SETTINGS.leadOpacity))),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useLocalSettings() {
  const [settings, setSettings] = useState<LocalSettings>(() => loadSettings());

  const updateSettings = useCallback((patch: Partial<LocalSettings>) => {
    setSettings((prev) => {
      const next: LocalSettings = {
        ...prev,
        ...patch,
      };
      next.fontSize = Math.min(72, Math.max(24, next.fontSize));
      next.leadOpacity = Math.min(1, Math.max(0.3, next.leadOpacity));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  return { settings, updateSettings };
}
