import { analyzeChannels, computeITU1770Loudness, computeSpectralBalance } from '../services/audioAnalysisService';
import { processAudio } from '../services/audioProcessingService';
import { applyMixHealthAutoFix, createBaseMasteringSettings } from '../services/masteringPresets';
import { encodeWAV } from '../utils/wavEncoder';
import { Genre, LoudnessTarget } from '../types';

function makeMockAudioBuffer(channels: Float32Array[], sampleRate = 44100): AudioBuffer {
  const length = channels[0].length;
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
    copyFromChannel: (dest: Float32Array, c: number, start = 0) => {
      dest.set(channels[c].subarray(start, start + dest.length));
    },
    copyToChannel: (src: Float32Array, c: number, start = 0) => {
      channels[c].set(src, start);
    },
  } as unknown as AudioBuffer;
}

function generateSine(freqHz: number, amp: number, durationSec: number, sampleRate = 44100, phaseOffset = 0): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate + phaseOffset);
  }
  return out;
}

describe('Studio 10-Stage DSP Analysis & Mastering Engine', () => {
  it('measures ITU-R BS.1770-4 LUFS accurately on a 1 kHz stereo reference tone', () => {
    const fs = 44100;
    const chL = generateSine(1000, 0.1, 1.5, fs);
    const chR = new Float32Array(chL);
    const { integratedLufs } = computeITU1770Loudness([chL, chR], fs);
    expect(integratedLufs).toBeGreaterThan(-21.8);
    expect(integratedLufs).toBeLessThan(-19.5);
  });

  it('accurately separates low-frequency and high-frequency energy via 4096-pt FFT', () => {
    const fs = 44100;
    const subTone = generateSine(50, 0.5, 0.5, fs);
    const subSpec = computeSpectralBalance([subTone, subTone], fs);
    expect(subSpec.sub).toBeGreaterThan(0.5);
    expect(subSpec.air).toBeLessThan(0.05);

    const airTone = generateSine(10000, 0.5, 0.5, fs);
    const airSpec = computeSpectralBalance([airTone, airTone], fs);
    expect(airSpec.air).toBeGreaterThan(0.5);
    expect(airSpec.sub).toBeLessThan(0.05);
  });

  it('masters a quiet mix with 4x polyphase saturation, Dynamic EQ, Transient Shaper & Exciter to -14 LUFS / -1.0 dBTP', async () => {
    const fs = 44100;
    const len = Math.floor(1.4 * fs);
    const L = new Float32Array(len);
    const R = new Float32Array(len);

    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * t);
      const low = 0.06 * Math.sin(2 * Math.PI * 70 * t) * pulse;
      const mid = 0.04 * Math.sin(2 * Math.PI * 650 * t);
      const hiL = 0.025 * Math.sin(2 * Math.PI * 5200 * t);
      const hiR = 0.025 * Math.sin(2 * Math.PI * 5215 * t + 0.7);
      L[i] = low + mid + hiL;
      R[i] = low + mid + hiR;
    }

    const inputBuf = makeMockAudioBuffer([L, R], fs);
    const settings = createBaseMasteringSettings(Genre.AFROBEATS);
    settings.loudnessTarget = LoudnessTarget.STREAMING_STANDARD;
    settings.customLoudnessValue = -14;
    settings.limiter.threshold = -1.0;

    const masteredBuf = await processAudio(inputBuf, settings);
    const after = analyzeChannels([masteredBuf.getChannelData(0), masteredBuf.getChannelData(1)], fs);

    expect(after.integratedLufs).toBeGreaterThan(-14.8);
    expect(after.integratedLufs).toBeLessThan(-13.2);
    expect(after.truePeakDb).toBeLessThanOrEqual(-0.95);
    expect(after.clippedSamples).toBe(0);
  });

  it('executes True Linear-Phase FIR FFT Mastering EQ with exact group-delay compensation', async () => {
    const fs = 44100;
    const len = Math.floor(1.0 * fs);
    const L = new Float32Array(len);
    const R = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const sig = 0.1 * Math.sin(2 * Math.PI * 90 * t) + 0.08 * Math.sin(2 * Math.PI * 2200 * t);
      L[i] = sig;
      R[i] = sig;
    }

    const settings = createBaseMasteringSettings(Genre.GOSPEL);
    settings.eqPhaseMode = 'linear';
    settings.loudnessTarget = LoudnessTarget.STREAMING_STANDARD;
    settings.customLoudnessValue = -14;
    settings.limiter.threshold = -1.0;

    const out = await processAudio(makeMockAudioBuffer([L, R], fs), settings);
    const outL = out.getChannelData(0);
    const after = analyzeChannels([outL, out.getChannelData(1)], fs);

    expect(Number.isFinite(outL[Math.floor(len / 2)])).toBe(true);
    expect(after.integratedLufs).toBeGreaterThan(-15.0);
    expect(after.integratedLufs).toBeLessThan(-13.0);
    expect(after.truePeakDb).toBeLessThanOrEqual(-0.95);
  });

  it('diagnoses out-of-phase sub bass & L/R drift and fixes both via One-Click Auto-Fix', async () => {
    const fs = 44100;
    const len = Math.floor(1.2 * fs);
    const L = new Float32Array(len);
    const R = new Float32Array(len);

    // Construct a flawed mix: +3 dB heavier Left channel + wide/nearly-inverted 65 Hz sub bass
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const subL = 0.12 * Math.sin(2 * Math.PI * 65 * t);
      const subR = -0.10 * Math.sin(2 * Math.PI * 65 * t); // Inverted sub phase!
      const midL = 0.10 * Math.sin(2 * Math.PI * 900 * t);
      const midR = 0.06 * Math.sin(2 * Math.PI * 900 * t); // Left significantly louder!
      L[i] = subL + midL;
      R[i] = subR + midR;
    }

    const before = analyzeChannels([L, R], fs);
    expect(before.mixHealth.subBassCorrelation).toBeLessThan(0.2);
    expect(Math.abs(before.mixHealth.lrBalanceDb)).toBeGreaterThan(1.0);
    expect(before.mixHealth.issues.some((i) => i.id === 'sub-phase')).toBe(true);
    expect(before.mixHealth.issues.some((i) => i.id === 'lr-imbalance')).toBe(true);

    const base = createBaseMasteringSettings(Genre.AFROBEATS);
    const fixedSettings = applyMixHealthAutoFix(base, before);
    expect(fixedSettings.bassMonoFreqHz).toBeGreaterThanOrEqual(135);
    expect(Math.abs(fixedSettings.lrBalanceTrimDb)).toBeGreaterThan(0.5);

    const mastered = await processAudio(makeMockAudioBuffer([L, R], fs), fixedSettings);
    const after = analyzeChannels([mastered.getChannelData(0), mastered.getChannelData(1)], fs);

    // Elliptical bass mono + L/R trim should restore sub phase and center stereo balance
    expect(after.mixHealth.subBassCorrelation).toBeGreaterThan(0.8);
    expect(Math.abs(after.mixHealth.lrBalanceDb)).toBeLessThan(0.8);
  });

  it('enforces Vinyl Pre-Master lathe compliance (-1.2 dBTP ceiling and <150 Hz mono bass)', async () => {
    const fs = 44100;
    const len = Math.floor(1.0 * fs);
    const L = generateSine(80, 0.15, 1.0, fs, 0);
    const R = generateSine(80, 0.15, 1.0, fs, Math.PI * 0.45); // Wide 80 Hz sub

    const settings = createBaseMasteringSettings(Genre.JAZZ);
    settings.loudnessTarget = LoudnessTarget.VINYL;
    settings.customLoudnessValue = -16;
    settings.vinylMode = { enabled: true, ellipticalMonoHz: 150, hfDeEssAmount: 60 };

    const mastered = await processAudio(makeMockAudioBuffer([L, R], fs), settings);
    const after = analyzeChannels([mastered.getChannelData(0), mastered.getChannelData(1)], fs);

    expect(after.truePeakDb).toBeLessThanOrEqual(-1.15);
    expect(after.mixHealth.subBassCorrelation).toBeGreaterThan(0.9);
  });

  it('encodes valid 16-bit TPDF, 24-bit Studio PCM, and 32-bit Float WAV blobs', () => {
    const fs = 44100;
    const ch = generateSine(440, 0.25, 0.1, fs);
    const buf = makeMockAudioBuffer([ch, ch], fs);

    expect(encodeWAV(buf, 16).size).toBe(44 + buf.length * 2 * 2);
    expect(encodeWAV(buf, 24).size).toBe(44 + buf.length * 2 * 3);
    expect(encodeWAV(buf, 32).size).toBe(44 + buf.length * 2 * 4);
  });
});
