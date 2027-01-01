import React, { useState } from 'react';
import { AudioAnalysis } from '../../types';
import { analyzeAudioBuffer } from '../../services/audioAnalysisService';
import { useAppContext } from '../../contexts/AppContext';
import ToolAudioDropzone, { LoadedToolAudio } from './ToolAudioDropzone';
import Button from '../Button';
import { IconArrowRight, IconCheckCircle, IconAlertTriangle } from '../../constants';

interface PlatformRule {
  name: string;
  targetLufs: number;
  maxTruePeak: number;
  note: string;
}

const STREAMING_PLATFORMS: PlatformRule[] = [
  {
    name: 'Spotify',
    targetLufs: -14.0,
    maxTruePeak: -1.0,
    note: 'Loudness normalization active by default (-14 LUFS)',
  },
  {
    name: 'Apple Music',
    targetLufs: -16.0,
    maxTruePeak: -1.0,
    note: 'Sound Check normalizes songs to -16 LUFS',
  },
  {
    name: 'YouTube & Shorts',
    targetLufs: -14.0,
    maxTruePeak: -1.0,
    note: 'Turns down tracks louder than -14 LUFS; never boosts quiet songs',
  },
  {
    name: 'Audiomack & Club PA',
    targetLufs: -9.5,
    maxTruePeak: -1.0,
    note: 'Competitive loudness for playlists, DJs, and club sound systems',
  },
];

const LoudnessCheckerTool: React.FC = () => {
  const { handoffTrackToStudio, openTool } = useAppContext();
  const [loaded, setLoaded] = useState<LoadedToolAudio | null>(null);
  const [analysis, setAnalysis] = useState<AudioAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const handleAudioReady = (audio: LoadedToolAudio) => {
    setIsAnalyzing(true);
    setTimeout(() => {
      try {
        const result = analyzeAudioBuffer(audio.buffer);
        setLoaded(audio);
        setAnalysis(result);
      } finally {
        setIsAnalyzing(false);
      }
    }, 20);
  };

  const handleMasterNow = () => {
    if (!loaded || !analysis) return;
    handoffTrackToStudio({
      file: loaded.file,
      name: loaded.name,
      sizeBytes: loaded.sizeBytes,
      buffer: loaded.buffer,
      analysis,
      isDemo: loaded.isDemo,
    });
  };

  const peakSafe = analysis ? analysis.truePeakDb <= -1.0 : true;
  const spotifyDelta = analysis ? -14 - analysis.integratedLufs : 0;

  return (
    <div className="space-y-8">
      {/* Intro */}
      <div className="space-y-2.5">
        <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
          Free Browser Tool · 100% Private
        </span>
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-[#141413] tracking-tight leading-tight">
          Spotify &amp; Apple Music Loudness Checker
        </h1>
        <p className="text-sm sm:text-base text-stone-600 max-w-2xl leading-relaxed">
          Check your track&apos;s exact integrated LUFS loudness, 4x True Peak (dBTP), and how much Spotify, Apple Music, YouTube, and Audiomack will turn your song up or down before you upload to DistroKid or TuneCore.
        </p>
      </div>

      {/* Upload / Re-upload */}
      <ToolAudioDropzone
        ctaLabel={loaded ? `Loaded: ${loaded.name} (Click to check another track)` : 'Drop your WAV, MP3, or FLAC to check loudness'}
        helperText="Measures broadcast ITU-R BS.1770-4 LUFS and 4x/8x Kaiser True Peak right on your device."
        isBusy={isAnalyzing}
        busyLabel="Measuring ITU-1770 LUFS & True Peak..."
        onAudioReady={handleAudioReady}
      />

      {/* Results */}
      {analysis && loaded && (
        <div className="space-y-6 animate-studio-in">
          {/* Primary Verdict Card */}
          <div className="studio-panel rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-hairline">
              <div>
                <p className="text-xs font-mono text-stone-500 uppercase tracking-wider mb-1">
                  Loudness Report · {loaded.name}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {peakSafe && analysis.integratedLufs >= -15.5 && analysis.integratedLufs <= -8.5 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
                      <IconCheckCircle className="w-3.5 h-3.5" />
                      Streaming-safe loudness &amp; ceiling
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900">
                      <IconAlertTriangle className="w-3.5 h-3.5" />
                      {!peakSafe
                        ? 'True Peak exceeds -1.0 dBTP (risk of streaming distortion)'
                        : analysis.integratedLufs < -15.5
                          ? `Too quiet for streaming (${Math.abs(spotifyDelta).toFixed(1)} dB below Spotify)`
                          : 'Very loud master (Spotify will turn it down heavily)'}
                    </span>
                  )}
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                onClick={handleMasterNow}
                rightIcon={<IconArrowRight className="w-4 h-4" />}
              >
                Fix &amp; Master Now
              </Button>
            </div>

            {/* 4 Key Broadcast Readouts */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="studio-inset rounded-xl p-4">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">Integrated LUFS</p>
                <p className="text-2xl font-heading font-bold text-[#141413] tabular-nums">
                  {analysis.integratedLufs.toFixed(1)}{' '}
                  <span className="text-xs font-mono font-normal text-stone-500">LUFS</span>
                </p>
              </div>
              <div className="studio-inset rounded-xl p-4">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">True Peak</p>
                <p
                  className={`text-2xl font-heading font-bold tabular-nums ${
                    analysis.truePeakDb > -1.0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {analysis.truePeakDb.toFixed(1)}{' '}
                  <span className="text-xs font-mono font-normal text-stone-500">dBTP</span>
                </p>
              </div>
              <div className="studio-inset rounded-xl p-4">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">Dynamic Range</p>
                <p className="text-2xl font-heading font-bold text-[#141413] tabular-nums">
                  {analysis.dynamicRange.toFixed(1)}{' '}
                  <span className="text-xs font-mono font-normal text-stone-500">dB</span>
                </p>
              </div>
              <div className="studio-inset rounded-xl p-4">
                <p className="text-[11px] font-mono uppercase text-stone-500 mb-1">Loudest 3s Peak</p>
                <p className="text-2xl font-heading font-bold text-[#141413] tabular-nums">
                  {analysis.shortTermMaxLufs.toFixed(1)}{' '}
                  <span className="text-xs font-mono font-normal text-stone-500">LUFS</span>
                </p>
              </div>
            </div>

            {/* Platform Normalization Breakdown */}
            <div>
              <h2 className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-3">
                What streaming platforms will do to this track
              </h2>
              <div className="grid sm:grid-cols-2 gap-3">
                {STREAMING_PLATFORMS.map((platform) => {
                  const delta = platform.targetLufs - analysis.integratedLufs;
                  const isTurnedDown = delta < -0.5;
                  const isQuiet = delta > 1.5;
                  const deltaText =
                    Math.abs(delta) < 0.4
                      ? 'On target (0.0 dB)'
                      : delta < 0
                        ? `Turned down ${delta.toFixed(1)} dB`
                        : platform.name.startsWith('YouTube')
                          ? `${delta.toFixed(1)} dB quieter than target (no boost)`
                          : `+${delta.toFixed(1)} dB below target`;

                  return (
                    <div
                      key={platform.name}
                      className="rounded-xl border border-hairline bg-white p-4 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#141413]">{platform.name}</span>
                        <span
                          className={`text-xs font-mono font-semibold px-2 py-0.5 rounded ${
                            isTurnedDown
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : isQuiet
                                ? 'bg-stone-100 text-stone-700 border border-hairline'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {deltaText}
                        </span>
                      </div>
                      <p className="text-xs text-stone-500">{platform.note}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Direct Conversion CTA */}
            <div className="rounded-xl bg-[#141413] text-[#f6f4ef] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm sm:text-base font-heading font-bold">
                  Want this song locked to -14 LUFS or Club -9 LUFS with -1.0 dBTP safety?
                </p>
                <p className="text-xs text-stone-300 mt-1">
                  Your file is already loaded. Hear 3 mastered versions in Afromaster Studio for free.
                </p>
              </div>
              <button
                type="button"
                onClick={handleMasterNow}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#f6f4ef] hover:bg-white text-[#141413] font-semibold text-sm transition-colors cursor-pointer shrink-0"
              >
                <span>Fix &amp; Master Now</span>
                <IconArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Practical Guide & Funnel */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white border border-hairline rounded-xl p-5 space-y-2">
          <h2 className="text-base font-heading font-bold text-[#141413]">
            Why True Peak (-1.0 dBTP) matters
          </h2>
          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
            When DistroKid or TuneCore delivers your WAV to Spotify and Apple Music, it is converted into AAC and Ogg streams. Tracks peaking above -1.0 dBTP can clip between digital samples and sound crunchy on earphones.
          </p>
        </div>
        <div className="bg-white border border-hairline rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="text-base font-heading font-bold text-[#141413]">
              Preparing a release for DistroKid or Audiomack?
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Grab our free Release Readiness Checklist with exact WAV, sample rate, cover art, and LUFS presets for every platform.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openTool('release-checklist')}
            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 self-start cursor-pointer"
          >
            <span>Open Release Readiness Checklist</span>
            <IconArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default LoudnessCheckerTool;
