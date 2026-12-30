import { ReleaseMetadata } from '../types';

export type PromoAspectRatio = '9:16' | '1:1';

export interface PromoVideoOptions {
  aspectRatio: PromoAspectRatio;
  metadata: ReleaseMetadata;
  variationName: string;
  lufsLabel?: string;
  onProgress?: (pct: number) => void;
}

export interface PromoVideoResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function pickSupportedVideoMime(): { mimeType: string; extension: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

function formatSec(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec < 10 ? '0' : ''}${sec}`;
}

export function drawVisualizerFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  freqData: Uint8Array | null,
  progress: number,
  durationSec: number,
  metadata: ReleaseMetadata,
  variationName: string,
  lufsLabel: string,
  coverImg: HTMLImageElement | null
): void {
  const isVertical = h > w;

  // 1. Deep charcoal studio background + subtle warm radial glow
  ctx.fillStyle = '#0b0b0d';
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.35, w * 0.05, w * 0.5, h * 0.45, h * 0.65);
  grad.addColorStop(0, 'rgba(232, 93, 42, 0.24)');
  grad.addColorStop(0.55, 'rgba(20, 20, 24, 0.85)');
  grad.addColorStop(1, '#0b0b0d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle hardware border frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  // 2. Top Studio Brand Pill
  ctx.fillStyle = '#e85d2a';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AFROMASTER STUDIO · MASTERED PREVIEW', w / 2, isVertical ? 82 : 62);

  // 3. Cover Art Card (or sleek Vinyl Studio Disc)
  const artSize = isVertical ? Math.round(w * 0.66) : Math.round(w * 0.44);
  const artX = Math.round((w - artSize) / 2);
  const artY = isVertical ? 130 : 88;

  ctx.save();
  ctx.beginPath();
  const r = 20;
  ctx.roundRect(artX, artY, artSize, artSize, r);
  ctx.clip();

  if (coverImg) {
    // Center-crop cover image
    const scale = Math.max(artSize / coverImg.width, artSize / coverImg.height);
    const dw = coverImg.width * scale;
    const dh = coverImg.height * scale;
    ctx.drawImage(coverImg, artX + (artSize - dw) / 2, artY + (artSize - dh) / 2, dw, dh);
  } else {
    // Procedural studio vinyl cover art
    const cardGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    cardGrad.addColorStop(0, '#18181d');
    cardGrad.addColorStop(1, '#101014');
    ctx.fillStyle = cardGrad;
    ctx.fillRect(artX, artY, artSize, artSize);

    const cx = artX + artSize / 2;
    const cy = artY + artSize / 2;
    for (let ring = 0.42; ring >= 0.18; ring -= 0.04) {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, artSize * ring, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#e85d2a';
    ctx.beginPath();
    ctx.arc(cx, cy, artSize * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0b0d';
    ctx.beginPath();
    ctx.arc(cx, cy, artSize * 0.032, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(artX, artY, artSize, artSize, r);
  ctx.stroke();

  // 4. Track Title, Artist & Telemetry Badge
  const titleY = artY + artSize + (isVertical ? 58 : 44);
  const titleText = (metadata.title || 'Untitled Master').slice(0, 34);
  const artistText = [metadata.artist || 'Studio Artist', metadata.producer ? `Prod. ${metadata.producer}` : '']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 46);

  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${isVertical ? 34 : 28}px "Space Grotesk", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(titleText, w / 2, titleY);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = `500 ${isVertical ? 20 : 17}px "Inter", system-ui, sans-serif`;
  ctx.fillText(artistText, w / 2, titleY + (isVertical ? 34 : 28));

  ctx.fillStyle = '#71717a';
  ctx.font = '13px "JetBrains Mono", monospace';
  ctx.fillText(`${variationName.toUpperCase()} · ${lufsLabel}`, w / 2, titleY + (isVertical ? 64 : 52));

  // 5. Live 40-Bar Mirrored Frequency Visualizer
  const bars = 40;
  const vizW = w - 96;
  const vizX = 48;
  const vizCenterY = isVertical ? h - 220 : h - 118;
  const maxBarH = isVertical ? 110 : 56;
  const pitch = vizW / bars;
  const barW = Math.max(4, pitch - 4);

  for (let i = 0; i < bars; i++) {
    let mag = 0.14 + 0.08 * Math.sin(progress * 24 + i * 0.45);
    if (freqData && freqData.length > 0) {
      const binIdx = Math.min(freqData.length - 1, Math.floor((i / bars) * (freqData.length * 0.55)) + 2);
      mag = Math.max(0.06, freqData[binIdx] / 255);
    }
    const bh = mag * maxBarH;
    const x = vizX + i * pitch;
    ctx.fillStyle = i / bars <= progress ? '#e85d2a' : 'rgba(228, 228, 231, 0.45)';
    ctx.fillRect(x, vizCenterY - bh, barW, bh * 2);
  }

  // 6. Progress Bar & Timecode
  const progY = h - (isVertical ? 76 : 46);
  const progW = w - 96;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(48, progY, progW, 5);
  ctx.fillStyle = '#e85d2a';
  ctx.fillRect(48, progY, progW * Math.max(0, Math.min(1, progress)), 5);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = '13px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(formatSec(progress * durationSec), 48, progY + 24);
  ctx.textAlign = 'right';
  ctx.fillText(formatSec(durationSec), w - 48, progY + 24);
}

/**
 * Renders a real-time animated visualizer video (MP4 when supported, else WebM)
 * muxed directly with the mastered 30s chorus snippet via Web Audio + MediaRecorder.
 */
export async function renderPromoVisualizerVideo(
  snippetBuffer: AudioBuffer,
  options: PromoVideoOptions
): Promise<PromoVideoResult> {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') {
    throw new Error('Visualizer video recording is not supported in this browser.');
  }

  const w = 720;
  const h = options.aspectRatio === '9:16' ? 1280 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) throw new Error('Could not initialize 2D canvas for promo video.');

  const coverImg = options.metadata.coverArtDataUrl
    ? await loadImage(options.metadata.coverArtDataUrl)
    : null;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const src = audioCtx.createBufferSource();
  src.buffer = snippetBuffer;

  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;

  const dest = audioCtx.createMediaStreamDestination();
  src.connect(analyser);
  analyser.connect(dest);

  const videoStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = pickSupportedVideoMime();
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
    audioBitsPerSecond: 192_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const durationSec = snippetBuffer.duration;
  const lufsLabel = options.lufsLabel || 'MASTERED';

  return new Promise<PromoVideoResult>((resolve, reject) => {
    let rafId = 0;
    let finished = false;
    const startWall = performance.now();

    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      try {
        src.stop();
      } catch {}
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      audioCtx.close().catch(() => {});
    };

    recorder.onerror = () => {
      finish();
      reject(new Error('Promo video recorder encountered an error.'));
    };

    recorder.onstop = () => {
      options.onProgress?.(100);
      const blob = new Blob(chunks, { type: mimeType });
      resolve({ blob, mimeType, extension });
    };

    const renderTick = () => {
      if (finished) return;
      const elapsedSec = (performance.now() - startWall) / 1000;
      const progress = Math.min(1, elapsedSec / Math.max(0.1, durationSec));
      analyser.getByteFrequencyData(freqData);
      drawVisualizerFrame(
        ctx2d,
        w,
        h,
        freqData,
        progress,
        durationSec,
        options.metadata,
        options.variationName,
        lufsLabel,
        coverImg
      );
      options.onProgress?.(Math.min(99, Math.round(progress * 100)));

      if (elapsedSec >= durationSec + 0.15) {
        finish();
        return;
      }
      rafId = requestAnimationFrame(renderTick);
    };

    src.onended = () => {
      setTimeout(finish, 120);
    };

    recorder.start(250);
    src.start(0);
    rafId = requestAnimationFrame(renderTick);
  });
}
