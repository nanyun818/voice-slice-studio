"""Integration tests for the FastAPI Voice Slice Studio REST API."""

from __future__ import annotations

from fastapi.testclient import TestClient

from voice_slice.api import create_app
from voice_slice.audio_io import read_wav_bytes
from voice_slice.demo_audio import generate_demo_podcast_wav


def test_health_and_presets() -> None:
    client = TestClient(create_app())
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    r_presets = client.get("/api/presets")
    assert r_presets.status_code == 200
    presets = r_presets.json()
    assert len(presets) >= 4
    assert any(p["id"] == "podcast-crisp" for p in presets)


def test_demo_session_reanalyze_audio_and_edl_flow() -> None:
    client = TestClient(create_app())

    r_demo = client.post("/api/demo")
    assert r_demo.status_code == 200
    payload = r_demo.json()
    session_id = payload["session_id"]
    assert payload["metrics"]["speech_segments"] == 4
    assert payload["metrics"]["saved_percent"] > 20.0

    # Stream original and processed WAVs
    r_orig = client.get(f"/api/sessions/{session_id}/audio/original")
    assert r_orig.status_code == 200
    assert r_orig.headers["content-type"].startswith("audio/wav")
    orig_buf = read_wav_bytes(r_orig.content)

    r_proc = client.get(f"/api/sessions/{session_id}/audio/processed?download=true")
    assert r_proc.status_code == 200
    assert "attachment;" in r_proc.headers.get("content-disposition", "")
    proc_buf = read_wav_bytes(r_proc.content)
    assert proc_buf.duration_sec < orig_buf.duration_sec

    # Re-analyze with aggressive threshold & manual override
    first_cut = next(seg for seg in payload["segments"] if seg["kind"] == "silence" and not seg["kept"])
    updated_cfg = dict(payload["config"])
    updated_cfg["keep_segment_ids"] = [first_cut["id"]]
    updated_cfg["target_lufs"] = -14.0

    r_re = client.post(f"/api/sessions/{session_id}/analyze", json=updated_cfg)
    assert r_re.status_code == 200
    re_payload = r_re.json()
    assert re_payload["metrics"]["silence_cuts"] == payload["metrics"]["silence_cuts"] - 1

    # Export Audacity labels & JSON EDL
    r_lbl = client.get(f"/api/sessions/{session_id}/edl?fmt=audacity")
    assert r_lbl.status_code == 200
    assert "SPEECH_" in r_lbl.text

    r_json = client.get(f"/api/sessions/{session_id}/edl?fmt=json")
    assert r_json.status_code == 200
    assert r_json.json()["session_id"] == session_id


def test_real_wav_upload_and_invalid_payload_rejection() -> None:
    client = TestClient(create_app())
    wav_bytes = generate_demo_podcast_wav(sample_rate=24000, seed=99)

    r_up = client.post(
        "/api/upload",
        files={"file": ("my-podcast.wav", wav_bytes, "audio/wav")},
    )
    assert r_up.status_code == 200
    data = r_up.json()
    assert data["filename"] == "my-podcast.wav"
    assert data["metrics"]["speech_segments"] == 4

    r_bad = client.post(
        "/api/upload",
        files={"file": ("broken.wav", b"not-a-valid-wav-file", "audio/wav")},
    )
    assert r_bad.status_code == 400
