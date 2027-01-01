import React, { useState } from 'react';
import { analyzeAudioBuffer } from '../../services/audioAnalysisService';
import { analyzeBpmAndKey, BpmKeyResult } from '../../services/bpmKeyService';
import { useAppContext } from '../../contexts/AppContext';
import ToolAudioDropzone, { LoadedToolAudio } from './ToolAudioDropzone';
import Button from '../Button';
import { IconArrowRight, IconCheckCircle } from '../../constants';

const PITCH_CLASSES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const BpmKeyFinderTool: React.FC = () => {
  const { handoffTrackToStudio } = useAppContext();
  const [loaded, setLoaded] = useState<LoadedToolAudio | null>(null);
  const [result, setResult] = useState<BpmKeyResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleAudioReady = (audio: LoadedToolAudio) => {
    setIsAnalyzing(true);
    setTimeout(() => {
      try {
        const res = analyzeBpmAndKey(audio.buffer);
        setLoaded(audio);
        setResult(res);
      } finally {
        setIsAnalyzing(false);
      }
    }, 20);
  };

  const handleCopySummary = async () => {
    if (!result || !loaded) return;
    const summary = `${loaded.name} | ${result.bpm} BPM | ${result.key} (Camelot ${result.camelot})`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
      }
    } catch {
      // Ignore clipboard restrictions
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleMasterNow = () => {
    if (!loaded) return;
    const analysis = analyzeAudioBuffer(loaded.buffer);
    handoffTrackToStudio({
      file: loaded.file,
      name: loaded.name,
      sizeBytes: loaded.sizeBytes,
      buffer: loaded.buffer,
      analysis,
      isDemo: loaded.isDemo,
    });
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2.5">
        <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
          Free Producer Tool · Auto-Tune &amp; DJ Ready
        </span>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-[#141413] tracking-tight leading-tight">
          Free BPM &amp; Musical Key Finder
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-2xl leading-relaxed">
          Detect exact tempo (BPM), musical key, scale, and Camelot DJ wheel notation for beats, vocals, or full Afrobeats and Amapiano songs directly in your browser.
        </p>
      </div>

      <ToolAudioDropzone
        ctaLabel={loaded ? `Analyzed: ${loaded.name} (Click to scan another song)` : 'Drop any beat or song to detect BPM & Key'}
        helperText="Runs locally at zero cost. Great for Auto-Tune setup, FL Studio tempo sync, and DJ crates."
        isBusy={isAnalyzing}
        busyLabel="Detecting tempo and musical key..."
        onAudioReady={handleAudioReady}
      />

      {result && loaded && (
        <div className="space-y-6 animate-studio-in">
          <div className="studio-panel rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-hairline">
              <div>
                <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
                  Analysis Result · {loaded.name}
                </p>
                <p className="text-sm text-stone-700 mt-0.5">
                  Ready for Auto-Tune, FL Studio, Logic Pro, and Serato/Rekordbox.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={handleCopySummary}>
                  {copied ? 'Copied BPM & Key' : 'Copy BPM & Key'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleMasterNow}
                  rightIcon={<IconArrowRight className="w-3.5 h-3.5" />}
                >
                  Master Track
                </Button>
              </div>
            </div>

            {/* Big BPM / Key / Camelot Cards */}
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="studio-inset rounded-xl p-5">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">Tempo</p>
                <p className="text-4xl font-heading font-extrabold text-[#141413] tabular-nums">
                  {result.bpm}{' '}
                  <span className="text-sm font-mono font-normal text-stone-500">BPM</span>
                </p>
                <p className="text-xs text-stone-500 mt-2 font-mono">
                  Half: {result.halfTimeBpm} · Double: {result.doubleTimeBpm}
                </p>
              </div>

              <div className="studio-inset rounded-xl p-5">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">
                  Musical Key (Auto-Tune)
                </p>
                <p className="text-3xl sm:text-4xl font-heading font-extrabold text-[#141413]">
                  {result.key}
                </p>
                <p className="text-xs text-stone-500 mt-2 font-mono">
                  Relative: {result.relativeKey}
                </p>
              </div>

              <div className="studio-inset rounded-xl p-5">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">
                  Camelot DJ Wheel
                </p>
                <p className="text-4xl font-heading font-extrabold text-primary tabular-nums">
                  {result.camelot}
                </p>
                <p className="text-xs text-stone-500 mt-2 font-mono">
                  Confidence: {result.keyConfidence}%
                </p>
              </div>
            </div>

            {/* Pitch-Class Chroma Profile */}
            <div className="space-y-2.5">
              <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
                Detected Note Energy (Chroma Profile)
              </p>
              <div className="grid grid-cols-12 gap-1.5 items-end h-24 pt-2">
                {result.chromaProfile.map((val, idx) => {
                  const isTonic = PITCH_CLASSES[idx] === result.tonic;
                  return (
                    <div key={PITCH_CLASSES[idx]} className="flex flex-col items-center gap-1.5 h-full justify-end">
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t transition-all ${
                            isTonic ? 'bg-[#141413]' : 'bg-stone-300'
                          }`}
                          style={{ height: `${Math.max(8, Math.round(val * 100))}%` }}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-mono ${
                          isTonic ? 'font-bold text-[#141413]' : 'text-stone-500'
                        }`}
                      >
                        {PITCH_CLASSES[idx]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top 3 Key Candidates */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-stone-500 font-mono">Close matches:</span>
              {result.topKeys.map((cand) => (
                <span
                  key={cand.key}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-hairline text-stone-700 font-mono"
                >
                  <IconCheckCircle className="w-3 h-3 text-emerald-700" />
                  {cand.key} ({cand.camelot})
                </span>
              ))}
            </div>

            {/* Funnel CTA */}
            <div className="rounded-xl bg-[#141413] text-[#f6f4ef] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm sm:text-base font-heading font-bold">
                  Done recording over this {result.bpm} BPM beat?
                </p>
                <p className="text-xs text-stone-300 mt-1">
                  Send your file straight to Afromaster Studio and hear 3 finished masters for free.
                </p>
              </div>
              <button
                type="button"
                onClick={handleMasterNow}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#f6f4ef] hover:bg-white text-[#141413] font-semibold text-sm transition-colors cursor-pointer shrink-0"
              >
                <span>Master This Song</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BpmKeyFinderTool;
