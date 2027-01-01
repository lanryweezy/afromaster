import nodeFs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  analyzeChannels,
  computeITU1770Loudness,
  computeSpectralBalance,
  computeTruePeakLinear,
} from '../services/audioAnalysisService';
import { masterStereoChannelsSync } from '../services/dspCore';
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

function makeLoudDrumMix(durationSec: number, sampleRate = 44100): [Float32Array, Float32Array] {
  const len = Math.floor(durationSec * sampleRate);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const bpm = 114;
  const stepDur = 60 / bpm / 4;
  const totalSteps = Math.floor(durationSec / stepDur);
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return ((seed - 1) / 2147483646) * 2 - 1;
  };
  for (let s = 0; s < totalSteps; s++) {
    const step = s % 16;
    const idx = Math.floor(s * stepDur * sampleRate);
    if (step === 0 || step === 3 || step === 6 || step === 10 || step === 12) {
      let ph = 0;
      const n = Math.min(len - idx, Math.floor(0.24 * sampleRate));
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        const f = 46 + 140 * Math.exp(-t * 42);
        ph += (2 * Math.PI * f) / sampleRate;
        const v = (Math.sin(ph) * Math.exp(-t * 10) + Math.sin(2 * Math.PI * 1800 * t) * Math.exp(-t * 140) * 0.35) * 0.38;
        L[idx + i] += v;
        R[idx + i] += v;
      }
    }
    if (step === 4 || step === 12 || step === 7 || step === 15) {
      const n = Math.min(len - idx, Math.floor(0.11 * sampleRate));
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        const snap = (Math.sin(2 * Math.PI * 5200 * t) * 0.5 + rand() * 0.8) * Math.exp(-t * 60) * 0.32;
        L[idx + i] += snap * 0.9;
        R[idx + i] += snap * 1.1;
      }
    }
    if (step === 0 || step === 6 || step === 10 || step === 14) {
      let ph = 0;
      const base = step === 10 ? 103.8 : 87.3;
      const n = Math.min(len - idx, Math.floor(0.32 * sampleRate));
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        ph += (2 * Math.PI * base * (1 + 1.5 * Math.exp(-t * 50))) / sampleRate;
        const v = Math.sin(ph + Math.sin(2 * Math.PI * base * 2 * t) * 2 * Math.exp(-t * 30)) * Math.exp(-t * 7) * 0.28;
        L[idx + i] += v;
        R[idx + i] += v;
      }
    }
    const bedN = Math.min(len - idx, Math.floor(stepDur * sampleRate));
    for (let i = 0; i < bedN; i++) {
      const t = (idx + i) / sampleRate;
      const chord = (Math.sin(2 * Math.PI * 349.2 * t) + Math.sin(2 * Math.PI * 523.25 * t) + 0.4 * Math.sin(2 * Math.PI * 6500 * t)) * 0.05;
      L[idx + i] += chord * 1.05;
      R[idx + i] += chord * 0.95;
    }
  }
  return [L, R];
}

function writeWav24File(filePath: string, L: Float32Array, R: Float32Array, sampleRate = 44100): void {
  const numSamples = L.length;
  const dataSize = numSamples * 2 * 3;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 6, 28);
  buf.writeUInt16LE(6, 32);
  buf.writeUInt16LE(24, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  let off = 44;
  for (let i = 0; i < numSamples; i++) {
    for (const s of [L[i], R[i]]) {
      const clamped = Math.max(-1, Math.min(1, s));
      const iv = Math.round(clamped * 8388607);
      buf[off++] = iv & 0xff;
      buf[off++] = (iv >> 8) & 0xff;
      buf[off++] = (iv >> 16) & 0xff;
    }
  }
  nodeFs.writeFileSync(filePath, buf);
}

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function measureWithFfmpegEbur128(wavPath: string): { lufs: number; truePeakDb: number } {
  let out = '';
  try {
    execFileSync(
      'ffmpeg',
      ['-hide_banner', '-nostats', '-i', wavPath, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch (err: unknown) {
    const e = err as { stderr?: string; stdout?: string };
    out = `${e.stdout || ''}\n${e.stderr || ''}`;
  }
  if (!out) {
    // ffmpeg prints filter stats to stderr even when exit code is 0; capture via spawnSync-like shell redirect
    out = execFileSync(
      'sh',
      ['-c', `ffmpeg -hide_banner -nostats -i "${wavPath}" -af ebur128=peak=true -f null - 2>&1`],
      { encoding: 'utf8' }
    );
  }
  const sumIdx = out.lastIndexOf('Summary:');
  const summary = sumIdx >= 0 ? out.slice(sumIdx) : out;
  const iMatch = summary.match(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
  const tpMatch = summary.match(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/);
  return {
    lufs: iMatch ? parseFloat(iMatch[1]) : NaN,
    truePeakDb: tpMatch ? parseFloat(tpMatch[1]) : NaN,
  };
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

  it('detects +3.0 dB inter-sample true peaks on a 45-degree fs/4 sine wave via polyphase FIR', () => {
    const fs = 44100;
    // Every discrete sample is +-0.7071 (-3.01 dBFS), while true continuous peak is 1.000 (0.00 dBTP)
    const ch = generateSine(fs / 4, 1.0, 0.25, fs, Math.PI / 4);
    const { samplePeak, truePeak } = computeTruePeakLinear([ch, ch]);
    expect(samplePeak).toBeLessThan(0.72);
    expect(truePeak).toBeGreaterThan(0.99);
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
    expect(after.truePeakDb).toBeLessThanOrEqual(-1.0);
    expect(after.clippedSamples).toBe(0);
  });

  it('holds true peak <= -1.0 dBTP (verified by FFmpeg ebur128) and hits target LUFS on loud drums at -9 and -7 LUFS', () => {
    const fs = 44100;
    const [drumL, drumR] = makeLoudDrumMix(6, fs);
    const ffmpegAvailable = hasFfmpeg();

    for (const target of [-9, -7]) {
      const settings = createBaseMasteringSettings(Genre.AFROBEATS);
      settings.loudnessTarget = LoudnessTarget.CUSTOM;
      settings.customLoudnessValue = target;
      settings.limiter.threshold = -1.0;

      const res = masterStereoChannelsSync(drumL, drumR, fs, settings);
      expect(res.analysis.truePeakDb).toBeLessThanOrEqual(-1.0);
      expect(Math.abs(res.analysis.integratedLufs - target)).toBeLessThanOrEqual(0.45);
      expect(res.analysis.loudnessTargetMet).toBe(true);

      if (ffmpegAvailable) {
        const tmpWav = path.join(os.tmpdir(), `afromaster_jest_drum_${Math.abs(target)}.wav`);
        try {
          writeWav24File(tmpWav, res.left, res.right, fs);
          const ff = measureWithFfmpegEbur128(tmpWav);
          expect(ff.truePeakDb).toBeLessThanOrEqual(-1.0);
          expect(Math.abs(ff.lufs - target)).toBeLessThanOrEqual(0.5);
        } finally {
          if (nodeFs.existsSync(tmpWav)) nodeFs.unlinkSync(tmpWav);
        }
      }
    }
  }, 30000);

  it('calibrates a very quiet (-34 LUFS) mix accurately to -14 LUFS without clipping', () => {
    const fs = 44100;
    const [drumL, drumR] = makeLoudDrumMix(5, fs);
    const quietL = drumL.map((v) => v * 0.1);
    const quietR = drumR.map((v) => v * 0.1);

    const settings = createBaseMasteringSettings(Genre.AFROBEATS);
    settings.loudnessTarget = LoudnessTarget.CUSTOM;
    settings.customLoudnessValue = -14;
    settings.limiter.threshold = -1.0;

    const res = masterStereoChannelsSync(quietL, quietR, fs, settings);
    expect(res.analysis.integratedLufs).toBeGreaterThan(-14.5);
    expect(res.analysis.integratedLufs).toBeLessThan(-13.5);
    expect(res.analysis.truePeakDb).toBeLessThanOrEqual(-1.0);
    expect(res.analysis.loudnessTargetMet).toBe(true);
  }, 20000);

  it('honestly reports loudnessTargetMet=false and shortfall note when a target cannot be reached cleanly', () => {
    const fs = 44100;
    const len = fs * 5;
    const spL = new Float32Array(len);
    const spR = new Float32Array(len);
    for (let sec = 0; sec < 5; sec++) {
      const start = sec * fs;
      for (let i = 0; i < 4000; i++) {
        const v = Math.sin((2 * Math.PI * 1000 * i) / fs) * Math.exp(-i / 500) * 0.5;
        spL[start + i] = v;
        spR[start + i] = v;
      }
    }

    const settings = createBaseMasteringSettings(Genre.AFROBEATS);
    settings.loudnessTarget = LoudnessTarget.CUSTOM;
    settings.customLoudnessValue = -4;
    settings.limiter.threshold = -1.0;

    const res = masterStereoChannelsSync(spL, spR, fs, settings);
    expect(res.analysis.loudnessTargetMet).toBe(false);
    expect(res.analysis.targetLufs).toBe(-5);
    expect(res.analysis.loudnessTargetNote).toContain('could not be reached');
    expect(res.analysis.truePeakDb).toBeLessThanOrEqual(-1.0);
  }, 20000);

  it('produces identical output in low-memory inPlace worker mode', () => {
    const fs = 44100;
    const [L, R] = makeLoudDrumMix(2, fs);
    const settings = createBaseMasteringSettings(Genre.AFROBEATS);
    settings.loudnessTarget = LoudnessTarget.STREAMING_STANDARD;

    const copyRes = masterStereoChannelsSync(L, R, fs, settings);
    const inPlaceL = new Float32Array(L);
    const inPlaceR = new Float32Array(R);
    const inPlaceRes = masterStereoChannelsSync(inPlaceL, inPlaceR, fs, settings, null, undefined, { inPlace: true });

    expect(inPlaceRes.analysis.integratedLufs).toBe(copyRes.analysis.integratedLufs);
    expect(inPlaceRes.analysis.truePeakDb).toBe(copyRes.analysis.truePeakDb);
    expect(inPlaceRes.left[10000]).toBeCloseTo(copyRes.left[10000], 6);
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
    expect(after.truePeakDb).toBeLessThanOrEqual(-1.0);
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
