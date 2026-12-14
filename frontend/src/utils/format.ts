import type { Segment } from '../types';

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00.00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hundredths = Math.floor((seconds - Math.floor(seconds)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function formatDb(value: number, suffix = 'dB'): string {
  if (!Number.isFinite(value)) return `-- ${suffix}`;
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)} ${suffix}`;
}

export function formatDurationCompact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.00s';
  if (seconds < 60) return `${seconds.toFixed(2)}s`;
  const m = Math.floor(seconds / 60);
  const rem = seconds - m * 60;
  return `${m}m ${rem.toFixed(1)}s`;
}

export function buildAudacityLabels(segments: Segment[]): string {
  const lines = segments.map((seg) => {
    const idStr = String(seg.id).padStart(2, '0');
    const tag =
      seg.kind === 'speech'
        ? `SPEECH_${idStr}`
        : seg.kept
          ? `KEEP_SILENCE_${idStr}`
          : `CUT_SILENCE_${idStr}`;
    return `${seg.start_sec.toFixed(6)}\t${seg.end_sec.toFixed(6)}\t${tag}`;
  });
  return lines.length ? `${lines.join('\n')}\n` : '';
}

export function toggleKeepSegmentId(currentIds: number[], segId: number): number[] {
  const exists = currentIds.includes(segId);
  if (exists) {
    return currentIds.filter((id) => id !== segId);
  }
  return [...currentIds, segId].sort((a, b) => a - b);
}

export function timeToCanvasX(timeSec: number, durationSec: number, width: number): number {
  if (durationSec <= 0 || width <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, timeSec / durationSec));
  return ratio * width;
}

export function canvasXToTime(x: number, width: number, durationSec: number): number {
  if (durationSec <= 0 || width <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, x / width));
  return ratio * durationSec;
}

export function findSegmentAtTime(segments: Segment[], timeSec: number): Segment | null {
  for (const seg of segments) {
    if (timeSec >= seg.start_sec && timeSec <= seg.end_sec) {
      return seg;
    }
  }
  return null;
}
