"""PCM WAV audio reader and writer supporting 8/16/24/32-bit mono & stereo streams."""

from __future__ import annotations

import io
import wave
from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class AudioBuffer:
    """In-memory floating-point audio buffer shaped (num_samples, num_channels) in [-1.0, 1.0]."""

    samples: np.ndarray  # float32, shape (N, C)
    sample_rate: int
    bit_depth: int = 16

    @property
    def num_samples(self) -> int:
        return int(self.samples.shape[0])

    @property
    def channels(self) -> int:
        return int(self.samples.shape[1])

    @property
    def duration_sec(self) -> float:
        if self.sample_rate <= 0:
            return 0.0
        return float(self.samples.shape[0] / self.sample_rate)

    def to_mono(self) -> np.ndarray:
        """Return 1D float32 mono mixdown for energy & spectral analysis."""
        if self.channels == 1:
            return self.samples[:, 0].astype(np.float32, copy=False)
        return np.mean(self.samples, axis=1, dtype=np.float32)


def _decode_pcm_bytes(raw: bytes, sample_width: int, channels: int) -> np.ndarray:
    if sample_width == 1:
        # 8-bit WAV PCM is unsigned [0, 255]
        arr = np.frombuffer(raw, dtype=np.uint8).astype(np.float32)
        arr = (arr - 128.0) / 128.0
    elif sample_width == 2:
        arr = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    elif sample_width == 3:
        # 24-bit little-endian signed PCM
        u8 = np.frombuffer(raw, dtype=np.uint8)
        n_vals = len(u8) // 3
        u8 = u8[: n_vals * 3].reshape(n_vals, 3)
        signed = (
            u8[:, 0].astype(np.int32)
            | (u8[:, 1].astype(np.int32) << 8)
            | (u8[:, 2].astype(np.int32) << 16)
        )
        signed = np.where(signed & 0x800000, signed - 0x1000000, signed)
        arr = signed.astype(np.float32) / 8388608.0
    elif sample_width == 4:
        arr = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sample_width * 8}-bit")

    total_frames = arr.size // channels
    if total_frames == 0:
        return np.zeros((0, channels), dtype=np.float32)
    return arr[: total_frames * channels].reshape(total_frames, channels)


def read_wav_bytes(data: bytes) -> AudioBuffer:
    """Decode uncompressed PCM WAV bytes into a normalized float32 AudioBuffer."""
    if not data:
        raise ValueError("Audio payload is empty")
    try:
        with wave.open(io.BytesIO(data), "rb") as wf:
            comp_type = wf.getcomptype()
            if comp_type != "NONE":
                raise ValueError(f"Compressed WAV format '{comp_type}' is not supported; use PCM WAV")
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sample_rate = wf.getframerate()
            num_frames = wf.getnframes()
            raw = wf.readframes(num_frames)
    except wave.Error as exc:
        raise ValueError(f"Invalid WAV file: {exc}") from exc

    if channels < 1 or sample_rate < 8000:
        raise ValueError(f"Invalid WAV stream metadata: channels={channels}, sample_rate={sample_rate}")

    samples = _decode_pcm_bytes(raw, sample_width, channels)
    return AudioBuffer(samples=samples, sample_rate=sample_rate, bit_depth=sample_width * 8)


def write_wav_bytes(buffer: AudioBuffer, bit_depth: int = 16) -> bytes:
    """Encode float32 AudioBuffer into standard little-endian PCM WAV bytes."""
    if bit_depth not in (16, 24):
        raise ValueError(f"Unsupported output bit depth: {bit_depth} (use 16 or 24)")

    clipped = np.clip(buffer.samples, -1.0, 1.0)
    if clipped.ndim == 1:
        clipped = clipped[:, np.newaxis]

    if bit_depth == 16:
        pcm = np.round(clipped * 32767.0).astype("<i2").tobytes()
        sampwidth = 2
    else:
        scaled = np.round(clipped * 8388607.0).astype(np.int32).ravel()
        packed = np.empty((scaled.size, 3), dtype=np.uint8)
        packed[:, 0] = scaled & 0xFF
        packed[:, 1] = (scaled >> 8) & 0xFF
        packed[:, 2] = (scaled >> 16) & 0xFF
        pcm = packed.tobytes()
        sampwidth = 3

    out = io.BytesIO()
    with wave.open(out, "wb") as wf:
        wf.setnchannels(int(clipped.shape[1]))
        wf.setsampwidth(sampwidth)
        wf.setframerate(buffer.sample_rate)
        wf.writeframes(pcm)
    return out.getvalue()
