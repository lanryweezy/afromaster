import React, { useState, useEffect, useRef } from 'react';
import { processAudio, analyzeAudioBuffer } from '../services/audioProcessingService';
import { createBaseMasteringSettings } from '../services/masteringPresets';
import { generateAfrobeatsDemoBuffer } from '../utils/demoTrackGenerator';
import { AudioAnalysis, Genre } from '../types';
import { IconPlay, IconPause } from '../constants';
import WaveformCanvas from './WaveformCanvas';

const DemoAudioPlayer: React.FC = () => {
  const [isPreparing, setIsPreparing] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [mode, setMode] = useState<'mastered' | 'original'>('mastered');
  const [loudnessMatch, setLoudnessMatch] = useState(false);
  const [progress, setProgress] = useState(0);
  const [beforeStats, setBeforeStats] = useState<AudioAnalysis | null>(null);
  const [afterStats, setAfterStats] = useState<AudioAnalysis | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const originalRef = useRef<AudioBuffer | null>(null);
  const masteredRef = useRef<AudioBuffer | null>(null);
  const offsetRef = useRef(0);
  const startedAtRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        let raw: AudioBuffer | null = null;
        let mastered: AudioBuffer | null = null;

        // If real studio before/after files are dropped into public/demo/, load them automatically
        try {
          const [rawRes, masterRes] = await Promise.all([
            fetch('/demo/unmastered.mp3'),
            fetch('/demo/mastered.mp3'),
          ]);
          const rawCt = rawRes.headers.get('content-type') || '';
          const masCt = masterRes.headers.get('content-type') || '';
          if (rawRes.ok && masterRes.ok && rawCt.startsWith('audio/') && masCt.startsWith('audio/')) {
            const Ctx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const decodeCtx = new Ctx();
            try {
              const [rawAb, masAb] = await Promise.all([
                rawRes.arrayBuffer(),
                masterRes.arrayBuffer(),
              ]);
              raw = await decodeCtx.decodeAudioData(rawAb);
              mastered = await decodeCtx.decodeAudioData(masAb);
            } finally {
              decodeCtx.close().catch(() => {});
            }
          }
        } catch {
          // Real demo audio not uploaded yet; use studio Afrobeats synthesis fallback below
        }

        if (!raw || !mastered) {
          raw = generateAfrobeatsDemoBuffer(44100);
          const settings = createBaseMasteringSettings(Genre.AFROBEATS);
          mastered = await processAudio(raw, settings);
        }

        const before = analyzeAudioBuffer(raw);
        const after = analyzeAudioBuffer(mastered);

        if (!active) return;
        originalRef.current = raw;
        masteredRef.current = mastered;
        setBeforeStats(before);
        setAfterStats(after);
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
      try {
        sourceRef.current?.stop();
      } catch {}
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const computeGainForMode = (targetMode: 'mastered' | 'original', match: boolean) => {
    if (!match || !beforeStats || !afterStats) return 1.0;
    if (targetMode === 'mastered') {
      const diffDb = beforeStats.integratedLufs - afterStats.integratedLufs;
      return Math.pow(10, Math.max(-24, Math.min(0, diffDb)) / 20);
    }
    return 1.0;
  };

  const startPlayback = (startOffset: number, targetMode: 'mastered' | 'original', match: boolean) => {
    const buffer = targetMode === 'mastered' ? masteredRef.current : originalRef.current;
    if (!buffer) return;

    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new Ctx();
      gainRef.current = audioCtxRef.current.createGain();
      gainRef.current.connect(audioCtxRef.current.destination);
    }

    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') ctx.resume();

    if (sourceRef.current) {
      sourceRef.current.onended = null;
      try {
        sourceRef.current.stop();
      } catch {}
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    if (gainRef.current) {
      gainRef.current.gain.setTargetAtTime(computeGainForMode(targetMode, match), ctx.currentTime, 0.015);
      src.connect(gainRef.current);
    } else {
      src.connect(ctx.destination);
    }

    const safeOffset = ((startOffset % buffer.duration) + buffer.duration) % buffer.duration;
    src.start(0, safeOffset);
    sourceRef.current = src;
    startedAtRef.current = ctx.currentTime - safeOffset;
    setIsPlaying(true);

    cancelAnimationFrame(rafRef.current);
    const tick = () => {
      if (!audioCtxRef.current || !buffer) return;
      const elapsed = (audioCtxRef.current.currentTime - startedAtRef.current) % buffer.duration;
      offsetRef.current = elapsed;
      setProgress(elapsed / buffer.duration);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const stopPlayback = () => {
    cancelAnimationFrame(rafRef.current);
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
      } catch {}
      sourceRef.current = null;
    }
    setIsPlaying(false);
  };

  const handleTogglePlay = () => {
    if (isPlaying) stopPlayback();
    else startPlayback(offsetRef.current, mode, loudnessMatch);
  };

  const handleSwitchMode = (nextMode: 'mastered' | 'original') => {
    setMode(nextMode);
    if (isPlaying) startPlayback(offsetRef.current, nextMode, loudnessMatch);
  };

  const handleToggleMatch = () => {
    const next = !loudnessMatch;
    setLoudnessMatch(next);
    if (isPlaying && gainRef.current && audioCtxRef.current) {
      gainRef.current.gain.setTargetAtTime(computeGainForMode(mode, next), audioCtxRef.current.currentTime, 0.02);
    }
  };

  const handleSeek = (ratio: number) => {
    const dur = originalRef.current?.duration || 1;
    offsetRef.current = ratio * dur;
    setProgress(ratio);
    if (isPlaying) startPlayback(offsetRef.current, mode, loudnessMatch);
  };

  const activeBuffer = mode === 'mastered' ? masteredRef.current : originalRef.current;
  const activeStats = mode === 'mastered' ? afterStats : beforeStats;

  return (
    <div className="studio-panel rounded-xl p-5 sm:p-6">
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
              Lagos Bounce
            </p>
            <p className="text-xs text-stone-500">
              Afrobeats demo track
            </p>
          </div>
        </div>

        {/* Before / After Toggle */}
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
