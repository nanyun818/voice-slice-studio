import { Clock, Scissors, Volume2, Activity } from 'lucide-react';
import type { AudioMetrics } from '../types';
import { formatDb, formatDurationCompact } from '../utils/format';

interface MetricsBarProps {
  metrics: AudioMetrics;
}

export function MetricsBar({ metrics }: MetricsBarProps) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Timeline Compression</span>
          <Clock className="h-4 w-4 text-cyan-400" />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold text-slate-100">
            {formatDurationCompact(metrics.processed_duration_sec)}
          </span>
          <span className="font-mono text-xs text-slate-500 line-through">
            {formatDurationCompact(metrics.original_duration_sec)}
          </span>
        </div>
        <div className="mt-1 text-xs font-medium text-emerald-400">
          Saved {formatDurationCompact(metrics.saved_duration_sec)} ({metrics.saved_percent.toFixed(1)}%)
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Silence Cuts Applied</span>
          <Scissors className="h-4 w-4 text-rose-400" />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold text-rose-300">{metrics.silence_cuts}</span>
          <span className="text-xs text-slate-400">dead-air gaps removed</span>
        </div>
        <div className="mt-1 text-xs text-slate-400">
          {metrics.speech_segments} speech phrases stitched smoothly
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Integrated Loudness</span>
          <Volume2 className="h-4 w-4 text-emerald-400" />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold text-emerald-300">
            {metrics.processed_lufs.toFixed(1)} LUFS
          </span>
          <span className="font-mono text-xs text-slate-500">
            from {metrics.original_lufs.toFixed(1)}
          </span>
        </div>
        <div className="mt-1 text-xs text-slate-400">
          Gain applied: <span className="font-mono text-slate-200">{formatDb(metrics.applied_gain_db)}</span>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Peak Ceiling & Stream</span>
          <Activity className="h-4 w-4 text-amber-400" />
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold text-amber-300">
            {metrics.processed_peak_db.toFixed(1)} dBFS
          </span>
          <span className="font-mono text-xs text-slate-500">
            in {metrics.original_peak_db.toFixed(1)}
          </span>
        </div>
        <div className="mt-1 font-mono text-xs text-slate-400">
          {(metrics.sample_rate / 1000).toFixed(1)} kHz · {metrics.channels === 1 ? 'Mono' : 'Stereo'} ·{' '}
          {metrics.bit_depth}-bit
        </div>
      </div>
    </div>
  );
}
