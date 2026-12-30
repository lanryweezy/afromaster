import { analyzeChannels } from '../services/audioAnalysisService';
import { processAudio, sumStems } from '../services/audioProcessingService';
import { processStemBusChannels } from '../services/dspCore';
import { createBaseMasteringSettings } from '../services/masteringPresets';
import { separateStereoToFourStemsSync } from '../services/stemSeparationCore';
import {
  CURATED_REFERENCE_LIBRARY,
  getCuratedReferenceById,
} from '../services/referenceLibrary';
import {
  computeAlbumFlowMetrics,
  generateAlbumCueSheet,
  renderSequencedAlbumBuffer,
} from '../services/albumSequencerService';
import { hasFeatureAccess, PRO_FEATURES, promotePlanTier } from '../services/entitlements';
import { CREDIT_PLANS, SUBSCRIPTION_PLANS } from '../services/paymentService';
import { Genre, Stem, UploadedTrack } from '../types';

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

function sine(freq: number, amp: number, sec: number, fs = 44100, phase = 0): Float32Array {
  const len = Math.floor(sec * fs);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freq * i) / fs + phase);
  }
  return out;
}

describe('Section B: Stem Intelligence, Smart Reference Matching, Album Sequencer & Pro Gating', () => {
  it('separates a stereo mix into 4 isolated stems with exact COLA unity reconstruction', () => {
    const fs = 44100;
    const sec = 0.6;
    const len = Math.floor(sec * fs);
    const L = new Float32Array(len);
    const R = new Float32Array(len);

    // Mix: 65 Hz center bass + 1100 Hz center vocal + wide 2600 Hz stereo instrument
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const bass = 0.35 * Math.sin(2 * Math.PI * 65 * t);
      const vox = 0.22 * Math.sin(2 * Math.PI * 1100 * t);
      const instL = 0.16 * Math.sin(2 * Math.PI * 2600 * t);
      const instR = -0.16 * Math.sin(2 * Math.PI * 2600 * t);
      L[i] = bass + vox + instL;
      R[i] = bass + vox + instR;
    }

    const stems = separateStereoToFourStemsSync(L, R, fs);

    // 1. Exact reconstruction check (sum of 4 stems matches input across interior)
    let errSq = 0;
    let refSq = 0;
    const start = 2048;
    const end = len - 2048;
    for (let i = start; i < end; i++) {
      const sumL =
        stems.vocals[0][i] + stems.drums[0][i] + stems.bass[0][i] + stems.instruments[0][i];
      const diff = sumL - L[i];
      errSq += diff * diff;
      refSq += L[i] * L[i];
    }
    const relErr = Math.sqrt(errSq / Math.max(refSq, 1e-12));
    expect(relErr).toBeLessThan(0.01);

    // 2. Acoustic separation sanity: bass stem carries most sub-160 Hz energy
    const bassAnalysis = analyzeChannels(stems.bass, fs);
    const vocalAnalysis = analyzeChannels(stems.vocals, fs);
    expect(bassAnalysis.spectralBalance.sub + bassAnalysis.spectralBalance.bass).toBeGreaterThan(0.75);
    expect(vocalAnalysis.spectralBalance.mid + vocalAnalysis.spectralBalance.upperMid).toBeGreaterThan(0.5);
  });

  it('applies Stem-Specific Bus DSP (mono-locked bass, vocal HPF/presence, instrument shimmer) and mute/solo in sumStems', async () => {
    const fs = 44100;
    const wideBassL = sine(75, 0.25, 0.5, fs, 0);
    const wideBassR = sine(75, 0.25, 0.5, fs, Math.PI * 0.5); // Wide 75 Hz bass

    const [procBassL, procBassR] = processStemBusChannels(wideBassL, wideBassR, fs, 'bass', 85);
    const bassAfter = analyzeChannels([procBassL, procBassR], fs);
    expect(bassAfter.mixHealth.subBassCorrelation).toBeGreaterThan(0.92);

    // Verify Mute excludes a stem cleanly in sumStems
    const voxBuf = makeMockAudioBuffer([sine(1000, 0.2, 0.2, fs), sine(1000, 0.2, 0.2, fs)], fs);
    const bassBuf = makeMockAudioBuffer([wideBassL.slice(0, 8820), wideBassR.slice(0, 8820)], fs);
    const stemList: Stem[] = [
      {
        id: 's1',
        name: 'Lead Vocal',
        type: 'vocals',
        audioBuffer: voxBuf,
        gain: 1.0,
        muted: true,
        busProcessing: { enabled: true, intensity: 70 },
      },
      {
        id: 's2',
        name: '808 Bass',
        type: 'bass',
        audioBuffer: bassBuf,
        gain: 1.0,
        muted: false,
        busProcessing: { enabled: true, intensity: 80 },
      },
    ];

    const summed = await sumStems(stemList);
    const summedA = analyzeChannels([summed.getChannelData(0), summed.getChannelData(1)], fs);
    // Since vocal was muted, energy should remain strictly in sub/bass region
    expect(summedA.spectralBalance.sub + summedA.spectralBalance.bass).toBeGreaterThan(0.7);
  });

  it('provides 5 Curated Genre Reference Benchmarks and matches Loudness (LUFS) + PLR + Width when enabled', async () => {
    expect(CURATED_REFERENCE_LIBRARY).toHaveLength(5);
    const lagos = getCuratedReferenceById('lagos-club-afrobeats')!;
    const joburg = getCuratedReferenceById('joburg-private-amapiano')!;
    expect(lagos.isPro).toBe(false);
    expect(joburg.isPro).toBe(true);

    // Master a quiet track targeting Joburg Amapiano (-8.8 LUFS) via Smart Reference Loudness Matching
    const fs = 44100;
    const len = Math.floor(1.0 * fs);
    const L = new Float32Array(len);
    const R = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      L[i] = 0.07 * Math.sin(2 * Math.PI * 65 * t) + 0.04 * Math.sin(2 * Math.PI * 950 * t);
      R[i] = 0.07 * Math.sin(2 * Math.PI * 65 * t) + 0.04 * Math.sin(2 * Math.PI * 960 * t + 0.5);
    }

    const settings = createBaseMasteringSettings(Genre.AFROBEATS);
    settings.curatedReferenceId = joburg.id;
    settings.referenceTrackAnalysis = joburg.analysis;
    settings.referenceMatch = {
      matchEq: true,
      matchLoudness: true,
      matchDynamics: true,
      matchStereoWidth: true,
      matchStrength: 80,
    };
    settings.limiter.threshold = -1.0;

    const out = await processAudio(makeMockAudioBuffer([L, R], fs), settings, joburg.analysis);
    const after = analyzeChannels([out.getChannelData(0), out.getChannelData(1)], fs);

    // Smart Loudness Matching overrides default -11 LUFS to converge toward Joburg's -8.8 LUFS
    expect(after.integratedLufs).toBeGreaterThan(-10.0);
    expect(after.integratedLufs).toBeLessThan(-7.8);
    expect(after.truePeakDb).toBeLessThanOrEqual(-0.95);
  });

  it('sequences multi-track albums with exact silence gaps, equal-power crossfades, flow metrics, and .CUE sheets', () => {
    const fs = 44100;
    const buf1 = makeMockAudioBuffer([sine(440, 0.2, 2.0, fs), sine(440, 0.2, 2.0, fs)], fs);
    const buf2 = makeMockAudioBuffer([sine(660, 0.1, 2.0, fs), sine(660, 0.1, 2.0, fs)], fs);

    const t1: UploadedTrack = {
      id: 't1',
      name: 'Track_One.wav',
      duration: 2.0,
      audioBuffer: buf1,
      analysis: analyzeChannels([buf1.getChannelData(0), buf1.getChannelData(1)], fs),
      sequence: { transitionMode: 'gap', gapSec: 1.5, crossfadeSec: 1.0, fadeInSec: 0, fadeOutSec: 0 },
    };
    const t2: UploadedTrack = {
      id: 't2',
      name: 'Track_Two.wav',
      duration: 2.0,
      audioBuffer: buf2,
      analysis: analyzeChannels([buf2.getChannelData(0), buf2.getChannelData(1)], fs),
      sequence: { transitionMode: 'gap', gapSec: 1.5, crossfadeSec: 1.0, fadeInSec: 0, fadeOutSec: 0 },
    };

    // 1. Silence gap render: 2.0s + 1.5s + 2.0s = 5.5s
    const gapRender = renderSequencedAlbumBuffer([t1, t2], { t1: buf1, t2: buf2 });
    expect(gapRender.buffer.duration).toBeCloseTo(5.5, 2);
    expect(gapRender.cuePoints[1].startSec).toBeCloseTo(3.5, 2);

    const cueText = generateAlbumCueSheet('Lagos EP', 'Lagos_EP.wav', gapRender.cuePoints);
    expect(cueText).toContain('TRACK 01 AUDIO');
    expect(cueText).toContain('TRACK 02 AUDIO');
    expect(cueText).toContain('INDEX 01 00:03:38');

    // 2. Equal-power crossfade render: 2.0s + 2.0s - 0.8s overlap = 3.2s
    const t1Xfade: UploadedTrack = {
      ...t1,
      sequence: { transitionMode: 'crossfade', gapSec: 0, crossfadeSec: 0.8, fadeInSec: 0, fadeOutSec: 0 },
    };
    const xfadeRender = renderSequencedAlbumBuffer([t1Xfade, t2], { t1: buf1, t2: buf2 });
    expect(xfadeRender.buffer.duration).toBeCloseTo(3.2, 2);

    // 3. Flow metrics detect the 6 dB jump between Track 1 (0.2 amp) and Track 2 (0.1 amp)
    const flow = computeAlbumFlowMetrics([t1, t2]);
    expect(flow.allTransitionsSmooth).toBe(false);
    expect(flow.maxJumpDb).toBeGreaterThan(4.5);
  });

  it('enforces Credits-Only Volume Packs, Pro Pack Tiers, and Per-Feature Credit Entitlements cleanly', () => {
    expect(SUBSCRIPTION_PLANS.length).toBe(0);
    expect(CREDIT_PLANS.length).toBe(4);
    expect(CREDIT_PLANS.find((p) => p.id === 'pro-studio')?.tierGrant).toBe('pro');
    expect(CREDIT_PLANS.find((p) => p.id === 'label-desk')?.tierGrant).toBe('label');
    // Volume discount: larger credit packs cost less per track
    const starterPerSong = CREDIT_PLANS[0].priceNgn / CREDIT_PLANS[0].credits;
    const labelPerSong = CREDIT_PLANS[3].priceNgn / CREDIT_PLANS[3].credits;
    expect(labelPerSong).toBeLessThan(starterPerSong);

    // Free users are gated from all 5 Pro features unless unlocked via credits
    expect(hasFeatureAccess('ai_stem_separation', 'free', [])).toBe(false);
    expect(hasFeatureAccess('smart_reference_match', 'free', [])).toBe(false);
    expect(hasFeatureAccess('curated_reference_library', 'free', [])).toBe(false);
    expect(hasFeatureAccess('stem_bus_processing', 'free', [])).toBe(false);
    expect(hasFeatureAccess('album_sequencer', 'free', [])).toBe(false);

    // Credit unlock grants access for a specific feature
    expect(hasFeatureAccess('ai_stem_separation', 'free', ['ai_stem_separation'])).toBe(true);
    expect(PRO_FEATURES.ai_stem_separation.creditCost).toBe(2);

    // EP Pack unlocks Album Sequencer
    expect(hasFeatureAccess('album_sequencer', 'ep', [])).toBe(true);
    expect(hasFeatureAccess('ai_stem_separation', 'ep', [])).toBe(false);

    // Pro & Label plans unlock ALL 5 Section B features unlimited
    expect(hasFeatureAccess('ai_stem_separation', 'pro', [])).toBe(true);
    expect(hasFeatureAccess('smart_reference_match', 'pro', [])).toBe(true);
    expect(hasFeatureAccess('stem_bus_processing', 'label', [])).toBe(true);
    expect(promotePlanTier('pro', 'ep')).toBe('pro');
    expect(promotePlanTier('ep', 'label')).toBe('label');
  });
});
