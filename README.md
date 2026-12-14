# Voice Slice Studio 🎙️✂️

**Local Podcast & Voiceover Smart Silence Remover, Hann Crossfade Stitcher & Broadcast LUFS Normalizer**  
**本地播客与口播录音「智能静音切除 + 响度归一化」可视化波形剪辑台**

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](./LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-blue.svg)](https://www.python.org/)
[![React 19 + TypeScript](https://img.shields.io/badge/React-19%20%2B%20TypeScript-38bdf8.svg)](https://react.dev/)
[![FastAPI + NumPy + SciPy](https://img.shields.io/badge/DSP-FastAPI%20%2B%20NumPy%20%2B%20SciPy-f59e0b.svg)](https://fastapi.tiangolo.com/)

---

## Why Voice Slice Studio? / 为什么做它？

Editing podcasts, video voiceovers, and screen-recorded courses wastes hours manually hunting down dead-air pauses, awkward breaths, AC hum, and uneven loudness. Cloud tools require uploading large private recordings and paying monthly fees.

**Voice Slice Studio** runs **100% locally** on your machine with a real NumPy/SciPy DSP backend and a dual-track HTML5 Canvas waveform studio:

- **Zero-setup instant demo**：Ships with a deterministic formant-synthesized podcast demo WAV (4 vocal phrases, dead-air gaps, 50 Hz hum, uneven sentence loudness) — click **Load Demo Podcast** and compare **A · Original** vs **B · Cleaned** immediately, no API keys or external downloads required.
- **Real DSP signal chain (NumPy + SciPy)**：
  1. **4th-Order Zero-Phase Butterworth High-Pass Filter** (`scipy.signal.butter` + `sosfiltfilt`) to strip 50/60 Hz AC hum & mic rumble before voice detection.
  2. **Short-Time RMS Hysteresis VAD** (20 ms frames / 10 ms hop) with configurable threshold (dBFS), release hysteresis, minimum speech island filter, minimum silence gap, and breath-guard padding so consonant tails are never clipped.
  3. **Raised-Cosine (Hann) Overlap-Add Crossfades** at every jump-cut splice so cuts never click or pop.
  4. **ITU-R BS.1770 K-Weighted LUFS Loudness Normalization** (-16 LUFS podcast / -14 LUFS video) + smooth `tanh` soft-knee peak limiter (-1.0 dBFS ceiling).
- **Interactive Dual-Waveform Studio UI (React 19 + Canvas)**：
  - Stacked **Original** (red hatched cut regions + yellow threshold guides) and **Cleaned** waveforms.
  - Instant **A/B playback comparison** with keyboard shortcuts (`Space` Play/Pause, `A` Original, `B` Cleaned).
  - **Per-gap manual override**：Double-click any red silence region on the waveform (or click **Keep Pause** in the timeline) to preserve comedic/dramatic pauses.
  - **One-click Export**：Download cleaned 16-bit PCM `.wav`, **Audacity Label Track (`.txt`)**, or **JSON Edit Decision List (EDL)**.
  - **Graceful Browser Fallback Mode**：Even if the frontend is opened standalone without the Python server, a built-in browser PCM WAV DSP engine lets you audition and export immediately.
- **Batch-Ready CLI (`voice-slice`)**：Clean `.wav` files and export Audacity label tracks right from your terminal.

---

## Architecture / 核心架构

```mermaid
flowchart LR
    subgraph Client["React 19 + TypeScript Waveform Studio"]
        UI["Drag-and-Drop WAV / Demo Loader"]
        Deck["DSP Control Rack & Presets"]
        CanvasA["Canvas A: Original + Cut Overlays"]
        CanvasB["Canvas B: Cleaned Output"]
        Player["A/B Audio Transport + EDL Export"]
    end

    subgraph API["FastAPI REST Server (backend/src/voice_slice)"]
        Routes["/api/demo · /api/upload · /api/sessions/{id}/analyze"]
        Store["Bounded LRU Session Store"]
    end

    subgraph DSP["NumPy + SciPy Real DSP Pipeline"]
        IO["PCM WAV Codec (8/16/24/32-bit)"]
        HPF["Zero-Phase Butterworth HPF"]
        VAD["RMS Hysteresis VAD + Breath Padding"]
        XF["Hann Crossfade Stitcher"]
        LUFS["K-Weighted LUFS Normalizer + Soft Limiter"]
        WF["Min/Max Peak Envelope Extractor"]
    end

    UI --> Routes
    Deck --> Routes
    Routes --> Store --> IO --> HPF --> VAD --> XF --> LUFS --> WF
    WF --> CanvasA
    WF --> CanvasB
    LUFS --> Player
```

---

## Studio Presets / 内置母带预设

| Preset ID | Name | Threshold | Min Silence | Padding | Crossfade | HPF | Target Loudness |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `podcast-crisp` | **Podcast Crisp** | -36 dBFS | 340 ms | 90 ms | 20 ms | 80 Hz | -16.0 LUFS |
| `youtube-tight` | **Tight Jump-Cut** | -31 dBFS | 210 ms | 55 ms | 14 ms | 90 Hz | -14.0 LUFS |
| `natural-interview` | **Natural Interview** | -42 dBFS | 650 ms | 140 ms | 28 ms | 65 Hz | -18.0 LUFS |
| `lecture-clean` | **Lecture & Course** | -38 dBFS | 420 ms | 100 ms | 22 ms | 110 Hz | -16.0 LUFS |

---

## Quick Start / 快速启动

### 1. Start the Python DSP Backend (FastAPI + NumPy + SciPy)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
voice-slice serve --host 127.0.0.1 --port 8000
```

### 2. Start the React Waveform Studio Frontend

```bash
cd frontend
pnpm install
pnpm dev
```

Open `http://localhost:5173` — the built-in synthetic podcast demo loads automatically so you can test **A/B playback**, double-click silence regions to keep/cut, tweak sliders, or drop your own `.wav` recording!

### 3. Use the CLI Directly / 终端批处理用法

```bash
# Generate a realistic synthetic podcast WAV for testing
voice-slice demo -o sample-podcast.wav

# Remove dead air, normalize to -14 LUFS, and export Audacity cut markers
voice-slice slice sample-podcast.wav -o sample-clean.wav --preset youtube-tight --labels sample-labels.txt
```

---

## Verification & Test Transcript / 构建与测试实录

Verified locally across both the Python DSP/FastAPI backend (`pytest`, 13/13 passed) and the TypeScript/React frontend (`tsc`, `vite build`, `vitest`, 8/8 passed) — **21 automated tests, 100% passing**.

```text
$ cd backend && pytest tests -v
collected 13 items

tests/test_api.py::test_health_and_presets PASSED                                        [  7%]
tests/test_api.py::test_demo_session_reanalyze_audio_and_edl_flow PASSED                 [ 15%]
tests/test_api.py::test_real_wav_upload_and_invalid_payload_rejection PASSED             [ 23%]
tests/test_cli.py::test_cli_demo_and_slice_roundtrip PASSED                              [ 30%]
tests/test_dsp.py::test_wav_roundtrip_16bit_and_24bit_stereo PASSED                      [ 38%]
tests/test_dsp.py::test_highpass_attenuates_50hz_hum_while_preserving_voice PASSED       [ 46%]
tests/test_dsp.py::test_soft_limiter_enforces_ceiling_without_hard_clip PASSED           [ 53%]
tests/test_dsp.py::test_crossfade_stitching_prevents_discontinuity_clicks PASSED         [ 61%]
tests/test_dsp.py::test_demo_podcast_analysis_removes_silence_and_normalizes_lufs PASSED [ 69%]
tests/test_dsp.py::test_manual_keep_override_preserves_selected_silence_gap PASSED       [ 76%]
tests/test_dsp.py::test_export_audacity_labels_format PASSED                             [ 84%]
tests/test_dsp.py::test_all_silence_audio_handles_gracefully PASSED                      [ 92%]
tests/test_dsp.py::test_demo_wav_bytes_decodable PASSED                                  [100%]
======================== 13 passed in 2.76s ========================

$ cd frontend && pnpm run build && pnpm test
vite v7.3.8 building client environment for production...
✓ 1636 modules transformed.
dist/index.html                   0.54 kB │ gzip:  0.37 kB
dist/assets/index-C30X61dm.css   30.81 kB │ gzip:  5.90 kB
dist/assets/index-30yO0VzT.js   264.52 kB │ gzip: 82.59 kB
✓ built in 2.07s

 ✓ src/__tests__/format.test.ts (5 tests) 6ms
 ✓ src/__tests__/clientDsp.test.ts (3 tests) 201ms

 Test Files  2 passed (2)
      Tests  8 passed (8)
   Duration  1.59s
```

---

## License

MIT License © 2026 [nanyun818](https://github.com/nanyun818)
