"""FastAPI backend for Voice Slice Studio."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from .audio_io import read_wav_bytes
from .demo_audio import generate_demo_podcast_wav
from .dsp import analyze_and_slice, export_audacity_labels
from .models import AnalysisResult, PresetInfo, SliceConfig
from .presets import PRESETS
from .store import SessionStore

MAX_UPLOAD_BYTES = 40 * 1024 * 1024  # 40 MB PCM WAV cap


def create_app() -> FastAPI:
    app = FastAPI(
        title="Voice Slice Studio API",
        version="0.1.0",
        description="Local podcast & voiceover silence removal + K-weighted LUFS normalization engine",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    store = SessionStore(max_sessions=16)
    app.state.store = store

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "engine": "numpy-scipy-dsp", "version": "0.1.0"}

    @app.get("/api/presets", response_model=list[PresetInfo])
    def list_presets() -> list[PresetInfo]:
        return PRESETS

    @app.post("/api/demo", response_model=AnalysisResult)
    def load_demo(config: SliceConfig | None = None) -> AnalysisResult:
        cfg = config or PRESETS[0].config
        demo_wav = generate_demo_podcast_wav(sample_rate=24000, seed=42)
        buf = read_wav_bytes(demo_wav)
        session_id = store.create_id()
        output = analyze_and_slice(buf, cfg, session_id=session_id, filename="demo-podcast-recording.wav")
        store.put(
            session_id=session_id,
            filename="demo-podcast-recording.wav",
            original_buffer=buf,
            original_wav_bytes=demo_wav,
            processed_buffer=output.processed_buffer,
            latest_result=output.result,
        )
        return output.result

    @app.post("/api/upload", response_model=AnalysisResult)
    async def upload_wav(file: UploadFile = File(...)) -> AnalysisResult:
        raw = await file.read()
        if not raw:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
        if len(raw) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="WAV file exceeds 40 MB limit.")
        try:
            buf = read_wav_bytes(raw)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if buf.num_samples == 0:
            raise HTTPException(status_code=400, detail="WAV file contains zero audio frames.")

        filename = Path(file.filename or "recording.wav").name
        cfg = PRESETS[0].config
        session_id = store.create_id()
        output = analyze_and_slice(buf, cfg, session_id=session_id, filename=filename)
        store.put(
            session_id=session_id,
            filename=filename,
            original_buffer=buf,
            original_wav_bytes=raw,
            processed_buffer=output.processed_buffer,
            latest_result=output.result,
        )
        return output.result

    @app.post("/api/sessions/{session_id}/analyze", response_model=AnalysisResult)
    def reanalyze_session(session_id: str, config: SliceConfig) -> AnalysisResult:
        session = store.get(session_id)
        if session is None:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")

        output = analyze_and_slice(
            session.original_buffer,
            config=config,
            session_id=session_id,
            filename=session.filename,
        )
        store.update_processed(session_id, output.processed_buffer, output.result)
        return output.result

    @app.get("/api/sessions/{session_id}/audio/original")
    def get_original_audio(session_id: str) -> Response:
        session = store.get(session_id)
        if session is None:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        return Response(
            content=session.original_wav_bytes,
            media_type="audio/wav",
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/sessions/{session_id}/audio/processed")
    def get_processed_audio(
        session_id: str,
        download: bool = Query(default=False, description="Force file download header"),
    ) -> Response:
        session = store.get(session_id)
        if session is None:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        stem = Path(session.filename).stem
        headers = {"Cache-Control": "no-store"}
        if download:
            headers["Content-Disposition"] = f'attachment; filename="{stem}-sliced.wav"'
        return Response(
            content=session.processed_wav_bytes,
            media_type="audio/wav",
            headers=headers,
        )

    @app.get("/api/sessions/{session_id}/edl")
    def get_edl_export(
        session_id: str,
        fmt: Literal["audacity", "json"] = Query(default="audacity"),
    ) -> Response:
        session = store.get(session_id)
        if session is None:
            raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
        stem = Path(session.filename).stem
        if fmt == "json":
            return Response(
                content=session.latest_result.model_dump_json(indent=2),
                media_type="application/json",
                headers={"Content-Disposition": f'attachment; filename="{stem}-edl.json"'},
            )
        labels = export_audacity_labels(session.latest_result.segments)
        return PlainTextResponse(
            content=labels,
            headers={"Content-Disposition": f'attachment; filename="{stem}-labels.txt"'},
        )

    # Optional single-server mode: mount built frontend/dist if present
    frontend_dist = Path(__file__).resolve().parents[3] / "frontend" / "dist"
    if frontend_dist.is_dir():
        app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")

    return app


app = create_app()
