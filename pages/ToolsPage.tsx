import React, { useState } from 'react';
import { AppPage, ToolSlug } from '../types';
import { useAppContext } from '../contexts/AppContext';
import { TOOL_SEO_LIST } from '../data/seoCatalog';
import LoudnessCheckerTool from '../components/tools/LoudnessCheckerTool';
import AiMixCheckerTool from '../components/tools/AiMixCheckerTool';
import BpmKeyFinderTool from '../components/tools/BpmKeyFinderTool';
import NoiseRemoverTool from '../components/tools/NoiseRemoverTool';
import ReleaseChecklistTool from '../components/tools/ReleaseChecklistTool';
import Button from '../components/Button';
import { IconArrowLeft, IconArrowRight } from '../constants';

const ToolsPage: React.FC = () => {
  const { activeToolSlug, openTool, setCurrentPage } = useAppContext();
  const [copiedLink, setCopiedLink] = useState(false);

  const currentSharePath = activeToolSlug ? `/tools/${activeToolSlug}` : '/tools';
  const currentMeta = TOOL_SEO_LIST.find((t) => t.id === activeToolSlug);

  const handleCopyShareLink = async () => {
    const url = `${window.location.origin}${currentSharePath}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // Ignore clipboard errors
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const whatsappShareUrl = (() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://afromaster-studio-la3urceaka-ey.a.run.app';
    const shareUrl = `${origin}${currentSharePath}`;
    const text = currentMeta
      ? `${currentMeta.ogTitle} (free on Afromaster): ${shareUrl}`
      : `Free browser audio tools for artists & producers on Afromaster: ${shareUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  })();

  const renderActiveTool = (slug: ToolSlug) => {
    switch (slug) {
      case 'loudness-checker':
        return <LoudnessCheckerTool />;
      case 'mix-check':
        return <AiMixCheckerTool />;
      case 'bpm-key-finder':
        return <BpmKeyFinderTool />;
      case 'remove-noise':
        return <NoiseRemoverTool />;
      case 'release-checklist':
        return <ReleaseChecklistTool />;
      default:
        return <LoudnessCheckerTool />;
    }
  };

  // Individual Tool Page
  if (activeToolSlug) {
    const otherTools = TOOL_SEO_LIST.filter((t) => t.id !== activeToolSlug);

    return (
      <div className="bg-canvas text-[#141413]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 pb-20 space-y-10">
          {/* Top Navigation & Share Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => openTool()}
              className="inline-flex items-center gap-2 text-sm font-medium text-stone-600 hover:text-[#141413] transition-colors cursor-pointer"
            >
              <IconArrowLeft className="w-4 h-4" />
              <span>All Free Tools</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:border-emerald-400 text-xs font-medium text-emerald-900 transition-colors"
              >
                Share on WhatsApp
              </a>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="px-3 py-1.5 rounded-lg bg-white border border-hairline hover:border-[#141413] text-xs font-mono text-stone-700 transition-colors cursor-pointer"
              >
                {copiedLink ? 'Link copied' : 'Copy link'}
              </button>
            </div>
          </div>

          {/* Quick Tool Switcher Pills */}
          <div className="flex flex-wrap gap-2 pb-5 border-b border-hairline">
            {TOOL_SEO_LIST.map((tool) => {
              const active = tool.id === activeToolSlug;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => openTool(tool.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-white border-hairline text-stone-600 hover:border-[#141413] hover:text-[#141413]'
                  }`}
                >
                  {tool.shortTitle}
                </button>
              );
            })}
          </div>

          {/* Active Tool Body */}
          {renderActiveTool(activeToolSlug)}

          {/* Related Free Tools */}
          <section className="pt-8 border-t border-hairline space-y-4">
            <h2 className="text-sm font-mono uppercase tracking-wider text-stone-500">
              More Free Tools Before You Release
            </h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {otherTools.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => openTool(tool.id)}
                  className="text-left bg-white border border-hairline hover:border-[#141413] rounded-xl p-4 transition-colors cursor-pointer group"
                >
                  <p className="text-[10px] font-mono uppercase text-stone-500 mb-1">
                    {tool.category}
                  </p>
                  <h3 className="text-sm font-heading font-bold text-[#141413] group-hover:text-primary transition-colors">
                    {tool.shortTitle}
                  </h3>
                  <p className="text-xs text-stone-600 mt-1 leading-relaxed">{tool.promise}</p>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Free Tools Hub (/tools)
  return (
    <div className="bg-canvas text-[#141413]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-20 space-y-10">
        <div className="max-w-2xl space-y-3">
          <span className="inline-flex px-2.5 py-1 rounded bg-surface border border-hairline text-[11px] font-mono uppercase tracking-wider text-stone-700">
            Free Browser Tools · Zero Sign-Up Required
          </span>
          <h1 className="text-3xl sm:text-4xl font-heading font-bold tracking-tight text-[#141413]">
            Free Audio Tools for Artists &amp; Producers
          </h1>
          <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
            Check Spotify loudness, inspect mix readiness, find BPM and musical key, clean bedroom noise, and prepare your DistroKid or Audiomack release right in your browser.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {TOOL_SEO_LIST.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => openTool(tool.id)}
              className="text-left studio-panel hover:border-[#141413] rounded-2xl p-6 flex flex-col justify-between gap-4 transition-colors cursor-pointer group"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded bg-surface border border-hairline text-[10px] font-mono uppercase text-stone-700">
                    {tool.badge}
                  </span>
                  <span className="text-[11px] font-mono text-stone-500">{tool.category}</span>
                </div>
                <h2 className="text-lg sm:text-xl font-heading font-bold text-[#141413] group-hover:text-primary transition-colors">
                  {tool.ogTitle}
                </h2>
                <p className="text-sm text-stone-600 leading-relaxed">{tool.promise}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                <span>Open Free Tool</span>
                <IconArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          ))}
        </div>

        <div className="rounded-2xl bg-[#141413] text-[#f6f4ef] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-heading font-bold">
              Ready to master your full song?
            </h2>
            <p className="text-sm text-stone-300 mt-1">
              Upload your track, hear three finished versions for free, and download release-ready WAV, FLAC, or MP3.
            </p>
          </div>
          <Button
            variant="secondary"
            size="md"
            onClick={() => setCurrentPage(AppPage.UPLOAD)}
            rightIcon={<IconArrowRight className="w-4 h-4" />}
          >
            Open Mastering Studio
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ToolsPage;
