import type { LockState, TranscriptEntry } from '@cueroom/shared';

interface SubtitleStageProps {
  transcripts: TranscriptEntry[];
  interim: TranscriptEntry | null;
  lock: LockState;
  fontSize: number;
  theme: 'dark' | 'high-contrast';
  compact?: boolean;
}

export function SubtitleStage({
  transcripts,
  interim,
  lock,
  fontSize,
  theme,
  compact = false,
}: SubtitleStageProps) {
  const recentFinals = transcripts.slice(-3);
  const activeSpeaker =
    interim?.speakerName ??
    (lock.status === 'HELD' ? lock.userName : null) ??
    recentFinals[recentFinals.length - 1]?.speakerName ??
    null;

  const isHighContrast = theme === 'high-contrast';

  if (recentFinals.length === 0 && !interim) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        {lock.status === 'HELD' ? (
          <>
            <span
              className={`mb-2 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
                isHighContrast
                  ? 'bg-yellow-400 text-black'
                  : 'bg-indigo-500/20 text-indigo-300'
              }`}
            >
              {lock.userName} is speaking...
            </span>
            <p
              className={`font-medium italic ${
                isHighContrast ? 'text-yellow-200/80' : 'text-slate-400'
              }`}
              style={{ fontSize: Math.max(22, fontSize * 0.75) }}
            >
              Listening for speech...
            </p>
          </>
        ) : (
          <div className="space-y-2">
            <p
              className={`font-medium ${
                isHighContrast ? 'text-white/70' : 'text-slate-500'
              }`}
              style={{ fontSize: compact ? 22 : 28 }}
            >
              Waiting for a teammate to speak...
            </p>
            {!compact && (
              <p className="text-sm text-slate-500">
                Hold <span className="font-semibold text-slate-300">Acquire &amp; Speak</span> or
                press your global hotkey to cue the lead.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex h-full w-full flex-col justify-end overflow-hidden ${
        compact ? 'px-5 py-4' : 'px-8 py-6'
      }`}
    >
      {activeSpeaker && (
        <div className="mb-3 flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wider ${
              isHighContrast
                ? 'bg-yellow-400 text-black'
                : lock.status === 'HELD'
                  ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40'
                  : 'bg-indigo-500/20 text-indigo-200'
            }`}
          >
            {lock.status === 'HELD' && (
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
            )}
            {activeSpeaker}
          </span>
        </div>
      )}

      <div className="space-y-3">
        {recentFinals.map((entry, idx) => {
          const distanceFromLatest = recentFinals.length - 1 - idx + (interim ? 1 : 0);
          const opacityClass =
            distanceFromLatest >= 3
              ? 'opacity-35'
              : distanceFromLatest === 2
                ? 'opacity-55'
                : distanceFromLatest === 1
                  ? 'opacity-80'
                  : 'opacity-100';

          const prevSpeaker = idx > 0 ? recentFinals[idx - 1]?.speakerName : null;
          const showInlineSpeaker =
            recentFinals.length > 1 && entry.speakerName !== prevSpeaker && entry.speakerName !== activeSpeaker;

          return (
            <div
              key={entry.id}
              className={`transition-all duration-300 ${opacityClass}`}
            >
              {showInlineSpeaker && (
                <div
                  className={`mb-0.5 text-xs font-semibold uppercase tracking-wide ${
                    isHighContrast ? 'text-yellow-300' : 'text-indigo-300'
                  }`}
                >
                  {entry.speakerName}
                </div>
              )}
              <p
                className={`leading-tight font-semibold tracking-tight ${
                  isHighContrast ? 'text-white' : 'text-slate-50'
                }`}
                style={{ fontSize: `${fontSize}px` }}
              >
                {entry.text}
              </p>
            </div>
          );
        })}

        {interim && interim.text.trim().length > 0 && (
          <div className="transition-opacity duration-150">
            <p
              className={`leading-tight font-normal tracking-tight ${
                isHighContrast ? 'text-yellow-200/80' : 'text-slate-400'
              }`}
              style={{ fontSize: `${fontSize}px` }}
            >
              {interim.text}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
