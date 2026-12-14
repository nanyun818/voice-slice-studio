import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Cpu,
  Download,
  FileCode2,
  FileText,
  Pause,
  Play,
  Sparkles,
  Upload,
} from 'lucide-react';
import { studioApi, type LoadedSession } from './api/client';
import { ControlDeck } from './components/ControlDeck';
import { MetricsBar } from './components/MetricsBar';
import { SegmentTimeline } from './components/SegmentTimeline';
import { WaveformCanvas } from './components/WaveformCanvas';
import type { PresetInfo, SliceConfig } from './types';
import { DEFAULT_CONFIG, FALLBACK_PRESETS } from './utils/clientDsp';
import { formatTimecode, toggleKeepSegmentId } from './utils/format';

type DeckMode = 'original' | 'processed';

export default function App() {
  const [presets, setPresets] = useState<PresetInfo[]>(FALLBACK_PRESETS);
  const [activePresetId, setActivePresetId] = useState<string | null>('podcast-crisp');
  const [config, setConfig] = useState<SliceConfig>(DEFAULT_CONFIG);
  const [session, setSession] = useState<LoadedSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [deck, setDeck] = useState<DeckMode>('processed');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeAudioUrl = session
    ? deck === 'original'
      ? session.originalAudioUrl
      : session.processedAudioUrl
    : '';

  const loadDemoSession = useCallback(async (cfg?: SliceConfig) => {
    setBusy(true);
    setError(null);
    try {
      const loaded = await studioApi.loadDemo(cfg);
      setSession(loaded);
      setConfig(loaded.result.config);
      setCurrentTime(0);
      setIsPlaying(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo recording');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void studioApi.fetchPresets().then((list) => setPresets(list));
    void loadDemoSession(DEFAULT_CONFIG);
  }, [loadDemoSession]);

  // Smooth playhead animation loop while playing
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        setCurrentTime(audio.currentTime);
        if (!audio.paused && !audio.ended) {
          rafId = requestAnimationFrame(tick);
        }
      }
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !activeAudioUrl) return;
    if (audio.paused) {
      void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [activeAudioUrl]);

  // Keyboard shortcuts: Space play/pause, A original, B cleaned
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayback();
      } else if (e.key === 'a' || e.key === 'A') {
        setDeck('original');
        setCurrentTime(0);
        setIsPlaying(false);
      } else if (e.key === 'b' || e.key === 'B') {
        setDeck('processed');
        setCurrentTime(0);
        setIsPlaying(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayback]);

  const handleFileUpload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const loaded = await studioApi.uploadWav(file, { ...config, keep_segment_ids: [] });
      setSession(loaded);
      setConfig(loaded.result.config);
      setCurrentTime(0);
      setIsPlaying(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decode WAV file');
    } finally {
      setBusy(false);
    }
  };

  const runAnalysis = async (nextConfig: SliceConfig) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await studioApi.reanalyze(session.result.session_id, nextConfig);
      setSession(updated);
      setConfig(updated.result.config);
      if (deck === 'processed') {
        setCurrentTime(0);
        setIsPlaying(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-analyze audio');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPreset = (preset: PresetInfo) => {
    setActivePresetId(preset.id);
    const nextCfg: SliceConfig = {
      ...preset.config,
      keep_segment_ids: config.keep_segment_ids,
    };
    setConfig(nextCfg);
    void runAnalysis(nextCfg);
  };

  const handleToggleSilence = (segmentId: number) => {
    const nextIds = toggleKeepSegmentId(config.keep_segment_ids, segmentId);
    const nextCfg: SliceConfig = { ...config, keep_segment_ids: nextIds };
    setConfig(nextCfg);
    void runAnalysis(nextCfg);
  };

  const handleSeekDeck = (targetDeck: DeckMode, timeSec: number) => {
    const audio = audioRef.current;
    if (deck !== targetDeck) {
      setDeck(targetDeck);
      setCurrentTime(timeSec);
      setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.currentTime = timeSec;
          void audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
        }
      }, 60);
      return;
    }
    if (audio) {
      audio.currentTime = timeSec;
      setCurrentTime(timeSec);
    }
  };

  return (
    <div
      className="min-h-screen px-4 py-5 text-slate-100 sm:px-6 lg:px-8"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFileUpload(file);
      }}
    >
      <audio
        ref={audioRef}
        src={activeAudioUrl}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".wav,audio/wav"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileUpload(file);
          e.target.value = '';
        }}
      />

      <div className="mx-auto max-w-7xl space-y-5">
        {/* Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 px-5 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20">
              <AudioWaveform className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">Voice Slice Studio</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-medium text-cyan-300">
                  <Cpu className="h-3 w-3" />
                  {session?.engineMode === 'backend-python' ? 'Python NumPy/SciPy DSP' : 'Local Browser DSP'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Smart podcast silence removal, raised-cosine crossfades &amp; ITU-R BS.1770 LUFS leveling
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadDemoSession(DEFAULT_CONFIG)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-200"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              Load Demo Podcast
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
            >
              <Upload className="h-3.5 w-3.5" />
              Import .WAV
            </button>
            {session && (
              <>
                <button
                  type="button"
                  onClick={() => studioApi.downloadProcessedWav(session)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Clean WAV
                </button>
                <button
                  type="button"
                  title="Export Audacity Label Track (.txt)"
                  onClick={() => studioApi.downloadEdl(session, 'audacity')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-2 text-xs text-slate-300 hover:border-slate-500"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Labels
                </button>
                <button
                  type="button"
                  title="Export JSON Edit Decision List"
                  onClick={() => studioApi.downloadEdl(session, 'json')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-2 text-xs text-slate-300 hover:border-slate-500"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  EDL
                </button>
              </>
            )}
          </div>
        </header>

        {dragOver && (
          <div className="rounded-xl border-2 border-dashed border-cyan-400 bg-cyan-500/10 p-6 text-center text-sm font-medium text-cyan-200">
            Drop your local PCM .WAV voiceover or podcast file anywhere to analyze &amp; slice
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {session && <MetricsBar metrics={session.result.metrics} />}

        {/* Main Studio Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Transport + Dual Waveforms + Segment Timeline */}
          <main className="space-y-4 lg:col-span-8">
            {/* Transport & A/B Deck Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/75 px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlayback}
                  disabled={!session}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-cyan-400 text-slate-950 shadow-md shadow-cyan-500/20 transition hover:bg-cyan-300 disabled:opacity-40"
                >
                  {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
                </button>

                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setDeck('original');
                      setCurrentTime(0);
                      setIsPlaying(false);
                    }}
                    className={`rounded-md px-3 py-1.5 transition ${
                      deck === 'original' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    A · Original
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeck('processed');
                      setCurrentTime(0);
                      setIsPlaying(false);
                    }}
                    className={`rounded-md px-3 py-1.5 transition ${
                      deck === 'processed'
                        ? 'bg-emerald-500/20 text-emerald-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    B · Cleaned Output
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="truncate font-medium text-slate-200">{session?.result.filename ?? 'Loading...'}</span>
                <span className="font-mono text-cyan-300">{formatTimecode(currentTime)}</span>
                <span className="hidden rounded bg-slate-800 px-2 py-0.5 text-[11px] sm:inline">
                  Space: Play · A/B: Compare
                </span>
              </div>
            </div>

            {session ? (
              <>
                <WaveformCanvas
                  title="A · ORIGINAL"
                  subtitle="Raw waveform with VAD silence cuts (red) & threshold guide (dashed yellow)"
                  waveform={session.result.original_waveform}
                  segments={session.result.segments}
                  thresholdDb={config.threshold_db}
                  currentTime={deck === 'original' ? currentTime : 0}
                  isActiveDeck={deck === 'original'}
                  accentColor="cyan"
                  onSeek={(t) => handleSeekDeck('original', t)}
                  onToggleSilence={handleToggleSilence}
                />

                <WaveformCanvas
                  title="B · CLEANED"
                  subtitle="Jump-cut stitched with Hann crossfades, HPF rumble filter & broadcast LUFS leveling"
                  waveform={session.result.processed_waveform}
                  currentTime={deck === 'processed' ? currentTime : 0}
                  isActiveDeck={deck === 'processed'}
                  accentColor="emerald"
                  onSeek={(t) => handleSeekDeck('processed', t)}
                />

                <SegmentTimeline
                  segments={session.result.segments}
                  onSeekOriginal={(t) => handleSeekDeck('original', t)}
                  onToggleSilence={handleToggleSilence}
                />
              </>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-sm text-slate-400">
                Synthesizing demo podcast audio...
              </div>
            )}
          </main>

          {/* Right: DSP Control Rack */}
          <div className="lg:col-span-4">
            <ControlDeck
              config={config}
              presets={presets}
              activePresetId={activePresetId}
              busy={busy}
              onChange={(next) => {
                setActivePresetId(null);
                setConfig(next);
              }}
              onSelectPreset={handleSelectPreset}
              onApply={() => void runAnalysis(config)}
              onClearOverrides={() => {
                const next = { ...config, keep_segment_ids: [] };
                setConfig(next);
                void runAnalysis(next);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
