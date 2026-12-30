import React from 'react';
import { AlbumTrackSequence, AlbumTransitionMode, AudioAnalysis, UploadedTrack } from '../types';
import { computeAlbumFlowMetrics, getTrackSequence } from '../services/albumSequencerService';
import Button from './Button';
import { IconCheckCircle, IconAlertTriangle, IconLockClosed, IconPlay } from '../constants';

interface AlbumSequencerProps {
  tracks: UploadedTrack[];
  analysesByTrackId?: Record<string, AudioAnalysis>;
  hasAccess: boolean;
  onRequestUnlock: () => void;
  onMoveTrack: (index: number, direction: -1 | 1) => void;
  onUpdateSequence: (trackId: string, patch: Partial<AlbumTrackSequence>) => void;
  onAuditionTransition?: (fromIndex: number) => void;
  auditioningIndex?: number | null;
}

const formatTime = (sec: number): string => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const AlbumSequencer: React.FC<AlbumSequencerProps> = ({
  tracks,
  analysesByTrackId,
  hasAccess,
  onRequestUnlock,
  onMoveTrack,
  onUpdateSequence,
  onAuditionTransition,
  auditioningIndex = null,
}) => {
  if (tracks.length < 2) return null;

  const flow = computeAlbumFlowMetrics(tracks, analysesByTrackId);

  return (
    <div className="studio-panel rounded-2xl p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-heading font-semibold text-white">
              Album / EP Sequencer &amp; Loudness Flow
            </h2>
            <span
              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${
                hasAccess
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-primary-muted text-primary'
              }`}
            >
              {hasAccess ? 'EP / PRO UNLOCKED' : 'EP / PRO · 2 CR'}
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-0.5">
            Track 1 → Track {tracks.length} order, exact inter-track gaps/crossfades &amp; LUFS transition continuity.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-zinc-400">
            Total: <strong className="text-white">{formatTime(flow.totalDurationSec)}</strong>
          </span>
          <span className="text-zinc-400">
            Median: <strong className="text-white">{flow.medianLufs.toFixed(1)} LUFS</strong>
          </span>
          {flow.allTransitionsSmooth ? (
            <span className="text-emerald-400 flex items-center gap-1">
              <IconCheckCircle className="w-3.5 h-3.5" />
              Smooth Flow
            </span>
          ) : (
            <span className="text-amber-400 flex items-center gap-1">
              <IconAlertTriangle className="w-3.5 h-3.5" />
              ±{flow.maxJumpDb.toFixed(1)} LU Jump
            </span>
          )}
        </div>
      </div>

      {/* Track 1 -> Track N Loudness Continuity Graph */}
      <div className="studio-inset rounded-xl p-4 mb-4">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase text-zinc-500 mb-3">
          <span>Sequenced Loudness Continuity (Track 1 → Track {tracks.length})</span>
          <span>Target Tolerance: ±1.2 LU</span>
        </div>

        <div className="grid gap-2 items-end h-20" style={{ gridTemplateColumns: `repeat(${tracks.length}, minmax(0, 1fr))` }}>
          {flow.tracks.map((m) => {
            // Map LUFS [-24 .. -5] -> [12% .. 100%]
            const pct = Math.max(14, Math.min(100, Math.round(((m.lufs + 24) / 19) * 100)));
            return (
              <div key={m.trackId} className="flex flex-col items-center gap-1 h-full justify-end">
                <span className="text-[9px] font-mono tabular-nums text-zinc-400">
                  {m.lufs.toFixed(1)}
                </span>
                <div className="w-full max-w-[34px] h-12 bg-panel rounded-t-xs flex items-end overflow-hidden border border-hairline/50">
                  <div
                    className={`w-full transition-all ${
                      m.smooth ? 'bg-emerald-500/80' : 'bg-amber-400/90'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-zinc-300">T{m.trackNumber}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Track Order & Gap/Crossfade Editor */}
      {!hasAccess ? (
        <div className="p-4 rounded-xl bg-surface/70 border border-primary/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary-muted border border-primary/30 flex items-center justify-center text-primary shrink-0">
              <IconLockClosed className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-white">
                Unlock Track Reordering, Exact Gap/Crossfade Transitions &amp; Continuous Album WAV + .CUE Export
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Included with EP Pack, Pro Pack, and Monthly Plans, or unlock with 2 credits.
              </p>
            </div>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={onRequestUnlock}>
            Unlock Sequencer
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {tracks.map((track, idx) => {
            const seq = getTrackSequence(track);
            const metric = flow.tracks[idx];
            const isLast = idx === tracks.length - 1;

            return (
              <div
                key={track.id}
                className="p-3.5 rounded-xl bg-surface/60 border border-hairline space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-md bg-panel border border-hairline font-mono text-[11px] text-zinc-300 flex items-center justify-center shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{track.name}</p>
                      <p className="text-[10px] font-mono text-zinc-500 tabular-nums">
                        Start {formatTime(metric?.startTimeSec || 0)} · Len {formatTime(track.duration)} ·{' '}
                        <span className={metric?.smooth ? 'text-emerald-400' : 'text-amber-400'}>
                          {metric?.lufs.toFixed(1)} LUFS
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Reorder Up/Down Controls */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveTrack(idx, -1)}
                      aria-label={`Move ${track.name} up`}
                      className="px-2 py-1 rounded bg-panel border border-hairline text-xs font-mono text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={() => onMoveTrack(idx, 1)}
                      aria-label={`Move ${track.name} down`}
                      className="px-2 py-1 rounded bg-panel border border-hairline text-xs font-mono text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      ↓
                    </button>
                  </div>
                </div>

                {/* Inter-track Transition Controls (to next track) */}
                {!isLast && (
                  <div className="pt-2.5 border-t border-hairline/70 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[10px] font-mono uppercase text-zinc-500">
                        To Track {idx + 2}:
                      </span>
                      <div className="inline-flex rounded-md bg-panel p-0.5 border border-hairline">
                        {(['gap', 'crossfade'] as AlbumTransitionMode[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => onUpdateSequence(track.id, { transitionMode: mode })}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                              seq.transitionMode === mode
                                ? 'bg-primary text-white'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {mode === 'gap' ? 'Silence Gap' : 'Crossfade'}
                          </button>
                        ))}
                      </div>

                      {seq.transitionMode === 'gap' ? (
                        <label className="flex items-center gap-2 text-[11px] font-mono text-zinc-300">
                          <input
                            type="range"
                            min={0}
                            max={5}
                            step={0.1}
                            value={seq.gapSec}
                            onChange={(e) =>
                              onUpdateSequence(track.id, { gapSec: parseFloat(e.target.value) })
                            }
                            className="w-24 studio-slider"
                          />
                          <span className="tabular-nums w-9">{seq.gapSec.toFixed(1)}s</span>
                        </label>
                      ) : (
                        <label className="flex items-center gap-2 text-[11px] font-mono text-zinc-300">
                          <input
                            type="range"
                            min={0.5}
                            max={6}
                            step={0.1}
                            value={seq.crossfadeSec}
                            onChange={(e) =>
                              onUpdateSequence(track.id, { crossfadeSec: parseFloat(e.target.value) })
                            }
                            className="w-24 studio-slider"
                          />
                          <span className="tabular-nums w-9">{seq.crossfadeSec.toFixed(1)}s</span>
                        </label>
                      )}
                    </div>

                    {onAuditionTransition && (
                      <button
                        type="button"
                        onClick={() => onAuditionTransition(idx)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono border flex items-center gap-1.5 cursor-pointer transition-colors ${
                          auditioningIndex === idx
                            ? 'bg-primary text-white border-primary'
                            : 'bg-panel border-hairline text-zinc-300 hover:text-white'
                        }`}
                      >
                        <IconPlay className="w-3 h-3" />
                        {auditioningIndex === idx ? 'Playing Transition...' : 'Audition Transition'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AlbumSequencer;
