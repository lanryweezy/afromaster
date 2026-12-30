import React, { useRef, useEffect, useState } from 'react';
import { MasteringSettings } from '../types';

interface InteractiveMasteringCanvasProps {
  settings: MasteringSettings;
  onChange: (updates: Partial<MasteringSettings>) => void;
  mode: 'eq' | 'dynamics';
}

interface EqNode {
  id: 'bass' | 'lowMid' | 'mid' | 'presence' | 'treble';
  label: string;
  freq: number;
  gain: number;
  draggableFreq: boolean;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_LOG = Math.log10(MIN_FREQ);
const MAX_LOG = Math.log10(MAX_FREQ);

const InteractiveMasteringCanvas: React.FC<InteractiveMasteringCanvasProps> = ({
  settings,
  onChange,
  mode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const width = 760;
  const height = 270;
  const padX = 36;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const freqToX = (f: number) => padX + ((Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, f))) - MIN_LOG) / (MAX_LOG - MIN_LOG)) * plotW;
  const xToFreq = (x: number) => Math.pow(10, MIN_LOG + ((x - padX) / plotW) * (MAX_LOG - MIN_LOG));
  const gainToY = (db: number) => padY + plotH * 0.5 - (db / 8) * (plotH * 0.45);
  const yToGain = (y: number) => Math.max(-6, Math.min(6, ((padY + plotH * 0.5 - y) / (plotH * 0.45)) * 8));

  const eqNodes: EqNode[] = [
    { id: 'bass', label: 'LOW', freq: settings.eq.bassFreq, gain: settings.eq.bassGain, draggableFreq: true },
    { id: 'lowMid', label: '280Hz', freq: 280, gain: settings.eq.lowMidGain, draggableFreq: false },
    { id: 'mid', label: '1.2k', freq: 1200, gain: settings.eq.midGain, draggableFreq: false },
    { id: 'presence', label: '3.5k', freq: 3500, gain: settings.eq.presenceGain, draggableFreq: false },
    { id: 'treble', label: 'AIR', freq: settings.eq.trebleFreq, gain: settings.eq.trebleGain, draggableFreq: true },
  ];

  // Smooth magnitude approximation of our 5-band shelf + bell EQ plus subsonic HPF
  const evaluateEqDb = (freq: number): number => {
    const { eq, subsonicFilterHz } = settings;
    let db = 0;

    // 24 dB/oct subsonic HPF visual rolloff
    if (subsonicFilterHz >= 18) {
      const r = subsonicFilterHz / freq;
      db += -10 * Math.log10(1 + Math.pow(r, 8));
    }

    // Low shelf
    const lowRatio = Math.log2(freq / eq.bassFreq);
    db += eq.bassGain / (1 + Math.exp(lowRatio * 2.4));

    // Three bell curves (280Hz, 1200Hz, 3500Hz)
    const bell = (fc: number, g: number, widthOct: number) => {
      const oct = Math.log2(freq / fc);
      return g * Math.exp(-(oct * oct) / (2 * widthOct * widthOct));
    };
    db += bell(280, eq.lowMidGain, 0.65);
    db += bell(1200, eq.midGain, 0.8);
    db += bell(3500, eq.presenceGain, 0.7);

    // High shelf
    const highRatio = Math.log2(freq / eq.trebleFreq);
    db += eq.trebleGain / (1 + Math.exp(-highRatio * 2.4));

    return Math.max(-12, Math.min(8, db));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);

    // Subtle studio grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;

    if (mode === 'eq') {
      const gridFreqs = [30, 60, 100, 250, 500, 1000, 2500, 5000, 10000, 16000];
      for (const f of gridFreqs) {
        const x = freqToX(f);
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, height - padY);
        ctx.stroke();
      }
      for (const db of [-6, -3, 0, 3, 6]) {
        const y = gainToY(db);
        ctx.strokeStyle = db === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)';
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(width - padX, y);
        ctx.stroke();

        ctx.fillStyle = '#71717a';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padX - 6, y + 3);
      }

      // Fill area under EQ curve relative to 0dB
      const zeroY = gainToY(0);
      ctx.beginPath();
      ctx.moveTo(padX, zeroY);
      for (let px = 0; px <= plotW; px += 2) {
        const x = padX + px;
        const db = evaluateEqDb(xToFreq(x));
        ctx.lineTo(x, gainToY(db));
      }
      ctx.lineTo(padX + plotW, zeroY);
      ctx.closePath();
      ctx.fillStyle = 'rgba(232, 93, 42, 0.14)';
      ctx.fill();

      // Main EQ stroke
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 2) {
        const x = padX + px;
        const y = gainToY(evaluateEqDb(xToFreq(x)));
        if (px === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#e85d2a';
      ctx.lineWidth = 2.25;
      ctx.stroke();

      // Crossover markers (LR4)
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.lineWidth = 1;
      for (const xo of [settings.crossover.lowMidHz, settings.crossover.midHighHz]) {
        const x = freqToX(xo);
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, height - padY);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw draggable EQ nodes
      for (const node of eqNodes) {
        const nx = freqToX(node.freq);
        const ny = gainToY(node.gain);
        const isActive = dragging === node.id;

        ctx.beginPath();
        ctx.arc(nx, ny, isActive ? 7 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isActive ? '#ffffff' : '#18181c';
        ctx.fill();
        ctx.strokeStyle = '#e85d2a';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#d4d4d8';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${node.label} ${node.gain >= 0 ? '+' : ''}${node.gain.toFixed(1)}`, nx, ny - 11);
      }
    } else {
      // Dynamics Transfer Function (Input dB vs Output dB for Multiband + True-Peak Limiter)
      for (let i = 0; i <= 4; i++) {
        const x = padX + (plotW * i) / 4;
        const y = padY + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, height - padY);
        ctx.moveTo(padX, y);
        ctx.lineTo(width - padX, y);
        ctx.stroke();
      }

      // 1:1 Unity reference diagonal
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(padX, height - padY);
      ctx.lineTo(width - padX, padY);
      ctx.stroke();
      ctx.setLineDash([]);

      const dbToX = (db: number) => padX + ((db + 48) / 48) * plotW;
      const dbToY = (db: number) => height - padY - ((db + 48) / 48) * plotH;

      // Compression + Brickwall Ceiling curve
      const midBand = settings.bands.mid;
      const ceiling = settings.limiter.threshold;

      ctx.beginPath();
      for (let inDb = -48; inDb <= 0; inDb += 0.5) {
        let outDb = inDb;
        if (inDb > midBand.threshold) {
          outDb = midBand.threshold + (inDb - midBand.threshold) / midBand.ratio;
        }
        outDb = Math.min(ceiling, outDb + midBand.makeupGain);
        const x = dbToX(inDb);
        const y = dbToY(Math.max(-48, outDb));
        if (inDb === -48) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#e85d2a';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Ceiling horizontal guide & draggable handle
      const ceilY = dbToY(ceiling);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(padX, ceilY);
      ctx.lineTo(width - padX, ceilY);
      ctx.stroke();

      const handleX = dbToX(ceiling);
      ctx.beginPath();
      ctx.arc(handleX, ceilY, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#22c55e';
      ctx.fill();
      ctx.fillStyle = '#e4e4e7';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`True-Peak Ceiling: ${ceiling.toFixed(1)} dBTP`, width - padX - 8, ceilY + 15);
    }
  }, [settings, mode, dragging]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const scaleX = width / rect.width;
    const scaleY = height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getPointerCoords(e);
    if (mode === 'eq') {
      for (const node of eqNodes) {
        const nx = freqToX(node.freq);
        const ny = gainToY(node.gain);
        if (Math.hypot(x - nx, y - ny) < 22) {
          setDragging(node.id);
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    } else {
      setDragging('ceiling');
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    const { x, y } = getPointerCoords(e);

    if (mode === 'eq') {
      const gain = parseFloat(yToGain(y).toFixed(1));
      const freq = Math.round(xToFreq(Math.max(padX, Math.min(width - padX, x))));
      if (dragging === 'bass') {
        onChange({
          eq: { ...settings.eq, bassFreq: Math.max(45, Math.min(220, freq)), bassGain: gain },
          bassBoost: gain,
        });
      } else if (dragging === 'lowMid') {
        onChange({ eq: { ...settings.eq, lowMidGain: gain } });
      } else if (dragging === 'mid') {
        onChange({ eq: { ...settings.eq, midGain: gain } });
      } else if (dragging === 'presence') {
        onChange({ eq: { ...settings.eq, presenceGain: gain } });
      } else if (dragging === 'treble') {
        onChange({
          eq: { ...settings.eq, trebleFreq: Math.max(4500, Math.min(14000, freq)), trebleGain: gain },
          trebleBoost: gain,
        });
      }
    } else if (dragging === 'ceiling') {
      const norm = 1 - (y - padY) / plotH;
      const db = Math.max(-3.0, Math.min(-0.1, parseFloat(((norm * 48) - 48).toFixed(1))));
      onChange({ limiter: { ...settings.limiter, threshold: db } });
    }
  };

  const handlePointerUp = () => setDragging(null);

  return (
    <div className="studio-inset rounded-xl p-4">
      <div className="flex items-center justify-between mb-2 text-[11px] font-mono text-zinc-500">
        <span>
          {mode === 'eq'
            ? '5-BAND MASTERING EQ · DRAG NODES TO SCULPT'
            : 'DYNAMICS & TRUE-PEAK CEILING · DRAG CEILING LINE'}
        </span>
        <span>
          {mode === 'eq'
            ? `HPF ${settings.subsonicFilterHz}Hz · LR4 ${settings.crossover.lowMidHz}/${settings.crossover.midHighHz}Hz`
            : `Ceiling ${settings.limiter.threshold.toFixed(1)} dBTP`}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        className="w-full h-auto cursor-crosshair touch-none select-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />

      <div className="mt-2 flex justify-between px-8 text-[10px] font-mono text-zinc-500">
        {mode === 'eq' ? (
          <>
            <span>20Hz</span>
            <span>100Hz</span>
            <span>500Hz</span>
            <span>1kHz</span>
            <span>5kHz</span>
            <span>20kHz</span>
          </>
        ) : (
          <>
            <span>-48 dB</span>
            <span>-36 dB</span>
            <span>-24 dB</span>
            <span>-12 dB</span>
            <span>0 dBFS</span>
          </>
        )}
      </div>
    </div>
  );
};

export default InteractiveMasteringCanvas;