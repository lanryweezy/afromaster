import React, { useState, useRef, useEffect } from 'react';
import {
  HumFrequency,
  NoiseRemovalMode,
  NoiseRemovalResult,
  removeBedroomNoise,
} from '../../services/noiseRemovalService';
import { analyzeAudioBuffer } from '../../services/audioAnalysisService';
import { encodeWAV } from '../../utils/wavEncoder';
import { useAppContext } from '../../contexts/AppContext';
import ToolAudioDropzone, { LoadedToolAudio } from './ToolAudioDropzone';
import Button from '../Button';
import {
  IconArrowRight,
  IconCheckCircle,
  IconDownload,
  IconPlay,
  IconPause,
} from '../../constants';

const NoiseRemoverTool: React.FC = () => {
  const { handoffTrackToStudio } = useAppContext();
  const [loaded, setLoaded] = useState<LoadedToolAudio | null>(null);
  const [mode, setMode] = useState<NoiseRemovalMode>('vocal');
  const [strength, setStrength] = useState<number>(68);
  const [humFrequency, setHumFrequency] = useState<HumFrequency>('50hz');
  const [rumbleFilter, setRumbleFilter] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressStage, setProgressStage] = useState('');
  const [result, setResult] = useState<NoiseRemovalResult | null>(null);

  // Synchronized Before/After Audition Player
  const [listenMode, setListenMode] = useState<'clean' | 'original'>('clean');
  const [isPlaying, setIsPlaying] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const offsetRef = useRef(0);
  const startedAtRef = useRef(0);

  const stopPlayback = () => {
    if (sourceRef.current) {
      sourceRef.current.onended = null;
      try {
        sourceRef.current.stop();
      } catch {}
      sourceRef.current = null;
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const startPlayback = (targetMode: 'clean' | 'original', startSec: number) => {
    const buffer = targetMode === 'clean' ? result?.buffer : loaded?.buffer;
    if (!buffer) return;

    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new Ctx();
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
    src.connect(ctx.destination);
    const safeOffset = Math.max(0, Math.min(buffer.duration - 0.05, startSec));
    src.start(0, safeOffset);
    startedAtRef.current = ctx.currentTime - safeOffset;
    sourceRef.current = src;
    setIsPlaying(true);

    src.onended = () => {
      offsetRef.current = 0;
      setIsPlaying(false);
    };
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      if (audioCtxRef.current) {
        offsetRef.current = Math.max(0, audioCtxRef.current.currentTime - startedAtRef.current);
      }
      stopPlayback();
    } else {
      startPlayback(listenMode, offsetRef.current);
    }
  };

  const handleSwitchListen = (next: 'clean' | 'original') => {
    setListenMode(next);
    if (isPlaying && audioCtxRef.current) {
      const curPos = Math.max(0, audioCtxRef.current.currentTime - startedAtRef.current);
      offsetRef.current = curPos;
      startPlayback(next, curPos);
    }
  };

  const runDenoise = async (
    audio: LoadedToolAudio,
    nextMode = mode,
    nextStrength = strength,
    nextHum = humFrequency,
    nextRumble = rumbleFilter
  ) => {
    stopPlayback();
    offsetRef.current = 0;
    setIsProcessing(true);
    setProgressStage('Initializing browser noise engine...');
    try {
      const res = await removeBedroomNoise(audio.buffer, {
        mode: nextMode,
        strength: nextStrength,
        humFrequency: nextHum,
        rumbleFilter: nextRumble,
        onProgress: (stage) => setProgressStage(stage),
      });
      setLoaded(audio);
      setResult(res);
      setListenMode('clean');
    } finally {
      setIsProcessing(false);
      setProgressStage('');
    }
  };

  const handleDownloadCleanWav = () => {
    if (!result || !loaded) return;
    const blob = encodeWAV(result.buffer, 24);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const baseName = loaded.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `${baseName}_Cleaned_24bit.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const handleSendCleanToMaster = () => {
    if (!result || !loaded) return;
    stopPlayback();
    const cleanAnalysis = analyzeAudioBuffer(result.buffer);
    const cleanName = loaded.name.replace(/\.[^/.]+$/, '') + '_Cleaned.wav';
    handoffTrackToStudio({
      name: cleanName,
      buffer: result.buffer,
      analysis: cleanAnalysis,
      isDemo: loaded.isDemo,
    });
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
          DeepFilterNet3 WASM · 100% Browser-Based
        </span>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-[#141413] tracking-tight leading-tight">
          Free Bedroom Noise Remover
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-2xl leading-relaxed">
          Strip fan hum, AC hiss, generator buzz (50 Hz / 60 Hz), and mic static from bedroom vocals or rough mixes right in your browser before mastering, so loudness boosting never brings up room noise.
        </p>
      </div>

      {/* Controls Card */}
      <div className="studio-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="grid md:grid-cols-3 gap-4">
          {/* Audio Type */}
          <div className="space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
              Recording type
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'vocal', label: 'Vocals / Voice', desc: 'DeepFilterNet3 WASM' },
                  { id: 'full-mix', label: 'Full Song', desc: 'Keeps drums crisp' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    mode === opt.id
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-white border-hairline text-[#141413] hover:border-stone-400'
                  }`}
                >
                  <p className="text-xs font-semibold">{opt.label}</p>
                  <p
                    className={`text-[10px] mt-0.5 ${
                      mode === opt.id ? 'text-stone-300' : 'text-stone-500'
                    }`}
                  >
                    {opt.desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Strength */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
                Cleanup strength
              </p>
              <span className="text-xs font-mono font-semibold text-[#141413] tabular-nums">
                {strength}%
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="w-full accent-[#141413] cursor-pointer"
              aria-label="Noise removal strength"
            />
            <div className="flex justify-between text-[10px] font-mono text-stone-400">
              <span>Gentle</span>
              <span>Studio</span>
              <span>Heavy</span>
            </div>
          </div>

          {/* Hum & Rumble */}
          <div className="space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
              Electrical hum &amp; rumble
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: '50hz', label: '50 Hz (NG/UK/EU)' },
                  { id: '60hz', label: '60 Hz (US)' },
                  { id: 'off', label: 'Hum Off' },
                ] as const
              ).map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setHumFrequency(h.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                    humFrequency === h.id
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-white border-hairline text-stone-600 hover:border-stone-400'
                  }`}
                >
                  {h.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRumbleFilter((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                  rumbleFilter
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-white border-hairline text-stone-500'
                }`}
              >
                Sub Rumble: {rumbleFilter ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </div>

        {loaded && (
          <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-stone-500">
              Changed strength or hum setting? Re-run cleanup on <strong>{loaded.name}</strong>.
            </span>
            <Button
              size="sm"
              variant="secondary"
              isLoading={isProcessing}
              onClick={() => runDenoise(loaded, mode, strength, humFrequency, rumbleFilter)}
            >
              Re-Apply Cleanup
            </Button>
          </div>
        )}
      </div>

      {/* Dropzone */}
      <ToolAudioDropzone
        ctaLabel={
          loaded
            ? `Loaded: ${loaded.name} (Click to clean another recording)`
            : 'Drop your noisy vocal or song to clean it for free'
        }
        helperText="Processed privately on your device. Download a clean 24-bit WAV for free or send straight into Afromaster Studio."
        isBusy={isProcessing}
        busyLabel={progressStage || 'Removing background noise...'}
        onAudioReady={(audio) => runDenoise(audio, mode, strength, humFrequency, rumbleFilter)}
      />

      {/* Result Audition & Export */}
      {result && loaded && (
        <div className="studio-panel rounded-2xl p-5 sm:p-7 space-y-6 animate-studio-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-hairline">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-700 font-semibold">
                  <IconCheckCircle className="w-4 h-4" />
                  Cleaned successfully
                </span>
                <span className="px-2 py-0.5 rounded bg-surface border border-hairline text-[10px] font-mono text-stone-600 uppercase">
                  {result.engineUsed === 'deepfilternet3-wasm'
                    ? 'DeepFilterNet3 WASM'
                    : 'Spectral Wiener DSP'}
                </span>
              </div>
              <p className="text-sm text-stone-700">
                Noise floor dropped from{' '}
                <strong className="font-mono">{result.beforeNoiseFloorDb.toFixed(1)} dBFS</strong> to{' '}
                <strong className="font-mono">{result.afterNoiseFloorDb.toFixed(1)} dBFS</strong>
                {result.noiseReducedDb > 0 ? ` (-${result.noiseReducedDb.toFixed(1)} dB quieter)` : ''}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<IconDownload className="w-4 h-4" />}
                onClick={handleDownloadCleanWav}
              >
                Download Clean WAV (Free)
              </Button>
              <Button
                variant="primary"
                size="sm"
                rightIcon={<IconArrowRight className="w-4 h-4" />}
                onClick={handleSendCleanToMaster}
              >
                Master Clean Audio
              </Button>
            </div>
          </div>

          {/* Instant Before / After Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-hairline rounded-xl p-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="w-11 h-11 rounded-full bg-[#141413] hover:bg-stone-800 text-white flex items-center justify-center cursor-pointer transition-colors"
                aria-label={isPlaying ? 'Pause comparison' : 'Play comparison'}
              >
                {isPlaying ? <IconPause className="w-5 h-5" /> : <IconPlay className="w-5 h-5 ml-0.5" />}
              </button>
              <div>
                <p className="text-sm font-semibold text-[#141413]">
                  Audition Before vs. After
                </p>
                <p className="text-xs text-stone-500">
                  Switch live during playback to verify vocal clarity.
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-lg bg-surface border border-hairline p-1">
              <button
                type="button"
                onClick={() => handleSwitchListen('original')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  listenMode === 'original'
                    ? 'bg-[#141413] text-white'
                    : 'text-stone-600 hover:text-[#141413]'
                }`}
              >
                Before (Noisy)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchListen('clean')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  listenMode === 'clean'
                    ? 'bg-[#141413] text-white'
                    : 'text-stone-600 hover:text-[#141413]'
                }`}
              >
                After (Clean)
              </button>
            </div>
          </div>

          {/* Direct Studio Funnel */}
          <div className="rounded-xl bg-[#141413] text-[#f6f4ef] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm sm:text-base font-heading font-bold">
                Ready to master this clean version for Spotify and Apple Music?
              </p>
              <p className="text-xs text-stone-300 mt-1">
                We pass your cleaned audio straight into Afromaster Studio so you do not have to re-upload.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSendCleanToMaster}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#f6f4ef] hover:bg-white text-[#141413] font-semibold text-sm transition-colors cursor-pointer shrink-0"
            >
              <span>Master Clean Track</span>
              <IconArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NoiseRemoverTool;
