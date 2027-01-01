import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AlbumTrackSequence, AppPage, AudioAnalysis, ProFeatureId } from '../types';
import Button from '../components/Button';
import WaveformCanvas from '../components/WaveformCanvas';
import AlbumSequencer from '../components/AlbumSequencer';
import ProFeatureGateModal from '../components/ProFeatureGateModal';
import {
  DEFAULT_TRACK_SEQUENCE,
  renderTransitionPreviewBuffer,
} from '../services/albumSequencerService';
import {
  AuditionMonitorChain,
  MonitorEmulationId,
  StreamingPlatformId,
  computePlatformNormalization,
} from '../services/auditionMonitoringService';
import {
  IconPlay,
  IconPause,
  IconArrowLeft,
  IconArrowRight,
  IconCheckCircle,
  IconVolumeUp,
} from '../constants';

type SimpleCheckId = 'normal' | 'spotify' | 'phone' | 'club';

const LISTENING_CHECKS: Array<{
  id: SimpleCheckId;
  label: string;
  platform: StreamingPlatformId;
  monitor: MonitorEmulationId;
}> = [
  { id: 'normal', label: 'Normal', platform: 'bypass', monitor: 'studio' },
  { id: 'spotify', label: 'Spotify', platform: 'spotify', monitor: 'studio' },
  { id: 'phone', label: 'Phone', platform: 'bypass', monitor: 'phone' },
  { id: 'club', label: 'Club', platform: 'club_pa', monitor: 'club_mono' },
];

const formatTime = (sec: number): string => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const PreviewAndComparePage: React.FC = () => {
  const {
    setCurrentPage,
    projectTracks,
    setProjectTracks,
    leadTrackId,
    masteringVariations,
    activeVariationId,
    setActiveVariationId,
    hasProAccess,
  } = useAppContext();

  const [activeTrackId, setActiveTrackId] = useState<string>(
    leadTrackId || projectTracks[0]?.id || ''
  );
  const [auditionMode, setAuditionMode] = useState<'master' | 'original'>('master');
  const [matchVolume, setMatchVolume] = useState(false);
  const [checkId, setCheckId] = useState<SimpleCheckId>('normal');

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [outputVolume, setOutputVolume] = useState(0.95);
  const [auditioningTransitionIdx, setAuditioningTransitionIdx] = useState<number | null>(null);
  const [gatedFeature, setGatedFeature] = useState<ProFeatureId | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const monitorChainRef = useRef<AuditionMonitorChain | null>(null);
  const offsetRef = useRef(0);
  const startedAtRef = useRef(0);
  const rafRef = useRef(0);
  const isPlayingRef = useRef(false);

  const activeCheck =
    LISTENING_CHECKS.find((c) => c.id === checkId) || LISTENING_CHECKS[0];

  useEffect(() => {
    if (projectTracks.length === 0 || masteringVariations.length === 0) {
      setCurrentPage(AppPage.UPLOAD);
      return;
    }
    if (!projectTracks.some((t) => t.id === activeTrackId)) {
      setActiveTrackId(projectTracks[0].id);
    }
  }, [projectTracks, masteringVariations, activeTrackId, setCurrentPage]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      try {
        sourceNodeRef.current?.stop();
      } catch {}
      monitorChainRef.current?.dispose();
      monitorChainRef.current = null;
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const activeTrack = projectTracks.find((t) => t.id === activeTrackId) || projectTracks[0];
  const selectedVariation =
    masteringVariations.find((v) => v.id === activeVariationId) || masteringVariations[0];

  const originalBuffer = activeTrack?.audioBuffer || null;
  const masteredBuffer =
    selectedVariation?.projectBuffers?.[activeTrack?.id || ''] ||
    selectedVariation?.audioBuffer ||
    null;

  const originalAnalysis: AudioAnalysis | null = activeTrack?.analysis || null;
  const masteredAnalysis: AudioAnalysis | null =
    selectedVariation?.projectAnalyses?.[activeTrack?.id || ''] ||
    selectedVariation?.analysis ||
    null;

  const activeBuffer = auditionMode === 'original' ? originalBuffer : masteredBuffer;

  const computePlaybackGain = useCallback(
    (
      mode: 'master' | 'original',
      match: boolean,
      platform: StreamingPlatformId,
      vol: number
    ): number => {
      let g = vol;
      if (platform !== 'bypass') {
        const norm = computePlatformNormalization(
          platform,
          mode === 'original' ? originalAnalysis : masteredAnalysis
        );
        g *= norm.linearGain;
      } else if (match && mode === 'master' && originalAnalysis && masteredAnalysis) {
        const diffDb = originalAnalysis.integratedLufs - masteredAnalysis.integratedLufs;
        g *= Math.pow(10, Math.max(-24, Math.min(0, diffDb)) / 20);
      }
      return Math.max(0, Math.min(2.5, g));
    },
    [originalAnalysis, masteredAnalysis]
  );

  const ensureContext = useCallback(() => {
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const gain = ctx.createGain();
      const monitor = new AuditionMonitorChain(ctx);
      monitor.setMode(activeCheck.monitor);
      gain.connect(monitor.input);
      monitor.output.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      monitorChainRef.current = monitor;
    }
    return {
      ctx: audioCtxRef.current!,
      gain: gainNodeRef.current!,
      monitor: monitorChainRef.current!,
    };
  }, [activeCheck.monitor]);

  const stopPlayback = useCallback((resetPos = false) => {
    cancelAnimationFrame(rafRef.current);
    if (sourceNodeRef.current) {
      sourceNodeRef.current.onended = null;
      try {
        sourceNodeRef.current.stop();
      } catch {}
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    if (resetPos) {
      offsetRef.current = 0;
      setCurrentTime(0);
    }
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, []);

  const startBufferAt = useCallback(
    (
      buffer: AudioBuffer | null,
      offsetSec: number,
      mode: 'master' | 'original',
      match: boolean,
      platform: StreamingPlatformId,
      resetTransition = true
    ) => {
      if (!buffer) return;
      if (resetTransition) setAuditioningTransitionIdx(null);
      const { ctx, gain } = ensureContext();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      const targetGain = computePlaybackGain(mode, match, platform, outputVolume);

      if (sourceNodeRef.current) {
        const oldSrc = sourceNodeRef.current;
        oldSrc.onended = null;
        // Brief 12ms fade-out prevents audible clicks/pops when toggling Original <-> Mastered
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.linearRampToValueAtTime(0.0001, now + 0.012);
          oldSrc.stop(now + 0.014);
        } catch {
          try {
            oldSrc.stop();
          } catch {}
        }
      }

      const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      // Dedicated per-source envelope gain for clickless 12ms fade-in
      const envGain = ctx.createGain();
      envGain.gain.setValueAtTime(0.0001, now);
      envGain.gain.linearRampToValueAtTime(1.0, now + 0.012);

      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(targetGain, now);

      src.connect(envGain);
      envGain.connect(gain);
      src.start(now, safeOffset);

      sourceNodeRef.current = src;
      offsetRef.current = safeOffset;
      startedAtRef.current = now;
      isPlayingRef.current = true;
      setIsPlaying(true);

      src.onended = () => {
        if (sourceNodeRef.current === src) {
          cancelAnimationFrame(rafRef.current);
          offsetRef.current = 0;
          setCurrentTime(0);
          isPlayingRef.current = false;
          setIsPlaying(false);
          sourceNodeRef.current = null;
        }
      };

      const tick = () => {
        if (!audioCtxRef.current || !sourceNodeRef.current) return;
        const elapsed = audioCtxRef.current.currentTime - startedAtRef.current;
        const pos = Math.min(buffer.duration, offsetRef.current + elapsed);
        setCurrentTime(pos);
        rafRef.current = requestAnimationFrame(tick);
      };
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    },
    [ensureContext, computePlaybackGain, outputVolume]
  );

  const getLivePosition = useCallback((): number => {
    if (!isPlayingRef.current || !audioCtxRef.current) return offsetRef.current;
    const elapsed = audioCtxRef.current.currentTime - startedAtRef.current;
    return Math.min(activeBuffer?.duration || 0, offsetRef.current + elapsed);
  }, [activeBuffer]);

  // Gapless switch when changing Original/Mastered or Variation while playing
  useEffect(() => {
    if (!isPlayingRef.current || !activeBuffer) return;
    const pos = getLivePosition();
    startBufferAt(activeBuffer, pos, auditionMode, matchVolume, activeCheck.platform);
  }, [auditionMode, activeVariationId, activeTrackId]);

  // Live gain adjustment when changing volume, Match Volume, or Listening Check
  useEffect(() => {
    if (!audioCtxRef.current || !gainNodeRef.current) return;
    gainNodeRef.current.gain.setTargetAtTime(
      computePlaybackGain(auditionMode, matchVolume, activeCheck.platform, outputVolume),
      audioCtxRef.current.currentTime,
      0.02
    );
  }, [outputVolume, matchVolume, auditionMode, activeCheck.platform, computePlaybackGain]);

  useEffect(() => {
    if (monitorChainRef.current) {
      monitorChainRef.current.setMode(activeCheck.monitor);
    }
  }, [activeCheck.monitor]);

  const handlePlayPause = useCallback(() => {
    if (isPlayingRef.current) {
      offsetRef.current = getLivePosition();
      stopPlayback(false);
    } else {
      startBufferAt(
        activeBuffer,
        offsetRef.current,
        auditionMode,
        matchVolume,
        activeCheck.platform
      );
    }
  }, [
    activeBuffer,
    auditionMode,
    matchVolume,
    activeCheck.platform,
    getLivePosition,
    stopPlayback,
    startBufferAt,
  ]);

  const handleSeek = useCallback(
    (ratio: number) => {
      if (!activeBuffer) return;
      const targetSec = Math.max(0, Math.min(activeBuffer.duration, ratio * activeBuffer.duration));
      offsetRef.current = targetSec;
      setCurrentTime(targetSec);
      if (isPlayingRef.current) {
        startBufferAt(activeBuffer, targetSec, auditionMode, matchVolume, activeCheck.platform);
      }
    },
    [activeBuffer, auditionMode, matchVolume, activeCheck.platform, startBufferAt]
  );

  // Keep helpful keyboard shortcuts working quietly in the background (no visible legend bar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setAuditionMode((prev) => (prev === 'master' ? 'original' : 'master'));
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setCheckId('normal');
        setMatchVolume((prev) => !prev);
      } else if (e.key === '1' && masteringVariations[0]) {
        setAuditionMode('master');
        setActiveVariationId(masteringVariations[0].id);
      } else if (e.key === '2' && masteringVariations[1]) {
        setAuditionMode('master');
        setActiveVariationId(masteringVariations[1].id);
      } else if (e.key === '3' && masteringVariations[2]) {
        setAuditionMode('master');
        setActiveVariationId(masteringVariations[2].id);
      } else if (e.key === 'ArrowLeft' && activeBuffer) {
        e.preventDefault();
        const nextSec = Math.max(0, getLivePosition() - 5);
        handleSeek(nextSec / Math.max(0.01, activeBuffer.duration));
      } else if (e.key === 'ArrowRight' && activeBuffer) {
        e.preventDefault();
        const nextSec = Math.min(activeBuffer.duration, getLivePosition() + 5);
        handleSeek(nextSec / Math.max(0.01, activeBuffer.duration));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handlePlayPause,
    handleSeek,
    getLivePosition,
    activeBuffer,
    masteringVariations,
    setActiveVariationId,
  ]);

  if (!activeTrack || !selectedVariation) return null;

  const duration = activeBuffer?.duration || activeTrack.duration || 1;
  const progress = Math.max(0, Math.min(1, currentTime / Math.max(0.01, duration)));

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700 mb-1">
            <IconCheckCircle className="w-4 h-4" />
            Ready for Spotify &amp; Apple Music
          </div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Listen &amp; pick your favorite
          </h1>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              stopPlayback(true);
              setCurrentPage(AppPage.SETTINGS);
            }}
            leftIcon={<IconArrowLeft className="w-4 h-4" />}
          >
            Back
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              stopPlayback(false);
              setCurrentPage(AppPage.DOWNLOAD);
            }}
            rightIcon={<IconArrowRight className="w-4 h-4" />}
          >
            Download Master
          </Button>
        </div>
      </div>

      {/* 3 Mastered Versions Picker */}
      <div className="grid sm:grid-cols-3 gap-3 mb-5">
        {masteringVariations.map((variation) => {
          const isSelected = variation.id === selectedVariation.id;
          return (
            <button
              key={variation.id}
              type="button"
              onClick={() => {
                setActiveVariationId(variation.id);
                setAuditionMode('master');
              }}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-[#141413] border-[#141413] text-white shadow-sm'
                  : 'bg-white border-hairline text-[#141413] hover:border-[#141413]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`text-sm font-semibold ${isSelected ? 'text-white' : 'text-[#141413]'}`}>
                  {variation.name}
                </span>
                {isSelected && (
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-primary text-white">
                    Selected
                  </span>
                )}
              </div>
              <p className={`text-xs leading-snug ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                {variation.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Clean Waveform Player Card */}
      <div className="studio-panel rounded-2xl p-5 sm:p-6 space-y-5 mb-6">
        {/* Transport + Original/Mastered + Match Volume */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handlePlayPause}
              className="w-12 h-12 rounded-full bg-[#141413] hover:bg-primary text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
            >
              {isPlaying ? <IconPause className="w-5 h-5" /> : <IconPlay className="w-5 h-5 ml-0.5" />}
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#141413] truncate max-w-[200px] sm:max-w-xs">
                {activeTrack.name}
              </p>
              <p className="text-xs font-mono tabular-nums text-stone-500">
                {formatTime(currentTime)} / {formatTime(duration)} ·{' '}
                <span className={auditionMode === 'master' ? 'text-primary font-medium' : 'text-stone-700'}>
                  {auditionMode === 'master' ? selectedVariation.name : 'Original'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-surface p-1 border border-hairline">
              <button
                type="button"
                onClick={() => setAuditionMode('original')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  auditionMode === 'original'
                    ? 'bg-[#141413] text-white'
                    : 'text-stone-600 hover:text-[#141413]'
                }`}
              >
                Original
              </button>
              <button
                type="button"
                onClick={() => setAuditionMode('master')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  auditionMode === 'master'
                    ? 'bg-primary text-white'
                    : 'text-stone-600 hover:text-[#141413]'
                }`}
              >
                Mastered
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setCheckId('normal');
                setMatchVolume((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                matchVolume && checkId === 'normal'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-surface border-hairline text-stone-600 hover:text-[#141413]'
              }`}
            >
              Match Volume
            </button>

            <div className="hidden sm:flex items-center gap-1.5 pl-1">
              <IconVolumeUp className="w-4 h-4 text-stone-400" />
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.01}
                value={outputVolume}
                onChange={(e) => setOutputVolume(parseFloat(e.target.value))}
                className="w-16 studio-slider"
              />
            </div>
          </div>
        </div>

        {/* Matte OLED Waveform */}
        <div className="studio-screen rounded-xl p-3">
          <WaveformCanvas
            buffer={activeBuffer}
            progress={progress}
            onSeek={handleSeek}
            accentColor={auditionMode === 'master' ? '#d9481e' : '#a8a29e'}
            height={144}
          />
        </div>

        {/* Compact 4-Button Listening Check */}
        <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-stone-500">Test how it sounds on:</span>
          <div className="inline-flex flex-wrap rounded-lg bg-surface border border-hairline p-1 gap-1">
            {LISTENING_CHECKS.map((item) => {
              const active = checkId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCheckId(item.id);
                    if (item.id !== 'normal') setMatchVolume(false);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#141413] text-white'
                      : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
        {/* Honest Loudness Shortfall Notice (only shown when target could not be reached cleanly) */}
        {auditionMode === 'master' &&
          masteredAnalysis?.loudnessTargetMet === false &&
          masteredAnalysis.loudnessTargetNote && (
            <div
              role="status"
              className="rounded-lg bg-surface border border-hairline px-3.5 py-2.5 text-xs text-stone-700"
            >
              {masteredAnalysis.loudnessTargetNote}
            </div>
          )}
      </div>

      {/* Album Track Switcher & Sequencer (Only shown for multi-track Album/EP) */}
      {projectTracks.length > 1 && (
        <div className="space-y-5 mb-6">
          <div className="studio-panel rounded-2xl p-4 sm:p-5">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-3">
              Album Tracks ({projectTracks.length})
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              {projectTracks.map((t, idx) => {
                const active = t.id === activeTrack.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      stopPlayback(true);
                      setActiveTrackId(t.id);
                    }}
                    className={`px-3.5 py-2.5 rounded-xl border text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#141413] border-[#141413] text-white'
                        : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {idx + 1}. {t.name}
                    </span>
                    <span className={`font-mono shrink-0 ${active ? 'text-stone-300' : 'text-stone-500'}`}>
                      {formatTime(t.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <AlbumSequencer
            tracks={projectTracks}
            analysesByTrackId={selectedVariation.projectAnalyses}
            hasAccess={hasProAccess('album_sequencer')}
            onRequestUnlock={() => setGatedFeature('album_sequencer')}
            onMoveTrack={(index, direction) => {
              setProjectTracks((prev) => {
                const target = index + direction;
                if (target < 0 || target >= prev.length) return prev;
                const next = [...prev];
                const [moved] = next.splice(index, 1);
                next.splice(target, 0, moved);
                return next;
              });
            }}
            onUpdateSequence={(trackId, patch: Partial<AlbumTrackSequence>) => {
              setProjectTracks((prev) =>
                prev.map((t) =>
                  t.id === trackId
                    ? {
                        ...t,
                        sequence: {
                          ...DEFAULT_TRACK_SEQUENCE,
                          ...(t.sequence || {}),
                          ...patch,
                        },
                      }
                    : t
                )
              );
            }}
            auditioningIndex={auditioningTransitionIdx}
            onAuditionTransition={(fromIndex) => {
              const trackA = projectTracks[fromIndex];
              const trackB = projectTracks[fromIndex + 1];
              if (!trackA || !trackB) return;
              const bufA = selectedVariation.projectBuffers?.[trackA.id] || trackA.audioBuffer;
              const bufB = selectedVariation.projectBuffers?.[trackB.id] || trackB.audioBuffer;
              if (!bufA || !bufB) return;

              if (auditioningTransitionIdx === fromIndex && isPlayingRef.current) {
                stopPlayback(false);
                setAuditioningTransitionIdx(null);
                return;
              }

              const previewBuf = renderTransitionPreviewBuffer(trackA, bufA, trackB, bufB, 3.5);
              setAuditioningTransitionIdx(fromIndex);
              startBufferAt(previewBuf, 0, 'master', false, 'bypass', false);
              if (sourceNodeRef.current) {
                const prevEnd = sourceNodeRef.current.onended;
                sourceNodeRef.current.onended = (ev) => {
                  setAuditioningTransitionIdx(null);
                  if (prevEnd && sourceNodeRef.current) prevEnd.call(sourceNodeRef.current, ev);
                };
              }
            }}
          />
        </div>
      )}

      {/* Bottom CTA */}
      <div className="flex justify-end">
        <Button
          size="lg"
          variant="primary"
          onClick={() => {
            stopPlayback(false);
            setCurrentPage(AppPage.DOWNLOAD);
          }}
          rightIcon={<IconArrowRight className="w-4 h-4" />}
          className="w-full sm:w-auto"
        >
          Continue to Download
        </Button>
      </div>

      <ProFeatureGateModal featureId={gatedFeature} onClose={() => setGatedFeature(null)} />
    </div>
  );
};

export default PreviewAndComparePage;