import React, { useRef, useEffect, useState } from 'react';

interface StereoVectorscopeProps {
  audioContext: AudioContext | null;
  sourceNode: AudioNode | null;
  isPlaying: boolean;
  staticCorrelation?: number | null;
}

/**
 * Real-time Studio Lissajous Vectorscope (Goniometer) & Phase Correlation Meter (-1..+1).
 * Uses a ChannelSplitterNode into dual L/R AnalyserNodes to plot rotated Mid/Side phase clouds.
 */
const StereoVectorscope: React.FC<StereoVectorscopeProps> = ({
  audioContext,
  sourceNode,
  isPlaying,
  staticCorrelation = null,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [liveCorr, setLiveCorr] = useState<number>(staticCorrelation ?? 1.0);
  const smoothedCorrRef = useRef<number>(staticCorrelation ?? 1.0);

  useEffect(() => {
    if (!isPlaying && staticCorrelation !== null && staticCorrelation !== undefined) {
      smoothedCorrRef.current = staticCorrelation;
      setLiveCorr(staticCorrelation);
    }
  }, [isPlaying, staticCorrelation]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let splitter: ChannelSplitterNode | null = null;
    let analyserL: AnalyserNode | null = null;
    let analyserR: AnalyserNode | null = null;

    if (audioContext && sourceNode) {
      try {
        splitter = audioContext.createChannelSplitter(2);
        analyserL = audioContext.createAnalyser();
        analyserR = audioContext.createAnalyser();
        analyserL.fftSize = 1024;
        analyserR.fftSize = 1024;
        sourceNode.connect(splitter);
        splitter.connect(analyserL, 0);
        splitter.connect(analyserR, 1);
      } catch {
        splitter = null;
        analyserL = null;
        analyserR = null;
      }
    }

    const bufL = analyserL ? new Float32Array(analyserL.fftSize) : null;
    const bufR = analyserR ? new Float32Array(analyserR.fftSize) : null;
    let frameCount = 0;

    const draw = () => {
      rafId = requestAnimationFrame(draw);
      frameCount++;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(120, rect.width);
      const h = Math.max(100, rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Phosphor persistence fade when playing, clean dark clear when idle
      if (isPlaying) {
        ctx.fillStyle = 'rgba(11, 11, 13, 0.28)';
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.clearRect(0, 0, w, h);
      }

      const cx = w / 2;
      const cy = h / 2 + 4;
      const radius = Math.min(w * 0.43, h * 0.44);

      // Draw studio goniometer graticule (semicircle / diamond + L, R, M axes)
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      // M (vertical) & S (horizontal) + L/R 45° axes
      const diag = radius * Math.SQRT1_2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx - diag, cy - diag);
      ctx.lineTo(cx + diag, cy + diag);
      ctx.moveTo(cx + diag, cy - diag);
      ctx.lineTo(cx - diag, cy + diag);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = '#71717a';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('M', cx, cy - radius + 9);
      ctx.fillText('L', cx - diag - 6, cy - diag + 3);
      ctx.fillText('R', cx + diag + 6, cy - diag + 3);
      ctx.fillText('-S', cx - radius + 8, cy - 3);
      ctx.fillText('+S', cx + radius - 8, cy - 3);

      if (analyserL && analyserR && bufL && bufR && isPlaying) {
        analyserL.getFloatTimeDomainData(bufL);
        analyserR.getFloatTimeDomainData(bufR);

        let sumLR = 0;
        let sumLL = 0;
        let sumRR = 0;
        for (let i = 0; i < bufL.length; i++) {
          const l = bufL[i];
          const r = bufR[i];
          sumLR += l * r;
          sumLL += l * l;
          sumRR += r * r;
        }

        const denom = Math.sqrt(sumLL * sumRR);
        if (denom > 1e-6) {
          const instCorr = Math.max(-1, Math.min(1, sumLR / denom));
          smoothedCorrRef.current = smoothedCorrRef.current * 0.8 + instCorr * 0.2;
        }

        if (frameCount % 4 === 0) {
          setLiveCorr(smoothedCorrRef.current);
        }

        // Lissajous trace: X = (R - L) * 0.707, Y = -(L + R) * 0.707
        const corr = smoothedCorrRef.current;
        ctx.strokeStyle =
          corr < 0 ? 'rgba(239, 68, 68, 0.85)' : corr < 0.35 ? 'rgba(245, 158, 11, 0.85)' : 'rgba(232, 93, 42, 0.82)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        const stride = 2;
        for (let i = 0; i < bufL.length; i += stride) {
          const l = bufL[i];
          const r = bufR[i];
          const side = (r - l) * 0.7071;
          const mid = (l + r) * 0.7071;
          const px = cx + Math.max(-1, Math.min(1, side * 1.15)) * radius;
          const py = cy - Math.max(-1, Math.min(1, mid * 1.15)) * radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      if (splitter && sourceNode) {
        try {
          sourceNode.disconnect(splitter);
        } catch {
          // Ignore
        }
      }
      if (splitter) {
        try {
          splitter.disconnect();
        } catch {
          // Ignore
        }
      }
    };
  }, [audioContext, sourceNode, isPlaying]);

  const corrClamped = Math.max(-1, Math.min(1, liveCorr));
  const indicatorPct = ((corrClamped + 1) / 2) * 100;
  const corrColor =
    corrClamped < 0
      ? 'text-red-400'
      : corrClamped < 0.35
      ? 'text-amber-400'
      : 'text-emerald-400';

  return (
    <div className="studio-screen rounded-lg p-3 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between text-[10px] font-mono mb-1">
        <span className="uppercase text-zinc-400">Vectorscope</span>
        <span className={`tabular-nums font-semibold ${corrColor}`}>
          φ {corrClamped >= 0 ? '+' : ''}
          {corrClamped.toFixed(2)}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        className="w-full h-[84px] block"
        aria-label="Live stereo phase vectorscope"
      />

      {/* Phase Correlation Bar (-1 .. 0 .. +1) */}
      <div className="mt-1.5">
        <div className="relative h-1.5 rounded-full bg-[#262523] overflow-hidden border border-[#3a3835]">
          {/* Center 0 tick */}
          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-zinc-400/70" />
          {/* Active bar from center */}
          <div
            className={`absolute top-0 bottom-0 transition-all duration-75 ${
              corrClamped < 0 ? 'bg-red-500' : corrClamped < 0.35 ? 'bg-amber-400' : 'bg-emerald-500'
            }`}
            style={
              corrClamped >= 0
                ? { left: '50%', width: `${corrClamped * 50}%` }
                : { left: `${indicatorPct}%`, width: `${Math.abs(corrClamped) * 50}%` }
            }
          />
        </div>
        <div className="flex justify-between text-[8px] font-mono text-zinc-400 mt-0.5">
          <span>-1</span>
          <span>0</span>
          <span>+1</span>
        </div>
      </div>
    </div>
  );
};

export default StereoVectorscope;
