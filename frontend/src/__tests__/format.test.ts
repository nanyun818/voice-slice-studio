import { describe, expect, it } from 'vitest';
import {
  buildAudacityLabels,
  canvasXToTime,
  findSegmentAtTime,
  formatDb,
  formatDurationCompact,
  formatTimecode,
  timeToCanvasX,
  toggleKeepSegmentId,
} from '../utils/format';
import type { Segment } from '../types';

describe('format & timeline helpers', () => {
  it('formats timecodes accurately', () => {
    expect(formatTimecode(0)).toBe('00:00.00');
    expect(formatTimecode(65.432)).toBe('01:05.43');
    expect(formatTimecode(-3)).toBe('00:00.00');
  });

  it('formats dB and compact durations', () => {
    expect(formatDb(-16.0, 'LUFS')).toBe('-16.0 LUFS');
    expect(formatDb(4.25)).toBe('+4.3 dB');
    expect(formatDurationCompact(11.55)).toBe('11.55s');
    expect(formatDurationCompact(125.4)).toBe('2m 5.4s');
  });

  it('maps canvas coordinates and time symmetrically', () => {
    const x = timeToCanvasX(5.0, 10.0, 800);
    expect(x).toBe(400);
    expect(canvasXToTime(400, 800, 10.0)).toBe(5.0);
    expect(canvasXToTime(-50, 800, 10.0)).toBe(0);
    expect(canvasXToTime(999, 800, 10.0)).toBe(10.0);
  });

  it('toggles manual keep segment IDs deterministically', () => {
    expect(toggleKeepSegmentId([], 4)).toEqual([4]);
    expect(toggleKeepSegmentId([4], 2)).toEqual([2, 4]);
    expect(toggleKeepSegmentId([2, 4], 4)).toEqual([2]);
  });

  it('finds segment at timestamp and exports Audacity labels', () => {
    const segments: Segment[] = [
      { id: 0, kind: 'silence', start_sec: 0, end_sec: 0.6, duration_sec: 0.6, rms_db: -52, kept: false, manual_override: false },
      { id: 1, kind: 'speech', start_sec: 0.6, end_sec: 2.1, duration_sec: 1.5, rms_db: -18, kept: true, manual_override: false },
      { id: 2, kind: 'silence', start_sec: 2.1, end_sec: 3.0, duration_sec: 0.9, rms_db: -50, kept: true, manual_override: true },
    ];
    expect(findSegmentAtTime(segments, 1.2)?.id).toBe(1);
    expect(findSegmentAtTime(segments, 5.0)).toBeNull();

    const labels = buildAudacityLabels(segments);
    expect(labels).toContain('0.000000\t0.600000\tCUT_SILENCE_00');
    expect(labels).toContain('0.600000\t2.100000\tSPEECH_01');
    expect(labels).toContain('2.100000\t3.000000\tKEEP_SILENCE_02');
  });
});
