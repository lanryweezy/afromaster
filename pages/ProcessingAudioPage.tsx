import React, { useEffect, useState, useRef } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage, AudioAnalysis, MasteredTrackInfo, MasteringVariation } from '../types';
import { processAudioWithAnalysis } from '../services/audioProcessingService';
import { buildAdaptiveVariations } from '../services/masteringPresets';
import { generateMasteringReport, buildLocalMasteringSummary } from '../services/geminiService';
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

  const [progressByVariation, setProgressByVariation] = useState<Record<string, number>>({
    balanced: 0,
    warm: 0,
    punchy: 0,
  });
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

    const runParallelMastering = async () => {
      try {
        const leadTrack = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0];
        const variations = buildAdaptiveVariations(masteringSettings, leadTrack.analysis);

        const initialSummary = buildLocalMasteringSummary(
          leadTrack.name,
          masteringSettings,
          leadTrack.analysis
        );

        let finalReportText = initialSummary;
        const reportPromise = generateMasteringReport(
          leadTrack.name,
          masteringSettings,
          apiKey,
          leadTrack.analysis
        )
          .then((text) => {
            finalReportText = text;
          })
          .catch(() => {});

        // Process one variation at a time on mobile / low-memory devices or long tracks to prevent phone OOM crashes
        const totalDurationSec = projectTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
        const deviceMem =
          typeof navigator !== 'undefined'
            ? (navigator as unknown as { deviceMemory?: number }).deviceMemory
            : undefined;
        const isMobile =
          typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
        const runSequential = isMobile || (deviceMem !== undefined && deviceMem <= 4) || totalDurationSec > 90;

        const renderOneVariation = async (variation: MasteringVariation): Promise<MasteringVariation> => {
          const projectBuffers: Record<string, AudioBuffer> = {};
          const projectAnalyses: Record<string, AudioAnalysis> = {};

          for (let tIdx = 0; tIdx < projectTracks.length; tIdx++) {
            const track = projectTracks[tIdx];
            const cohesionRef =
              projectTracks.length > 1 && track.id !== leadTrack.id
                ? leadTrack.analysis
                : variation.settings.referenceTrackAnalysis;

            const result = await processAudioWithAnalysis(
              track.audioBuffer,
              variation.settings,
              cohesionRef,
              track.isStemMode ? track.stems : undefined,
              (_stage, pct) => {
                if (!isMountedRef.current) return;
                const trackProgress = Math.round(
                  ((tIdx + pct / 100) / projectTracks.length) * 100
                );
                setProgressByVariation((prev) => ({
                  ...prev,
                  [variation.id]: Math.min(99, trackProgress),
                }));
              }
            );

            projectBuffers[track.id] = result.buffer;
            projectAnalyses[track.id] = result.analysis;
          }

          if (isMountedRef.current) {
            setProgressByVariation((prev) => ({ ...prev, [variation.id]: 100 }));
          }

          return {
            ...variation,
            projectBuffers,
            projectAnalyses,
            audioBuffer: projectBuffers[leadTrack.id],
            analysis: projectAnalyses[leadTrack.id],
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

    runParallelMastering();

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

  const values: number[] = Object.values(progressByVariation);
  const overallProgress = Math.round(
    values.reduce((acc, v) => acc + v, 0) / Math.max(1, values.length)
  );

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
            <p className="text-xs text-stone-500 mt-1">
              Preparing Balanced, Warm, and Punchy versions for you to compare.
            </p>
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