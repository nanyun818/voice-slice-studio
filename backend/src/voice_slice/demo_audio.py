"""Deterministic synthetic podcast WAV generator for instant zero-setup demo playback."""

from __future__ import annotations

import numpy as np
from scipy.signal import butter, sosfilt

from .audio_io import AudioBuffer, write_wav_bytes


def _synthesize_formant_phrase(
    duration_sec: float,
    sample_rate: int,
    base_f0: float,
    amplitude: float,
    rng: np.random.Generator,
) -> np.ndarray:
    """Create a speech-like multi-syllable formant burst with natural pitch contour."""
    n = int(round(duration_sec * sample_rate))
    t = np.arange(n, dtype=np.float64) / sample_rate

    # Natural falling pitch intonation with slight vibrato
    f0_curve = base_f0 * (1.0 + 0.08 * np.sin(2.0 * np.pi * 1.4 * t) - 0.14 * (t / max(duration_sec, 0.1)))
    phase = 2.0 * np.pi * np.cumsum(f0_curve) / sample_rate

    # Harmonic glottal pulse approximation
    glottal = (
        0.55 * np.sin(phase)
        + 0.30 * np.sin(2.0 * phase)
        + 0.18 * np.sin(3.0 * phase)
        + 0.10 * np.sin(5.0 * phase)
        + 0.06 * np.sin(7.0 * phase)
    )

    # Vowel-like formant bandpass shaping (~520 Hz + ~1450 Hz)
    nyq = sample_rate * 0.5
    sos_f1 = butter(2, [340.0 / nyq, 780.0 / nyq], btype="bandpass", output="sos")
    sos_f2 = butter(2, [1100.0 / nyq, 2100.0 / nyq], btype="bandpass", output="sos")
    voiced = 0.68 * sosfilt(sos_f1, glottal) + 0.32 * sosfilt(sos_f2, glottal)

    # Consonant fricative bursts between syllables
    syllable_rate = 4.2
    syllable_env = 0.35 + 0.65 * np.abs(np.sin(np.pi * syllable_rate * t))
    fricative_noise = rng.normal(0.0, 0.06, size=n)
    sos_fric = butter(2, [2800.0 / nyq, 5800.0 / nyq], btype="bandpass", output="sos")
    fricatives = sosfilt(sos_fric, fricative_noise) * (1.0 - syllable_env)

    # Smooth phrase attack & release envelope
    fade_samples = min(int(0.035 * sample_rate), n // 4)
    env = np.ones(n, dtype=np.float64)
    if fade_samples > 0:
        ramp = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fade_samples)))
        env[:fade_samples] = ramp
        env[-fade_samples:] = ramp[::-1]

    phrase = (voiced * syllable_env + fricatives) * env
    peak = float(np.max(np.abs(phrase))) + 1e-9
    return (phrase / peak * amplitude).astype(np.float32)


def generate_demo_podcast_buffer(sample_rate: int = 24000, seed: int = 42) -> AudioBuffer:
    """Synthesize a ~11.6s multi-phrase podcast recording with dead air, rumble, and uneven levels.

    Structure (speech phrases separated by realistic long pauses & quiet room floor):
      0.55s room-tone lead-in
      1.55s phrase 1 (quiet, -18 dB peak)
      1.15s long pause + tiny breath
      1.90s phrase 2 (louder, -8 dB peak)
      0.95s pause
      1.35s phrase 3 (moderate, -13 dB peak)
      1.30s long awkward silence
      1.85s phrase 4 (closing statement, -10 dB peak)
      0.95s room-tone tail
    """
    rng = np.random.default_rng(seed)

    timeline_spec: list[tuple[str, float, float, float]] = [
        ("silence", 0.55, 0.0, 0.0),
        ("speech", 1.55, 138.0, 0.14),
        ("silence", 1.15, 0.0, 0.0),
        ("speech", 1.90, 152.0, 0.36),
        ("silence", 0.95, 0.0, 0.0),
        ("speech", 1.35, 144.0, 0.21),
        ("silence", 1.30, 0.0, 0.0),
        ("speech", 1.85, 132.0, 0.28),
        ("silence", 0.95, 0.0, 0.0),
    ]

    chunks: list[np.ndarray] = []
    for kind, dur, f0, amp in timeline_spec:
        n = int(round(dur * sample_rate))
        if kind == "speech":
            chunks.append(_synthesize_formant_phrase(dur, sample_rate, f0, amp, rng))
        else:
            chunks.append(np.zeros(n, dtype=np.float32))

    signal = np.concatenate(chunks)
    total_n = signal.size
    t = np.arange(total_n, dtype=np.float64) / sample_rate

    # Add realistic faint room noise floor (-54 dBFS) + 50Hz AC hum rumble (-44 dBFS)
    room_noise = rng.normal(0.0, 0.0018, size=total_n)
    ac_hum = 0.0055 * np.sin(2.0 * np.pi * 50.0 * t)
    mixed = np.clip(signal + room_noise + ac_hum, -0.98, 0.98).astype(np.float32)

    return AudioBuffer(samples=mixed[:, np.newaxis], sample_rate=sample_rate, bit_depth=16)


def generate_demo_podcast_wav(sample_rate: int = 24000, seed: int = 42) -> bytes:
    """Return encoded 16-bit PCM WAV bytes for the built-in podcast demo."""
    return write_wav_bytes(generate_demo_podcast_buffer(sample_rate=sample_rate, seed=seed), bit_depth=16)
