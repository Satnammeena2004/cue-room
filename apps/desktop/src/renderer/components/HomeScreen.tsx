import React, { useState } from 'react';
import { Mic, PlusCircle, LogIn, Settings, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionStatus } from '@cueroom/shared';

interface HomeScreenProps {
  savedName: string;
  serverUrl: string;
  connectionStatus: ConnectionStatus;
  isJoining: boolean;
  banner: { kind: 'info' | 'warning' | 'error'; message: string } | null;
  onSaveName: (name: string) => void;
  onCreateRoom: (name: string, password?: string) => Promise<boolean>;
  onJoinRoom: (roomCode: string, name: string, password?: string) => Promise<boolean>;
  onOpenSettings: () => void;
  onDismissBanner: () => void;
}

export function HomeScreen({
  savedName,
  serverUrl,
  connectionStatus,
  isJoining,
  banner,
  onSaveName,
  onCreateRoom,
  onJoinRoom,
  onOpenSettings,
  onDismissBanner,
}: HomeScreenProps) {
  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [name, setName] = useState(savedName);
  const [roomCode, setRoomCode] = useState('');
  const [password, setPassword] = useState('');

  const handleNameChange = (val: string) => {
    setName(val);
    onSaveName(val);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (tab === 'create') {
      await onCreateRoom(name.trim(), password.trim() || undefined);
    } else {
      await onJoinRoom(roomCode.trim().toUpperCase(), name.trim(), password.trim() || undefined);
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800/80 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/25">
            <Mic className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">CueRoom</h1>
            <p className="text-xs text-slate-400">Live team subtitle cues for client calls</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs"
            title={`Server: ${serverUrl}`}
          >
            {connectionStatus === 'connected' ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-300">Server Connected</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300">Connecting to Server...</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" />
            Settings
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md space-y-5">
          {banner && (
            <div
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                banner.kind === 'error'
                  ? 'border-red-500/40 bg-red-950/50 text-red-200'
                  : banner.kind === 'warning'
                    ? 'border-amber-500/40 bg-amber-950/50 text-amber-200'
                    : 'border-indigo-500/40 bg-indigo-950/50 text-indigo-200'
              }`}
            >
              <span>{banner.message}</span>
              <button
                type="button"
                onClick={onDismissBanner}
                className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl">
            <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setTab('join')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors cursor-pointer ${
                  tab === 'join'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LogIn className="h-4 w-4" />
                Join Room
              </button>
              <button
                type="button"
                onClick={() => setTab('create')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors cursor-pointer ${
                  tab === 'create'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <PlusCircle className="h-4 w-4" />
                Create Room
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-400">
                  Your Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Priya"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {tab === 'join' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-400">
                    6-Character Room Code
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="e.g. K7M2XP"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-base tracking-[0.25em] uppercase text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-slate-400">
                  Room Password {tab === 'create' ? '(Optional)' : '(If required)'}
                </label>
                <input
                  type="password"
                  maxLength={64}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'create' ? 'Leave empty for open room' : 'Enter room password'}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isJoining || connectionStatus !== 'connected' || !name.trim()}
                className="mt-2 w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isJoining
                  ? tab === 'create'
                    ? 'Creating Room...'
                    : 'Joining Room...'
                  : tab === 'create'
                    ? 'Create Room as Lead'
                    : 'Join Room'}
              </button>
            </form>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-xs text-slate-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              CueRoom runs separately from Microsoft Teams. Your microphone is captured only while
              you hold the speaking lock, and audio is never stored.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
