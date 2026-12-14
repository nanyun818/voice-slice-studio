import { useEffect, useRef, useState } from 'react';
import type { Segment, WaveformData } from '../types';
import { canvasXToTime, findSegmentAtTime, formatTimecode, timeToCanvasX } from '../utils/format';

interface WaveformCanvasProps {
  title: string;
  subtitle: string;
  waveform: WaveformData;
  segments?: Segment[];
  thresholdDb?: number;
  currentTime: number;
  isActiveDeck: boolean;
  accentColor: 'cyan' | 'emerald';
  onSeek: (timeSec: number) => void;
  onToggleSilence?: (segmentId: number) => void;
}

export function WaveformCanvas({
  title,
  subtitle,
  waveform,
  segments,
  thresholdDb,
  currentTime,
  isActiveDeck,
  accentColor,
  onSeek,
  onToggleSilence,
}: WaveformCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(800);
  const [hoverInfo, setHoverInfo] = useState<{ x: number; time: number; seg: Segment | null } | null>(null);

  const canvasHeight = 148;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(320, Math.floor(el.clientWidth));
      setCanvasWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasWidth * dpr;
    canvas.height = canvasHeight * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background studio bed
    ctx.fillStyle = '#090f1e';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const midY = canvasHeight / 2;
    const ampScale = canvasHeight * 0.44;
    const dur = waveform.duration_sec;

    // Subtle horizontal dB grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const y = Math.round(canvasHeight * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasWidth, y);
      ctx.stroke();
    }

    // Draw silence/speech segment overlays on Original track
    if (segments && dur > 0) {
      for (const seg of segments) {
        const x0 = timeToCanvasX(seg.start_sec, dur, canvasWidth);
        const x1 = timeToCanvasX(seg.end_sec, dur, canvasWidth);
        const w = Math.max(1, x1 - x0);

        if (seg.kind === 'silence' && !seg.kept) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
          ctx.fillRect(x0, 0, w, canvasHeight);

          // Diagonal hatch lines for cut spans
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, 0, w, canvasHeight);
          ctx.clip();
          ctx.strokeStyle = 'rgba(251, 113, 133, 0.24)';
          ctx.lineWidth = 1;
          for (let hx = x0 - canvasHeight; hx < x1 + canvasHeight; hx += 12) {
            ctx.beginPath();
            ctx.moveTo(hx, canvasHeight);
            ctx.lineTo(hx + canvasHeight, 0);
            ctx.stroke();
          }
          ctx.restore();

          // Top cut pill marker
          ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
          ctx.fillRect(x0, 0, w, 3);
        } else if (seg.kind === 'silence' && seg.manual_override) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
          ctx.fillRect(x0, 0, w, canvasHeight);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
          ctx.fillRect(x0, 0, w, 3);
        } else if (seg.kind === 'speech') {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.05)';
          ctx.fillRect(x0, 0, w, canvasHeight);
        }
      }
    }

    // Center axis line
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, midY + 0.5);
    ctx.lineTo(canvasWidth, midY + 0.5);
    ctx.stroke();

    // Threshold reference dashed lines (when provided)
    if (thresholdDb !== undefined) {
      const linearTh = Math.pow(10, thresholdDb / 20);
      const dy = Math.max(2, linearTh * ampScale);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY - dy);
      ctx.lineTo(canvasWidth, midY - dy);
      ctx.moveTo(0, midY + dy);
      ctx.lineTo(canvasWidth, midY + dy);
      ctx.stroke();
      ctx.restore();
    }

    // Draw min/max waveform bars
    const bins = waveform.peaks_max.length;
    if (bins > 0) {
      const step = canvasWidth / bins;
      const barWidth = Math.max(1, step - 0.5);
      for (let i = 0; i < bins; i++) {
        const x = i * step;
        const t = dur > 0 ? ((i + 0.5) / bins) * dur : 0;
        const seg = segments ? findSegmentAtTime(segments, t) : null;
        const isCut = seg?.kind === 'silence' && !seg.kept;

        const maxV = Math.min(1, Math.max(-1, waveform.peaks_max[i] ?? 0));
        const minV = Math.min(1, Math.max(-1, waveform.peaks_min[i] ?? 0));
        const topY = midY - maxV * ampScale;
        const botY = midY - minV * ampScale;
        const h = Math.max(1.5, botY - topY);

        if (isCut) {
          ctx.fillStyle = 'rgba(251, 113, 133, 0.55)';
        } else if (accentColor === 'emerald') {
          ctx.fillStyle = '#34d399';
        } else {
          ctx.fillStyle = '#38bdf8';
        }
        ctx.fillRect(x, topY, barWidth, h);
      }
    }

    // Hover guide
    if (hoverInfo) {
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hoverInfo.x + 0.5, 0);
      ctx.lineTo(hoverInfo.x + 0.5, canvasHeight);
      ctx.stroke();
    }

    // Active playhead
    if (dur > 0) {
      const px = timeToCanvasX(currentTime, dur, canvasWidth);
      ctx.strokeStyle = isActiveDeck ? '#f8fafc' : 'rgba(248, 250, 252, 0.35)';
      ctx.lineWidth = isActiveDeck ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, canvasHeight);
      ctx.stroke();

      if (isActiveDeck) {
        ctx.fillStyle = accentColor === 'emerald' ? '#34d399' : '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(px - 5, 0);
        ctx.lineTo(px + 5, 0);
        ctx.lineTo(px, 7);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }, [waveform, segments, thresholdDb, currentTime, isActiveDeck, accentColor, canvasWidth, hoverInfo]);

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const time = canvasXToTime(x, rect.width, waveform.duration_sec);
    const seg = segments ? findSegmentAtTime(segments, time) : null;
    setHoverInfo({ x, time, seg });
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const time = canvasXToTime(x, rect.width, waveform.duration_sec);
    if (e.shiftKey && segments && onToggleSilence) {
      const seg = findSegmentAtTime(segments, time);
      if (seg && seg.kind === 'silence') {
        onToggleSilence(seg.id);
        return;
      }
    }
    onSeek(time);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!segments || !onToggleSilence) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const time = canvasXToTime(x, rect.width, waveform.duration_sec);
    const seg = findSegmentAtTime(segments, time);
    if (seg && seg.kind === 'silence') {
      onToggleSilence(seg.id);
    }
  };

  const badgeClass =
    accentColor === 'emerald'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300';

  return (
    <div
      className={`rounded-xl border transition-colors ${
        isActiveDeck ? 'border-slate-600 bg-slate-900/90 shadow-lg shadow-cyan-950/30' : 'border-slate-800 bg-slate-900/60'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold tracking-wide ${badgeClass}`}>
            {title}
          </span>
          <span className="text-xs text-slate-400">{subtitle}</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs text-slate-300">
          {hoverInfo && (
            <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-200">
              {formatTimecode(hoverInfo.time)}
              {hoverInfo.seg && (
                <span
                  className={`ml-2 ${
                    hoverInfo.seg.kind === 'speech'
                      ? 'text-cyan-300'
                      : hoverInfo.seg.kept
                        ? 'text-amber-300'
                        : 'text-rose-300'
                  }`}
                >
                  {hoverInfo.seg.kind === 'speech'
                    ? `SPEECH #${hoverInfo.seg.id}`
                    : hoverInfo.seg.kept
                      ? `KEEP #${hoverInfo.seg.id}`
                      : `CUT #${hoverInfo.seg.id}`}
                </span>
              )}
            </span>
          )}
          <span className="text-slate-400">
            {formatTimecode(currentTime)} / {formatTimecode(waveform.duration_sec)}
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full overflow-hidden rounded-b-xl">
        <canvas
          ref={canvasRef}
          style={{ width: `${canvasWidth}px`, height: `${canvasHeight}px` }}
          className="block cursor-crosshair select-none"
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverInfo(null)}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
        />
        {segments && (
          <div className="pointer-events-none absolute bottom-2 right-3 rounded bg-slate-950/75 px-2 py-0.5 text-[11px] text-slate-400 backdrop-blur">
            Click to seek · Double-click red silence span to Keep/Cut
          </div>
        )}
      </div>
    </div>
  );
}
