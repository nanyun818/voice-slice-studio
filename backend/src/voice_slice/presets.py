"""Curated DSP presets for podcasts, YouTube jump-cuts, interviews, and lectures."""

from __future__ import annotations

from .models import PresetInfo, SliceConfig

PRESETS: list[PresetInfo] = [
    PresetInfo(
        id="podcast-crisp",
        name="Podcast Crisp",
        tagline="Balanced conversational pacing at -16 LUFS broadcast standard",
        config=SliceConfig(
            threshold_db=-36.0,
            hysteresis_db=3.0,
            min_silence_ms=340.0,
            min_speech_ms=120.0,
            padding_ms=90.0,
            crossfade_ms=20.0,
            highpass_hz=80.0,
            normalize_loudness=True,
            target_lufs=-16.0,
            limiter_ceiling_db=-1.0,
        ),
    ),
    PresetInfo(
        id="youtube-tight",
        name="Tight Jump-Cut",
        tagline="Aggressive dead-air removal and punchy -14 LUFS loudness for video voiceovers",
        config=SliceConfig(
            threshold_db=-31.0,
            hysteresis_db=2.5,
            min_silence_ms=210.0,
            min_speech_ms=100.0,
            padding_ms=55.0,
            crossfade_ms=14.0,
            highpass_hz=90.0,
            normalize_loudness=True,
            target_lufs=-14.0,
            limiter_ceiling_db=-0.8,
        ),
    ),
    PresetInfo(
        id="natural-interview",
        name="Natural Interview",
        tagline="Gentle silence trimming that preserves natural comedic pauses and room tone",
        config=SliceConfig(
            threshold_db=-42.0,
            hysteresis_db=4.0,
            min_silence_ms=650.0,
            min_speech_ms=140.0,
            padding_ms=140.0,
            crossfade_ms=28.0,
            highpass_hz=65.0,
            normalize_loudness=True,
            target_lufs=-18.0,
            limiter_ceiling_db=-1.2,
        ),
    ),
    PresetInfo(
        id="lecture-clean",
        name="Lecture & Course",
        tagline="Strong 110 Hz AC-rumble filter with steady vocal clarity for screen recordings",
        config=SliceConfig(
            threshold_db=-38.0,
            hysteresis_db=3.0,
            min_silence_ms=420.0,
            min_speech_ms=130.0,
            padding_ms=100.0,
            crossfade_ms=22.0,
            highpass_hz=110.0,
            normalize_loudness=True,
            target_lufs=-16.0,
            limiter_ceiling_db=-1.0,
        ),
    ),
]


def get_preset_by_id(preset_id: str) -> PresetInfo | None:
    for item in PRESETS:
        if item.id == preset_id:
            return item
    return None
