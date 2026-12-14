"""Core DSP engine: Butterworth HPF, hybrid RMS hysteresis VAD, Hann crossfade stitching & LUFS leveling."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy.signal import butter, lfilter, sosfilt, sosfiltfilt

from .audio_io import AudioBuffer
from .models import AnalysisResult, AudioMetrics, Segment, SliceConfig, WaveformData

EPS = 1e-10


@dataclass(frozen=True)
class AnalysisOutput:
    """Bundled DSP output containing structured metrics/segments and the rendered audio buffer."""

    result: AnalysisResult
    processed_buffer: AudioBuffer


def rms_db(samples: np.ndarray) -> float:
    """Compute RMS level in dBFS for 1D or 2D audio samples."""
    if samples.size == 0:
        return -96.0
    mean_sq = float(np.mean(np.square(samples, dtype=np.float64)))
    if mean_sq <= EPS * EPS:
        return -96.0
    return float(max(-96.0, 10.0 * np.log10(mean_sq)))


def peak_db(samples: np.ndarray) -> float:
    """Compute sample peak amplitude in dBFS."""
    if samples.size == 0:
        return -96.0
    peak = float(np.max(np.abs(samples)))
    if peak <= EPS:
        return -96.0
    return float(max(-96.0, 20.0 * np.log10(peak)))


def apply_highpass_filter(samples: np.ndarray, sample_rate: int, cutoff_hz: float) -> np.ndarray:
    """Apply zero-phase 4th-order Butterworth high-pass filter to strip low-frequency rumble/hum."""
    if cutoff_hz <= 0.0 or samples.shape[0] < 32:
        return samples.astype(np.float32, copy=True)

    nyquist = sample_rate * 0.5
    norm_cutoff = min(max(cutoff_hz / nyquist, 1e-4), 0.9)
    sos = butter(4, norm_cutoff, btype="highpass", output="sos")
    filtered = sosfiltfilt(sos, samples.astype(np.float64), axis=0)
    return filtered.astype(np.float32)


def _high_shelf_biquad(sample_rate: int, freq_hz: float = 1681.97, gain_db: float = 4.0, q: float = 0.707175) -> tuple[np.ndarray, np.ndarray]:
    """Compute RBJ high-shelf biquad coefficients approximating ITU-R BS.1770 stage-1 head filter."""
    a_amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * min(freq_hz, sample_rate * 0.45) / sample_rate
    cos_w0 = np.cos(w0)
    sin_w0 = np.sin(w0)
    alpha = sin_w0 / (2.0 * q)
    two_sqrt_a_alpha = 2.0 * np.sqrt(a_amp) * alpha

    b0 = a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * cos_w0 + two_sqrt_a_alpha)
    b1 = -2.0 * a_amp * ((a_amp - 1.0) + (a_amp + 1.0) * cos_w0)
    b2 = a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * cos_w0 - two_sqrt_a_alpha)
    a0 = (a_amp + 1.0) - (a_amp - 1.0) * cos_w0 + two_sqrt_a_alpha
    a1 = 2.0 * ((a_amp - 1.0) - (a_amp + 1.0) * cos_w0)
    a2 = (a_amp + 1.0) - (a_amp - 1.0) * cos_w0 - two_sqrt_a_alpha

    b = np.array([b0 / a0, b1 / a0, b2 / a0], dtype=np.float64)
    a = np.array([1.0, a1 / a0, a2 / a0], dtype=np.float64)
    return b, a


def measure_k_weighted_lufs(samples: np.ndarray, sample_rate: int) -> float:
    """Estimate ITU-R BS.1770 integrated loudness (LUFS) with K-weighting and dual-stage gating."""
    if samples.size == 0 or samples.shape[0] < 16:
        return -70.0

    arr = samples.astype(np.float64)
    if arr.ndim == 1:
        arr = arr[:, np.newaxis]

    # Stage 1: High-shelf (+4 dB)
    b_shelf, a_shelf = _high_shelf_biquad(sample_rate)
    y = lfilter(b_shelf, a_shelf, arr, axis=0)

    # Stage 2: RLB high-pass (~38 Hz)
    nyquist = sample_rate * 0.5
    rlb_norm = min(max(38.135 / nyquist, 1e-4), 0.9)
    sos_rlb = butter(2, rlb_norm, btype="highpass", output="sos")
    y = sosfilt(sos_rlb, y, axis=0)

    # Channel power sum (mono or stereo unity weights per BS.1770)
    power_per_sample = np.sum(np.square(y), axis=1)

    block_len = int(round(0.400 * sample_rate))
    hop_len = max(1, int(round(0.100 * sample_rate)))

    if power_per_sample.size < block_len:
        mean_p = float(np.mean(power_per_sample))
        if mean_p <= EPS * EPS:
            return -70.0
        return float(max(-70.0, -0.691 + 10.0 * np.log10(mean_p)))

    # Compute sliding 400ms block powers via cumulative sum (O(N))
    csum = np.concatenate(([0.0], np.cumsum(power_per_sample)))
    starts = np.arange(0, power_per_sample.size - block_len + 1, hop_len)
    block_powers = (csum[starts + block_len] - csum[starts]) / block_len
    block_lufs = -0.691 + 10.0 * np.log10(np.maximum(block_powers, EPS * EPS))

    # Absolute gate (-70 LUFS)
    abs_mask = block_lufs > -70.0
    if not np.any(abs_mask):
        return -70.0

    ungated_mean = float(np.mean(block_powers[abs_mask]))
    rel_threshold = -0.691 + 10.0 * np.log10(max(ungated_mean, EPS * EPS)) - 10.0

    # Relative gate (-10 LU below absolute-gated mean)
    rel_mask = abs_mask & (block_lufs >= rel_threshold)
    if not np.any(rel_mask):
        final_power = ungated_mean
    else:
        final_power = float(np.mean(block_powers[rel_mask]))

    return float(max(-70.0, -0.691 + 10.0 * np.log10(max(final_power, EPS * EPS))))


def apply_soft_limiter(samples: np.ndarray, ceiling_db: float) -> np.ndarray:
    """Apply smooth tanh soft-knee peak limiter guaranteeing output never exceeds ceiling_db."""
    if samples.size == 0:
        return samples.astype(np.float32, copy=True)

    ceiling = float(10.0 ** (ceiling_db / 20.0))
    knee = ceiling * 0.85
    headroom = max(ceiling - knee, 1e-6)

    abs_x = np.abs(samples.astype(np.float64))
    over = np.maximum(abs_x - knee, 0.0)
    limited_mag = np.where(abs_x <= knee, abs_x, knee + headroom * np.tanh(over / headroom))
    out = np.sign(samples) * limited_mag
    return np.clip(out, -ceiling, ceiling).astype(np.float32)


def normalize_loudness(
    samples: np.ndarray,
    sample_rate: int,
    target_lufs: float,
    ceiling_db: float,
) -> tuple[np.ndarray, float]:
    """Normalize audio toward target_lufs (with max +24 dB gain guard) followed by soft limiter."""
    if samples.size == 0:
        return samples.astype(np.float32, copy=True), 0.0

    current_lufs = measure_k_weighted_lufs(samples, sample_rate)
    if current_lufs <= -69.5:
        return apply_soft_limiter(samples, ceiling_db), 0.0

    gain_db = float(np.clip(target_lufs - current_lufs, -24.0, 24.0))
    gain_linear = float(10.0 ** (gain_db / 20.0))
    gained = samples.astype(np.float64) * gain_linear
    limited = apply_soft_limiter(gained, ceiling_db)
    return limited, gain_db


def detect_segments(mono: np.ndarray, sample_rate: int, config: SliceConfig) -> list[Segment]:
    """Detect speech & silence timeline spans using short-time RMS energy + hysteresis + breath padding."""
    total_samples = int(mono.size)
    if total_samples == 0:
        return []

    frame_len = max(16, int(round(0.020 * sample_rate)))
    hop_len = max(8, int(round(0.010 * sample_rate)))

    if total_samples < frame_len:
        seg_rms = rms_db(mono)
        is_speech = seg_rms >= config.threshold_db
        override = (not is_speech) and (0 in config.keep_segment_ids)
        return [
            Segment(
                id=0,
                kind="speech" if is_speech else "silence",
                start_sec=0.0,
                end_sec=round(total_samples / sample_rate, 4),
                duration_sec=round(total_samples / sample_rate, 4),
                rms_db=round(seg_rms, 2),
                kept=is_speech or override,
                manual_override=override,
            )
        ]

    # Vectorized frame RMS via strided windowing
    n_frames = 1 + (total_samples - frame_len) // hop_len
    frame_starts = np.arange(n_frames) * hop_len
    sq = np.square(mono.astype(np.float64))
    csum = np.concatenate(([0.0], np.cumsum(sq)))
    frame_means = (csum[frame_starts + frame_len] - csum[frame_starts]) / frame_len
    frame_db = 10.0 * np.log10(np.maximum(frame_means, EPS * EPS))

    # Hysteresis state machine to prevent rapid chatter on breath tails
    attack_th = config.threshold_db
    release_th = config.threshold_db - config.hysteresis_db
    active_frames = np.zeros(n_frames, dtype=bool)
    in_speech = False
    for idx in range(n_frames):
        db_val = float(frame_db[idx])
        if not in_speech:
            if db_val >= attack_th:
                in_speech = True
                active_frames[idx] = True
        else:
            if db_val >= release_th:
                active_frames[idx] = True
            else:
                in_speech = False

    # Extract raw speech sample intervals
    raw_speech: list[tuple[int, int]] = []
    idx = 0
    while idx < n_frames:
        if active_frames[idx]:
            start_f = idx
            while idx < n_frames and active_frames[idx]:
                idx += 1
            end_f = idx - 1
            s_sample = int(frame_starts[start_f])
            e_sample = min(total_samples, int(frame_starts[end_f] + frame_len))
            raw_speech.append((s_sample, e_sample))
        else:
            idx += 1

    # Filter out micro-bursts shorter than min_speech_ms
    min_speech_samples = int(round(config.min_speech_ms * 0.001 * sample_rate))
    speech_islands = [(s, e) for (s, e) in raw_speech if (e - s) >= min_speech_samples]

    # Apply breath-guard padding & merge gaps shorter than min_silence_ms
    pad_samples = int(round(config.padding_ms * 0.001 * sample_rate))
    min_silence_samples = int(round(config.min_silence_ms * 0.001 * sample_rate))

    merged_speech: list[tuple[int, int]] = []
    for s, e in speech_islands:
        ps = max(0, s - pad_samples)
        pe = min(total_samples, e + pad_samples)
        if merged_speech and (ps - merged_speech[-1][1]) < min_silence_samples:
            merged_speech[-1] = (merged_speech[-1][0], max(merged_speech[-1][1], pe))
        else:
            merged_speech.append((ps, pe))

    # Build complete contiguous timeline of speech + silence segments
    raw_segments: list[tuple[str, int, int]] = []
    cursor = 0
    for s, e in merged_speech:
        if s > cursor:
            raw_segments.append(("silence", cursor, s))
        raw_segments.append(("speech", s, e))
        cursor = e
    if cursor < total_samples:
        raw_segments.append(("silence", cursor, total_samples))

    # Absorb leading/trailing silence shorter than min_silence_ms into speech if adjacent
    if not raw_segments:
        raw_segments.append(("silence", 0, total_samples))

    keep_override_set = set(config.keep_segment_ids)
    segments: list[Segment] = []
    for seg_id, (kind, s, e) in enumerate(raw_segments):
        seg_audio = mono[s:e]
        seg_level = rms_db(seg_audio)
        is_speech = kind == "speech"
        manual_keep = (not is_speech) and (seg_id in keep_override_set)
        # Keep short silence gaps below min_silence_ms at very start/end if not long enough to cut
        short_edge_silence = (not is_speech) and ((e - s) < min_silence_samples)
        kept = is_speech or manual_keep or short_edge_silence
        segments.append(
            Segment(
                id=seg_id,
                kind="speech" if is_speech else "silence",
                start_sec=round(s / sample_rate, 4),
                end_sec=round(e / sample_rate, 4),
                duration_sec=round((e - s) / sample_rate, 4),
                rms_db=round(seg_level, 2),
                kept=kept,
                manual_override=manual_keep,
            )
        )
    return segments


def stitch_with_crossfade(
    samples: np.ndarray,
    kept_spans: list[tuple[int, int]],
    crossfade_samples: int,
) -> np.ndarray:
    """Concatenate kept audio spans using raised-cosine (Hann) overlap-add crossfades."""
    channels = int(samples.shape[1]) if samples.ndim == 2 else 1
    if not kept_spans:
        return np.zeros((0, channels), dtype=np.float32)

    # First merge adjacent or overlapping spans so contiguous kept regions stay untouched
    merged: list[tuple[int, int]] = []
    for start, end in kept_spans:
        if end <= start:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))

    if not merged:
        return np.zeros((0, channels), dtype=np.float32)

    pieces = [samples[s:e].astype(np.float64, copy=True) for (s, e) in merged]
    if len(pieces) == 1 or crossfade_samples <= 0:
        return np.concatenate(pieces, axis=0).astype(np.float32)

    out = pieces[0]
    for nxt in pieces[1:]:
        xf = min(crossfade_samples, out.shape[0] // 3, nxt.shape[0] // 3)
        if xf <= 1:
            out = np.concatenate((out, nxt), axis=0)
            continue

        t = np.linspace(0.0, np.pi, xf, dtype=np.float64)[:, np.newaxis]
        fade_out = 0.5 * (1.0 + np.cos(t))
        fade_in = 0.5 * (1.0 - np.cos(t))
        blended = out[-xf:] * fade_out + nxt[:xf] * fade_in
        out = np.concatenate((out[:-xf], blended, nxt[xf:]), axis=0)

    return out.astype(np.float32)


def compute_waveform(mono: np.ndarray, sample_rate: int, bins: int) -> WaveformData:
    """Compute min/max peak envelope across evenly spaced bins for HTML5 Canvas rendering."""
    total = int(mono.size)
    duration = float(total / sample_rate) if sample_rate > 0 else 0.0
    if total == 0:
        return WaveformData(
            bins=bins,
            duration_sec=0.0,
            peaks_min=[0.0] * bins,
            peaks_max=[0.0] * bins,
        )

    edges = np.linspace(0, total, num=bins + 1, dtype=np.int64)
    peaks_min: list[float] = []
    peaks_max: list[float] = []
    for i in range(bins):
        lo = int(edges[i])
        hi = int(edges[i + 1])
        if hi <= lo:
            val = float(mono[min(lo, total - 1)])
            peaks_min.append(round(val, 4))
            peaks_max.append(round(val, 4))
        else:
            chunk = mono[lo:hi]
            peaks_min.append(round(float(np.min(chunk)), 4))
            peaks_max.append(round(float(np.max(chunk)), 4))

    return WaveformData(
        bins=bins,
        duration_sec=round(duration, 4),
        peaks_min=peaks_min,
        peaks_max=peaks_max,
    )


def export_audacity_labels(segments: list[Segment]) -> str:
    """Format segments as tab-separated Audacity Label Track (.txt) for NLE/DAW import."""
    lines: list[str] = []
    for seg in segments:
        if seg.kind == "speech":
            tag = f"SPEECH_{seg.id:02d}"
        elif seg.kept:
            tag = f"KEEP_SILENCE_{seg.id:02d}"
        else:
            tag = f"CUT_SILENCE_{seg.id:02d}"
        lines.append(f"{seg.start_sec:.6f}\t{seg.end_sec:.6f}\t{tag}")
    return "\n".join(lines) + ("\n" if lines else "")


def analyze_and_slice(
    buffer: AudioBuffer,
    config: SliceConfig,
    session_id: str = "local",
    filename: str = "audio.wav",
) -> AnalysisOutput:
    """Run full Voice Slice Studio DSP chain: HPF -> VAD -> Crossfade Stitch -> LUFS Leveling -> Waveform."""
    orig_samples = buffer.samples
    sr = buffer.sample_rate
    orig_lufs = measure_k_weighted_lufs(orig_samples, sr)
    orig_peak = peak_db(orig_samples)

    # 1. Optional rumble removal before VAD so 50/60 Hz hum doesn't trick energy detection
    conditioned = apply_highpass_filter(orig_samples, sr, config.highpass_hz)
    conditioned_mono = (
        conditioned[:, 0] if conditioned.shape[1] == 1 else np.mean(conditioned, axis=1, dtype=np.float32)
    )

    # 2. Segment detection on conditioned mono signal
    segments = detect_segments(conditioned_mono, sr, config)

    # 3. Gather kept sample spans
    kept_spans: list[tuple[int, int]] = []
    for seg in segments:
        if seg.kept:
            s_idx = max(0, int(round(seg.start_sec * sr)))
            e_idx = min(buffer.num_samples, int(round(seg.end_sec * sr)))
            if e_idx > s_idx:
                kept_spans.append((s_idx, e_idx))

    # 4. Raised-cosine crossfade stitching
    crossfade_samples = int(round(config.crossfade_ms * 0.001 * sr))
    stitched = stitch_with_crossfade(conditioned, kept_spans, crossfade_samples)

    # 5. K-weighted loudness normalization + soft peak limiter
    if config.normalize_loudness and stitched.shape[0] > 0:
        processed_samples, applied_gain = normalize_loudness(
            stitched,
            sample_rate=sr,
            target_lufs=config.target_lufs,
            ceiling_db=config.limiter_ceiling_db,
        )
    else:
        processed_samples = apply_soft_limiter(stitched, config.limiter_ceiling_db)
        applied_gain = 0.0

    processed_buf = AudioBuffer(samples=processed_samples, sample_rate=sr, bit_depth=buffer.bit_depth)

    proc_lufs = measure_k_weighted_lufs(processed_samples, sr)
    proc_peak = peak_db(processed_samples)

    orig_dur = buffer.duration_sec
    proc_dur = processed_buf.duration_sec
    saved_dur = max(0.0, orig_dur - proc_dur)
    saved_pct = (saved_dur / orig_dur * 100.0) if orig_dur > 0 else 0.0

    speech_count = sum(1 for seg in segments if seg.kind == "speech")
    silence_cuts = sum(1 for seg in segments if seg.kind == "silence" and not seg.kept)

    metrics = AudioMetrics(
        sample_rate=sr,
        channels=buffer.channels,
        bit_depth=buffer.bit_depth,
        original_duration_sec=round(orig_dur, 4),
        processed_duration_sec=round(proc_dur, 4),
        saved_duration_sec=round(saved_dur, 4),
        saved_percent=round(saved_pct, 2),
        speech_segments=speech_count,
        silence_cuts=silence_cuts,
        original_lufs=round(orig_lufs, 2),
        processed_lufs=round(proc_lufs, 2),
        original_peak_db=round(orig_peak, 2),
        processed_peak_db=round(proc_peak, 2),
        applied_gain_db=round(applied_gain, 2),
    )

    orig_waveform = compute_waveform(buffer.to_mono(), sr, config.waveform_bins)
    proc_waveform = compute_waveform(processed_buf.to_mono(), sr, config.waveform_bins)

    result = AnalysisResult(
        session_id=session_id,
        filename=filename,
        config=config,
        metrics=metrics,
        segments=segments,
        original_waveform=orig_waveform,
        processed_waveform=proc_waveform,
    )
    return AnalysisOutput(result=result, processed_buffer=processed_buf)
