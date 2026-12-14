import type { AnalysisResult, PresetInfo, Segment, SliceConfig, WaveformData } from '../types';

export const DEFAULT_CONFIG: SliceConfig = {
  threshold_db: -36.0,
  hysteresis_db: 3.0,
  min_silence_ms: 340.0,
  min_speech_ms: 120.0,
  padding_ms: 90.0,
  crossfade_ms: 20.0,
  highpass_hz: 80.0,
  normalize_loudness: true,
  target_lufs: -16.0,
  limiter_ceiling_db: -1.0,
  waveform_bins: 420,
  keep_segment_ids: [],
};

export const FALLBACK_PRESETS: PresetInfo[] = [
  {
    id: 'podcast-crisp',
    name: 'Podcast Crisp',
    tagline: 'Balanced conversational pacing at -16 LUFS broadcast standard',
    config: { ...DEFAULT_CONFIG },
  },
  {
    id: 'youtube-tight',
    name: 'Tight Jump-Cut',
    tagline: 'Aggressive dead-air removal and punchy -14 LUFS loudness for video voiceovers',
    config: {
      ...DEFAULT_CONFIG,
      threshold_db: -31.0,
      hysteresis_db: 2.5,
      min_silence_ms: 210.0,
      min_speech_ms: 100.0,
      padding_ms: 55.0,
      crossfade_ms: 14.0,
      highpass_hz: 90.0,
      target_lufs: -14.0,
      limiter_ceiling_db: -0.8,
    },
  },
  {
    id: 'natural-interview',
    name: 'Natural Interview',
    tagline: 'Gentle silence trimming that preserves natural pauses and room tone',
    config: {
      ...DEFAULT_CONFIG,
      threshold_db: -42.0,
      hysteresis_db: 4.0,
      min_silence_ms: 650.0,
      min_speech_ms: 140.0,
      padding_ms: 140.0,
      crossfade_ms: 28.0,
      highpass_hz: 65.0,
      target_lufs: -18.0,
      limiter_ceiling_db: -1.2,
    },
  },
  {
    id: 'lecture-clean',
    name: 'Lecture & Course',
    tagline: 'Strong 110 Hz AC-rumble filter with steady vocal clarity for screen recordings',
    config: {
      ...DEFAULT_CONFIG,
      threshold_db: -38.0,
      hysteresis_db: 3.0,
      min_silence_ms: 420.0,
      min_speech_ms: 130.0,
      padding_ms: 100.0,
      crossfade_ms: 22.0,
      highpass_hz: 110.0,
      target_lufs: -16.0,
      limiter_ceiling_db: -1.0,
    },
  },
];

export interface LocalPcmAudio {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
  bitDepth: number;
}

const EPS = 1e-10;

function computeRmsDb(data: Float32Array, start = 0, end = data.length): number {
  const len = Math.max(0, end - start);
  if (len === 0) return -96;
  let sumSq = 0;
  for (let i = start; i < end; i++) {
    const v = data[i];
    sumSq += v * v;
  }
  const mean = sumSq / len;
  return mean <= EPS * EPS ? -96 : Math.max(-96, 10 * Math.log10(mean));
}

function computePeakDb(data: Float32Array): number {
  if (data.length === 0) return -96;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
  }
  return peak <= EPS ? -96 : Math.max(-96, 20 * Math.log10(peak));
}

export function generateLocalDemoPcm(sampleRate = 24000): LocalPcmAudio {
  const spec: Array<{ kind: 'speech' | 'silence'; dur: number; f0: number; amp: number }> = [
    { kind: 'silence', dur: 0.55, f0: 0, amp: 0 },
    { kind: 'speech', dur: 1.55, f0: 138, amp: 0.16 },
    { kind: 'silence', dur: 1.15, f0: 0, amp: 0 },
    { kind: 'speech', dur: 1.9, f0: 152, amp: 0.38 },
    { kind: 'silence', dur: 0.95, f0: 0, amp: 0 },
    { kind: 'speech', dur: 1.35, f0: 144, amp: 0.24 },
    { kind: 'silence', dur: 1.3, f0: 0, amp: 0 },
    { kind: 'speech', dur: 1.85, f0: 132, amp: 0.3 },
    { kind: 'silence', dur: 0.95, f0: 0, amp: 0 },
  ];

  const totalSamples = spec.reduce((acc, item) => acc + Math.round(item.dur * sampleRate), 0);
  const out = new Float32Array(totalSamples);
  let cursor = 0;
  let lcg = 42;
  const nextRand = () => {
    lcg = (lcg * 1664525 + 1013904223) >>> 0;
    return (lcg / 0xffffffff) * 2 - 1;
  };

  for (const item of spec) {
    const n = Math.round(item.dur * sampleRate);
    if (item.kind === 'speech') {
      const fade = Math.min(Math.floor(0.035 * sampleRate), Math.floor(n / 4));
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        const f0 = item.f0 * (1 + 0.08 * Math.sin(2 * Math.PI * 1.4 * t) - 0.14 * (t / item.dur));
        phase += (2 * Math.PI * f0) / sampleRate;
        const harmonic =
          0.55 * Math.sin(phase) +
          0.32 * Math.sin(2 * phase) +
          0.18 * Math.sin(3 * phase) +
          0.1 * Math.sin(5 * phase);
        const syllable = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 4.2 * t));
        let env = 1;
        if (i < fade) env = 0.5 * (1 - Math.cos((Math.PI * i) / fade));
        else if (i >= n - fade) env = 0.5 * (1 - Math.cos((Math.PI * (n - 1 - i)) / fade));
        out[cursor + i] = harmonic * syllable * env * item.amp;
      }
    }
    cursor += n;
  }

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const hum = 0.004 * Math.sin(2 * Math.PI * 50 * t);
    const noise = nextRand() * 0.0018;
    out[i] = Math.max(-0.98, Math.min(0.98, out[i] + hum + noise));
  }

  return { samples: out, sampleRate, channels: 1, bitDepth: 16 };
}

export function encodeMonoPcmWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, Math.round(clamped * 32767), true);
    offset += 2;
  }
  return buffer;
}

export function encodeMonoPcmWav(samples: Float32Array, sampleRate: number): Blob {
  return new Blob([encodeMonoPcmWavBuffer(samples, sampleRate)], { type: 'audio/wav' });
}

export function decodePcmWavArrayBuffer(arrayBuffer: ArrayBuffer): LocalPcmAudio {
  const view = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 44) throw new Error('Invalid WAV header');
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (riff !== 'RIFF') throw new Error('Unsupported file format: expected PCM WAV');

  let offset = 12;
  let channels = 1;
  let sampleRate = 24000;
  let bitDepth = 16;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= arrayBuffer.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ') {
      const audioFormat = view.getUint16(offset + 8, true);
      if (audioFormat !== 1) throw new Error('Only uncompressed PCM WAV is supported in local fallback mode');
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitDepth = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(chunkSize, arrayBuffer.byteLength - dataStart);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || bitDepth !== 16) {
    throw new Error('Browser fallback supports 16-bit PCM WAV; start the Python backend for 8/24/32-bit files');
  }

  const bytesPerFrame = channels * 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      sum += view.getInt16(dataStart + i * bytesPerFrame + ch * 2, true) / 32768;
    }
    mono[i] = sum / channels;
  }
  return { samples: mono, sampleRate, channels, bitDepth };
}

export function computeWaveformBins(samples: Float32Array, sampleRate: number, bins: number): WaveformData {
  const peaksMin: number[] = [];
  const peaksMax: number[] = [];
  if (samples.length === 0) {
    return {
      bins,
      duration_sec: 0,
      peaks_min: Array(bins).fill(0),
      peaks_max: Array(bins).fill(0),
    };
  }
  for (let i = 0; i < bins; i++) {
    const lo = Math.floor((i * samples.length) / bins);
    const hi = Math.max(lo + 1, Math.floor(((i + 1) * samples.length) / bins));
    let mn = 1;
    let mx = -1;
    for (let j = lo; j < Math.min(hi, samples.length); j++) {
      const v = samples[j];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    peaksMin.push(Number(mn.toFixed(4)));
    peaksMax.push(Number(mx.toFixed(4)));
  }
  return {
    bins,
    duration_sec: Number((samples.length / sampleRate).toFixed(4)),
    peaks_min: peaksMin,
    peaks_max: peaksMax,
  };
}

export function runLocalFallbackDsp(
  pcm: LocalPcmAudio,
  config: SliceConfig,
  sessionId: string,
  filename: string,
): { result: AnalysisResult; processedSamples: Float32Array } {
  const { samples, sampleRate } = pcm;
  const total = samples.length;
  const frameLen = Math.max(16, Math.round(0.02 * sampleRate));
  const hopLen = Math.max(8, Math.round(0.01 * sampleRate));
  const nFrames = total >= frameLen ? 1 + Math.floor((total - frameLen) / hopLen) : 0;

  const active = new Uint8Array(nFrames);
  let inSpeech = false;
  for (let f = 0; f < nFrames; f++) {
    const start = f * hopLen;
    const db = computeRmsDb(samples, start, start + frameLen);
    if (!inSpeech) {
      if (db >= config.threshold_db) {
        inSpeech = true;
        active[f] = 1;
      }
    } else if (db >= config.threshold_db - config.hysteresis_db) {
      active[f] = 1;
    } else {
      inSpeech = false;
    }
  }

  const minSpeech = Math.round(config.min_speech_ms * 0.001 * sampleRate);
  const pad = Math.round(config.padding_ms * 0.001 * sampleRate);
  const minSil = Math.round(config.min_silence_ms * 0.001 * sampleRate);

  const merged: Array<[number, number]> = [];
  let f = 0;
  while (f < nFrames) {
    if (active[f]) {
      const sf = f;
      while (f < nFrames && active[f]) f++;
      const s = sf * hopLen;
      const e = Math.min(total, (f - 1) * hopLen + frameLen);
      if (e - s >= minSpeech) {
        const ps = Math.max(0, s - pad);
        const pe = Math.min(total, e + pad);
        if (merged.length > 0 && ps - merged[merged.length - 1][1] < minSil) {
          merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], pe);
        } else {
          merged.push([ps, pe]);
        }
      }
    } else {
      f++;
    }
  }

  const rawSegs: Array<{ kind: 'speech' | 'silence'; s: number; e: number }> = [];
  let cur = 0;
  for (const [s, e] of merged) {
    if (s > cur) rawSegs.push({ kind: 'silence', s: cur, e: s });
    rawSegs.push({ kind: 'speech', s, e });
    cur = e;
  }
  if (cur < total) rawSegs.push({ kind: 'silence', s: cur, e: total });

  const keepSet = new Set(config.keep_segment_ids);
  const segments: Segment[] = rawSegs.map((seg, idx) => {
    const isSpeech = seg.kind === 'speech';
    const manual = !isSpeech && keepSet.has(idx);
    const shortEdge = !isSpeech && seg.e - seg.s < minSil;
    return {
      id: idx,
      kind: seg.kind,
      start_sec: Number((seg.s / sampleRate).toFixed(4)),
      end_sec: Number((seg.e / sampleRate).toFixed(4)),
      duration_sec: Number(((seg.e - seg.s) / sampleRate).toFixed(4)),
      rms_db: Number(computeRmsDb(samples, seg.s, seg.e).toFixed(2)),
      kept: isSpeech || manual || shortEdge,
      manual_override: manual,
    };
  });

  // Merge contiguous kept spans
  const keptSpans: Array<[number, number]> = [];
  for (const seg of segments) {
    if (!seg.kept) continue;
    const s = Math.round(seg.start_sec * sampleRate);
    const e = Math.min(total, Math.round(seg.end_sec * sampleRate));
    if (e <= s) continue;
    if (keptSpans.length > 0 && s <= keptSpans[keptSpans.length - 1][1]) {
      keptSpans[keptSpans.length - 1][1] = Math.max(keptSpans[keptSpans.length - 1][1], e);
    } else {
      keptSpans.push([s, e]);
    }
  }

  // Stitch with raised-cosine crossfade
  const xfReq = Math.round(config.crossfade_ms * 0.001 * sampleRate);
  let stitched = new Float32Array(0);
  for (const [s, e] of keptSpans) {
    const piece = samples.subarray(s, e);
    if (stitched.length === 0) {
      stitched = new Float32Array(piece);
      continue;
    }
    const xf = Math.min(xfReq, Math.floor(stitched.length / 3), Math.floor(piece.length / 3));
    if (xf <= 1) {
      const next = new Float32Array(stitched.length + piece.length);
      next.set(stitched, 0);
      next.set(piece, stitched.length);
      stitched = next;
    } else {
      const next = new Float32Array(stitched.length + piece.length - xf);
      next.set(stitched.subarray(0, stitched.length - xf), 0);
      const base = stitched.length - xf;
      for (let i = 0; i < xf; i++) {
        const w = 0.5 * (1 - Math.cos((Math.PI * i) / (xf - 1)));
        next[base + i] = stitched[base + i] * (1 - w) + piece[i] * w;
      }
      next.set(piece.subarray(xf), stitched.length);
      stitched = next;
    }
  }

  // Loudness leveling + soft limiter
  const origRms = computeRmsDb(samples);
  const procRawRms = computeRmsDb(stitched);
  const ceiling = Math.pow(10, config.limiter_ceiling_db / 20);
  const knee = ceiling * 0.85;
  const head = Math.max(ceiling - knee, 1e-6);

  let appliedGain = 0;
  if (config.normalize_loudness && stitched.length > 0 && procRawRms > -65) {
    appliedGain = Math.max(-24, Math.min(24, config.target_lufs - procRawRms));
  }
  const linearGain = Math.pow(10, appliedGain / 20);
  const processed = new Float32Array(stitched.length);
  for (let i = 0; i < stitched.length; i++) {
    const x = stitched[i] * linearGain;
    const ax = Math.abs(x);
    const mag = ax <= knee ? ax : knee + head * Math.tanh((ax - knee) / head);
    processed[i] = Math.sign(x) * Math.min(ceiling, mag);
  }

  const origDur = total / sampleRate;
  const procDur = processed.length / sampleRate;
  const savedDur = Math.max(0, origDur - procDur);

  const result: AnalysisResult = {
    session_id: sessionId,
    filename,
    config,
    metrics: {
      sample_rate: sampleRate,
      channels: pcm.channels,
      bit_depth: pcm.bitDepth,
      original_duration_sec: Number(origDur.toFixed(4)),
      processed_duration_sec: Number(procDur.toFixed(4)),
      saved_duration_sec: Number(savedDur.toFixed(4)),
      saved_percent: Number((origDur > 0 ? (savedDur / origDur) * 100 : 0).toFixed(2)),
      speech_segments: segments.filter((s) => s.kind === 'speech').length,
      silence_cuts: segments.filter((s) => s.kind === 'silence' && !s.kept).length,
      original_lufs: Number(origRms.toFixed(2)),
      processed_lufs: Number(computeRmsDb(processed).toFixed(2)),
      original_peak_db: Number(computePeakDb(samples).toFixed(2)),
      processed_peak_db: Number(computePeakDb(processed).toFixed(2)),
      applied_gain_db: Number(appliedGain.toFixed(2)),
    },
    segments,
    original_waveform: computeWaveformBins(samples, sampleRate, config.waveform_bins),
    processed_waveform: computeWaveformBins(processed, sampleRate, config.waveform_bins),
  };

  return { result, processedSamples: processed };
}
