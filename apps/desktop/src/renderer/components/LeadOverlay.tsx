import { useEffect, useState } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import type { LeadOverlayState } from '../../main/types';
import { SubtitleStage } from './SubtitleStage';

export function LeadOverlay() {
  const [overlayState, setOverlayState] = useState<LeadOverlayState>({
    roomCode: null,
    lock: { status: 'IDLE' },
    interim: null,
    transcripts: [],
    fontSize: 40,
    theme: 'dark',
  });
  const [opacity, setOpacity] = useState(0.92);

  useEffect(() => {
    window.cueroom?.getLeadWindowState()?.then((initial) => {
      if (initial) setOverlayState(initial);
    });
    const unsub = window.cueroom?.onLeadWindowState((next) => {
      setOverlayState(next);
    });
    return () => {
      unsub?.();
    };
  }, []);

  const handleOpacityChange = (val: number) => {
    setOpacity(val);
    window.cueroom?.setLeadWindowOpacity(val);
  };

  const isHighContrast = overlayState.theme === 'high-contrast';

  return (
    <div
      className={`flex h-full w-full flex-col select-none border border-slate-700/70 ${
        isHighContrast ? 'bg-black text-white' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Draggable header bar */}
      <div
        className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/90 px-3 py-1.5 text-xs"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 text-slate-300">
          <GripHorizontal className="h-4 w-4 text-slate-500" />
          <span className="font-semibold">CueRoom Lead Overlay</span>
          {overlayState.roomCode && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
              {overlayState.roomCode}
            </span>
          )}
        </div>

        <div
          className="flex items-center gap-3"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>Opacity {Math.round(opacity * 100)}%</span>
            <input
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => handleOpacityChange(Number(e.target.value))}
              className="w-20 accent-indigo-500 cursor-pointer"
            />
          </label>
          <button
            type="button"
            onClick={() => window.cueroom?.closeLeadWindow()}
            title="Close overlay"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Subtitle viewport */}
      <div className="flex-1 overflow-hidden">
        <SubtitleStage
          transcripts={overlayState.transcripts}
          interim={overlayState.interim}
          lock={overlayState.lock}
          fontSize={overlayState.fontSize}
          theme={overlayState.theme}
          compact
        />
      </div>
    </div>
  );
}
