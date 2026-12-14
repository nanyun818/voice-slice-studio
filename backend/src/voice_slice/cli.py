"""Command-line interface for Voice Slice Studio (batch slicing, demo generation, API server)."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .audio_io import read_wav_bytes, write_wav_bytes
from .demo_audio import generate_demo_podcast_wav
from .dsp import analyze_and_slice, export_audacity_labels
from .models import SliceConfig
from .presets import PRESETS, get_preset_by_id


def _cmd_demo(args: argparse.Namespace) -> int:
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wav_bytes = generate_demo_podcast_wav(sample_rate=args.sample_rate, seed=args.seed)
    out_path.write_bytes(wav_bytes)
    print(f"[voice-slice] Wrote synthetic podcast demo WAV ({len(wav_bytes):,} bytes) -> {out_path}")
    return 0


def _cmd_slice(args: argparse.Namespace) -> int:
    in_path = Path(args.input)
    if not in_path.is_file():
        print(f"[voice-slice] Input file not found: {in_path}", file=sys.stderr)
        return 1

    preset = get_preset_by_id(args.preset) if args.preset else None
    if args.preset and preset is None:
        valid = ", ".join(p.id for p in PRESETS)
        print(f"[voice-slice] Unknown preset '{args.preset}'. Choose from: {valid}", file=sys.stderr)
        return 1

    base_cfg = preset.config if preset else PRESETS[0].config
    updates: dict[str, object] = {}
    if args.threshold_db is not None:
        updates["threshold_db"] = args.threshold_db
    if args.min_silence_ms is not None:
        updates["min_silence_ms"] = args.min_silence_ms
    if args.padding_ms is not None:
        updates["padding_ms"] = args.padding_ms
    if args.target_lufs is not None:
        updates["target_lufs"] = args.target_lufs
    if args.no_normalize:
        updates["normalize_loudness"] = False

    cfg = base_cfg.model_copy(update=updates)
    buf = read_wav_bytes(in_path.read_bytes())
    output = analyze_and_slice(buf, cfg, session_id="cli", filename=in_path.name)

    out_path = Path(args.output) if args.output else in_path.with_name(f"{in_path.stem}-sliced.wav")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(write_wav_bytes(output.processed_buffer, bit_depth=16))

    m = output.result.metrics
    print(f"[voice-slice] {in_path.name} -> {out_path.name}")
    print(
        f"  Duration : {m.original_duration_sec:.2f}s -> {m.processed_duration_sec:.2f}s "
        f"(saved {m.saved_duration_sec:.2f}s / {m.saved_percent:.1f}%)"
    )
    print(f"  Edits    : {m.speech_segments} speech segments kept, {m.silence_cuts} silence cuts removed")
    print(
        f"  Loudness : {m.original_lufs:.1f} LUFS -> {m.processed_lufs:.1f} LUFS "
        f"(gain {m.applied_gain_db:+.1f} dB, peak {m.processed_peak_db:.1f} dBFS)"
    )

    if args.labels:
        labels_path = Path(args.labels)
        labels_path.parent.mkdir(parents=True, exist_ok=True)
        labels_path.write_text(export_audacity_labels(output.result.segments), encoding="utf-8")
        print(f"  Labels   : exported Audacity label track -> {labels_path}")

    return 0


def _cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    uvicorn.run("voice_slice.api:app", host=args.host, port=args.port, reload=args.reload)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="voice-slice",
        description="Voice Slice Studio CLI — silence removal, crossfade stitching & LUFS normalization",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_demo = sub.add_parser("demo", help="Generate a synthetic podcast demo WAV file")
    p_demo.add_argument("-o", "--output", default="demo-podcast.wav", help="Output WAV file path")
    p_demo.add_argument("--sample-rate", type=int, default=24000)
    p_demo.add_argument("--seed", type=int, default=42)
    p_demo.set_defaults(func=_cmd_demo)

    p_slice = sub.add_parser("slice", help="Remove silence and normalize loudness on a local PCM WAV file")
    p_slice.add_argument("input", help="Input PCM WAV path")
    p_slice.add_argument("-o", "--output", help="Output cleaned WAV path")
    p_slice.add_argument("--preset", default="podcast-crisp", help="Preset ID (podcast-crisp, youtube-tight, natural-interview, lecture-clean)")
    p_slice.add_argument("--threshold-db", type=float, default=None, help="Silence threshold in dBFS")
    p_slice.add_argument("--min-silence-ms", type=float, default=None, help="Minimum silence gap to cut (ms)")
    p_slice.add_argument("--padding-ms", type=float, default=None, help="Breath-guard padding (ms)")
    p_slice.add_argument("--target-lufs", type=float, default=None, help="Target integrated loudness (LUFS)")
    p_slice.add_argument("--no-normalize", action="store_true", help="Disable loudness normalization")
    p_slice.add_argument("--labels", help="Optional output path for Audacity label track (.txt)")
    p_slice.set_defaults(func=_cmd_slice)

    p_serve = sub.add_parser("serve", help="Run the FastAPI backend server")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=8000)
    p_serve.add_argument("--reload", action="store_true")
    p_serve.set_defaults(func=_cmd_serve)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
