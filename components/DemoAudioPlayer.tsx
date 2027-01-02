import React, { useState, useEffect, useRef } from 'react';
import { processAudio, analyzeAudioBuffer } from '../services/audioProcessingService';
import { createBaseMasteringSettings } from '../services/masteringPresets';
import { generateAfrobeatsDemoBuffer } from '../utils/demoTrackGenerator';
import { CROSSFADE_DURATION_SEC, CrossfadeAudioController } from '../utils/crossfadePlayer';
import { AudioAnalysis, Genre } from '../types';
import { IconPlay, IconPause } from '../constants';
import WaveformCanvas from './WaveformCanvas';

export interface DemoTrackEntry {
  id: string;
  title: string;
  subtitle: string;
  genre?: string;
  unmasteredUrl: string;
  masteredUrl: string;
}

interface LoadedDemoBuffers {
  original: AudioBuffer;
  mastered: AudioBuffer;
  beforeStats: AudioAnalysis;
  afterStats: AudioAnalysis;
}

const DEFAULT_FALLBACK_ENTRY: DemoTrackEntry = {
  id: 'lagos-bounce',
  title: 'Lagos Bounce',
  subtitle: 'Afrobeats demo track',
  genre: 'Afrobeats',
  unmasteredUrl: '/demo/unmastered.mp3',
  masteredUrl: '/demo/mastered.mp3',
};

const DemoAudioPlayer: React.FC = () => {
  const [tracks, setTracks] = useState<DemoTrackEntry[]>([DEFAULT_FALLBACK_ENTRY]);
  const [activeTrackId, setActiveTrackId] = useState<string>(DEFAULT_FALLBACK_ENTRY.id);
  const [isPreparing, setIsPreparing] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mode, setMode] = useState<'mastered' | 'original'>('mastered');
  const [loudnessMatch, setLoudnessMatch] = useState(false);
  const [progress, setProgress] = useState(0);
  const [beforeStats, setBeforeStats] = useState<AudioAnalysis | null>(null);
  const [afterStats, setAfterStats] = useState<AudioAnalysis | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<CrossfadeAudioController | null>(null);
  const bufferCacheRef = useRef<Record<string, LoadedDemoBuffers>>({});
  const originalRef = useRef<AudioBuffer | null>(null);
  const masteredRef = useRef<AudioBuffer | null>(null);
  const offsetRef = useRef(0);
  const rafRef = useRef(0);

  const decodePairFromUrls = async (
    unmasteredUrl: string,
    masteredUrl: string
  ): Promise<{ raw: AudioBuffer; mastered: AudioBuffer } | null> => {
    try {
      const [rawRes, masterRes] = await Promise.all([fetch(unmasteredUrl), fetch(masteredUrl)]);
      const rawCt = rawRes.headers.get('content-type') || '';
      const masCt = masterRes.headers.get('content-type') || '';
      if (!rawRes.ok || !masterRes.ok || !rawCt.startsWith('audio/') || !masCt.startsWith('audio/')) {
        return null;
      }
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const decodeCtx = new Ctx();
      try {
        const [rawAb, masAb] = await Promise.all([rawRes.arrayBuffer(), masterRes.arrayBuffer()]);
        const raw = await decodeCtx.decodeAudioData(rawAb);
        const mastered = await decodeCtx.decodeAudioData(masAb);
        return { raw, mastered };
      } finally {
        decodeCtx.close().catch(() => {});
      }
    } catch {
      return null;
    }
  };

  const loadTrackEntry = async (entry: DemoTrackEntry): Promise<LoadedDemoBuffers> => {
    const cached = bufferCacheRef.current[entry.id];
    if (cached) return cached;

    let pair = await decodePairFromUrls(entry.unmasteredUrl, entry.masteredUrl);
    if (!pair) {
      const raw = generateAfrobeatsDemoBuffer(44100);
      const settings = createBaseMasteringSettings(Genre.AFROBEATS);
      const mastered = await processAudio(raw, settings);
      pair = { raw, mastered };
    }

    const loaded: LoadedDemoBuffers = {
      original: pair.raw,
      mastered: pair.mastered,
      beforeStats: analyzeAudioBuffer(pair.raw),
      afterStats: analyzeAudioBuffer(pair.mastered),
    };
    bufferCacheRef.current[entry.id] = loaded;
    return loaded;
  };

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        let manifestEntries: DemoTrackEntry[] = [DEFAULT_FALLBACK_ENTRY];
        try {
          const manifestRes = await fetch('/demo/manifest.json');
          const ct = manifestRes.headers.get('content-type') || '';
          if (manifestRes.ok && ct.includes('application/json')) {
            const parsed = (await manifestRes.json()) as { tracks?: DemoTrackEntry[] };
            if (Array.isArray(parsed?.tracks) && parsed.tracks.length > 0) {
              manifestEntries = parsed.tracks;
            }
          }
        } catch {
          // No multi-track demo manifest yet; fall back to single /demo/unmastered.mp3 + /demo/mastered.mp3
        }

        const firstEntry = manifestEntries[0];
        const loaded = await loadTrackEntry(firstEntry);
        if (!active) return;

        setTracks(manifestEntries);
        setActiveTrackId(firstEntry.id);
        originalRef.current = loaded.original;
        masteredRef.current = loaded.mastered;
        setBeforeStats(loaded.beforeStats);
        setAfterStats(loaded.afterStats);
      } catch (err) {
        console.error('Demo synthesis failed:', err);
      } finally {
        if (active) setIsPreparing(false);
      }
    };
    init();

    return () => {
      active = false;
      cancelAnimationFrame(rafRef.current);
      playerRef.current?.dispose();
      playerRef.current = null;
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const computeGainForMode = (
    targetMode: 'mastered' | 'original',
    match: boolean,
    before = beforeStats,
    after = afterStats
  ) => {
    if (!match || !before || !after) return 1.0;
    if (targetMode === 'mastered') {
      const diffDb = before.integratedLufs - after.integratedLufs;
      return Math.pow(10, Math.max(-24, Math.min(0, diffDb)) / 20);
    }
    return 1.0;
  };

  const ensurePlayer = () => {
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      playerRef.current = new CrossfadeAudioController(ctx, ctx.destination);
    }
    return playerRef.current!;
  };

  const startPlayback = (
    startOffset: number,
    targetMode: 'mastered' | 'original',
    match: boolean,
    before = beforeStats,
    after = afterStats
  ) => {
    const buffer = targetMode === 'mastered' ? masteredRef.current : originalRef.current;
    if (!buffer) return;

    const player = ensurePlayer();
    const safeOffset = player.startOrCrossfade({
      buffer,
      offsetSec: startOffset,
      targetGain: computeGainForMode(targetMode, match, before, after),
      loop: true,
      fadeSec: CROSSFADE_DURATION_SEC,
    });

    offsetRef.current = safeOffset;
    setIsPlaying(true);

    cancelAnimationFrame(rafRef.current);
    const tick = () => {
      if (!playerRef.current || !playerRef.current.playing || !buffer) return;
      const elapsed = playerRef.current.getCurrentPosition();
      offsetRef.current = elapsed;
      setProgress(elapsed / buffer.duration);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const stopPlayback = () => {
    cancelAnimationFrame(rafRef.current);
    if (playerRef.current) {
      offsetRef.current = playerRef.current.stop(false, CROSSFADE_DURATION_SEC);
    }
    setIsPlaying(false);
  };

  const handleTogglePlay = () => {
    if (isPlaying) stopPlayback();
    else startPlayback(offsetRef.current, mode, loudnessMatch);
  };

  const handleSwitchMode = (nextMode: 'mastered' | 'original') => {
    setMode(nextMode);
    if (isPlaying) {
      const livePos = playerRef.current ? playerRef.current.getCurrentPosition() : offsetRef.current;
      offsetRef.current = livePos;
      startPlayback(livePos, nextMode, loudnessMatch);
    }
  };

  const handleSelectTrack = async (entry: DemoTrackEntry) => {
    if (entry.id === activeTrackId) return;
    const wasPlaying = isPlaying;
    setIsPreparing(true);
    setActiveTrackId(entry.id);
    try {
      const loaded = await loadTrackEntry(entry);
      originalRef.current = loaded.original;
      masteredRef.current = loaded.mastered;
      setBeforeStats(loaded.beforeStats);
      setAfterStats(loaded.afterStats);
      offsetRef.current = 0;
      setProgress(0);
      if (wasPlaying) {
        startPlayback(0, mode, loudnessMatch, loaded.beforeStats, loaded.afterStats);
      }
    } finally {
      setIsPreparing(false);
    }
  };

  const handleToggleMatch = () => {
    const next = !loudnessMatch;
    setLoudnessMatch(next);
    if (isPlaying && playerRef.current) {
      playerRef.current.setTargetGain(computeGainForMode(mode, next), CROSSFADE_DURATION_SEC);
    }
  };

  const handleSeek = (ratio: number) => {
    const dur = originalRef.current?.duration || 1;
    offsetRef.current = ratio * dur;
    setProgress(ratio);
    if (isPlaying) startPlayback(offsetRef.current, mode, loudnessMatch);
  };

  const activeEntry = tracks.find((t) => t.id === activeTrackId) || tracks[0];
  const activeBuffer = mode === 'mastered' ? masteredRef.current : originalRef.current;

  return (
    <div className="studio-panel rounded-xl p-5 sm:p-6">
      {tracks.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-3 border-b border-hairline">
          {tracks.map((entry) => {
            const active = entry.id === activeEntry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => handleSelectTrack(entry)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#141413] text-white'
                    : 'bg-surface border border-hairline text-stone-600 hover:text-[#141413]'
                }`}
              >
                {entry.title}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            disabled={isPreparing}
            onClick={handleTogglePlay}
            className="w-11 h-11 rounded-full bg-[#141413] hover:bg-primary text-white flex items-center justify-center transition-colors active:translate-y-px disabled:opacity-40 cursor-pointer shrink-0"
            aria-label={isPlaying ? 'Pause demo' : 'Play demo'}
          >
            {isPlaying ? <IconPause className="w-4 h-4" /> : <IconPlay className="w-4 h-4 ml-0.5" />}
          </button>
          <div>
            <p className="text-base font-heading font-semibold text-[#141413] tracking-tight">
              {activeEntry.title}
            </p>
            <p className="text-xs text-stone-500">{activeEntry.subtitle}</p>
          </div>
        </div>

        {/* Before / After Toggle (Zero-Click 10 ms Crossfade) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-surface border border-hairline p-1">
            <button
              type="button"
              onClick={() => handleSwitchMode('original')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mode === 'original'
                  ? 'bg-white text-[#141413] shadow-xs'
                  : 'text-stone-600 hover:text-[#141413]'
              }`}
            >
              Before
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('mastered')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                mode === 'mastered'
                  ? 'bg-[#141413] text-white shadow-xs'
                  : 'text-stone-600 hover:text-[#141413]'
              }`}
            >
              After
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleMatch}
            title="Keep both versions at the same volume so you hear the real clarity"
            className={`px-3 py-2 rounded-lg text-xs border transition-colors cursor-pointer ${
              loudnessMatch
                ? 'bg-primary-muted border-primary/40 text-primary font-medium'
                : 'bg-white border-hairline text-stone-600 hover:text-[#141413]'
            }`}
          >
            Match Volume {loudnessMatch ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {/* Matte Black OLED Waveform Screen */}
      <div className="studio-screen rounded-lg p-2.5">
        {isPreparing ? (
          <div className="h-[112px] flex items-center justify-center gap-2.5 text-xs text-stone-300">
            <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            Loading demo...
          </div>
        ) : (
          <WaveformCanvas
            buffer={activeBuffer}
            progress={progress}
            onSeek={handleSeek}
            accentColor={mode === 'mastered' ? '#e85d2a' : '#a8a29e'}
            height={112}
          />
        )}
      </div>
    </div>
  );
};

export default DemoAudioPlayer;
