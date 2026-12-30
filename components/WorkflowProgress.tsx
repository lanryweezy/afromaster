import React from 'react';
import { useAppContext } from '../contexts/AppContext';
import { AppPage } from '../types';
import { IconCheck } from '../constants';

const STEPS: Array<{ label: string; page: AppPage }> = [
  { label: 'Upload', page: AppPage.UPLOAD },
  { label: 'Master', page: AppPage.SETTINGS },
  { label: 'Processing', page: AppPage.PROCESSING },
  { label: 'Listen', page: AppPage.PREVIEW },
  { label: 'Download', page: AppPage.DOWNLOAD },
];

const WorkflowProgress: React.FC = () => {
  const { currentPage, setCurrentPage, projectTracks, masteringVariations } = useAppContext();

  const currentIdx = STEPS.findIndex((s) => s.page === currentPage);
  if (currentIdx === -1) return null;

  const canJumpTo = (idx: number, page: AppPage): boolean => {
    if (currentPage === AppPage.PROCESSING) return false;
    if (page === AppPage.PROCESSING) return false;
    if (idx === currentIdx) return false;
    if (page === AppPage.UPLOAD) return true;
    if (page === AppPage.SETTINGS) return projectTracks.length > 0;
    if (page === AppPage.PREVIEW || page === AppPage.DOWNLOAD) {
      return projectTracks.length > 0 && masteringVariations.length > 0;
    }
    return false;
  };

  return (
    <nav aria-label="Mastering workflow" className="mb-8">
      <ol className="flex items-center justify-between gap-2 bg-white border border-hairline rounded-xl px-4 py-3">
        {STEPS.map((step, i) => {
          const isDone = i < currentIdx;
          const isCurrent = i === currentIdx;
          const clickable = canJumpTo(i, step.page);

          return (
            <li key={step.label} className="flex items-center flex-1 last:flex-none">
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setCurrentPage(step.page)}
                className={`flex items-center gap-2 text-xs font-medium transition-colors ${
                  clickable ? 'cursor-pointer hover:text-[#141413]' : 'cursor-default'
                } ${
                  isCurrent
                    ? 'text-[#141413] font-semibold'
                    : isDone
                    ? 'text-stone-700'
                    : 'text-stone-400'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center font-mono text-[10px] shrink-0 ${
                    isCurrent
                      ? 'bg-[#141413] text-white'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-surface text-stone-500 border border-hairline'
                  }`}
                >
                  {isDone ? <IconCheck className="w-3 h-3" /> : i + 1}
                </span>
                <span className="hidden sm:inline">{step.label}</span>
              </button>

              {i < STEPS.length - 1 && (
                <div
                  className={`flex-1 h-px mx-3 ${
                    i < currentIdx ? 'bg-emerald-600/40' : 'bg-hairline'
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default WorkflowProgress;