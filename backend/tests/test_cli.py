"""End-to-end tests for the voice-slice CLI."""

from __future__ import annotations

from pathlib import Path

from voice_slice.audio_io import read_wav_bytes
from voice_slice.cli import main as cli_main


def test_cli_demo_and_slice_roundtrip(tmp_path: Path) -> None:
    demo_wav = tmp_path / "sample.wav"
    sliced_wav = tmp_path / "sample-clean.wav"
    labels_txt = tmp_path / "sample-labels.txt"

    rc_demo = cli_main(["demo", "-o", str(demo_wav), "--seed", "11"])
    assert rc_demo == 0
    assert demo_wav.is_file()

    rc_slice = cli_main(
        [
            "slice",
            str(demo_wav),
            "-o",
            str(sliced_wav),
            "--preset",
            "youtube-tight",
            "--labels",
            str(labels_txt),
        ]
    )
    assert rc_slice == 0
    assert sliced_wav.is_file()
    assert labels_txt.is_file()

    orig = read_wav_bytes(demo_wav.read_bytes())
    cleaned = read_wav_bytes(sliced_wav.read_bytes())
    assert cleaned.duration_sec < orig.duration_sec - 2.5
    assert "CUT_SILENCE_" in labels_txt.read_text(encoding="utf-8")
