import React, { useEffect, useState } from 'react';
import { X, Mic, Keyboard, Server, Sliders, AlertTriangle } from 'lucide-react';
import type { RoomSettings } from '@cueroom/shared';
import type { LocalSettings } from '../hooks/useLocalSettings';
import type { HotkeyStatus } from '../../main/types';

interface SettingsModalProps {
  open: boolean;
  isInRoom: boolean;
  isLead: boolean;
  localSettings: LocalSettings;
  roomSettings?: RoomSettings;
  hotkeyStatus: HotkeyStatus | null;
  onUpdateLocal: (patch: Partial<LocalSettings>) => void;
  onUpdateHotkey: (accelerator: string) => Promise<void>;
  onUpdateRoomSettings?: (settings: RoomSettings) => Promise<boolean>;
  onClose: () => void;
}

const HOTKEY_PRESETS = ['Ctrl+Space', 'Ctrl+Shift+Space', 'Alt+Space', 'F8', 'F9'];

export function SettingsModal({
  open,
  isInRoom,
  isLead,
  localSettings,
  roomSettings,
  hotkeyStatus,
  onUpdateLocal,
  onUpdateHotkey,
  onUpdateRoomSettings,
  onClose,
}: SettingsModalProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [serverDraft, setServerDraft] = useState(localSettings.serverUrl);
  const [hotkeyDraft, setHotkeyDraft] = useState(localSettings.hotkey);
  const [silenceSec, setSilenceSec] = useState(roomSettings?.silenceTimeoutSec ?? 7);
  const [maxHoldSec, setMaxHoldSec] = useState(roomSettings?.maxHoldSec ?? 60);
  const [savingRoom, setSavingRoom] = useState(false);

  useEffect(() => {
    if (!open) return;
    setServerDraft(localSettings.serverUrl);
    setHotkeyDraft(localSettings.hotkey);
    setSilenceSec(roomSettings?.silenceTimeoutSec ?? 7);
    setMaxHoldSec(roomSettings?.maxHoldSec ?? 60);

    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => {
        setDevices(list.filter((d) => d.kind === 'audioinput'));
      })
      .catch(() => {});
  }, [open, localSettings.serverUrl, localSettings.hotkey, roomSettings]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (serverDraft.trim() && serverDraft.trim() !== localSettings.serverUrl) {
      onUpdateLocal({ serverUrl: serverDraft.trim() });
    }
    if (hotkeyDraft.trim() && hotkeyDraft.trim() !== localSettings.hotkey) {
      await onUpdateHotkey(hotkeyDraft.trim());
    }
    if (isInRoom && isLead && onUpdateRoomSettings) {
      setSavingRoom(true);
      await onUpdateRoomSettings({
        silenceTimeoutSec: Math.min(30, Math.max(2, Number(silenceSec) || 7)),
        maxHoldSec: Math.min(300, Math.max(10, Number(maxHoldSec) || 60)),
      });
      setSavingRoom(false);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-base font-semibold">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="max-h-[75vh] space-y-5 overflow-y-auto p-6">
          {/* Microphone */}
          <section className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Mic className="h-3.5 w-3.5" /> Microphone
            </label>
            <select
              value={localSettings.micDeviceId}
              onChange={(e) => onUpdateLocal({ micDeviceId: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">System Default Microphone</option>
              {devices.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Microphone ${idx + 1}`}
                </option>
              ))}
            </select>
          </section>

          {/* Global Hotkey & Input Mode */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Keyboard className="h-3.5 w-3.5" /> Global Hotkey
              </label>
              <input
                type="text"
                value={hotkeyDraft}
                onChange={(e) => setHotkeyDraft(e.target.value)}
                placeholder="Ctrl+Space"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {HOTKEY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setHotkeyDraft(preset)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] cursor-pointer ${
                      hotkeyDraft === preset
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Sliders className="h-3.5 w-3.5" /> Input Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateLocal({ inputMode: 'hold' })}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    localSettings.inputMode === 'hold'
                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  Hold-to-talk
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateLocal({ inputMode: 'toggle' })}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    localSettings.inputMode === 'toggle'
                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  Toggle
                </button>
              </div>
              {hotkeyStatus && (!hotkeyStatus.supportsHold || hotkeyStatus.error) && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{hotkeyStatus.error || 'Hotkey running in toggle fallback mode.'}</span>
                </p>
              )}
            </div>
          </section>

          {/* Appearance */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Subtitle Size ({localSettings.fontSize}px)
              </label>
              <input
                type="range"
                min={24}
                max={72}
                step={2}
                value={localSettings.fontSize}
                onChange={(e) => onUpdateLocal({ fontSize: Number(e.target.value) })}
                className="w-full accent-indigo-500"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Theme
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateLocal({ theme: 'dark' })}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    localSettings.theme === 'dark'
                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateLocal({ theme: 'high-contrast' })}
                  className={`rounded-xl border py-2 text-xs font-medium cursor-pointer ${
                    localSettings.theme === 'high-contrast'
                      ? 'border-yellow-400 bg-yellow-400/20 text-yellow-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  High Contrast
                </button>
              </div>
            </div>
          </section>

          {/* Lead-only lock timeouts */}
          {isInRoom && isLead && (
            <section className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                Room Lock Timeouts (Lead Only)
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Silence Auto-Release (sec)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={silenceSec}
                    onChange={(e) => setSilenceSec(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Max Hold Time (sec)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={maxHoldSec}
                    onChange={(e) => setMaxHoldSec(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Server URL */}
          <section className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Server className="h-3.5 w-3.5" /> Server URL
            </label>
            <input
              type="url"
              value={serverDraft}
              disabled={isInRoom}
              onChange={(e) => setServerDraft(e.target.value)}
              placeholder="http://localhost:4000"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 focus:border-indigo-500 focus:outline-none"
            />
            {isInRoom && (
              <p className="text-[11px] text-slate-500">Leave the room to change Server URL.</p>
            )}
          </section>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRoom}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
            >
              {savingRoom ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
