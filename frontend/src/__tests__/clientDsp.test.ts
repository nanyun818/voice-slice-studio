import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  decodePcmWavArrayBuffer,
  encodeMonoPcmWav,
  encodeMonoPcmWavBuffer,
  generateLocalDemoPcm,
  runLocalFallbackDsp,
} from '../utils/clientDsp';

describe('local browser fallback DSP engine', () => {
  it('synthesizes demo podcast PCM and removes dead-air pauses', () => {
    const pcm = generateLocalDemoPcm(24000);
    expect(pcm.samples.length).toBeGreaterThan(24000 * 11);

    const { result, processedSamples } = runLocalFallbackDsp(
      pcm,
      DEFAULT_CONFIG,
      'test-session',
      'demo-podcast.wav',
    );
    expect(result.metrics.speech_segments).toBe(4);
    expect(result.metrics.silence_cuts).toBeGreaterThanOrEqual(4);
    expect(result.metrics.saved_percent).toBeGreaterThan(25);
    expect(processedSamples.length).toBeLessThan(pcm.samples.length);
    expect(result.original_waveform.peaks_max).toHaveLength(DEFAULT_CONFIG.waveform_bins);
    expect(result.processed_waveform.peaks_max).toHaveLength(DEFAULT_CONFIG.waveform_bins);
  });

  it('honors manual keep_segment_ids override in local fallback DSP', () => {
    const pcm = generateLocalDemoPcm(24000);
    const base = runLocalFallbackDsp(pcm, DEFAULT_CONFIG, 's1', 'demo.wav');
    const firstCut = base.result.segments.find((s) => s.kind === 'silence' && !s.kept);
    expect(firstCut).toBeDefined();

    const kept = runLocalFallbackDsp(
      pcm,
      { ...DEFAULT_CONFIG, keep_segment_ids: [firstCut!.id] },
      's1',
      'demo.wav',
    );
    expect(kept.result.metrics.silence_cuts).toBe(base.result.metrics.silence_cuts - 1);
    expect(kept.result.metrics.processed_duration_sec).toBeGreaterThan(
      base.result.metrics.processed_duration_sec,
    );
  });

  it('encodes and decodes 16-bit PCM WAV roundtrip cleanly', () => {
    const pcm = generateLocalDemoPcm(16000);
    const slice = pcm.samples.subarray(0, 4000);
    const ab = encodeMonoPcmWavBuffer(slice, 16000);
    const blob = encodeMonoPcmWav(slice, 16000);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 4000 * 2);

    const decoded = decodePcmWavArrayBuffer(ab);
    expect(decoded.sampleRate).toBe(16000);
    expect(decoded.channels).toBe(1);
    expect(decoded.samples.length).toBe(4000);
    expect(Math.abs(decoded.samples[100] - slice[100])).toBeLessThan(0.001);
  });
});
