import { Play, Scissors, ShieldCheck } from 'lucide-react';
import type { Segment } from '../types';
import { formatTimecode } from '../utils/format';

interface SegmentTimelineProps {
  segments: Segment[];
  onSeekOriginal: (timeSec: number) => void;
  onToggleSilence: (segmentId: number) => void;
}

export function SegmentTimeline({ segments, onSeekOriginal, onToggleSilence }: SegmentTimelineProps) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/75">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-100">Detected Timeline Segments ({segments.length})</h2>
        <span className="text-xs text-slate-400">Toggle any silence span to keep natural pauses</span>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
        {segments.map((seg) => {
          const isSpeech = seg.kind === 'speech';
          const isCut = !isSpeech && !seg.kept;
          return (
            <div
              key={seg.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs hover:bg-slate-800/40"
            >
              <div className="flex items-center gap-3">
                <span className="w-7 font-mono text-slate-500">#{String(seg.id).padStart(2, '0')}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                    isSpeech
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : isCut
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {isSpeech ? 'Speech' : isCut ? 'Cut Silence' : 'Kept Pause'}
                </span>
                <span className="font-mono text-slate-300">
                  {formatTimecode(seg.start_sec)} → {formatTimecode(seg.end_sec)}
                </span>
                <span className="font-mono text-slate-400">({seg.duration_sec.toFixed(2)}s)</span>
                <span className="hidden font-mono text-slate-500 sm:inline">{seg.rms_db.toFixed(1)} dB</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSeekOriginal(seg.start_sec)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200"
                >
                  <Play className="h-3 w-3" />
                  Audition
                </button>
                {!isSpeech && (
                  <button
                    type="button"
                    onClick={() => onToggleSilence(seg.id)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                      seg.kept
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                    }`}
                  >
                    {seg.kept ? (
                      <>
                        <Scissors className="h-3 w-3" />
                        Cut Gap
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3 w-3" />
                        Keep Pause
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
