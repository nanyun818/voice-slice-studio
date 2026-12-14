"""Pydantic schemas shared by DSP engine, FastAPI routes, and EDL exports."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class SliceConfig(BaseModel):
    """Configurable DSP parameters for silence slicing and broadcast loudness leveling."""

    threshold_db: float = Field(
        default=-36.0,
        ge=-65.0,
        le=-10.0,
        description="Voice activity RMS energy threshold in dBFS",
    )
    hysteresis_db: float = Field(
        default=3.0,
        ge=0.0,
        le=12.0,
        description="Release hysteresis margin below threshold_db to avoid tail chatter",
    )
    min_silence_ms: float = Field(
        default=320.0,
        ge=50.0,
        le=4000.0,
        description="Minimum silence gap duration required before cutting (ms)",
    )
    min_speech_ms: float = Field(
        default=120.0,
        ge=20.0,
        le=2000.0,
        description="Minimum speech island duration; shorter bursts are treated as clicks/silence",
    )
    padding_ms: float = Field(
        default=85.0,
        ge=0.0,
        le=500.0,
        description="Breath-guard padding preserved on both sides of speech segments (ms)",
    )
    crossfade_ms: float = Field(
        default=18.0,
        ge=0.0,
        le=120.0,
        description="Raised-cosine (Hann) crossfade duration at every splice junction (ms)",
    )
    highpass_hz: float = Field(
        default=80.0,
        ge=0.0,
        le=240.0,
        description="4th-order Butterworth high-pass rumble filter cutoff (0 disables)",
    )
    normalize_loudness: bool = Field(
        default=True,
        description="Enable K-weighted loudness normalization toward target_lufs",
    )
    target_lufs: float = Field(
        default=-16.0,
        ge=-28.0,
        le=-8.0,
        description="Target integrated loudness in approximate LUFS (ITU-R BS.1770 K-weighting)",
    )
    limiter_ceiling_db: float = Field(
        default=-1.0,
        ge=-6.0,
        le=-0.1,
        description="Soft-knee peak limiter ceiling in dBFS",
    )
    waveform_bins: int = Field(
        default=420,
        ge=64,
        le=2000,
        description="Number of min/max peak buckets for waveform rendering",
    )
    keep_segment_ids: list[int] = Field(
        default_factory=list,
        description="Optional list of silence segment IDs manually overridden to KEEP",
    )


class Segment(BaseModel):
    """Single detected speech or silence span on the original timeline."""

    id: int
    kind: Literal["speech", "silence"]
    start_sec: float
    end_sec: float
    duration_sec: float
    rms_db: float
    kept: bool
    manual_override: bool = False


class AudioMetrics(BaseModel):
    """Objective audio quality & edit-compression measurements."""

    sample_rate: int
    channels: int
    bit_depth: int
    original_duration_sec: float
    processed_duration_sec: float
    saved_duration_sec: float
    saved_percent: float
    speech_segments: int
    silence_cuts: int
    original_lufs: float
    processed_lufs: float
    original_peak_db: float
    processed_peak_db: float
    applied_gain_db: float


class WaveformData(BaseModel):
    """Downsampled min/max peak envelope for crisp Canvas rendering."""

    bins: int
    duration_sec: float
    peaks_min: list[float]
    peaks_max: list[float]


class AnalysisResult(BaseModel):
    """Complete analysis payload returned to the studio frontend."""

    session_id: str
    filename: str
    config: SliceConfig
    metrics: AudioMetrics
    segments: list[Segment]
    original_waveform: WaveformData
    processed_waveform: WaveformData


class PresetInfo(BaseModel):
    """Curated studio processing preset."""

    id: str
    name: str
    tagline: str
    config: SliceConfig
