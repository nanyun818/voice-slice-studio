export interface SliceConfig {
  threshold_db: number;
  hysteresis_db: number;
  min_silence_ms: number;
  min_speech_ms: number;
  padding_ms: number;
  crossfade_ms: number;
  highpass_hz: number;
  normalize_loudness: boolean;
  target_lufs: number;
  limiter_ceiling_db: number;
  waveform_bins: number;
  keep_segment_ids: number[];
}

export interface Segment {
  id: number;
  kind: 'speech' | 'silence';
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  rms_db: number;
  kept: boolean;
  manual_override: boolean;
}

export interface AudioMetrics {
  sample_rate: number;
  channels: number;
  bit_depth: number;
  original_duration_sec: number;
  processed_duration_sec: number;
  saved_duration_sec: number;
  saved_percent: number;
  speech_segments: number;
  silence_cuts: number;
  original_lufs: number;
  processed_lufs: number;
  original_peak_db: number;
  processed_peak_db: number;
  applied_gain_db: number;
}

export interface WaveformData {
  bins: number;
  duration_sec: number;
  peaks_min: number[];
  peaks_max: number[];
}

export interface AnalysisResult {
  session_id: string;
  filename: string;
  config: SliceConfig;
  metrics: AudioMetrics;
  segments: Segment[];
  original_waveform: WaveformData;
  processed_waveform: WaveformData;
}

export interface PresetInfo {
  id: string;
  name: string;
  tagline: string;
  config: SliceConfig;
}

export type EngineMode = 'backend-python' | 'browser-local';
