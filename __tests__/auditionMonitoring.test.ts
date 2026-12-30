import {
  MONITOR_EMULATIONS,
  STREAMING_PLATFORMS,
  computePlatformNormalization,
  detectPeakChorusLoopRegion,
} from '../services/auditionMonitoringService';
import { AudioAnalysis } from '../types';

function makeAnalysis(integratedLufs: number, truePeakDb = -1.0): AudioAnalysis {
  return {
    integratedLufs,
    shortTermMaxLufs: integratedLufs + 2,
    loudnessRange: 6,
    truePeakDb,
    samplePeakDb: truePeakDb - 0.1,
    dynamicRange: Math.abs(truePeakDb - integratedLufs),
    crestFactorDb: 9,
    rmsDb: integratedLufs - 0.5,
    stereoCorrelation: 0.75,
    stereoWidthRatio: 0.45,
    clippedSamples: 0,
    noiseFloorDb: -72,
    spectralBalance: {
      sub: 0.15,
      bass: 0.2,
      lowMid: 0.15,
      mid: 0.15,
      upperMid: 0.15,
      presence: 0.12,
      air: 0.08,
      low: 0.35,
      high: 0.2,
    },
    mixHealth: {
      score: 96,
      lrBalanceDb: 0,
      subBassCorrelation: 0.95,
      sub30HzRumbleRatio: 0.08,
      recommendedPreGainDb: 0,
      issues: [],
    },
    duration: 180,
    sampleRate: 44100,
    channels: 2,
    loudness: integratedLufs,
    peak: truePeakDb,
  };
}

describe('Section C: Audition Monitoring, Normalization Simulator & Loop Detector', () => {
  it('computes accurate Streaming Platform normalization deltas for loud and quiet masters', () => {
    expect(STREAMING_PLATFORMS.map((p) => p.id)).toEqual([
      'bypass',
      'spotify',
      'apple_music',
      'youtube',
      'tiktok',
      'club_pa',
    ]);

    // Loud club master (-9.0 LUFS, -1.0 dBTP)
    const loud = makeAnalysis(-9.0, -1.0);
    const spotifyLoud = computePlatformNormalization('spotify', loud);
    expect(spotifyLoud.gainDb).toBeCloseTo(-5.0, 2);
    expect(spotifyLoud.effectiveLufs).toBeCloseTo(-14.0, 2);
    expect(spotifyLoud.hasWarning).toBe(true); // >= 4.5 dB turn-down warning

    const appleLoud = computePlatformNormalization('apple_music', loud);
    expect(appleLoud.gainDb).toBeCloseTo(-7.0, 2);
    expect(appleLoud.effectiveLufs).toBeCloseTo(-16.0, 2);

    const ytLoud = computePlatformNormalization('youtube', loud);
    expect(ytLoud.gainDb).toBeCloseTo(-5.0, 2);

    const clubLoud = computePlatformNormalization('club_pa', loud);
    expect(clubLoud.gainDb).toBeGreaterThan(0); // +0.7 dB headroom-limited toward -8 LUFS

    // Quiet acoustic master (-18.0 LUFS, -4.5 dBTP)
    const quiet = makeAnalysis(-18.0, -4.5);
    // YouTube NEVER turns quiet tracks up
    const ytQuiet = computePlatformNormalization('youtube', quiet);
    expect(ytQuiet.gainDb).toBe(0);
    expect(ytQuiet.effectiveLufs).toBeCloseTo(-18.0, 2);

    // Spotify turns up but respects -1.0 dBTP headroom ceiling (+3.5 dB max)
    const spotifyQuiet = computePlatformNormalization('spotify', quiet);
    expect(spotifyQuiet.gainDb).toBeCloseTo(3.5, 2);
    expect(spotifyQuiet.effectiveTruePeakDb).toBeLessThanOrEqual(-0.99);
  });

  it('defines all 6 studio, speaker, mono PA, AirPods, and 128k lossy codec emulations', () => {
    expect(MONITOR_EMULATIONS.map((m) => m.id)).toEqual([
      'studio',
      'phone',
      'car',
      'club_mono',
      'airpods',
      'lossy_128',
    ]);
  });

  it('detects the highest-energy chorus/drop window for one-click Loop Region selection', () => {
    const fs = 1000;
    const durSec = 30;
    const len = fs * durSec;
    const data = new Float32Array(len);

    // Quiet intro (0..12s), LOUD chorus drop (12..22s), quiet outro (22..30s)
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const amp = t >= 12 && t <= 22 ? 0.85 : 0.08;
      data[i] = amp * Math.sin(2 * Math.PI * 100 * t);
    }

    const mockBuf = {
      sampleRate: fs,
      length: len,
      duration: durSec,
      numberOfChannels: 2,
      getChannelData: () => data,
    } as unknown as AudioBuffer;

    const region = detectPeakChorusLoopRegion(mockBuf, 10);
    // Detected loop should center cleanly over the 12s..22s drop (0.40..0.73)
    expect(region.start).toBeGreaterThanOrEqual(0.32);
    expect(region.start).toBeLessThanOrEqual(0.45);
    expect(region.end).toBeGreaterThanOrEqual(0.65);
    expect(region.end).toBeLessThanOrEqual(0.8);
  });
});
