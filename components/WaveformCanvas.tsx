import React, { useRef, useEffect, useMemo, useState } from 'react';

export interface LoopRegion {
  start: number; // 0..1 normalized
  end: number;   // 0..1 normalized
}

interface WaveformCanvasProps {
  buffer: AudioBuffer | null;
  progress?: number; // 0..1 playhead position
  onSeek?: (progress: number) => void;
  loopRegion?: LoopRegion | null;
  loopEnabled?: boolean;
  onLoopRegionChange?: (region: LoopRegion | null) => void;
  accentColor?: string;
  height?: number;
}

const formatMiniTime = (sec: number): string => {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  buffer,
  progress = 0,
  onSeek,
  loopRegion = null,
  loopEnabled = false,
  onLoopRegionChange,
  accentColor = '#e85d2a',
  height = 148,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<{ x: number; ratio: number } | null>(null);
  const [draftLoop, setDraftLoop] = useState<LoopRegion | null>(null);

  // Precompute downsampled peak + RMS envelope (360 columns) whenever buffer changes
  const peaks = useMemo(() => {
    if (!buffer) return null;
    const cols = 360;
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    const len = left.length;
    const step = Math.max(1, Math.floor(len / cols));

    const maxArr = new Float32Array(cols);
    const rmsArr = new Float32Array(cols);

    for (let i = 0; i < cols; i++) {
      const start = i * step;
      const end = Math.min(len, start + step);
      let peak = 0;
      let sumSq = 0;
      const stride = Math.max(1, Math.floor((end - start) / 128));
      let count = 0;
      for (let j = start; j < end; j += stride) {
        const s = 0.5 * (left[j] + right[j]);
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sumSq += s * s;
        count++;
      }
      maxArr[i] = Math.min(1, peak);
      rmsArr[i] = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 1.35);
    }
    return { maxArr, rmsArr, cols };
  }, [buffer]);

  const activeLoop = draftLoop || loopRegion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, rect.width);
    const h = Math.max(80, rect.height);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal reference lines (-6dB, 0 center)
    const midY = h / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.moveTo(0, h * 0.25);
    ctx.lineTo(w, h * 0.25);
    ctx.moveTo(0, h * 0.75);
    ctx.lineTo(w, h * 0.75);
    ctx.stroke();

    // Highlighted Loop Region overlay (behind waveform)
    if (activeLoop && activeLoop.end > activeLoop.start + 0.005) {
      const lx1 = activeLoop.start * w;
      const lx2 = activeLoop.end * w;
      ctx.fillStyle =
        loopEnabled || draftLoop
          ? 'rgba(232, 93, 42, 0.16)'
          : 'rgba(161, 161, 170, 0.10)';
      ctx.fillRect(lx1, 0, lx2 - lx1, h);

      // Top loop bracket bar
      ctx.fillStyle = loopEnabled || draftLoop ? '#e85d2a' : '#71717a';
      ctx.fillRect(lx1, 0, lx2 - lx1, 3);

      // Vertical loop markers
      ctx.strokeStyle = loopEnabled || draftLoop ? 'rgba(232, 93, 42, 0.85)' : 'rgba(161, 161, 170, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx1, 0);
      ctx.lineTo(lx1, h);
      ctx.moveTo(lx2, 0);
      ctx.lineTo(lx2, h);
      ctx.stroke();

      // Loop time badge
      if (buffer && lx2 - lx1 > 64) {
        const label = `LOOP ${formatMiniTime(activeLoop.start * buffer.duration)} – ${formatMiniTime(
          activeLoop.end * buffer.duration
        )}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const textW = ctx.measureText(label).width;
        const bx = Math.min(w - textW - 12, lx1 + 6);
        ctx.fillStyle = 'rgba(11, 11, 13, 0.82)';
        ctx.fillRect(bx - 3, 6, textW + 6, 15);
        ctx.fillStyle = loopEnabled || draftLoop ? '#fdba74' : '#a1a1aa';
        ctx.fillText(label, bx, 17);
      }
    }

    if (!peaks) return;

    const { maxArr, rmsArr, cols } = peaks;
    const barPitch = w / cols;
    const barW = Math.max(1.2, barPitch - 0.8);
    const playX = Math.max(0, Math.min(w, progress * w));

    for (let i = 0; i < cols; i++) {
      const x = i * barPitch;
      const isPlayed = x <= playX;
      const peakH = Math.max(2, maxArr[i] * (h * 0.44));
      const rmsH = Math.max(1, rmsArr[i] * (h * 0.44));

      // Outer peak envelope
      ctx.fillStyle = isPlayed ? `${accentColor}55` : 'rgba(161, 161, 170, 0.22)';
      ctx.fillRect(x, midY - peakH, barW, peakH * 2);

      // Inner dense RMS core
      ctx.fillStyle = isPlayed ? accentColor : 'rgba(212, 212, 216, 0.55)';
      ctx.fillRect(x, midY - rmsH, barW, rmsH * 2);
    }

    // Crisp playhead line
    if (progress > 0 && progress < 1) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(playX, 4);
      ctx.lineTo(playX, h - 4);
      ctx.stroke();
    }
  }, [peaks, progress, accentColor, activeLoop, loopEnabled, draftLoop, buffer]);

  const getRatio = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onSeek && !onLoopRegionChange) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, ratio: getRatio(e.clientX) };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current || !onLoopRegionChange) return;
    if (Math.abs(e.clientX - dragStartRef.current.x) >= 8) {
      const curRatio = getRatio(e.clientX);
      const start = Math.min(dragStartRef.current.ratio, curRatio);
      const end = Math.max(dragStartRef.current.ratio, curRatio);
      if (end - start >= 0.015) {
        setDraftLoop({ start, end });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const dragStart = dragStartRef.current;
    dragStartRef.current = null;
    if (!dragStart) return;

    const movedPx = Math.abs(e.clientX - dragStart.x);
    if (movedPx >= 8 && onLoopRegionChange) {
      const endRatio = getRatio(e.clientX);
      const start = Math.min(dragStart.ratio, endRatio);
      const end = Math.max(dragStart.ratio, endRatio);
      setDraftLoop(null);
      if (end - start >= 0.015) {
        onLoopRegionChange({ start, end });
        onSeek?.(start);
        return;
      }
    }

    setDraftLoop(null);
    onSeek?.(getRatio(e.clientX));
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragStartRef.current = null;
        setDraftLoop(null);
      }}
      style={{ height: `${height}px` }}
      className={`w-full block rounded-lg select-none touch-none ${
        onSeek || onLoopRegionChange ? 'cursor-crosshair' : ''
      }`}
      aria-label="Audio waveform visualizer. Click to seek or drag to loop."
    />
  );
};

export default WaveformCanvas;
