import React from 'react';
import { Stem, StemBusProcessing, StemType } from '../types';
import Slider from './Slider';
import { IconLayers, IconLockClosed } from '../constants';

interface StemMixerProps {
  stems: Stem[];
  hasStemBusAccess?: boolean;
  onGainChange: (stemId: string, gain: number) => void;
  onToggleMute?: (stemId: string) => void;
  onToggleSolo?: (stemId: string) => void;
  onTypeChange?: (stemId: string, type: StemType) => void;
  onBusProcessingChange?: (stemId: string, bus: StemBusProcessing) => void;
  onRequestStemBusUnlock?: () => void;
  engineLabel?: string;
}

const STEM_BUS_SPECS: Record<StemType, { label: string; chain: string }> = {
  vocals: {
    label: 'Vocal Bus DSP',
    chain: '95Hz HPF · 6.5k De-Esser · 3.2k Presence · Optical Level',
  },
  drums: {
    label: 'Drum Bus DSP',
    chain: 'Transient Snap · 320Hz Scoop · VCA Glue Comp',
  },
  bass: {
    label: 'Bass / 808 Bus DSP',
    chain: '48dB/oct <150Hz Mono · 4:1 Sub Comp · Sub Warmth',
  },
  instruments: {
    label: 'Instrument Bus DSP',
    chain: '110Hz HPF · Mid Vocal Pocket · Wide 9k Shimmer',
  },
  other: {
    label: 'Aux Bus DSP',
    chain: '110Hz HPF · Mid Pocket · Stereo Shimmer',
  },
};

const StemMixer: React.FC<StemMixerProps> = ({
  stems,
  hasStemBusAccess = false,
  onGainChange,
  onToggleMute,
  onToggleSolo,
  onTypeChange,
  onBusProcessingChange,
  onRequestStemBusUnlock,
  engineLabel,
}) => {
  if (stems.length === 0) return null;

  return (
    <div className="studio-panel rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="text-sm font-heading font-semibold text-white flex items-center gap-2">
          <IconLayers className="w-4 h-4 text-primary" />
          Stem Console &amp; Bus DSP
        </h3>
        <span className="text-[11px] font-mono text-zinc-400">{stems.length} stems</span>
      </div>
      {engineLabel && (
        <p className="text-[10px] font-mono text-emerald-400 mb-3">
          {engineLabel} · Exact phase-coherent summing
        </p>
      )}

      <div className="space-y-3 mt-3">
        {stems.map((stem) => {
          const gainDb =
            stem.muted || stem.gain <= 0.001
              ? '-∞ dB'
              : `${(20 * Math.log10(stem.gain)).toFixed(1)} dB`;
          const bus = stem.busProcessing || { enabled: false, intensity: 65 };
          const spec = STEM_BUS_SPECS[stem.type] || STEM_BUS_SPECS.other;

          const handleToggleBus = () => {
            if (!hasStemBusAccess) {
              onRequestStemBusUnlock?.();
              return;
            }
            onBusProcessingChange?.(stem.id, { ...bus, enabled: !bus.enabled });
          };

          return (
            <div
              key={stem.id}
              className={`p-3 rounded-lg border transition-colors ${
                stem.muted
                  ? 'bg-surface/30 border-hairline/60 opacity-65'
                  : 'bg-surface/65 border-hairline'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">{stem.name}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {onTypeChange ? (
                      <select
                        aria-label={`Stem role for ${stem.name}`}
                        value={stem.type}
                        onChange={(e) => onTypeChange(stem.id, e.target.value as StemType)}
                        className="bg-panel border border-hairline rounded px-1.5 py-0.5 text-[10px] font-mono uppercase text-zinc-300"
                      >
                        <option value="vocals">Vocals</option>
                        <option value="drums">Drums</option>
                        <option value="bass">Bass / 808</option>
                        <option value="instruments">Instruments</option>
                        <option value="other">Other</option>
                      </select>
                    ) : (
                      <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-400">
                        {stem.type}
                      </span>
                    )}
                    {stem.analysis && (
                      <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                        {stem.analysis.integratedLufs.toFixed(1)} LUFS
                      </span>
                    )}
                  </div>
                </div>

                {/* Mute / Solo */}
                {(onToggleMute || onToggleSolo) && (
                  <div className="flex items-center gap-1 shrink-0">
                    {onToggleMute && (
                      <button
                        type="button"
                        onClick={() => onToggleMute(stem.id)}
                        title="Mute stem"
                        className={`w-6 h-6 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                          stem.muted
                            ? 'bg-red-500/25 border-red-500/60 text-red-300'
                            : 'bg-panel border-hairline text-zinc-400 hover:text-white'
                        }`}
                      >
                        M
                      </button>
                    )}
                    {onToggleSolo && (
                      <button
                        type="button"
                        onClick={() => onToggleSolo(stem.id)}
                        title="Solo stem"
                        className={`w-6 h-6 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                          stem.solo
                            ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                            : 'bg-panel border-hairline text-zinc-400 hover:text-white'
                        }`}
                      >
                        S
                      </button>
                    )}
                  </div>
                )}
              </div>

              <Slider
                label="Bus Trim"
                name={`stem-${stem.id}`}
                min={0}
                max={2}
                step={0.01}
                value={stem.gain}
                onChange={(e) => onGainChange(stem.id, parseFloat(e.target.value))}
                formatValue={() => gainDb}
              />

              {/* Stem-Specific Bus Processing DSP Row */}
              {onBusProcessingChange && (
                <div className="mt-2.5 pt-2.5 border-t border-hairline/70">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono text-zinc-300 flex items-center gap-1.5">
                        <span>{spec.label}</span>
                        {!hasStemBusAccess && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded bg-primary-muted text-primary">
                            <IconLockClosed className="w-2.5 h-2.5" /> PRO
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-zinc-500 truncate">{spec.chain}</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleBus}
                      className={`px-2 py-1 rounded text-[10px] font-mono border shrink-0 cursor-pointer transition-colors ${
                        bus.enabled && hasStemBusAccess
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-panel border-hairline text-zinc-400 hover:text-white'
                      }`}
                    >
                      {bus.enabled && hasStemBusAccess ? 'DSP ON' : 'OFF'}
                    </button>
                  </div>

                  {bus.enabled && hasStemBusAccess && (
                    <div className="mt-2">
                      <Slider
                        label="Bus Intensity"
                        name={`stem-bus-${stem.id}`}
                        min={15}
                        max={100}
                        value={bus.intensity}
                        onChange={(e) =>
                          onBusProcessingChange(stem.id, {
                            ...bus,
                            intensity: parseFloat(e.target.value),
                          })
                        }
                        unit="%"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-zinc-500">
        Stems run through their role-specific bus chains and sum with an automatic -3 dBFS headroom guard before mastering.
      </p>
    </div>
  );
};

export default StemMixer;