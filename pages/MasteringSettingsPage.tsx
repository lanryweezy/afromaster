import React, { useState, useEffect } from 'react';
import { useAppContext } from '../contexts/AppContext';
import {
  AppPage,
  CuratedReferenceId,
  Genre,
  LoudnessTarget,
  MasteringSettings,
  ProFeatureId,
  TonePreference,
} from '../types';
import {
  GENRE_OPTIONS,
  TONE_PREFERENCE_OPTIONS,
  IconArrowLeft,
  IconArrowRight,
  IconCheckCircle,
  IconLockClosed,
  IconMusicNote,
} from '../constants';
import {
  applyGenreProfile,
  applyMixHealthAutoFix,
} from '../services/masteringPresets';
import { analyzeAudioBuffer } from '../services/audioAnalysisService';
import { decodeAudioFileSafely } from '../services/audioDecoderService';
import {
  CURATED_REFERENCE_LIBRARY,
  CuratedReferenceProfile,
  getCuratedReferenceById,
} from '../services/referenceLibrary';
import {
  MixDoctorResult,
  applyMixDoctorPlanToSettings,
  runMixDoctorAnalysis,
} from '../services/mixDoctorClient';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import FileUpload from '../components/FileUpload';
import ProFeatureGateModal from '../components/ProFeatureGateModal';

const LOUDNESS_CHOICES: Array<{
  id: LoudnessTarget;
  label: string;
  desc: string;
}> = [
  {
    id: LoudnessTarget.STREAMING_STANDARD,
    label: 'Streaming',
    desc: 'Balanced for Spotify & Apple Music',
  },
  {
    id: LoudnessTarget.STREAMING_LOUD,
    label: 'Loud Streaming',
    desc: 'Competitive volume for playlists',
  },
  {
    id: LoudnessTarget.CLUB,
    label: 'Club / DJ',
    desc: 'Maximum punch for big speakers',
  },
];

const STYLE_COPY: Record<TonePreference, { title: string; subtitle: string }> = {
  [TonePreference.BALANCED]: { title: 'Balanced', subtitle: 'Clean & natural' },
  [TonePreference.WARM]: { title: 'Warm', subtitle: 'Rich & smooth' },
  [TonePreference.BRIGHT]: { title: 'Crisp', subtitle: 'Airy & open' },
  [TonePreference.PUNCHY]: { title: 'Punchy', subtitle: 'Forward drums' },
  [TonePreference.VINTAGE]: { title: 'Vintage', subtitle: 'Classic tape warmth' },
};

const LINEAR_PHASE_GENRES = new Set<Genre>([
  Genre.GOSPEL,
  Genre.JAZZ,
  Genre.CLASSICAL,
  Genre.AMBIENT,
  Genre.SPOKEN_WORD,
]);

const MasteringSettingsPage: React.FC = () => {
  const {
    setCurrentPage,
    projectTracks,
    leadTrackId,
    masteringSettings,
    setMasteringSettings,
    hasProAccess,
  } = useAppContext();

  const [showReference, setShowReference] = useState(
    Boolean(masteringSettings.referenceTrackFile || masteringSettings.curatedReferenceId)
  );
  const [refTab, setRefTab] = useState<'upload' | 'curated'>('upload');
  const [isDecodingRef, setIsDecodingRef] = useState(false);
  const [refError, setRefError] = useState<string | null>(null);
  const [gatedFeature, setGatedFeature] = useState<ProFeatureId | null>(null);
  const [mixDoctor, setMixDoctor] = useState<MixDoctorResult | null>(null);
  const [isCheckingMix, setIsCheckingMix] = useState(false);
  const [doctorApplied, setDoctorApplied] = useState(false);

  const leadTrack = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0];
  const canUseCuratedLib = hasProAccess('curated_reference_library');

  useEffect(() => {
    if (projectTracks.length === 0) {
      setCurrentPage(AppPage.UPLOAD);
    }
  }, [projectTracks.length, setCurrentPage]);

  if (!leadTrack) return null;

  const updateSettings = (patch: Partial<MasteringSettings>) => {
    setMasteringSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleRunMixDoctor = async () => {
    if (isCheckingMix) return;
    setIsCheckingMix(true);
    setDoctorApplied(false);
    try {
      const report = await runMixDoctorAnalysis(
        leadTrack.audioBuffer,
        leadTrack.analysis,
        leadTrack.name,
        masteringSettings.genre
      );
      setMixDoctor(report);
    } finally {
      setIsCheckingMix(false);
    }
  };

  const handleApplyDoctorPlan = () => {
    if (!mixDoctor) return;
    setMasteringSettings((prev) =>
      applyMixDoctorPlanToSettings(prev, mixDoctor, leadTrack.analysis)
    );
    setDoctorApplied(true);
  };

  const handleGenreChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const genre = e.target.value as Genre;
    const eqPhaseMode = LINEAR_PHASE_GENRES.has(genre) ? 'linear' : 'minimum';
    setMasteringSettings((prev) => ({
      ...applyGenreProfile(prev, genre),
      eqPhaseMode,
      autoGainStaging: true,
    }));
  };

  const handleReferenceUpload = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setIsDecodingRef(true);
    setRefError(null);
    try {
      const { buffer } = await decodeAudioFileSafely(file);
      const analysis = analyzeAudioBuffer(buffer);
      updateSettings({
        referenceTrackFile: file,
        referenceTrackBuffer: buffer,
        referenceTrackAnalysis: analysis,
        curatedReferenceId: null,
        referenceMatch: {
          ...masteringSettings.referenceMatch,
          matchEq: true,
        },
      });
    } catch (err) {
      setRefError(
        err instanceof Error
          ? err.message
          : 'Could not read that reference file. Try a WAV, MP3, FLAC, or M4A.'
      );
    } finally {
      setIsDecodingRef(false);
    }
  };

  const handleSelectCurated = (profile: CuratedReferenceProfile) => {
    if (!canUseCuratedLib) {
      setGatedFeature('curated_reference_library');
      return;
    }
    const isAlreadyActive = masteringSettings.curatedReferenceId === profile.id;
    if (isAlreadyActive) {
      updateSettings({
        curatedReferenceId: null,
        referenceTrackFile: null,
        referenceTrackBuffer: null,
        referenceTrackAnalysis: null,
      });
      return;
    }
    updateSettings({
      curatedReferenceId: profile.id as CuratedReferenceId,
      referenceTrackFile: null,
      referenceTrackBuffer: null,
      referenceTrackAnalysis: profile.analysis,
      referenceMatch: {
        ...masteringSettings.referenceMatch,
        matchEq: true,
        matchLoudness: true,
        matchDynamics: true,
        matchStereoWidth: true,
      },
    });
  };

  const clearReference = () => {
    updateSettings({
      referenceTrackFile: null,
      referenceTrackBuffer: null,
      referenceTrackAnalysis: null,
      curatedReferenceId: null,
      referenceMatch: {
        ...masteringSettings.referenceMatch,
        matchLoudness: false,
        matchDynamics: false,
        matchStereoWidth: false,
      },
    });
  };

  const handleStartMastering = () => {
    // Silently apply studio best practices under the hood before rendering
    const autoPhase = LINEAR_PHASE_GENRES.has(masteringSettings.genre) ? 'linear' : 'minimum';
    setMasteringSettings((prev) => ({
      ...applyMixHealthAutoFix(prev, leadTrack.analysis),
      autoGainStaging: true,
      eqPhaseMode: autoPhase,
    }));
    setCurrentPage(AppPage.PROCESSING);
  };

  const activeCurated = masteringSettings.curatedReferenceId
    ? getCuratedReferenceById(masteringSettings.curatedReferenceId)
    : undefined;

  return (
    <div className="max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Choose your sound
          </h1>
          <p className="text-sm text-stone-600 mt-1 truncate">
            {projectTracks.length === 1
              ? leadTrack.name
              : `${projectTracks.length} Album Tracks · Lead: ${leadTrack.name}`}
          </p>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setCurrentPage(AppPage.UPLOAD)}
          leftIcon={<IconArrowLeft className="w-4 h-4" />}
          className="self-start sm:self-auto"
        >
          Back
        </Button>
      </div>

      {/* Main Clean Settings Card */}
      <div className="studio-panel rounded-2xl p-5 sm:p-8 space-y-7">
        {/* Compact AI Mix Doctor (Plain-English Mix Check & Safe Auto-Fix) */}
        <div className="rounded-xl bg-surface/75 border border-hairline p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <p className="text-xs font-semibold text-[#141413]">
                AI Mix Check (Optional)
              </p>
              <p className="text-xs text-stone-500">
                Get plain-English feedback on your song and auto-pick the safest mastering settings.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              isLoading={isCheckingMix}
              onClick={handleRunMixDoctor}
            >
              {mixDoctor ? 'Re-Check Mix' : 'Check My Mix'}
            </Button>
          </div>

          {mixDoctor && (
            <div className="pt-3 border-t border-hairline space-y-2.5 animate-studio-in">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-[#141413] text-white font-mono font-semibold">
                    {mixDoctor.readinessScore}/100
                  </span>
                  <span className="font-medium text-[#141413]">
                    Suggested: {mixDoctor.detectedGenre} · {mixDoctor.recommendedTone}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={doctorApplied ? 'secondary' : 'primary'}
                  onClick={handleApplyDoctorPlan}
                >
                  {doctorApplied ? 'Applied to Settings' : 'Apply Suggested Settings'}
                </Button>
              </div>
              <ul className="space-y-1.5">
                {mixDoctor.artistFeedback.slice(0, 2).map((line, idx) => (
                  <li key={idx} className="text-xs text-stone-700 leading-relaxed flex items-start gap-2">
                    <IconCheckCircle className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Genre */}
        <div>
          <Dropdown
            label="Genre"
            name="genre"
            options={GENRE_OPTIONS}
            value={masteringSettings.genre}
            onChange={handleGenreChange}
          />
        </div>

        {/* Loudness */}
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-2.5">
            Loudness
          </p>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {LOUDNESS_CHOICES.map((opt) => {
              const active = masteringSettings.loudnessTarget === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSettings({ loudnessTarget: opt.id })}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
                  }`}
                >
                  <p className={`text-sm font-semibold ${active ? 'text-white' : 'text-[#141413]'}`}>
                    {opt.label}
                  </p>
                  <p className={`text-xs mt-0.5 ${active ? 'text-stone-300' : 'text-stone-500'}`}>
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sound Style */}
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-2.5">
            Style
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {TONE_PREFERENCE_OPTIONS.map((tone) => {
              const active = masteringSettings.tonePreference === tone;
              const copy = STYLE_COPY[tone];
              return (
                <button
                  key={tone}
                  type="button"
                  onClick={() => updateSettings({ tonePreference: tone })}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
                  }`}
                >
                  <p className={`text-xs font-semibold ${active ? 'text-white' : 'text-[#141413]'}`}>
                    {copy.title}
                  </p>
                  <p
                    className={`text-[11px] mt-0.5 truncate ${
                      active ? 'text-stone-300' : 'text-stone-500'
                    }`}
                  >
                    {copy.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mastering Tier: Standard (1 Credit) vs Stem-Aware (2 Credits) */}
        <div className="pt-5 border-t border-hairline space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-mono uppercase tracking-wider text-stone-500">
              Mastering Engine
            </p>
            {(mixDoctor?.vocalBalance === 'buried' || leadTrack.analysis.mixHealth.score < 68) && (
              <span className="text-[11px] font-mono text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                Stem-Aware recommended for this mix
              </span>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => updateSettings({ masteringTier: 'standard' })}
              className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                (masteringSettings.masteringTier || 'standard') === 'standard'
                  ? 'bg-[#141413] border-[#141413] text-white'
                  : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`text-sm font-semibold ${
                    (masteringSettings.masteringTier || 'standard') === 'standard'
                      ? 'text-white'
                      : 'text-[#141413]'
                  }`}
                >
                  Standard Master
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    (masteringSettings.masteringTier || 'standard') === 'standard'
                      ? 'bg-white/15 text-white'
                      : 'bg-white border border-hairline text-stone-600'
                  }`}
                >
                  1 Credit
                </span>
              </div>
              <p
                className={`text-xs leading-relaxed ${
                  (masteringSettings.masteringTier || 'standard') === 'standard'
                    ? 'text-stone-300'
                    : 'text-stone-500'
                }`}
              >
                Clean stereo mastering for songs that already have a good vocal and beat balance.
              </p>
            </button>

            <button
              type="button"
              onClick={() => updateSettings({ masteringTier: 'stem-aware' })}
              className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                masteringSettings.masteringTier === 'stem-aware'
                  ? 'bg-[#141413] border-[#141413] text-white'
                  : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`text-sm font-semibold ${
                    masteringSettings.masteringTier === 'stem-aware'
                      ? 'text-white'
                      : 'text-[#141413]'
                  }`}
                >
                  Stem-Aware Master
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                    masteringSettings.masteringTier === 'stem-aware'
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/30'
                      : 'bg-amber-50 border border-amber-200 text-amber-900'
                  }`}
                >
                  2 Credits
                </span>
              </div>
              <p
                className={`text-xs leading-relaxed ${
                  masteringSettings.masteringTier === 'stem-aware'
                    ? 'text-stone-300'
                    : 'text-stone-500'
                }`}
              >
                Splits Vocals, Drums, Bass &amp; Instruments, lifts buried vocals (+1.5 to +2.5 dB), tightens log drums, recombines &amp; masters.
              </p>
            </button>
          </div>
        </div>

        {/* Pre-Master Bedroom Noise & Hum Cleanup (DeepFilterNet3 WASM + 50/60 Hz hum notch) */}
        <div className="rounded-xl bg-surface/60 border border-hairline p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[#141413]">
                Pre-master noise &amp; hum cleanup
              </p>
              {(masteringSettings.preMasterNoiseCleanup?.autoDetected ||
                leadTrack.analysis.noiseFloorDb > -52) && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                  Noise detected
                </span>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Strips AC hum, generator buzz, and mic hiss before mastering so loudness never amplifies noise.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(masteringSettings.preMasterNoiseCleanup?.enabled)}
            onClick={() => {
              const cur = masteringSettings.preMasterNoiseCleanup || {
                enabled: false,
                autoDetected: false,
                mode: (leadTrack.analysis.channels === 1 || leadTrack.analysis.stereoWidthRatio < 0.08
                  ? 'vocal'
                  : 'full-mix') as 'vocal' | 'full-mix',
                strength: 56,
                humFrequency: '50hz' as const,
                rumbleFilter: true,
              };
              updateSettings({
                preMasterNoiseCleanup: {
                  ...cur,
                  enabled: !cur.enabled,
                },
              });
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer shrink-0 ${
              masteringSettings.preMasterNoiseCleanup?.enabled
                ? 'bg-[#141413] border-[#141413] text-white'
                : 'bg-white border-hairline text-stone-600 hover:border-[#141413] hover:text-[#141413]'
            }`}
          >
            {masteringSettings.preMasterNoiseCleanup?.enabled ? 'On' : 'Off'}
          </button>
        </div>

        {/* Optional Reference Track */}
        <div className="pt-5 border-t border-hairline">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#141413]">
                Reference track <span className="text-stone-400 font-normal">(optional)</span>
              </p>
              <p className="text-xs text-stone-500 mt-0.5">
                Match the tonal balance of a song you love.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowReference((v) => !v)}
              className="text-xs font-mono font-medium text-[#141413] px-3 py-1.5 rounded-lg bg-surface border border-hairline hover:border-[#141413] transition-colors cursor-pointer shrink-0"
            >
              {showReference
                ? 'Hide'
                : masteringSettings.referenceTrackFile || activeCurated
                ? 'Change'
                : 'Add'}
            </button>
          </div>

          {(masteringSettings.referenceTrackFile || activeCurated) && !showReference && (
            <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
              <span className="text-emerald-900 font-medium flex items-center gap-2 truncate">
                <IconCheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                Matching: {activeCurated?.name || masteringSettings.referenceTrackFile?.name}
              </span>
              <button
                type="button"
                onClick={clearReference}
                className="text-stone-600 hover:text-red-700 font-mono text-[11px] cursor-pointer shrink-0"
              >
                Remove
              </button>
            </div>
          )}

          {showReference && (
            <div className="mt-4 space-y-4">
              <div className="inline-flex rounded-lg bg-surface border border-hairline p-1">
                <button
                  type="button"
                  onClick={() => setRefTab('upload')}
                  className={`px-3 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                    refTab === 'upload'
                      ? 'bg-[#141413] text-white'
                      : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  Upload song
                </button>
                <button
                  type="button"
                  onClick={() => setRefTab('curated')}
                  className={`px-3 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                    refTab === 'curated'
                      ? 'bg-[#141413] text-white'
                      : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  Genre presets
                </button>
              </div>

              {refTab === 'upload' ? (
                <div className="space-y-2.5">
                  <FileUpload
                    onFilesAccepted={handleReferenceUpload}
                    multiple={false}
                    disabled={isDecodingRef}
                    compact
                    sublabel="Drop a reference WAV or MP3"
                    id="reference-track-upload"
                  />
                  {isDecodingRef && (
                    <p className="text-xs font-mono text-stone-500">Reading reference track...</p>
                  )}
                  {refError && <p className="text-xs text-red-700">{refError}</p>}
                  {masteringSettings.referenceTrackFile && !masteringSettings.curatedReferenceId && (
                    <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                      <span className="text-emerald-900 flex items-center gap-2 truncate">
                        <IconMusicNote className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        {masteringSettings.referenceTrackFile.name}
                      </span>
                      <button
                        type="button"
                        onClick={clearReference}
                        className="text-stone-600 hover:text-red-700 font-mono text-[11px] cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {CURATED_REFERENCE_LIBRARY.map((profile) => {
                    const active = masteringSettings.curatedReferenceId === profile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => handleSelectCurated(profile)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#141413] border-[#141413] text-white'
                            : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold truncate ${
                              active ? 'text-white' : 'text-[#141413]'
                            }`}
                          >
                            {profile.name}
                          </span>
                          {!canUseCuratedLib && (
                            <IconLockClosed className="w-3 h-3 text-primary shrink-0" />
                          )}
                        </div>
                        <p
                          className={`text-[11px] mt-0.5 truncate ${
                            active ? 'text-stone-300' : 'text-stone-500'
                          }`}
                        >
                          {profile.cityTag} · {profile.genre}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Primary Action */}
        <div className="pt-4 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-stone-500">
            Creates 3 versions (Balanced, Warm, and Punchy) so you can pick your favorite.
          </p>
          <Button
            size="lg"
            variant="primary"
            onClick={handleStartMastering}
            rightIcon={<IconArrowRight className="w-4 h-4" />}
            className="w-full sm:w-auto shrink-0"
          >
            {projectTracks.length > 1 ? `Master ${projectTracks.length} Songs` : 'Master Song'}
          </Button>
        </div>
      </div>

      <ProFeatureGateModal featureId={gatedFeature} onClose={() => setGatedFeature(null)} />
    </div>
  );
};

export default MasteringSettingsPage;