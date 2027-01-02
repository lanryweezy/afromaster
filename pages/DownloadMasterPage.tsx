import React, { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../contexts/AppContext';
import {
  AppPage,
  ExportBitDepth,
  ExportFormat,
  ExportSampleRate,
  PaymentTransaction,
  ProFeatureId,
  ReleaseMetadata,
} from '../types';
import Button from '../components/Button';
import Modal from '../components/Modal';
import PaystackCheckoutModal from '../components/PaystackCheckoutModal';
import ProFeatureGateModal from '../components/ProFeatureGateModal';
import { encodeWAV } from '../utils/wavEncoder';
import { formatIsrc, isValidIsrc } from '../utils/metadataEncoder';
import type { ZipEntryInput } from '../utils/zipBuilder';
import {
  extractPromoSnippetBuffer,
  resampleAudioBuffer,
} from '../services/resamplerService';
import {
  drawVisualizerFrame,
  PromoAspectRatio,
  renderPromoVisualizerVideo,
} from '../services/promoVideoService';
import {
  generateAlbumCueSheet,
  renderSequencedAlbumBuffer,
} from '../services/albumSequencerService';
import {
  CREDIT_PLANS,
  CreditPlan,
  SupportedCurrency,
  formatPlanPrice,
  formatPerTrackPrice,
} from '../services/paymentService';
import { analyticsService } from '../services/analyticsService';
import { buildWhatsAppSupportUrl } from '../utils/supportLinks';
import {
  IconDownload,
  IconCheckCircle,
  IconArrowLeft,
  IconRefresh,
  IconLockClosed,
  IconAlertTriangle,
} from '../constants';

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'wav',
    label: 'WAV',
    badge: 'Streaming',
    desc: 'Best for Spotify, Apple Music & DistroKid',
  },
  {
    id: 'mp3',
    label: 'MP3',
    badge: '320 kbps',
    desc: 'Best for WhatsApp, email & sharing',
  },
  {
    id: 'flac',
    label: 'FLAC',
    badge: 'Lossless',
    desc: 'Smaller lossless file for archival',
  },
];

// Default studio-standard delivery parameters (zero clutter on screen)
const DEFAULT_BIT_DEPTH: ExportBitDepth = 24;
const DEFAULT_SAMPLE_RATE: ExportSampleRate = 44100;

const DownloadMasterPage: React.FC = () => {
  const {
    setCurrentPage,
    projectTracks,
    leadTrackId,
    masteringVariations,
    activeVariationId,
    credits,
    user,
    recordPurchase,
    hasProAccess,
    consumeCreditsForExport,
    isExportUnlocked,
    resetSession,
  } = useAppContext();

  const selectedVariation =
    masteringVariations.find((v) => v.id === activeVariationId) || masteringVariations[0];
  const leadTrack = projectTracks.find((t) => t.id === leadTrackId) || projectTracks[0];

  const [exportFormat, setExportFormat] = useState<ExportFormat>('wav');
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [downloadedCount, setDownloadedCount] = useState(0);
  const [isCreditPickerOpen, setIsCreditPickerOpen] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState<CreditPlan | null>(null);
  const [gatedFeature, setGatedFeature] = useState<ProFeatureId | null>(null);
  const [currency, setCurrency] = useState<SupportedCurrency>('NGN');
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [showExtras, setShowExtras] = useState(false);
  const [pendingAutoDownload, setPendingAutoDownload] = useState(false);

  // Optional Release Metadata & Cover Art state (tucked behind toggle)
  const [metadata, setMetadata] = useState<ReleaseMetadata>(() => ({
    title: (leadTrack?.name || 'Studio Master').replace(/\.[^/.]+$/, '').replace(/_/g, ' '),
    artist: user?.name || '',
    album: projectTracks.length > 1 ? 'Studio EP' : '',
    producer: '',
    isrc: '',
    year: String(new Date().getFullYear()),
    genre: selectedVariation?.settings.genre || 'Afrobeats',
    coverArtBytes: null,
    coverArtMime: undefined,
    coverArtDataUrl: undefined,
  }));

  // Optional 30-Second Promo Snippet & Visualizer Video state
  const [promoAspect, setPromoAspect] = useState<PromoAspectRatio>('9:16');
  const [isRenderingPromo, setIsRenderingPromo] = useState(false);
  const [promoProgress, setPromoProgress] = useState(0);
  const [promoError, setPromoError] = useState<string | null>(null);
  const posterCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (projectTracks.length === 0 || !selectedVariation) {
      setCurrentPage(AppPage.UPLOAD);
    }
  }, [projectTracks.length, selectedVariation, setCurrentPage]);

  useEffect(() => {
    if (!showExtras) return;
    const canvas = posterCanvasRef.current;
    if (!canvas || !leadTrack || !selectedVariation) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const afterA = selectedVariation.projectAnalyses?.[leadTrack.id] || selectedVariation.analysis;
    const lufsLabel = afterA
      ? `${afterA.integratedLufs.toFixed(1)} LUFS · ${afterA.truePeakDb.toFixed(1)} dBTP`
      : 'STUDIO MASTER';

    const w = 360;
    const h = promoAspect === '9:16' ? 640 : 360;
    canvas.width = w;
    canvas.height = h;

    const renderPoster = (img: HTMLImageElement | null) => {
      ctx.save();
      ctx.scale(0.5, 0.5);
      drawVisualizerFrame(
        ctx,
        w * 2,
        h * 2,
        null,
        0.35,
        Math.min(30, leadTrack.duration),
        metadata,
        selectedVariation.name,
        lufsLabel,
        img
      );
      ctx.restore();
    };

    if (metadata.coverArtDataUrl) {
      const img = new Image();
      img.onload = () => renderPoster(img);
      img.onerror = () => renderPoster(null);
      img.src = metadata.coverArtDataUrl;
    } else {
      renderPoster(null);
    }
  }, [showExtras, metadata, promoAspect, leadTrack, selectedVariation]);

  if (!leadTrack || !selectedVariation) return null;

  const isDemoTrack = Boolean(projectTracks.every((t) => t.isDemo));
  const isStemAware = selectedVariation.settings.masteringTier === 'stem-aware';
  const creditsPerTrack = isStemAware ? 2 : 1;
  const exportKey = `${projectTracks.map((t) => t.id).join('_')}_${selectedVariation.id}${
    isStemAware ? '_stem' : ''
  }`;
  const alreadyUnlocked = isDemoTrack || isExportUnlocked(exportKey);
  const requiredCredits = alreadyUnlocked ? 0 : projectTracks.length * creditsPerTrack;
  const hasEnoughCredits = alreadyUnlocked || credits >= requiredCredits;
  const canUseAlbumSeq = hasProAccess('album_sequencer');
  const isrcOk = isValidIsrc(metadata.isrc);

  const recommendedPack =
    CREDIT_PLANS.find((p) => p.credits >= Math.max(1, requiredCredits - credits)) ||
    CREDIT_PLANS[CREDIT_PLANS.length - 1];

  const afterAnalysis =
    selectedVariation.projectAnalyses?.[leadTrack.id] || selectedVariation.analysis;

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  const ensureCreditsUnlocked = async (): Promise<boolean> => {
    setPaymentMessage(null);
    analyticsService.trackDownloadClicked(exportFormat, hasEnoughCredits);
    if (alreadyUnlocked) return true;
    if (!hasEnoughCredits) {
      setPendingAutoDownload(true);
      setIsCreditPickerOpen(true);
      return false;
    }
    const ok = await consumeCreditsForExport(
      exportKey,
      projectTracks.length,
      isStemAware ? 'stem-aware' : 'standard'
    );
    if (!ok) {
      setPendingAutoDownload(true);
      setIsCreditPickerOpen(true);
      return false;
    }
    return true;
  };

  const encodeTrackWithSettings = async (
    buffer: AudioBuffer,
    trackMeta: ReleaseMetadata
  ): Promise<{ blob: Blob; ext: string; suffix: string }> => {
    const resampled = resampleAudioBuffer(
      buffer,
      DEFAULT_SAMPLE_RATE,
      selectedVariation.settings.limiter.threshold || -1.0
    );

    if (exportFormat === 'mp3') {
      const { encodeMP3 } = await import('../utils/mp3Encoder');
      return {
        blob: encodeMP3(resampled, 320, trackMeta),
        ext: 'mp3',
        suffix: '320kbps',
      };
    }
    if (exportFormat === 'flac') {
      const { encodeFLAC } = await import('../utils/flacEncoder');
      return {
        blob: encodeFLAC(resampled, 24, trackMeta),
        ext: 'flac',
        suffix: '24bit',
      };
    }
    return {
      blob: encodeWAV(resampled, DEFAULT_BIT_DEPTH, trackMeta),
      ext: 'wav',
      suffix: '24bit',
    };
  };

  const handleCoverArtChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const reader = new FileReader();
    reader.onload = () => {
      setMetadata((prev) => ({
        ...prev,
        coverArtBytes: bytes,
        coverArtMime: file.type || 'image/jpeg',
        coverArtDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleExportPrimary = async () => {
    if (!(await ensureCreditsUnlocked())) return;
    setIsExporting(true);
    try {
      const slug = selectedVariation.name.replace(/\s+/g, '_');

      if (projectTracks.length > 1) {
        const zipEntries: ZipEntryInput[] = [];
        for (let i = 0; i < projectTracks.length; i++) {
          const track = projectTracks[i];
          const buffer = selectedVariation.projectBuffers?.[track.id] || track.audioBuffer;
          if (!buffer) continue;

          setExportStatus(
            `Preparing track ${i + 1}/${projectTracks.length} (${exportFormat.toUpperCase()})...`
          );
          await new Promise((r) => setTimeout(r, 15));

          const baseName = track.name.replace(/\.[^/.]+$/, '');
          const trackMeta: ReleaseMetadata = {
            ...metadata,
            title: baseName.replace(/_/g, ' '),
            album: metadata.album || 'Afromaster Album Release',
          };
          const { blob, ext, suffix } = await encodeTrackWithSettings(buffer, trackMeta);
          const prefix = `${String(i + 1).padStart(2, '0')}_`;
          zipEntries.push({
            filename: `${prefix}${baseName}_${slug}_${suffix}.${ext}`,
            data: blob,
          });
        }

        setExportStatus('Bundling Album .ZIP...');
        const { createZipBlob } = await import('../utils/zipBuilder');
        const zipBlob = await createZipBlob(zipEntries);
        const albumSlug = (metadata.album || 'Afromaster_Album').replace(/[^a-zA-Z0-9_-]+/g, '_');
        triggerBlobDownload(zipBlob, `${albumSlug}_${slug}_${exportFormat.toUpperCase()}.zip`);
        setDownloadedCount((c) => c + 1);
      } else {
        const buffer = selectedVariation.projectBuffers?.[leadTrack.id] || leadTrack.audioBuffer;
        setExportStatus(`Preparing ${exportFormat.toUpperCase()} download...`);
        await new Promise((r) => setTimeout(r, 15));
        const { blob, ext, suffix } = await encodeTrackWithSettings(buffer, metadata);
        const baseName = (metadata.title || leadTrack.name.replace(/\.[^/.]+$/, '')).replace(
          /[^a-zA-Z0-9_-]+/g,
          '_'
        );
        triggerBlobDownload(blob, `${baseName}_${slug}_${suffix}.${ext}`);
        setDownloadedCount((c) => c + 1);
      }
    } finally {
      setIsExporting(false);
      setExportStatus('');
    }
  };

  const handleExportSequencedAlbum = async () => {
    setPaymentMessage(null);
    if (!canUseAlbumSeq) {
      setGatedFeature('album_sequencer');
      return;
    }
    if (!(await ensureCreditsUnlocked())) return;

    setIsExporting(true);
    setExportStatus('Rendering sequenced album...');
    try {
      await new Promise((r) => setTimeout(r, 15));
      const { buffer, cuePoints } = renderSequencedAlbumBuffer(
        projectTracks,
        selectedVariation.projectBuffers || {}
      );
      const slug = selectedVariation.name.replace(/\s+/g, '_');
      const { blob, ext, suffix } = await encodeTrackWithSettings(buffer, {
        ...metadata,
        title: metadata.album || 'Sequenced Album Master',
      });
      const audioName = `Afromaster_Sequenced_Album_${slug}_${suffix}.${ext}`;
      const cueText = generateAlbumCueSheet(
        metadata.album || 'Afromaster Sequenced Release',
        audioName,
        cuePoints
      );
      const { createZipBlob } = await import('../utils/zipBuilder');
      const zipBlob = await createZipBlob([
        { filename: audioName, data: blob },
        { filename: `Afromaster_Sequenced_Album_${slug}.cue`, data: cueText },
      ]);
      triggerBlobDownload(zipBlob, `Afromaster_Sequenced_Album_${slug}.zip`);
      setDownloadedCount((c) => c + 1);
    } finally {
      setIsExporting(false);
      setExportStatus('');
    }
  };

  const handleExportPromoAudio = async () => {
    if (!(await ensureCreditsUnlocked())) return;
    setPromoError(null);
    setIsExporting(true);
    setExportStatus('Creating 30s promo audio clip...');
    try {
      await new Promise((r) => setTimeout(r, 15));
      const buffer = selectedVariation.projectBuffers?.[leadTrack.id] || leadTrack.audioBuffer;
      const { buffer: snippetBuf } = extractPromoSnippetBuffer(buffer, 30);
      const promoMeta: ReleaseMetadata = {
        ...metadata,
        title: `${metadata.title || 'Track'} (30s Promo)`,
      };
      const { blob, ext, suffix } = await encodeTrackWithSettings(snippetBuf, promoMeta);
      const baseName = (metadata.title || leadTrack.name.replace(/\.[^/.]+$/, '')).replace(
        /[^a-zA-Z0-9_-]+/g,
        '_'
      );
      triggerBlobDownload(blob, `${baseName}_30s_Promo_${suffix}.${ext}`);
      setDownloadedCount((c) => c + 1);
    } finally {
      setIsExporting(false);
      setExportStatus('');
    }
  };

  const handleRenderPromoVideo = async () => {
    if (!(await ensureCreditsUnlocked())) return;
    setPromoError(null);
    setIsRenderingPromo(true);
    setPromoProgress(2);
    try {
      const buffer = selectedVariation.projectBuffers?.[leadTrack.id] || leadTrack.audioBuffer;
      const { buffer: snippetBuf } = extractPromoSnippetBuffer(buffer, 30);
      const lufsLabel = afterAnalysis
        ? `${afterAnalysis.integratedLufs.toFixed(1)} LUFS · ${afterAnalysis.truePeakDb.toFixed(1)} dBTP`
        : 'STUDIO MASTER';

      const result = await renderPromoVisualizerVideo(snippetBuf, {
        aspectRatio: promoAspect,
        metadata,
        variationName: selectedVariation.name,
        lufsLabel,
        onProgress: (pct) => setPromoProgress(pct),
      });

      const baseName = (metadata.title || leadTrack.name.replace(/\.[^/.]+$/, '')).replace(
        /[^a-zA-Z0-9_-]+/g,
        '_'
      );
      const ratioTag = promoAspect === '9:16' ? 'Reels_9x16' : 'Square_1x1';
      triggerBlobDownload(
        result.blob,
        `${baseName}_Promo_Visualizer_${ratioTag}.${result.extension}`
      );
      setDownloadedCount((c) => c + 1);
    } catch (err) {
      setPromoError(
        err instanceof Error ? err.message : 'Unable to record promo video in this browser.'
      );
    } finally {
      setIsRenderingPromo(false);
      setPromoProgress(0);
    }
  };

  // Auto-download immediately after credits arrive from Paystack checkout
  useEffect(() => {
    if (pendingAutoDownload && hasEnoughCredits && !isExporting) {
      setPendingAutoDownload(false);
      handleExportPrimary();
    }
  }, [pendingAutoDownload, hasEnoughCredits, isExporting]);

  const handlePaymentComplete = (txn: PaymentTransaction, plan: CreditPlan) => {
    recordPurchase(txn, plan.tierGrant, plan.billingCycle);
    analyticsService.trackPaymentCompleted(plan.id, txn.currency, txn.creditsAdded);
    setCheckoutPlan(null);
    setIsCreditPickerOpen(false);
    if (!alreadyUnlocked) {
      setPendingAutoDownload(true);
    }
    setPaymentMessage(
      `Payment confirmed (+${txn.creditsAdded} credits added). Starting your download now.`
    );
  };

  const estimatedMb = (() => {
    const totalSec = projectTracks.reduce(
      (sum, t) => sum + (selectedVariation.projectBuffers?.[t.id]?.duration || t.duration),
      0
    );
    if (exportFormat === 'mp3') {
      return ((totalSec * 320000) / (8 * 1024 * 1024)).toFixed(1);
    }
    const rawBytes = totalSec * DEFAULT_SAMPLE_RATE * 2 * (DEFAULT_BIT_DEPTH / 8);
    const compressionFactor = exportFormat === 'flac' ? 0.62 : 1.0;
    return ((rawBytes * compressionFactor) / (1024 * 1024)).toFixed(1);
  })();

  const whatsappHelpUrl = buildWhatsAppSupportUrl(
    `downloading "${leadTrack.name}" (${exportFormat.toUpperCase()})`
  );

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700 mb-1.5">
            <IconCheckCircle className="w-4 h-4" />
            Ready to download
          </div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Download Master
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            {selectedVariation.name} ·{' '}
            {projectTracks.length === 1 ? leadTrack.name : `${projectTracks.length} Album Tracks`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreditPickerOpen(true)}
          className="px-3.5 py-2 rounded-xl studio-inset hover:border-[#141413] transition-colors text-xs font-mono self-start flex items-center gap-2 cursor-pointer"
        >
          <span className="studio-led studio-led-primary" />
          <span className="text-stone-600">Credits: </span>
          <span className="text-[#141413] font-semibold tabular-nums">{credits}</span>
          <span className="text-primary font-semibold ml-1">+ Buy</span>
        </button>
      </div>

      {/* Main Focused Download Card */}
      <div className="studio-panel rounded-2xl p-5 sm:p-7 space-y-6">
        {/* Format Picker */}
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-stone-500 mb-2.5">
            Choose format
          </p>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {FORMAT_OPTIONS.map((fmt) => {
              const active = exportFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setExportFormat(fmt.id)}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#141413] border-[#141413] text-white'
                      : 'bg-surface/60 border-hairline text-[#141413] hover:border-stone-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className={`text-sm font-semibold ${active ? 'text-white' : 'text-[#141413]'}`}>
                      {fmt.label}
                    </span>
                    <span
                      className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'bg-white border border-hairline text-stone-600'
                      }`}
                    >
                      {fmt.badge}
                    </span>
                  </div>
                  <p className={`text-[11px] leading-snug ${active ? 'text-stone-300' : 'text-stone-500'}`}>
                    {fmt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Credit / Payment Status Strip */}
        <div className="px-4 py-3 rounded-xl bg-surface/70 border border-hairline flex flex-wrap items-center justify-between gap-2 text-xs">
          {isDemoTrack ? (
            <span className="text-emerald-700 font-mono">Demo song: Free download</span>
          ) : alreadyUnlocked ? (
            <span className="text-emerald-700 font-mono">
              Unlocked{isStemAware ? ' (Stem-Aware Master)' : ''}: Download WAV, MP3, or FLAC anytime
            </span>
          ) : hasEnoughCredits ? (
            <span className="text-stone-700">
              {isStemAware ? 'Stem-Aware Master · ' : ''}Uses{' '}
              <strong className="text-[#141413]">{requiredCredits}</strong>{' '}
              {requiredCredits === 1 ? 'credit' : 'credits'} ({credits} available)
            </span>
          ) : (
            <span className="text-amber-800 font-medium">
              {isStemAware ? 'Stem-Aware Master · ' : ''}Needs {requiredCredits}{' '}
              {requiredCredits === 1 ? 'credit' : 'credits'} to download ({credits} available)
            </span>
          )}

          {!alreadyUnlocked && (
            <button
              type="button"
              onClick={() => setIsCreditPickerOpen(true)}
              className="text-xs font-mono font-semibold text-primary hover:underline cursor-pointer"
            >
              Buy credits
            </button>
          )}
        </div>

        {paymentMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
            <IconCheckCircle className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{paymentMessage}</span>
          </div>
        )}

        {exportStatus && (
          <div className="p-3 rounded-xl bg-surface border border-primary/40 text-xs font-mono text-primary flex items-center gap-2">
            <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
            <span>{exportStatus}</span>
          </div>
        )}

        {/* Primary Download / Pay Action */}
        <div className="space-y-3">
          {hasEnoughCredits ? (
            <Button
              size="lg"
              variant="primary"
              className="w-full"
              isLoading={isExporting}
              disabled={!isrcOk}
              onClick={handleExportPrimary}
              leftIcon={<IconDownload className="w-5 h-5" />}
            >
              {projectTracks.length > 1
                ? `Download Album .ZIP (${projectTracks.length} ${exportFormat.toUpperCase()} · ~${estimatedMb} MB)`
                : `Download ${exportFormat.toUpperCase()} (~${estimatedMb} MB)`}
            </Button>
          ) : (
            <Button
              size="lg"
              variant="primary"
              className="w-full"
              onClick={() => {
                analyticsService.trackDownloadClicked(exportFormat, false);
                setPendingAutoDownload(true);
                setIsCreditPickerOpen(true);
              }}
              leftIcon={<IconLockClosed className="w-4 h-4" />}
            >
              Buy Credits to Download (From {formatPlanPrice(CREDIT_PLANS[0], currency)})
            </Button>
          )}

          {projectTracks.length > 1 && (
            <Button
              size="md"
              variant="secondary"
              className="w-full"
              isLoading={isExporting}
              onClick={handleExportSequencedAlbum}
              leftIcon={
                canUseAlbumSeq ? (
                  <IconDownload className="w-4 h-4" />
                ) : (
                  <IconLockClosed className="w-4 h-4 text-primary" />
                )
              }
            >
              {canUseAlbumSeq
                ? 'Export Sequenced Album + .CUE'
                : 'Unlock Sequenced Album + .CUE (Pro)'}
            </Button>
          )}
        </div>

        {downloadedCount > 0 && (
          <p className="text-xs font-mono text-emerald-700 text-center">Saved to downloads.</p>
        )}

        {/* Direct WhatsApp Checkout & Export Support */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs">
          <span className="text-stone-700">
            Payment transfer or download question?
          </span>
          <a
            href={whatsappHelpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-emerald-800 hover:underline"
          >
            Chat on WhatsApp Support
          </a>
        </div>

        {/* Collapsed Optional Extras: Cover Art, Song Tags & 30s Promo Clip */}
        <div className="pt-4 border-t border-hairline">
          <button
            type="button"
            onClick={() => setShowExtras((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-xs font-medium text-stone-600 hover:text-[#141413] cursor-pointer"
          >
            <span>Optional: Add cover art, song info, or 30s promo video</span>
            <span className="font-mono text-[11px] text-stone-500">
              {showExtras ? 'Hide' : 'Open'}
            </span>
          </button>

          {showExtras && (
            <div className="mt-5 space-y-6">
              {/* Cover Art & Song Tags */}
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-3 rounded-xl bg-surface/60 border border-hairline">
                  <div className="w-12 h-12 rounded-lg bg-white border border-hairline overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-mono text-stone-500">
                    {metadata.coverArtDataUrl ? (
                      <img
                        src={metadata.coverArtDataUrl}
                        alt="Cover artwork"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      'ART'
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#141413]">Cover Art</p>
                    <div className="flex items-center gap-2 mt-1">
                      <label className="px-2.5 py-1 rounded-md bg-white border border-hairline text-[11px] font-mono text-[#141413] hover:border-[#141413] cursor-pointer">
                        {metadata.coverArtDataUrl ? 'Change' : 'Upload'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleCoverArtChange}
                          className="hidden"
                        />
                      </label>
                      {metadata.coverArtDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setMetadata((prev) => ({
                              ...prev,
                              coverArtBytes: null,
                              coverArtMime: undefined,
                              coverArtDataUrl: undefined,
                            }))
                          }
                          className="text-[10px] font-mono text-stone-500 hover:text-red-700 cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                      Track Title
                    </label>
                    <input
                      type="text"
                      value={metadata.title}
                      onChange={(e) => setMetadata((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Song Title"
                      className="w-full studio-control rounded-lg px-3 py-1.5 text-xs text-[#141413] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                      Artist
                    </label>
                    <input
                      type="text"
                      value={metadata.artist}
                      onChange={(e) => setMetadata((p) => ({ ...p, artist: e.target.value }))}
                      placeholder="Artist Name"
                      className="w-full studio-control rounded-lg px-3 py-1.5 text-xs text-[#141413] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                      Producer
                    </label>
                    <input
                      type="text"
                      value={metadata.producer}
                      onChange={(e) => setMetadata((p) => ({ ...p, producer: e.target.value }))}
                      placeholder="Producer"
                      className="w-full studio-control rounded-lg px-3 py-1.5 text-xs text-[#141413] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                      Album / EP
                    </label>
                    <input
                      type="text"
                      value={metadata.album}
                      onChange={(e) => setMetadata((p) => ({ ...p, album: e.target.value }))}
                      placeholder="Single / EP Title"
                      className="w-full studio-control rounded-lg px-3 py-1.5 text-xs text-[#141413] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                      ISRC Code
                    </label>
                    <input
                      type="text"
                      value={metadata.isrc}
                      onChange={(e) =>
                        setMetadata((p) => ({ ...p, isrc: formatIsrc(e.target.value) }))
                      }
                      placeholder="NG-AF1-26-00001"
                      maxLength={15}
                      className={`w-full studio-control rounded-lg px-3 py-1.5 text-xs font-mono text-[#141413] focus:outline-none ${
                        !isrcOk ? 'border-red-500' : ''
                      }`}
                    />
                  </div>
                </div>
                {!isrcOk && (
                  <p className="text-[11px] text-red-700 flex items-center gap-1.5">
                    <IconAlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ISRC format: CC-XXX-YY-NNNNN
                  </p>
                )}
              </div>

              {/* 30-Second Promo Snippet & Visualizer */}
              <div className="pt-4 border-t border-hairline space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#141413]">
                      30s Promo Clip &amp; Video
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Ready for Reels, TikTok, and X.
                    </p>
                  </div>
                  <div className="inline-flex rounded-md bg-surface border border-hairline p-0.5 shrink-0">
                    {(['9:16', '1:1'] as PromoAspectRatio[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setPromoAspect(ratio)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                          promoAspect === ratio
                            ? 'bg-[#141413] text-white'
                            : 'text-stone-600 hover:text-[#141413]'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-center studio-inset rounded-xl p-3">
                  <canvas
                    ref={posterCanvasRef}
                    className={`rounded-lg border border-hairline ${
                      promoAspect === '9:16' ? 'h-44 w-[99px]' : 'h-40 w-40'
                    }`}
                    aria-label="30-second promo visualizer preview"
                  />
                </div>

                {isRenderingPromo && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono text-primary">
                      <span>Recording promo video...</span>
                      <span className="tabular-nums">{promoProgress}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-150"
                        style={{ width: `${promoProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {promoError && <p className="text-xs text-red-700">{promoError}</p>}

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    isLoading={isExporting}
                    disabled={isRenderingPromo}
                    onClick={handleExportPromoAudio}
                  >
                    30s Audio Clip
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    isLoading={isRenderingPromo}
                    disabled={isExporting}
                    onClick={handleRenderPromoVideo}
                  >
                    Render Video ({promoAspect})
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation */}
        <div className="pt-4 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentPage(AppPage.PREVIEW)}
            leftIcon={<IconArrowLeft className="w-4 h-4" />}
          >
            Back
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={resetSession}
            leftIcon={<IconRefresh className="w-4 h-4" />}
          >
            Master Another Song
          </Button>
        </div>
      </div>

      {/* Credit Pack Picker Popup */}
      <Modal
        isOpen={isCreditPickerOpen}
        onClose={() => setIsCreditPickerOpen(false)}
        title="Buy credits to download"
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-stone-600">
              1 credit downloads 1 mastered song in WAV, FLAC, and MP3. Credits never expire.
            </p>
            <div className="inline-flex rounded-md bg-surface border border-hairline p-0.5 shrink-0">
              {(['NGN', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCurrency(c)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                    currency === c
                      ? 'bg-[#141413] text-white'
                      : 'text-stone-600 hover:text-[#141413]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {CREDIT_PLANS.map((pack) => {
              const highlightId = requiredCredits > 2 ? recommendedPack.id : 'artist-ep';
              const isRec = pack.id === highlightId;
              const pillLabel = pack.recommended
                ? 'Most Popular'
                : pack.unlocksProSuite
                ? 'Pro Tools'
                : null;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    setIsCreditPickerOpen(false);
                    setCheckoutPlan(pack);
                  }}
                  className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                    isRec
                      ? 'bg-[#141413] border-[#141413] text-white hover:bg-[#242321]'
                      : 'bg-white border-hairline text-[#141413] hover:border-[#141413]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-sm font-semibold ${
                          isRec ? 'text-white' : 'text-[#141413]'
                        }`}
                      >
                        {pack.name}
                      </span>
                      {pillLabel && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                            isRec ? 'bg-primary text-white' : 'bg-surface text-stone-700'
                          }`}
                        >
                          {pillLabel}
                        </span>
                      )}
                    </div>
                    <p className={`text-xs ${isRec ? 'text-stone-300' : 'text-stone-600'}`}>
                      {pack.credits} song credits · {formatPerTrackPrice(pack, currency)}
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-current/10 flex items-baseline justify-between">
                    <span
                      className={`text-lg font-bold tabular-nums ${
                        isRec ? 'text-white' : 'text-[#141413]'
                      }`}
                    >
                      {formatPlanPrice(pack, currency)}
                    </span>
                    <span className={`text-[11px] font-mono ${isRec ? 'text-white' : 'text-primary'}`}>
                      Select &rarr;
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </Modal>

      <PaystackCheckoutModal
        isOpen={Boolean(checkoutPlan)}
        onClose={() => setCheckoutPlan(null)}
        plan={checkoutPlan}
        currency={currency}
        onCurrencyChange={setCurrency}
        defaultEmail={user?.email || ''}
        customerName={user?.name || ''}
        userUid={user?.uid}
        onPaymentComplete={handlePaymentComplete}
      />

      <ProFeatureGateModal featureId={gatedFeature} onClose={() => setGatedFeature(null)} />
    </div>
  );
};

export default DownloadMasterPage;
