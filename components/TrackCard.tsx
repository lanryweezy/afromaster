import React from 'react';
import { AppPage, MasteredTrackInfo } from '../types';
import Button from './Button';
import { IconMusicNote, IconDownload, IconTrash, IconCog, IconLockClosed } from '../constants';
import { useAppContext } from '../contexts/AppContext';
import { encodeWAV } from '../utils/wavEncoder';

interface TrackCardProps {
  track: MasteredTrackInfo;
}

const TrackCard: React.FC<TrackCardProps> = ({ track }) => {
  const { setCurrentPage, setMasteringSettings, removeUserProject, credits, consumeCreditsForExport, isExportUnlocked } =
    useAppContext();

  const exportKey = `lib_${track.id}`;
  const isDemo = track.name.toLowerCase().includes('demo');
  const unlocked = isDemo || isExportUnlocked(exportKey);

  const handleDownload = async () => {
    if (!track.masteredBuffer) return;
    if (!unlocked) {
      if (credits < 1) {
        setCurrentPage(AppPage.BUY_CREDITS);
        return;
      }
      const ok = await consumeCreditsForExport(exportKey, 1);
      if (!ok) {
        setCurrentPage(AppPage.BUY_CREDITS);
        return;
      }
    }
    const blob = encodeWAV(track.masteredBuffer, 24);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${track.name.replace(/\.[^/.]+$/, '')}_${track.variationName.replace(/\s+/g, '_')}_24bit.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleReuseSettings = () => {
    setMasteringSettings(track.settings);
    setCurrentPage(AppPage.UPLOAD);
  };

  return (
    <div className="studio-panel rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#b7b0a3] transition-colors">
      <div>
        <div className="flex items-start justify-between gap-3 mb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-surface border border-hairline flex items-center justify-center text-[#141413] shrink-0">
              <IconMusicNote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-heading font-semibold text-[#141413] truncate" title={track.name}>
                {track.name}
              </h3>
              <p className="text-[11px] text-stone-500 font-mono">
                {track.variationName} · {new Date(track.masteredDate).toLocaleDateString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => removeUserProject(track.id)}
            className="p-1.5 rounded-md text-stone-400 hover:text-red-600 hover:bg-surface transition-colors cursor-pointer"
            aria-label={`Delete ${track.name}`}
          >
            <IconTrash className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-hairline text-center">
          <div className="studio-inset rounded-lg p-2">
            <p className="text-[9px] font-mono uppercase tracking-wider text-stone-500">Style</p>
            <p className="text-xs font-medium text-[#141413] truncate mt-0.5">{track.settings.genre}</p>
          </div>
          <div className="studio-inset rounded-lg p-2">
            <p className="text-[9px] font-mono uppercase tracking-wider text-stone-500">Loudness</p>
            <p className="text-xs font-mono tabular-nums text-[#141413] mt-0.5">
              {track.afterAnalysis ? `${track.afterAnalysis.integratedLufs.toFixed(1)} LUFS` : `${track.settings.customLoudnessValue}`}
            </p>
          </div>
          <div className="studio-inset rounded-lg p-2">
            <p className="text-[9px] font-mono uppercase tracking-wider text-stone-500">Peak</p>
            <p className="text-xs font-mono tabular-nums text-emerald-700 mt-0.5">
              {track.afterAnalysis ? `${track.afterAnalysis.truePeakDb.toFixed(1)} dB` : '-1.0 dB'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        {track.masteredBuffer ? (
          <Button
            variant="primary"
            size="sm"
            className="flex-1"
            onClick={handleDownload}
            leftIcon={unlocked || credits >= 1 ? <IconDownload className="w-3.5 h-3.5" /> : <IconLockClosed className="w-3.5 h-3.5" />}
          >
            {unlocked ? 'Download WAV' : credits >= 1 ? 'Download (1 cr)' : 'Buy Credits'}
          </Button>
        ) : (
          <span className="text-[11px] font-mono text-stone-500 flex-1">
            Audio cleared after reload
          </span>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={handleReuseSettings}
          leftIcon={<IconCog className="w-3.5 h-3.5" />}
          title="Load these settings for a new song"
        >
          Reuse
        </Button>
      </div>
    </div>
  );
};

export default TrackCard;
