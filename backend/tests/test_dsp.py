"""Unit tests for WAV I/O, Butterworth HPF, VAD silence slicing, crossfading & LUFS leveling."""

from __future__ import annotations

import numpy as np
import pytest

from voice_slice.audio_io import AudioBuffer, read_wav_bytes, write_wav_bytes
from voice_slice.demo_audio import generate_demo_podcast_buffer, generate_demo_podcast_wav
from voice_slice.dsp import (
    analyze_and_slice,
    apply_highpass_filter,
    apply_soft_limiter,
    export_audacity_labels,
    measure_k_weighted_lufs,
    peak_db,
    rms_db,
    stitch_with_crossfade,
)
from voice_slice.models import SliceConfig


def test_wav_roundtrip_16bit_and_24bit_stereo() -> None:
    sr = 24000
    t = np.linspace(0.0, 0.25, int(sr * 0.25), endpoint=False, dtype=np.float32)
    left = 0.5 * np.sin(2.0 * np.pi * 440.0 * t)
    right = 0.3 * np.sin(2.0 * np.pi * 880.0 * t)
    buf = AudioBuffer(samples=np.stack([left, right], axis=1), sample_rate=sr, bit_depth=16)

    wav16 = write_wav_bytes(buf, bit_depth=16)
    dec16 = read_wav_bytes(wav16)
    assert dec16.sample_rate == sr
    assert dec16.channels == 2
    assert dec16.bit_depth == 16
    assert np.allclose(dec16.samples, buf.samples, atol=2e-4)

    wav24 = write_wav_bytes(buf, bit_depth=24)
    dec24 = read_wav_bytes(wav24)
    assert dec24.bit_depth == 24
    assert dec24.channels == 2
    assert np.allclose(dec24.samples, buf.samples, atol=1e-5)


def test_highpass_attenuates_50hz_hum_while_preserving_voice() -> None:
    sr = 24000
    t = np.arange(sr, dtype=np.float32) / sr
    hum = 0.4 * np.sin(2.0 * np.pi * 50.0 * t)[:, np.newaxis]
    voice = 0.4 * np.sin(2.0 * np.pi * 600.0 * t)[:, np.newaxis]

    hum_filtered = apply_highpass_filter(hum, sr, cutoff_hz=110.0)
    voice_filtered = apply_highpass_filter(voice, sr, cutoff_hz=110.0)

    assert rms_db(hum_filtered) < rms_db(hum) - 20.0
    assert abs(rms_db(voice_filtered) - rms_db(voice)) < 0.8


def test_soft_limiter_enforces_ceiling_without_hard_clip() -> None:
    sr = 24000
    t = np.arange(sr // 4, dtype=np.float32) / sr
    hot = (1.8 * np.sin(2.0 * np.pi * 440.0 * t))[:, np.newaxis]
    limited = apply_soft_limiter(hot, ceiling_db=-1.0)
    assert peak_db(limited) <= -0.99


def test_crossfade_stitching_prevents_discontinuity_clicks() -> None:
    sr = 24000
    t = np.arange(sr, dtype=np.float32) / sr
    wave_a = (0.4 * np.sin(2.0 * np.pi * 300.0 * t))[:, np.newaxis]
    # Pick two non-contiguous spans whose raw join would jump
    spans = [(1000, 7000), (14000, 20000)]
    stitched = stitch_with_crossfade(wave_a, spans, crossfade_samples=480)
    assert stitched.shape[0] == (6000 + 6000 - 480)
    max_step = float(np.max(np.abs(np.diff(stitched[:, 0]))))
    # For 300 Hz @ 24 kHz, max smooth step is 0.4 * 2*pi*300/24000 ≈ 0.0314
    assert max_step < 0.06


def test_demo_podcast_analysis_removes_silence_and_normalizes_lufs() -> None:
    buf = generate_demo_podcast_buffer(sample_rate=24000, seed=42)
    cfg = SliceConfig(
        threshold_db=-36.0,
        min_silence_ms=320.0,
        padding_ms=80.0,
        crossfade_ms=20.0,
        highpass_hz=80.0,
        normalize_loudness=True,
        target_lufs=-16.0,
        limiter_ceiling_db=-1.0,
    )
    out = analyze_and_slice(buf, cfg, session_id="demo-test", filename="demo.wav")
    m = out.result.metrics

    assert m.original_duration_sec == pytest.approx(11.55, abs=0.05)
    assert m.speech_segments == 4
    assert m.silence_cuts >= 4
    assert m.saved_percent > 25.0
    assert m.processed_duration_sec < m.original_duration_sec - 3.0
    assert -17.5 <= m.processed_lufs <= -14.5
    assert m.processed_peak_db <= -0.99
    assert len(out.result.original_waveform.peaks_max) == cfg.waveform_bins
    assert len(out.result.processed_waveform.peaks_max) == cfg.waveform_bins


def test_manual_keep_override_preserves_selected_silence_gap() -> None:
    buf = generate_demo_podcast_buffer(sample_rate=24000, seed=42)
    base_cfg = SliceConfig(threshold_db=-36.0, min_silence_ms=320.0, padding_ms=80.0)
    base_out = analyze_and_slice(buf, base_cfg)

    cut_silences = [seg for seg in base_out.result.segments if seg.kind == "silence" and not seg.kept]
    assert len(cut_silences) >= 2
    target_seg = cut_silences[1]

    override_cfg = base_cfg.model_copy(update={"keep_segment_ids": [target_seg.id]})
    override_out = analyze_and_slice(buf, override_cfg)

    overridden_seg = next(s for s in override_out.result.segments if s.id == target_seg.id)
    assert overridden_seg.kept is True
    assert overridden_seg.manual_override is True
    assert override_out.result.metrics.silence_cuts == base_out.result.metrics.silence_cuts - 1
    assert override_out.result.metrics.processed_duration_sec > base_out.result.metrics.processed_duration_sec + 0.3


def test_export_audacity_labels_format() -> None:
    buf = generate_demo_podcast_buffer(sample_rate=24000, seed=7)
    out = analyze_and_slice(buf, SliceConfig())
    labels = export_audacity_labels(out.result.segments)
    lines = [ln for ln in labels.splitlines() if ln.strip()]
    assert len(lines) == len(out.result.segments)
    first_parts = lines[0].split("\t")
    assert len(first_parts) == 3
    assert float(first_parts[1]) > float(first_parts[0])


def test_all_silence_audio_handles_gracefully() -> None:
    sr = 24000
    silent = AudioBuffer(samples=np.zeros((sr, 1), dtype=np.float32), sample_rate=sr, bit_depth=16)
    out = analyze_and_slice(silent, SliceConfig(threshold_db=-36.0))
    assert out.result.metrics.speech_segments == 0
    assert out.result.metrics.processed_duration_sec == 0.0
    assert out.result.metrics.saved_percent == 100.0
    assert measure_k_weighted_lufs(silent.samples, sr) == -70.0


def test_demo_wav_bytes_decodable() -> None:
    raw = generate_demo_podcast_wav()
    decoded = read_wav_bytes(raw)
    assert decoded.sample_rate == 24000
    assert decoded.channels == 1
    assert decoded.duration_sec > 11.0
