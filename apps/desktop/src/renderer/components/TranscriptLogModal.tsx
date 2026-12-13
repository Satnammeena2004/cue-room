import { useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import type { TranscriptEntry } from '@cueroom/shared';

interface TranscriptLogModalProps {
  open: boolean;
  roomCode: string;
  transcripts: TranscriptEntry[];
  onClose: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function TranscriptLogModal({
  open,
  roomCode,
  transcripts,
  onClose,
}: TranscriptLogModalProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return transcripts;
    return transcripts.filter(
      (t) =>
        t.text.toLowerCase().includes(q) ||
        t.speakerName.toLowerCase().includes(q),
    );
  }, [transcripts, query]);

  if (!open) return null;

  const handleExportTxt = () => {
    const lines = transcripts.map(
      (t) => `[${formatTime(t.timestamp)}] ${t.speakerName}: ${t.text}`,
    );
    const content = `CueRoom Transcript — Room ${roomCode}\nGenerated: ${new Date().toISOString()}\n${'='.repeat(48)}\n\n${lines.join('\n')}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cueroom-${roomCode}-transcript.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex h-[80vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold">Transcript Log</h2>
            <p className="text-xs text-slate-400">
              In-memory only for room {roomCode} ({transcripts.length} lines)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportTxt}
              disabled={transcripts.length === 0}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export TXT
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="border-b border-slate-800 px-6 py-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by speaker or keyword..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              {transcripts.length === 0
                ? 'No subtitles recorded yet in this session.'
                : 'No matching transcript entries.'}
            </div>
          ) : (
            filtered.map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-4 py-3"
              >
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-indigo-300">{entry.speakerName}</span>
                  <span className="font-mono text-slate-500">{formatTime(entry.timestamp)}</span>
                </div>
                <p className="text-sm leading-relaxed text-slate-100">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
