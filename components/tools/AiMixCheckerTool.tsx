import React, { useState } from 'react';
import { AudioAnalysis } from '../../types';
import { analyzeAudioBuffer } from '../../services/audioAnalysisService';
import {
  MixDoctorResult,
  applyMixDoctorPlanToSettings,
  runMixDoctorAnalysis,
} from '../../services/mixDoctorClient';
import { useAppContext } from '../../contexts/AppContext';
import ToolAudioDropzone, { LoadedToolAudio } from './ToolAudioDropzone';
import Button from '../Button';
import { IconArrowRight, IconCheckCircle, IconAlertTriangle } from '../../constants';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const AiMixCheckerTool: React.FC = () => {
  const { masteringSettings, handoffTrackToStudio, openTool } = useAppContext();
  const [loaded, setLoaded] = useState<LoadedToolAudio | null>(null);
  const [analysis, setAnalysis] = useState<AudioAnalysis | null>(null);
  const [doctor, setDoctor] = useState<MixDoctorResult | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleAudioReady = async (audio: LoadedToolAudio) => {
    setIsBusy(true);
    try {
      const dsp = analyzeAudioBuffer(audio.buffer);
      setLoaded(audio);
      setAnalysis(dsp);
      const report = await runMixDoctorAnalysis(audio.buffer, dsp, audio.name);
      setDoctor(report);
    } finally {
      setIsBusy(false);
    }
  };

  const handleAutoFixAndMaster = () => {
    if (!loaded || !analysis || !doctor) return;
    const tuned = applyMixDoctorPlanToSettings(masteringSettings, doctor, analysis);
    handoffTrackToStudio({
      file: loaded.file,
      name: loaded.name,
      sizeBytes: loaded.sizeBytes,
      buffer: loaded.buffer,
      analysis,
      isDemo: loaded.isDemo,
      settingsOverride: tuned,
    });
  };

  const needsDenoise = Boolean(
    doctor?.preMasterActions.some((a) => a.id === 'denoise_bedroom')
  );

  return (
    <div className="space-y-8">
      {/* Intro */}
      <div className="space-y-2.5">
        <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
          AI Mix Doctor · Honest Plain-English Feedback
        </span>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-[#141413] tracking-tight leading-tight">
          Is My Song Ready to Master?
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-2xl leading-relaxed">
          Drop your rough mix or beat before mastering. Afromaster measures your exact loudness, bass phase, headroom, and noise floor, then gives you a clear readiness score and plain-English engineering feedback.
        </p>
      </div>

      <ToolAudioDropzone
        ctaLabel={loaded ? `Checked: ${loaded.name} (Click to check another mix)` : 'Drop your unmastered mix to get a free readiness score'}
        helperText="Combines exact browser DSP measurements with server-side Mix Doctor analysis."
        isBusy={isBusy}
        busyLabel="Listening to your song and diagnosing mix health..."
        onAudioReady={handleAudioReady}
      />

      {doctor && analysis && loaded && (
        <div className="space-y-6 animate-studio-in">
          <div className="studio-panel rounded-2xl p-5 sm:p-7 space-y-6">
            {/* Score Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-6 border-b border-hairline">
              <div className="flex items-center gap-4">
                <div
                  className={`w-20 h-20 rounded-2xl flex flex-col items-center justify-center border shrink-0 ${
                    doctor.readinessScore >= 80
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : doctor.readinessScore >= 58
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  <span className="text-3xl font-heading font-extrabold tabular-nums leading-none">
                    {doctor.readinessScore}
                  </span>
                  <span className="text-[10px] font-mono uppercase mt-1">/ 100</span>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="text-xs font-mono uppercase tracking-wider text-stone-500">
                      {doctor.analysisMode === 'gemini_audio'
                        ? 'Gemini Audio + DSP Verified'
                        : 'Studio DSP Verified'}
                    </span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-surface border border-hairline text-[#141413]">
                      {doctor.detectedGenre}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-heading font-bold text-[#141413]">
                    {doctor.readinessVerdict === 'ready'
                      ? 'Ready to Master'
                      : doctor.readinessVerdict === 'fix_recommended'
                        ? 'Ready with Quick Pre-Master Fixes'
                        : 'Fix a Few Mix Issues First'}
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Loudest chorus drop around {formatSec(doctor.chorusDropSec)} · Suggested target:{' '}
                    {doctor.recommendedLoudness}
                  </p>
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                onClick={handleAutoFixAndMaster}
                rightIcon={<IconArrowRight className="w-4 h-4" />}
              >
                Auto-Fix &amp; Master Now
              </Button>
            </div>

            {/* Plain-English Artist Feedback */}
            <div className="space-y-3">
              <h3 className="text-xs font-mono uppercase tracking-wider text-stone-500">
                Engineer Notes on Your Song
              </h3>
              <div className="space-y-2.5">
                {doctor.artistFeedback.map((line, i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-white border border-hairline p-4 text-sm text-stone-800 leading-relaxed flex items-start gap-3"
                  >
                    <IconCheckCircle className="w-4 h-4 text-[#141413] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Safe Pre-Master Action Plan */}
            {doctor.preMasterActions.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-mono uppercase tracking-wider text-stone-500">
                  What Afromaster Will Fix Before Mastering ({doctor.preMasterActions.length})
                </h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  {doctor.preMasterActions.map((action) => (
                    <div
                      key={action.id}
                      className="rounded-xl bg-surface/70 border border-hairline p-4 space-y-1"
                    >
                      <div className="flex items-center gap-2">
                        <IconAlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <p className="text-xs font-semibold text-[#141413]">{action.label}</p>
                      </div>
                      <p className="text-xs text-stone-600 leading-relaxed">{action.reason}</p>
                    </div>
                  ))}
                </div>

                {needsDenoise && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-amber-900">
                      <strong>Tip:</strong> Because audible room or mic noise was detected, cleaning the audio first with our free Bedroom Noise Remover gives you a noticeably cleaner master.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openTool('remove-noise')}
                    >
                      Open Noise Remover
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Quick Snapshot Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="studio-inset rounded-xl p-3.5">
                <p className="text-[11px] font-mono text-stone-500 uppercase">Input Loudness</p>
                <p className="text-lg font-heading font-bold text-[#141413] tabular-nums">
                  {doctor.metricsSummary.integratedLufs.toFixed(1)} LUFS
                </p>
              </div>
              <div className="studio-inset rounded-xl p-3.5">
                <p className="text-[11px] font-mono text-stone-500 uppercase">True Peak</p>
                <p className="text-lg font-heading font-bold text-[#141413] tabular-nums">
                  {doctor.metricsSummary.truePeakDb.toFixed(1)} dBTP
                </p>
              </div>
              <div className="studio-inset rounded-xl p-3.5">
                <p className="text-[11px] font-mono text-stone-500 uppercase">Noise Floor</p>
                <p className="text-lg font-heading font-bold text-[#141413] tabular-nums">
                  {doctor.metricsSummary.noiseFloorDb.toFixed(0)} dBFS
                </p>
              </div>
              <div className="studio-inset rounded-xl p-3.5">
                <p className="text-[11px] font-mono text-stone-500 uppercase">Vocal Balance</p>
                <p className="text-lg font-heading font-bold text-[#141413] capitalize">
                  {doctor.vocalBalance}
                </p>
              </div>
            </div>

            {/* Bottom Studio Handoff */}
            <div className="rounded-xl bg-[#141413] text-[#f6f4ef] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm sm:text-base font-heading font-bold">
                  Apply these exact fixes and hear 3 finished masters for free
                </p>
                <p className="text-xs text-stone-300 mt-1">
                  Recommended profile: {doctor.detectedGenre} · {doctor.recommendedTone} tone · {doctor.recommendedLoudness}
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoFixAndMaster}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#f6f4ef] hover:bg-white text-[#141413] font-semibold text-sm transition-colors cursor-pointer shrink-0"
              >
                <span>Auto-Fix &amp; Master</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AiMixCheckerTool;
