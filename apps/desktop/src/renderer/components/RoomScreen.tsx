import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Crown,
  FileText,
  Hand,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  Power,
  Settings,
  ShieldAlert,
  UserX,
  Users,
  XCircle,
} from 'lucide-react';
import type { ConnectionStatus, Participant, RoomSettings, RoomSnapshot } from '@cueroom/shared';
import type { ActiveSession } from '../hooks/useCueRoomSocket';
import type { LocalSettings } from '../hooks/useLocalSettings';
import type { MicErrorState } from '../audio/useAudioStreamer';
import { SubtitleStage } from './SubtitleStage';

interface RoomScreenProps {
  session: ActiveSession;
  room: RoomSnapshot;
  connectionStatus: ConnectionStatus;
  latencyMs: number | null;
  micLevel: number;
  micError: MicErrorState | null;
  banner: { kind: 'info' | 'warning' | 'error'; message: string } | null;
  localSettings: LocalSettings;
  leadWindowOpen: boolean;
  onUpdateLocalSettings: (patch: Partial<LocalSettings>) => void;
  onRequestLock: (force?: boolean) => void;
  onReleaseLock: (targetUserId?: string) => void;
  onRevokeLock: (targetUserId?: string) => void;
  onKickMember: (targetUserId: string) => void;
  onLeaveRoom: () => void;
  onEndRoom: () => void;
  onOpenSettings: () => void;
  onOpenTranscriptLog: () => void;
  onToggleLeadWindow: () => void;
  onDismissBanner: () => void;
  onClearMicError: () => void;
  onUpdateRoomSettings: (settings: RoomSettings) => Promise<boolean>;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function RoomScreen({
  session,
  room,
  connectionStatus,
  latencyMs,
  micLevel,
  micError,
  banner,
  localSettings,
  leadWindowOpen,
  onUpdateLocalSettings,
  onRequestLock,
  onReleaseLock,
  onRevokeLock,
  onKickMember,
  onLeaveRoom,
  onEndRoom,
  onOpenSettings,
  onOpenTranscriptLog,
  onToggleLeadWindow,
  onDismissBanner,
  onClearMicError,
}: RoomScreenProps) {
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isLead = session.role === 'lead';
  const isHolder = room.lock.status === 'HELD' && room.lock.userId === session.userId;
  const holderId = room.lock.status === 'HELD' ? room.lock.userId : null;
  const queueIndex = room.queue.findIndex((q) => q.userId === session.userId);
  const isQueued = queueIndex !== -1;

  // Tick lock timer every 250ms while lock is held
  useEffect(() => {
    if (room.lock.status !== 'HELD') return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [room.lock.status]);

  const lockElapsedSec =
    room.lock.status === 'HELD' ? Math.max(0, (nowMs - room.lock.since) / 1000) : 0;

  const isHighContrast = localSettings.theme === 'high-contrast';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Hold-to-talk pointer handlers vs Toggle click handler
  const handleButtonMouseDown = () => {
    if (localSettings.inputMode !== 'hold') return;
    if (!holderId) {
      onRequestLock(false);
    }
  };

  const handleButtonMouseUp = () => {
    if (localSettings.inputMode !== 'hold') return;
    if (isHolder) {
      onReleaseLock();
    }
  };

  const handleButtonClick = () => {
    if (isHolder) {
      if (localSettings.inputMode === 'toggle') {
        onReleaseLock();
      }
      return;
    }
    if (holderId && holderId !== session.userId) {
      if (isQueued) {
        // Cancel queue request
        onReleaseLock();
      } else {
        onRequestLock(false);
      }
      return;
    }
    if (localSettings.inputMode === 'toggle') {
      onRequestLock(false);
    }
  };

  const queueNames = useMemo(
    () => room.queue.map((q) => q.name).join(', '),
    [room.queue],
  );

  const latencyColor =
    latencyMs === null
      ? 'text-slate-400'
      : latencyMs < 120
        ? 'text-emerald-400'
        : latencyMs < 300
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <div
      className={`flex h-full flex-col ${
        isHighContrast ? 'bg-black text-white' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-900/70 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Room
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              title="Copy room code"
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-indigo-300 hover:border-indigo-500 cursor-pointer"
            >
              {room.roomCode}
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>
          </div>

          <span className="hidden items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-400 md:inline-flex">
            <Users className="h-3 w-3 text-slate-500" />
            {room.participants.length}/8
          </span>

          <span className="hidden rounded-full border border-amber-500/20 bg-amber-950/30 px-2.5 py-1 text-[11px] text-amber-200/80 lg:inline-block">
            Speech is transcribed by a third-party service.
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isLead && (
            <button
              type="button"
              onClick={onToggleLeadWindow}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                leadWindowOpen
                  ? 'border-indigo-500 bg-indigo-600/25 text-indigo-200'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <MonitorUp className="h-3.5 w-3.5" />
              {leadWindowOpen ? 'Close Overlay' : 'Lead Overlay'}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenTranscriptLog}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            Log ({room.transcripts.length})
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </button>

          {isLead ? (
            <button
              type="button"
              onClick={onEndRoom}
              className="flex items-center gap-1.5 rounded-lg bg-rose-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
            >
              <Power className="h-3.5 w-3.5" />
              End Room
            </button>
          ) : (
            <button
              type="button"
              onClick={onLeaveRoom}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Leave
            </button>
          )}
        </div>
      </header>

      {/* Participant Strip (Teams-style tiles) */}
      <section className="border-b border-slate-800/70 bg-slate-900/40 px-4 py-2.5">
        <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5">
          {room.participants.map((p: Participant) => {
            const pHasLock = holderId === p.userId;
            const isMe = p.userId === session.userId;
            const dotColor =
              p.connectionStatus === 'connected'
                ? 'bg-emerald-400'
                : p.connectionStatus === 'reconnecting'
                  ? 'bg-amber-400'
                  : 'bg-rose-500';

            return (
              <div
                key={p.userId}
                className={`group relative flex shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2 transition-all ${
                  pHasLock
                    ? 'border-rose-500/70 bg-rose-950/30 shadow-sm shadow-rose-500/20'
                    : 'border-slate-800 bg-slate-900/80'
                }`}
              >
                <div className="relative">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                      pHasLock
                        ? 'bg-rose-600 text-white ring-2 ring-rose-400 ring-offset-2 ring-offset-slate-950'
                        : p.role === 'lead'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-700 text-slate-200'
                    } ${p.isSpeaking ? 'animate-pulse' : ''}`}
                  >
                    {getInitials(p.name)}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-slate-950 ${dotColor}`}
                    title={p.connectionStatus}
                  />
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[110px] truncate text-xs font-semibold">
                      {p.name}
                      {isMe ? ' (You)' : ''}
                    </span>
                    {p.role === 'lead' && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                        <Crown className="h-2.5 w-2.5" /> Lead
                      </span>
                    )}
                  </div>
                  {pHasLock && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-300">
                      <Mic className="h-2.5 w-2.5" /> Has lock
                    </span>
                  )}
                </div>

                {isLead && !isMe && (
                  <div className="ml-1 flex items-center gap-1">
                    {pHasLock && (
                      <button
                        type="button"
                        onClick={() => onRevokeLock(p.userId)}
                        title="Revoke speaking lock"
                        className="rounded p-1 text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onKickMember(p.userId)}
                      title={`Kick ${p.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                    >
                      <UserX className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Banners: Reconnect / Mic Denied / Errors */}
      <div className="space-y-1 px-4 pt-2">
        {connectionStatus !== 'connected' && (
          <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-950/60 px-4 py-2 text-xs text-amber-200">
            <span>
              Connection lost. Reconnecting to server automatically with your session identity...
            </span>
          </div>
        )}

        {micError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-950/70 px-4 py-2.5 text-xs text-rose-100">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{micError.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {micError.code === 'PERMISSION_DENIED' && (
                <button
                  type="button"
                  onClick={() => window.cueroom?.openMicPrivacySettings()}
                  className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-500 cursor-pointer"
                >
                  Open Windows Mic Privacy Settings
                </button>
              )}
              <button
                type="button"
                onClick={onClearMicError}
                className="text-rose-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {banner && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2 text-xs ${
              banner.kind === 'error'
                ? 'border-rose-500/40 bg-rose-950/50 text-rose-200'
                : banner.kind === 'warning'
                  ? 'border-amber-500/40 bg-amber-950/50 text-amber-200'
                  : 'border-indigo-500/40 bg-indigo-950/50 text-indigo-200'
            }`}
          >
            <span>{banner.message}</span>
            <button
              type="button"
              onClick={onDismissBanner}
              className="opacity-75 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Center Subtitle Stage (~70% of window) */}
      <main className="relative flex-1 overflow-hidden">
        {/* Font size A- / A+ quick controls */}
        <div className="absolute right-4 top-3 z-10 flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 p-1 backdrop-blur">
          <button
            type="button"
            onClick={() => onUpdateLocalSettings({ fontSize: localSettings.fontSize - 4 })}
            title="Decrease subtitle size"
            className="rounded px-2 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            A-
          </button>
          <span className="px-1 font-mono text-[11px] text-slate-400">
            {localSettings.fontSize}px
          </span>
          <button
            type="button"
            onClick={() => onUpdateLocalSettings({ fontSize: localSettings.fontSize + 4 })}
            title="Increase subtitle size"
            className="rounded px-2 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            A+
          </button>
        </div>

        <SubtitleStage
          transcripts={room.transcripts}
          interim={room.interim}
          lock={room.lock}
          fontSize={localSettings.fontSize}
          theme={localSettings.theme}
        />
      </main>

      {/* Bottom Control Bar */}
      <footer className="border-t border-slate-800/90 bg-slate-900/85 px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Left: Mic meter + Queue */}
          <div className="flex min-w-[200px] flex-col gap-1.5">
            <div className="flex items-center gap-2">
              {isHolder ? (
                <Mic className="h-4 w-4 text-rose-400" />
              ) : (
                <MicOff className="h-4 w-4 text-slate-500" />
              )}
              <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all duration-75 ${
                    isHolder ? 'bg-emerald-400' : 'bg-slate-700'
                  }`}
                  style={{ width: `${Math.round((isHolder ? micLevel : 0) * 100)}%` }}
                />
              </div>
              <span className="text-[11px] text-slate-400">
                {localSettings.hotkey} ({localSettings.inputMode})
              </span>
            </div>

            <div className="text-xs text-slate-400">
              {queueNames ? (
                <span>
                  Next: <span className="font-medium text-slate-200">{queueNames}</span>
                </span>
              ) : (
                <span className="text-slate-500">Queue empty</span>
              )}
            </div>
          </div>

          {/* Center: Acquire & Speak button + Lead Override */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onMouseDown={handleButtonMouseDown}
              onMouseUp={handleButtonMouseUp}
              onMouseLeave={handleButtonMouseUp}
              onClick={handleButtonClick}
              disabled={connectionStatus !== 'connected'}
              className={`flex min-w-[230px] items-center justify-center gap-2.5 rounded-2xl px-7 py-3.5 text-sm font-bold shadow-lg transition-all select-none cursor-pointer disabled:opacity-40 ${
                isHolder
                  ? 'animate-pulse bg-rose-600 text-white shadow-rose-600/40 ring-4 ring-rose-500/30'
                  : holderId
                    ? isQueued
                      ? 'border border-amber-500/60 bg-amber-950/50 text-amber-200 hover:bg-amber-900/50'
                      : 'border border-indigo-500/50 bg-indigo-950/60 text-indigo-200 hover:bg-indigo-900/60'
                    : 'bg-indigo-600 text-white shadow-indigo-600/30 hover:bg-indigo-500'
              }`}
            >
              {isHolder ? (
                <>
                  <Mic className="h-5 w-5" />
                  {localSettings.inputMode === 'hold'
                    ? 'Speaking (Release to Stop)'
                    : 'Speaking (Click to Stop)'}
                </>
              ) : holderId ? (
                <>
                  <Hand className="h-4 w-4" />
                  {isQueued ? `In Queue (#${queueIndex + 1}) — Cancel` : 'Request Turn'}
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" />
                  Acquire &amp; Speak
                </>
              )}
            </button>

            {isLead && holderId && !isHolder && (
              <button
                type="button"
                onClick={() => onRequestLock(true)}
                className="rounded-xl border border-rose-500/60 bg-rose-950/60 px-4 py-3 text-xs font-bold text-rose-200 hover:bg-rose-900/70 cursor-pointer"
                title="Take the lock immediately from the current speaker"
              >
                Force Take
              </button>
            )}
          </div>

          {/* Right: Lock timer + Latency + Privacy indicator */}
          <div className="flex min-w-[180px] flex-col items-end gap-1 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-mono text-slate-300">
                {room.lock.status === 'HELD'
                  ? `${formatTimer(lockElapsedSec)} / ${formatTimer(room.settings.maxHoldSec)}`
                  : `Max ${formatTimer(room.settings.maxHoldSec)}`}
              </span>
              <span className={`font-mono ${latencyColor}`}>
                {latencyMs !== null ? `${latencyMs} ms` : '-- ms'}
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              Silence release: {room.settings.silenceTimeoutSec}s
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
