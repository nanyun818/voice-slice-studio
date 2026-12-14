import type { AnalysisResult, EngineMode, PresetInfo, SliceConfig } from '../types';
import {
  FALLBACK_PRESETS,
  decodePcmWavArrayBuffer,
  encodeMonoPcmWav,
  generateLocalDemoPcm,
  runLocalFallbackDsp,
  type LocalPcmAudio,
} from '../utils/clientDsp';
import { buildAudacityLabels } from '../utils/format';

export interface LoadedSession {
  result: AnalysisResult;
  originalAudioUrl: string;
  processedAudioUrl: string;
  engineMode: EngineMode;
}

class StudioApiClient {
  private backendAvailable: boolean | null = null;
  private localPcmMap = new Map<string, { pcm: LocalPcmAudio; filename: string; origUrl: string; procUrl: string }>();
  private revokableUrls: string[] = [];

  private trackUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.revokableUrls.push(url);
    return url;
  }

  async checkBackend(): Promise<boolean> {
    if (this.backendAvailable !== null) return this.backendAvailable;
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      this.backendAvailable = res.ok;
    } catch {
      this.backendAvailable = false;
    }
    return this.backendAvailable;
  }

  async fetchPresets(): Promise<PresetInfo[]> {
    const online = await this.checkBackend();
    if (!online) return FALLBACK_PRESETS;
    try {
      const res = await fetch('/api/presets');
      if (!res.ok) return FALLBACK_PRESETS;
      return (await res.json()) as PresetInfo[];
    } catch {
      return FALLBACK_PRESETS;
    }
  }

  async loadDemo(config?: SliceConfig): Promise<LoadedSession> {
    const online = await this.checkBackend();
    if (online) {
      const res = await fetch('/api/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: config ? JSON.stringify(config) : undefined,
      });
      if (!res.ok) throw new Error(`Failed to load demo session (${res.status})`);
      const result = (await res.json()) as AnalysisResult;
      const cacheBust = Date.now();
      return {
        result,
        originalAudioUrl: `/api/sessions/${result.session_id}/audio/original?t=${cacheBust}`,
        processedAudioUrl: `/api/sessions/${result.session_id}/audio/processed?t=${cacheBust}`,
        engineMode: 'backend-python',
      };
    }

    const pcm = generateLocalDemoPcm(24000);
    const sessionId = `local-${Date.now().toString(36)}`;
    const cfg = config ?? FALLBACK_PRESETS[0].config;
    const { result, processedSamples } = runLocalFallbackDsp(pcm, cfg, sessionId, 'demo-podcast-recording.wav');
    const origUrl = this.trackUrl(encodeMonoPcmWav(pcm.samples, pcm.sampleRate));
    const procUrl = this.trackUrl(encodeMonoPcmWav(processedSamples, pcm.sampleRate));
    this.localPcmMap.set(sessionId, { pcm, filename: 'demo-podcast-recording.wav', origUrl, procUrl });
    return {
      result,
      originalAudioUrl: origUrl,
      processedAudioUrl: procUrl,
      engineMode: 'browser-local',
    };
  }

  async uploadWav(file: File, config: SliceConfig): Promise<LoadedSession> {
    const online = await this.checkBackend();
    if (online) {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: `Upload failed (${res.status})` }));
        throw new Error(err.detail || 'Upload failed');
      }
      const result = (await res.json()) as AnalysisResult;
      const cacheBust = Date.now();
      return {
        result,
        originalAudioUrl: `/api/sessions/${result.session_id}/audio/original?t=${cacheBust}`,
        processedAudioUrl: `/api/sessions/${result.session_id}/audio/processed?t=${cacheBust}`,
        engineMode: 'backend-python',
      };
    }

    const arrayBuf = await file.arrayBuffer();
    const pcm = decodePcmWavArrayBuffer(arrayBuf);
    const sessionId = `local-${Date.now().toString(36)}`;
    const { result, processedSamples } = runLocalFallbackDsp(pcm, config, sessionId, file.name);
    const origUrl = this.trackUrl(new Blob([arrayBuf], { type: 'audio/wav' }));
    const procUrl = this.trackUrl(encodeMonoPcmWav(processedSamples, pcm.sampleRate));
    this.localPcmMap.set(sessionId, { pcm, filename: file.name, origUrl, procUrl });
    return {
      result,
      originalAudioUrl: origUrl,
      processedAudioUrl: procUrl,
      engineMode: 'browser-local',
    };
  }

  async reanalyze(sessionId: string, config: SliceConfig): Promise<LoadedSession> {
    const local = this.localPcmMap.get(sessionId);
    if (local) {
      const { result, processedSamples } = runLocalFallbackDsp(local.pcm, config, sessionId, local.filename);
      const procUrl = this.trackUrl(encodeMonoPcmWav(processedSamples, local.pcm.sampleRate));
      local.procUrl = procUrl;
      return {
        result,
        originalAudioUrl: local.origUrl,
        processedAudioUrl: procUrl,
        engineMode: 'browser-local',
      };
    }

    const res = await fetch(`/api/sessions/${sessionId}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: `Analysis failed (${res.status})` }));
      throw new Error(err.detail || 'Analysis failed');
    }
    const result = (await res.json()) as AnalysisResult;
    const cacheBust = Date.now();
    return {
      result,
      originalAudioUrl: `/api/sessions/${sessionId}/audio/original`,
      processedAudioUrl: `/api/sessions/${sessionId}/audio/processed?t=${cacheBust}`,
      engineMode: 'backend-python',
    };
  }

  downloadProcessedWav(session: LoadedSession): void {
    const stem = session.result.filename.replace(/\.wav$/i, '');
    const anchor = document.createElement('a');
    if (session.engineMode === 'backend-python') {
      anchor.href = `/api/sessions/${session.result.session_id}/audio/processed?download=true`;
    } else {
      anchor.href = session.processedAudioUrl;
    }
    anchor.download = `${stem}-sliced.wav`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  downloadEdl(session: LoadedSession, format: 'audacity' | 'json'): void {
    const stem = session.result.filename.replace(/\.wav$/i, '');
    const anchor = document.createElement('a');
    if (session.engineMode === 'backend-python') {
      anchor.href = `/api/sessions/${session.result.session_id}/edl?fmt=${format}`;
      anchor.download = format === 'audacity' ? `${stem}-labels.txt` : `${stem}-edl.json`;
    } else {
      const content =
        format === 'audacity'
          ? buildAudacityLabels(session.result.segments)
          : JSON.stringify(session.result, null, 2);
      const blob = new Blob([content], { type: format === 'audacity' ? 'text/plain' : 'application/json' });
      anchor.href = this.trackUrl(blob);
      anchor.download = format === 'audacity' ? `${stem}-labels.txt` : `${stem}-edl.json`;
    }
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }
}

export const studioApi = new StudioApiClient();
