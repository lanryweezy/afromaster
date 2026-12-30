import React, { useRef, useEffect } from 'react';

interface SpectrumAnalyzerProps {
  audioContext: AudioContext | null;
  sourceNode: AudioNode | null;
  isPlaying: boolean;
}

const FREQ_LABELS = [
  { hz: 40, label: '40' },
  { hz: 100, label: '100' },
  { hz: 250, label: '250' },
  { hz: 500, label: '500' },
  { hz: 1000, label: '1k' },
  { hz: 2500, label: '2.5k' },
  { hz: 5000, label: '5k' },
  { hz: 10000, label: '10k' },
  { hz: 16000, label: '16k' },
];

const SpectrumAnalyzer: React.FC<SpectrumAnalyzerProps> = ({ audioContext, sourceNode, isPlaying }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let analyser: AnalyserNode | null = null;
    const peakHold = new Float32Array(64);

    if (audioContext && sourceNode) {
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      try {
        sourceNode.connect(analyser);
      } catch {
        analyser = null;
      }
    }

    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    const timeData = analyser ? new Float32Array(analyser.fftSize) : null;
    const sampleRate = audioContext?.sampleRate || 44100;

    const minLog = Math.log10(30);
    const maxLog = Math.log10(18000);
    const bars = 64;

    const draw = () => {
      rafId = requestAnimationFrame(draw);

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, rect.width);
      const h = Math.max(96, rect.height);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const plotH = h - 18;
      const meterAreaW = 28;
      const specW = w - meterAreaW - 8;

      // Subtle dB gridlines
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let g = 1; g <= 3; g++) {
        const y = (plotH * g) / 4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(specW, y);
        ctx.stroke();
      }

      let peakLevel = 0;
      if (analyser && freqData && timeData && isPlaying) {
        analyser.getByteFrequencyData(freqData);
        analyser.getFloatTimeDomainData(timeData);
        for (let i = 0; i < timeData.length; i++) {
          const a = Math.abs(timeData[i]);
          if (a > peakLevel) peakLevel = a;
        }
      }

      const barPitch = specW / bars;
      const barW = Math.max(2, barPitch - 1.5);
      const binHz = sampleRate / (analyser?.fftSize || 2048);

      for (let i = 0; i < bars; i++) {
        const fLo = Math.pow(10, minLog + ((maxLog - minLog) * i) / bars);
        const fHi = Math.pow(10, minLog + ((maxLog - minLog) * (i + 1)) / bars);
        let mag = 0;

        if (freqData && isPlaying) {
          const b0 = Math.max(1, Math.floor(fLo / binHz));
          const b1 = Math.min(freqData.length - 1, Math.max(b0, Math.ceil(fHi / binHz)));
          let maxBin = 0;
          for (let b = b0; b <= b1; b++) {
            if (freqData[b] > maxBin) maxBin = freqData[b];
          }
          mag = maxBin / 255;
        }

        peakHold[i] = Math.max(mag, peakHold[i] * 0.965);

        const x = i * barPitch;
        const barH = mag * (plotH - 4);
        const peakY = plotH - peakHold[i] * (plotH - 4);

        ctx.fillStyle = 'rgba(232, 93, 42, 0.72)';
        ctx.fillRect(x, plotH - barH, barW, barH);

        if (peakHold[i] > 0.02) {
          ctx.fillStyle = '#f4f4f5';
          ctx.fillRect(x, peakY - 1.5, barW, 1.5);
        }
      }

      // Frequency axis labels
      ctx.fillStyle = '#a8a29e';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      for (const tick of FREQ_LABELS) {
        const ratio = (Math.log10(tick.hz) - minLog) / (maxLog - minLog);
        const tx = ratio * specW;
        ctx.fillText(tick.label, tx, h - 4);
      }

      // Vertical Studio Output Peak Meter on right
      const mX = specW + 10;
      const mW = 16;
      ctx.fillStyle = '#242321';
      ctx.fillRect(mX, 2, mW, plotH - 2);
      const db = 20 * Math.log10(Math.max(peakLevel, 1e-5));
      const normDb = Math.max(0, Math.min(1, (db + 48) / 48));
      const fillH = normDb * (plotH - 4);
      ctx.fillStyle = db > -1.0 ? '#ef4444' : db > -6.0 ? '#f59e0b' : '#22c55e';
      ctx.fillRect(mX + 2, plotH - fillH, mW - 4, fillH);
      ctx.fillStyle = '#a8a29e';
      ctx.textAlign = 'center';
      ctx.fillText('PK', mX + mW / 2, h - 4);
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      if (analyser && sourceNode) {
        try {
          sourceNode.disconnect(analyser);
        } catch {
          // Node may already be disconnected
        }
      }
    };
  }, [audioContext, sourceNode, isPlaying]);

  return (
    <div className="studio-screen rounded-lg p-3">
      <canvas ref={canvasRef} className="w-full h-28 block" aria-label="Live FFT spectrum analyzer" />
    </div>
  );
};

export default SpectrumAnalyzer;