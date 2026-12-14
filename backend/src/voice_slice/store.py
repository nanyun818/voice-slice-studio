"""Bounded LRU in-memory audio session store for interactive studio editing."""

from __future__ import annotations

import uuid
from collections import OrderedDict
from dataclasses import dataclass

from .audio_io import AudioBuffer, write_wav_bytes
from .models import AnalysisResult


@dataclass
class AudioSession:
    """Active audio editing session holding decoded source buffer and latest processed WAV."""

    session_id: str
    filename: str
    original_buffer: AudioBuffer
    original_wav_bytes: bytes
    processed_wav_bytes: bytes
    latest_result: AnalysisResult


class SessionStore:
    """Thread-safe-enough bounded LRU cache for uploaded/demo WAV sessions."""

    def __init__(self, max_sessions: int = 16) -> None:
        self._max_sessions = max(1, max_sessions)
        self._sessions: OrderedDict[str, AudioSession] = OrderedDict()

    def create_id(self) -> str:
        return uuid.uuid4().hex[:12]

    def put(
        self,
        session_id: str,
        filename: str,
        original_buffer: AudioBuffer,
        original_wav_bytes: bytes,
        processed_buffer: AudioBuffer,
        latest_result: AnalysisResult,
    ) -> AudioSession:
        processed_wav = write_wav_bytes(processed_buffer, bit_depth=16)
        session = AudioSession(
            session_id=session_id,
            filename=filename,
            original_buffer=original_buffer,
            original_wav_bytes=original_wav_bytes,
            processed_wav_bytes=processed_wav,
            latest_result=latest_result,
        )
        self._sessions[session_id] = session
        self._sessions.move_to_end(session_id)
        while len(self._sessions) > self._max_sessions:
            self._sessions.popitem(last=False)
        return session

    def get(self, session_id: str) -> AudioSession | None:
        session = self._sessions.get(session_id)
        if session is not None:
            self._sessions.move_to_end(session_id)
        return session

    def update_processed(
        self,
        session_id: str,
        processed_buffer: AudioBuffer,
        latest_result: AnalysisResult,
    ) -> AudioSession:
        session = self.get(session_id)
        if session is None:
            raise KeyError(f"Session '{session_id}' not found")
        session.processed_wav_bytes = write_wav_bytes(processed_buffer, bit_depth=16)
        session.latest_result = latest_result
        return session

    def clear(self) -> None:
        self._sessions.clear()
