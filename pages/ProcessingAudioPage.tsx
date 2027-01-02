import React, { useEffect, useState, useRef } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, AudioAnalysis, MasteredTrackInfo, MasteringVariation } from '../types';
import { analyzeAudioBuffer, processAudioWithAnalysis } from '../services/audioProcessingService';
import { buildAdaptiveVariations } from '../services/masteringPresets';
import { generateMasteringReport, buildLocalMasteringSummary } from '../services/geminiService';
import { removeBedroomNoise } from '../services/noiseRemovalService';
import { runStemAwarePreMasterPass } from '../services/stemAwareMasteringService';
import { getFirebaseIdToken } from '../services/firebaseAuthService';
import { analyticsService } from '../services/analyticsService';
import { IconAlertTriangle } from '../constants';
import Button from '../components/Button';
import AnimatedOpenArchLogo from '../components/AnimatedOpenArchLogo';

const ProcessingAudioPage: React.FC = () => {
  const {
    setCurrentPage,
    projectTracks,
    leadTrackId,
    masteringSettings,
    setMasteringVariations,
    setActiveVariationId,
    setMasteredTrackInfo,
    addUserProject,
    apiKey,
  } = useAppContext();

  const [overallProgress, setOverallProgress] = useState(0);
  const [stageMessage, setStageMessage] = useState(
    'Preparing Balanced, Warm, and Punchy versions for you to compare.'
  );
  const [error, setError] = useState<string | null>(null);

  const hasStartedRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    if (projectTracks.length === 0) {
      setCurrentPage(AppPage.UPLOAD);
      return;
    }

    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    const runMasteringPipeline = async () => {
      try {
        const leadTrack = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0];
        const useNoiseCleanup = Boolean(masteringSettings.preMasterNoiseCleanup?.enabled);
        const useStemAware = masteringSettings.masteringTier === 'stem-aware';

        // Reserve clean progress bands so the single bar moves smoothly from 0 -> 100%
        const prepWeight = (useNoiseCleanup ? 18 : 0) + (useStemAware ? 26 : 0);
        const masterWeight = 100 - prepWeight;

        const preparedBuffers: Record<string, AudioBuffer> = {};
        const preparedAnalyses: Record<string, AudioAnalysis> = {};
        let noiseReducedDb = 0;
        let noiseEngineUsed: 'deepfilternet3-wasm' | 'spectral-wiener-dsp' | null = null;
        let stemEngineUsed: 'bs-roformer-gpu' | 'htdemucs-v4-gpu' | 'browser-4stem-dsp' | null = null;
        let vocalLiftAppliedDb = 0;

        let prepBasePct = 0;

        // Pass 1: Pre-master browser DeepFilterNet3 WASM + 50/60 Hz hum cleanup
        if (useNoiseCleanup) {
          const cleanCfg = masteringSettings.preMasterNoiseCleanup!;
          if (isMountedRef.current) {
            setStageMessage('Cleaning AC hum, generator buzz & room noise before mastering...');
          }
          for (let i = 0; i < projectTracks.length; i++) {
            const track = projectTracks[i];
            const res = await removeBedroomNoise(track.audioBuffer, {
              mode: cleanCfg.mode,
              strength: cleanCfg.strength,
              humFrequency: cleanCfg.humFrequency,
              rumbleFilter: cleanCfg.rumbleFilter ?? true,
              onProgress: (_stage, pct) => {
                if (!isMountedRef.current) return;
                const frac = (i + pct / 100) / projectTracks.length;
                setOverallProgress(Math.round(prepBasePct + frac * 18));
              },
            });
            preparedBuffers[track.id] = res.buffer;
            preparedAnalyses[track.id] = analyzeAudioBuffer(res.buffer);
            if (track.id === leadTrack.id) {
              noiseReducedDb = res.noiseReducedDb;
              noiseEngineUsed = res.engineUsed;
            }
          }
          prepBasePct += 18;
        } else {
          for (const track of projectTracks) {
            preparedBuffers[track.id] = track.audioBuffer;
            preparedAnalyses[track.id] = track.analysis;
          }
        }

        // Pass 2: Premium 2-Credit Stem-Aware Mastering (4-stem split -> vocal lift + log-drum tighten -> recombine)
        if (useStemAware) {
          if (isMountedRef.current) {
            setStageMessage(
              'Splitting Vocals, Drums, Bass & Instruments to balance vocals and tighten low end...'
            );
          }
          const idToken = await getFirebaseIdToken().catch(() => null);
          for (let i = 0; i < projectTracks.length; i++) {
            const track = projectTracks[i];
            if (track.isStemMode && track.stems && track.stems.length > 0) continue;
            const stemPass = await runStemAwarePreMasterPass(
              preparedBuffers[track.id],
              track.name,
              masteringSettings,
              idToken,
              (stage, pct) => {
                if (!isMountedRef.current) return;
                setStageMessage(stage);
                const frac = (i + pct / 100) / projectTracks.length;
                setOverallProgress(Math.round(prepBasePct + frac * 26));
              }
            );
            preparedBuffers[track.id] = stemPass.buffer;
            preparedAnalyses[track.id] = stemPass.analysis;
            if (track.id === leadTrack.id) {
              stemEngineUsed = stemPass.stemEngineUsed;
              vocalLiftAppliedDb = stemPass.vocalLiftAppliedDb;
            }
          }
          prepBasePct += 26;
        }

        const leadPreparedAnalysis = preparedAnalyses[leadTrack.id] || leadTrack.analysis;
        const variations = buildAdaptiveVariations(masteringSettings, leadPreparedAnalysis);

        const initialSummary = buildLocalMasteringSummary(
          leadTrack.name,
          masteringSettings,
          leadPreparedAnalysis
        );

        let finalReportText = initialSummary;
        const reportPromise = generateMasteringReport(
          leadTrack.name,
          masteringSettings,
          apiKey,
          leadPreparedAnalysis
        )
          .then((text) => {
            finalReportText = text;
          })
          .catch(() => {});

        if (isMountedRef.current) {
          setStageMessage('Preparing Balanced, Warm, and Punchy versions for you to compare.');
        }

        // Process one variation at a time on mobile / low-memory devices or long mixes (> 90s / 10+ min sets)
        const totalDurationSec = projectTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
        const deviceMem =
          typeof navigator !== 'undefined'
            ? (navigator as unknown as { deviceMemory?: number }).deviceMemory
            : undefined;
        const isMobile =
          typeof navigator !== 'undefined' &&
          /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
        const runSequential =
          isMobile ||
          (deviceMem !== undefined && deviceMem <= 4) ||
          totalDurationSec > 90 ||
          useStemAware;

        const varPctMap: Record<string, number> = {};
        variations.forEach((v) => {
          varPctMap[v.id] = 0;
        });

        const updateMasterProgress = () => {
          if (!isMountedRef.current) return;
          const vals = Object.values(varPctMap);
          const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
          setOverallProgress(Math.min(99, Math.round(prepBasePct + (avg / 100) * masterWeight)));
        };

        const renderOneVariation = async (
          variation: MasteringVariation
        ): Promise<MasteringVariation> => {
          const projectBuffers: Record<string, AudioBuffer> = {};
          const projectAnalyses: Record<string, AudioAnalysis> = {};

          for (let tIdx = 0; tIdx < projectTracks.length; tIdx++) {
            const track = projectTracks[tIdx];
            const cohesionRef =
              projectTracks.length > 1 && track.id !== leadTrack.id
                ? leadPreparedAnalysis
                : variation.settings.referenceTrackAnalysis;

            const result = await processAudioWithAnalysis(
              preparedBuffers[track.id],
              variation.settings,
              cohesionRef,
              track.isStemMode ? track.stems : undefined,
              (_stage, pct) => {
                const trackProgress = ((tIdx + pct / 100) / projectTracks.length) * 100;
                varPctMap[variation.id] = Math.min(99, trackProgress);
                updateMasterProgress();
              }
            );

            projectBuffers[track.id] = result.buffer;
            projectAnalyses[track.id] = result.analysis;
          }

          varPctMap[variation.id] = 100;
          updateMasterProgress();

          return {
            ...variation,
            projectBuffers,
            projectAnalyses,
            audioBuffer: projectBuffers[leadTrack.id],
            analysis: projectAnalyses[leadTrack.id],
            stemEngineUsed,
            vocalLiftAppliedDb: useStemAware ? vocalLiftAppliedDb : undefined,
            noiseReducedDb: useNoiseCleanup ? noiseReducedDb : undefined,
            noiseEngineUsed,
          };
        };

        let renderedVariations: MasteringVariation[];
        if (runSequential) {
          renderedVariations = [];
          for (const variation of variations) {
            renderedVariations.push(await renderOneVariation(variation));
          }
        } else {
          renderedVariations = await Promise.all(variations.map(renderOneVariation));
        }

        await Promise.race([reportPromise, new Promise((r) => setTimeout(r, 250))]);
        if (!isMountedRef.current) return;

        setOverallProgress(100);
        const primaryVar = renderedVariations[0];
        setMasteringVariations(renderedVariations);
        setActiveVariationId(primaryVar.id);
        analyticsService.trackMasterCompleted(projectTracks.length, masteringSettings.genre);

        const newProject: MasteredTrackInfo = {
          id: `proj_${Date.now()}`,
          name: leadTrack.name,
          duration: leadTrack.duration,
          settings: masteringSettings,
          masteredDate: new Date().toISOString(),
          variationName: primaryVar.name,
          beforeAnalysis: leadTrack.analysis,
          afterAnalysis: primaryVar.analysis || undefined,
          masteringReportNotes: finalReportText,
          originalBuffer: leadTrack.audioBuffer,
          masteredBuffer: primaryVar.audioBuffer || undefined,
        };
        setMasteredTrackInfo(newProject);
        addUserProject(newProject);

        setTimeout(() => {
          if (isMountedRef.current) setCurrentPage(AppPage.PREVIEW);
        }, 250);
      } catch (err) {
        console.error('Parallel DSP render error:', err);
        if (isMountedRef.current) {
          setError(
            err instanceof Error ? err.message : 'Something went wrong while mastering your track.'
          );
        }
      }
    };

    runMasteringPipeline();

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  if (error) {
    return (
      <div className="max-w-lg mx-auto studio-panel rounded-2xl p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto mb-4 text-red-700">
          <IconAlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-heading font-semibold text-[#141413] mb-2">
          Mastering paused
        </h2>
        <p className="text-sm text-stone-600 mb-6">{error}</p>
        <div className="flex justify-center gap-3">
          <Button variant="secondary" onClick={() => setCurrentPage(AppPage.SETTINGS)}>
            Back
          </Button>
          <Button variant="primary" onClick={() => setCurrentPage(AppPage.UPLOAD)}>
            Upload Another Song
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto py-8">
      <div className="studio-panel rounded-2xl p-7 sm:p-9">
        <div className="flex items-center gap-4 mb-6">
          <AnimatedOpenArchLogo
            variant="groove"
            size="md"
            label="Mastering audio in progress"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="text-xl sm:text-2xl font-heading font-bold text-[#141413]">
                {projectTracks.length > 1 ? 'Mastering your songs...' : 'Mastering your song...'}
              </h1>
              <span className="text-xl font-mono font-semibold tabular-nums text-primary shrink-0">
                {overallProgress}%
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-1">{stageMessage}</p>
          </div>
        </div>

        <div className="w-full h-2.5 rounded-full bg-surface border border-hairline overflow-hidden">
          <div
            className="h-full bg-[#141413] transition-all duration-150"
            style={{ width: `${overallProgress}%` }}
          />
        </div>
      </div>
    </div>
  );
};

export default ProcessingAudioPage;