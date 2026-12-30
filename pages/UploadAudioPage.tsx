import React, { useState } from 'react';
import FileUpload from '../components/FileUpload';
import Button from '../components/Button';
import AlbumSequencer from '../components/AlbumSequencer';
import ProFeatureGateModal from '../components/ProFeatureGateModal';
import { useAppContext } from '../contexts/AppContext';
import { AlbumTrackSequence, AppPage, ProFeatureId, UploadedTrack } from '../types';
import { analyzeAudioBuffer } from '../services/audioAnalysisService';
import { applyMixHealthAutoFix } from '../services/masteringPresets';
import { DEFAULT_TRACK_SEQUENCE } from '../services/albumSequencerService';
import { generateAfrobeatsDemoBuffer } from '../utils/demoTrackGenerator';
import { analyticsService } from '../services/analyticsService';
import {
  IconArrowRight,
  IconMusicNote,
  IconTrash,
  IconAlertTriangle,
  IconCheckCircle,
  IconPlay,
} from '../constants';

type UploadMode = 'single' | 'album';

const formatDuration = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const UploadAudioPage: React.FC = () => {
  const {
    setCurrentPage,
    projectTracks,
    setProjectTracks,
    leadTrackId,
    setLeadTrackId,
    setMasteringVariations,
    setMasteringSettings,
    hasProAccess,
  } = useAppContext();

  const [mode, setMode] = useState<UploadMode>(() =>
    projectTracks.length > 1 ? 'album' : 'single'
  );
  const [isDecoding, setIsDecoding] = useState(false);
  const [decodeStatus, setDecodeStatus] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [gatedFeature, setGatedFeature] = useState<ProFeatureId | null>(null);

  const canUseAlbumSeq = hasProAccess('album_sequencer');

  const handleModeChange = (nextMode: UploadMode) => {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'single' && projectTracks.length > 1) {
      const keep = projectTracks[0];
      setProjectTracks([{ ...keep, isStemMode: false, stems: [] }]);
      setLeadTrackId(keep.id);
    }
  };

  const handleFilesAccepted = async (files: File[]) => {
    setIsDecoding(true);
    setError(null);
    setMasteringVariations([]);

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();

    try {
      const decoded: UploadedTrack[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!file || file.size === 0) {
          throw new Error(`"${file?.name || 'This file'}" appears empty (0 bytes).`);
        }
        setDecodeStatus(`Loading ${file.name}...`);
        const arrayBuffer = await file.arrayBuffer();
        const buffer = await ctx.decodeAudioData(arrayBuffer);
        if (!buffer || buffer.duration < 0.5) {
          throw new Error(`"${file.name}" is too short to master. Upload a clip at least 1 second long.`);
        }
        const analysis = analyzeAudioBuffer(buffer);
        if (analysis.samplePeakDb <= -80) {
          throw new Error(`"${file.name}" sounds completely silent. Check your export and try again.`);
        }
        analyticsService.trackFileUpload(file.size, file.type || file.name.split('.').pop() || 'audio');
        decoded.push({
          id: `track_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          name: file.name,
          sizeBytes: file.size,
          duration: buffer.duration,
          audioBuffer: buffer,
          analysis,
          stems: [],
          isStemMode: false,
          sequence: { ...DEFAULT_TRACK_SEQUENCE },
        });
      }

      if (mode === 'single') {
        setProjectTracks([decoded[0]]);
        setLeadTrackId(decoded[0].id);
        setMasteringSettings((prev) => applyMixHealthAutoFix(prev, decoded[0].analysis));
      } else {
        setProjectTracks((prev) => {
          const cleanPrev = prev.filter((t) => !t.isStemMode);
          const combined = [...cleanPrev, ...decoded];
          if (!leadTrackId && combined.length > 0) setLeadTrackId(combined[0].id);
          return combined;
        });
        if (!leadTrackId && decoded.length > 0) {
          setLeadTrackId(decoded[0].id);
          setMasteringSettings((prev) => applyMixHealthAutoFix(prev, decoded[0].analysis));
        }
      }
    } catch (err) {
      console.error('Audio decode error:', err);
      const msg =
        err instanceof Error &&
        (err.message.includes('empty') ||
          err.message.includes('short') ||
          err.message.includes('silent'))
          ? err.message
          : 'Could not read this audio file. Please upload a valid WAV, FLAC, AIFF, MP3, M4A, or OGG file.';
      setError(msg);
      analyticsService.trackError('audio_decode', msg, 'UploadAudioPage');
    } finally {
      setIsDecoding(false);
      setDecodeStatus('');
      ctx.close().catch(() => {});
    }
  };

  const handleLoadDemoTrack = () => {
    setError(null);
    setIsDecoding(true);
    setDecodeStatus('Loading demo song...');
    setMasteringVariations([]);

    setTimeout(() => {
      try {
        const buf = generateAfrobeatsDemoBuffer(44100);
        const analysis = analyzeAudioBuffer(buf);
        const demoTrack: UploadedTrack = {
          id: `demo_${Date.now()}`,
          name: 'Lagos_Bounce_Demo.wav',
          sizeBytes: buf.length * 2 * 3,
          duration: buf.duration,
          audioBuffer: buf,
          analysis,
          isDemo: true,
          isStemMode: false,
          sequence: { ...DEFAULT_TRACK_SEQUENCE },
        };
        setMode('single');
        setProjectTracks([demoTrack]);
        setLeadTrackId(demoTrack.id);
        setMasteringSettings((prev) => applyMixHealthAutoFix(prev, analysis));
      } catch (err) {
        console.error(err);
        setError('Unable to load the demo track in this browser.');
      } finally {
        setIsDecoding(false);
        setDecodeStatus('');
      }
    }, 30);
  };

  const removeTrack = (id: string) => {
    setProjectTracks((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (leadTrackId === id) setLeadTrackId(next[0]?.id || null);
      return next;
    });
  };

  const handleMoveTrack = (index: number, direction: -1 | 1) => {
    setProjectTracks((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleUpdateSequence = (trackId: string, patch: Partial<AlbumTrackSequence>) => {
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
  };

  const handleContinue = () => {
    const lead = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0];
    if (lead) {
      setMasteringSettings((prev) => applyMixHealthAutoFix(prev, lead.analysis));
    }
    setCurrentPage(AppPage.SETTINGS);
  };

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Upload your song
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Drop a WAV, FLAC, or MP3 to hear it mastered for free.
          </p>
        </div>

        {/* Mode Selector: Single or Album / EP */}
        <div className="inline-flex rounded-lg studio-inset p-1 self-start sm:self-auto shrink-0">
          {(
            [
              { id: 'single', label: 'Single' },
              { id: 'album', label: 'Album / EP' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeChange(m.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-mono whitespace-nowrap transition-colors cursor-pointer ${
                mode === m.id
                  ? 'bg-[#141413] text-white'
                  : 'text-stone-600 hover:text-[#141413]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Dropzone Panel */}
      <div className="studio-panel rounded-2xl p-6 mb-6">
        <FileUpload
          onFilesAccepted={handleFilesAccepted}
          multiple={mode === 'album'}
          disabled={isDecoding}
          sublabel={
            mode === 'single'
              ? 'Drop your song or click to browse'
              : 'Drop your Album or EP tracks'
          }
          id="studio-audio-upload"
        />

        {isDecoding && (
          <div className="mt-4 flex items-center gap-3 p-3 rounded-lg bg-surface border border-hairline text-xs font-mono text-stone-700">
            <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{decodeStatus || 'Loading track...'}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            <IconAlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Single Demo Loader */}
        <div className="mt-5 pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-stone-500">No file handy?</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleLoadDemoTrack}
            disabled={isDecoding}
            leftIcon={<IconPlay className="w-3.5 h-3.5" />}
          >
            Try Demo Song
          </Button>
        </div>
      </div>

      {/* Loaded Track List */}
      {projectTracks.length > 0 && (
        <div className="space-y-6">
          <div className="studio-panel rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-heading font-semibold text-[#141413]">
                {projectTracks.length > 1
                  ? `Album / EP Tracks (${projectTracks.length})`
                  : 'Track ready'}
              </h2>
              <span className="text-xs font-mono text-emerald-700 flex items-center gap-1.5">
                <IconCheckCircle className="w-3.5 h-3.5" />
                Ready to master
              </span>
            </div>

            <div className="space-y-3">
              {projectTracks.map((track) => {
                const a = track.analysis;
                const isLead = track.id === (leadTrackId || projectTracks[0]?.id);
                return (
                  <div
                    key={track.id}
                    className="p-4 rounded-xl bg-surface/70 border border-hairline flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#141413] flex items-center justify-center text-white shrink-0">
                        <IconMusicNote className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-[#141413] truncate">
                            {track.name}
                          </p>
                          {projectTracks.length > 1 && isLead && (
                            <span className="px-2 py-0.5 rounded bg-primary-muted text-primary text-[10px] font-mono uppercase shrink-0">
                              Lead
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-stone-500 mt-0.5">
                          {formatDuration(track.duration)} · {(a.sampleRate / 1000).toFixed(1)} kHz ·{' '}
                          {a.channels === 1 ? 'Mono' : 'Stereo'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {projectTracks.length > 1 && !isLead && (
                        <button
                          type="button"
                          onClick={() => setLeadTrackId(track.id)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-white border border-hairline text-stone-600 hover:text-[#141413] cursor-pointer"
                        >
                          Set Lead
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeTrack(track.id)}
                        className="p-1.5 rounded-md text-stone-500 hover:text-red-600 hover:bg-white transition-colors cursor-pointer"
                        aria-label={`Remove ${track.name}`}
                      >
                        <IconTrash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 pt-5 border-t border-hairline flex justify-end">
              <Button
                size="lg"
                variant="primary"
                onClick={handleContinue}
                rightIcon={<IconArrowRight className="w-4 h-4" />}
              >
                Continue
              </Button>
            </div>
          </div>

          {projectTracks.length > 1 && (
            <AlbumSequencer
              tracks={projectTracks}
              hasAccess={canUseAlbumSeq}
              onRequestUnlock={() => setGatedFeature('album_sequencer')}
              onMoveTrack={handleMoveTrack}
              onUpdateSequence={handleUpdateSequence}
            />
          )}
        </div>
      )}

      <ProFeatureGateModal
        featureId={gatedFeature}
        onClose={() => setGatedFeature(null)}
      />
    </div>
  );
};

export default UploadAudioPage;