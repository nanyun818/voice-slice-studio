import { Sliders, Sparkles, RotateCcw } from 'lucide-react';
import type { PresetInfo, SliceConfig } from '../types';

interface ControlDeckProps {
  config: SliceConfig;
  presets: PresetInfo[];
  activePresetId: string | null;
  busy: boolean;
  onChange: (next: SliceConfig) => void;
  onSelectPreset: (preset: PresetInfo) => void;
  onApply: () => void;
  onClearOverrides: () => void;
}

interface SliderRowProps {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}

function SliderRow({ label, valueLabel, min, max, step, value, onChange }: SliderRowProps) {
  return (
    <label className="block">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono font-medium text-cyan-300">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer rounded-lg bg-slate-800"
      />
    </label>
  );
}

export function ControlDeck({
  config,
  presets,
  activePresetId,
  busy,
  onChange,
  onSelectPreset,
  onApply,
  onClearOverrides,
}: ControlDeckProps) {
  const update = <K extends keyof SliceConfig>(key: K, value: SliceConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <aside className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/75 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Sliders className="h-4 w-4 text-cyan-400" />
          DSP Control Rack
        </div>
        {config.keep_segment_ids.length > 0 && (
          <button
            type="button"
            onClick={onClearOverrides}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
          >
            <RotateCcw className="h-3 w-3" />
            Reset {config.keep_segment_ids.length} override(s)
          </button>
        )}
      </div>

      {/* Presets */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
          Studio Presets
        </div>
        <div className="grid grid-cols-2 gap-2">
          {presets.map((preset) => {
            const selected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`rounded-lg border p-2 text-left transition-all ${
                  selected
                    ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="text-xs font-semibold">{preset.name}</div>
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">{preset.tagline}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* VAD Parameters */}
      <div className="space-y-3 border-t border-slate-800 pt-3">
        <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Silence Detector (VAD)</div>
        <SliderRow
          label="Silence Threshold"
          valueLabel={`${config.threshold_db.toFixed(0)} dBFS`}
          min={-60}
          max={-15}
          step={1}
          value={config.threshold_db}
          onChange={(v) => update('threshold_db', v)}
        />
        <SliderRow
          label="Min Silence Gap"
          valueLabel={`${config.min_silence_ms.toFixed(0)} ms`}
          min={80}
          max={1500}
          step={10}
          value={config.min_silence_ms}
          onChange={(v) => update('min_silence_ms', v)}
        />
        <SliderRow
          label="Breath-Guard Padding"
          valueLabel={`${config.padding_ms.toFixed(0)} ms`}
          min={0}
          max={300}
          step={5}
          value={config.padding_ms}
          onChange={(v) => update('padding_ms', v)}
        />
        <SliderRow
          label="Hann Crossfade"
          valueLabel={`${config.crossfade_ms.toFixed(0)} ms`}
          min={0}
          max={80}
          step={2}
          value={config.crossfade_ms}
          onChange={(v) => update('crossfade_ms', v)}
        />
      </div>

      {/* Broadcast Mastering */}
      <div className="space-y-3 border-t border-slate-800 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">Broadcast Leveling</span>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={config.normalize_loudness}
              onChange={(e) => update('normalize_loudness', e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-emerald-400"
            />
            Auto LUFS
          </label>
        </div>

        {config.normalize_loudness && (
          <SliderRow
            label="Target Loudness"
            valueLabel={`${config.target_lufs.toFixed(1)} LUFS`}
            min={-24}
            max={-10}
            step={0.5}
            value={config.target_lufs}
            onChange={(v) => update('target_lufs', v)}
          />
        )}

        <SliderRow
          label="Rumble High-Pass (HPF)"
          valueLabel={config.highpass_hz > 0 ? `${config.highpass_hz.toFixed(0)} Hz` : 'Bypass'}
          min={0}
          max={180}
          step={10}
          value={config.highpass_hz}
          onChange={(v) => update('highpass_hz', v)}
        />

        <SliderRow
          label="Soft Limiter Ceiling"
          valueLabel={`${config.limiter_ceiling_db.toFixed(1)} dBFS`}
          min={-4}
          max={-0.2}
          step={0.1}
          value={config.limiter_ceiling_db}
          onChange={(v) => update('limiter_ceiling_db', v)}
        />
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={onApply}
        className="mt-1 w-full rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-md shadow-cyan-950/40 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? 'Processing DSP Chain...' : 'Re-Slice & Render Audio'}
      </button>
    </aside>
  );
}
