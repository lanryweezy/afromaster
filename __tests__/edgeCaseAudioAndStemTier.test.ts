/** @jest-environment node */
import { EventEmitter } from 'node:events';
import {
  detectAudioContainer,
  parseWavBufferFallback,
  sanitizeAndOptimizeAudioBuffer,
  trimContainerPrefixGarbage,
} from '../services/audioDecoderService';
import { createAudioBufferFromChannels } from '../services/audioProcessingService';
import { analyzeAudioBuffer } from '../services/audioAnalysisService';
import { applyMixHealthAutoFix, createBaseMasteringSettings } from '../services/masteringPresets';
import { removeBedroomNoise } from '../services/noiseRemovalService';
import { runStemAwarePreMasterPass } from '../services/stemAwareMasteringService';
import { CROSSFADE_DURATION_SEC, CrossfadeAudioController } from '../utils/crossfadePlayer';
import { createStemMasterHandler } from '../server/stemMasterApi.js';
import { consumeExportInTransaction } from '../server/paymentApi.js';
import { Genre } from '../types';

async function invokeJsonRoute(
  handler: (req: any, res: any, pathname: string) => Promise<boolean>,
  { method = 'POST', pathname, body = '' }: { method?: string; pathname: string; body?: string }
): Promise<{ status: number; json: any }> {
  const req = new EventEmitter() as any;
  req.method = method;
  req.headers = {};
  req.destroy = jest.fn();

  let statusCode = 0;
  let rawOut = '';
  const res = {
    writeHead: (code: number) => {
      statusCode = code;
    },
    end: (chunk?: string) => {
      if (chunk) rawOut += chunk;
    },
  };

  const p = handler(req, res, pathname);
  process.nextTick(() => {
    if (body) req.emit('data', Buffer.from(body, 'utf8'));
    req.emit('end');
  });
  await p;
  return { status: statusCode, json: rawOut ? JSON.parse(rawOut) : null };
}

function build24BitWavWithJunkChunk(sampleRate: number, frames: number, brokenDataSize = true): ArrayBuffer {
  const numCh = 2;
  const bitsPerSample = 24;
  const bytesPerSample = 3;
  const dataBytes = frames * numCh * bytesPerSample;
  const junkBodyLen = 12;
  const totalBytes = 12 + (8 + junkBodyLen) + (8 + 16) + (8 + dataBytes);

  const buf = new ArrayBuffer(totalBytes);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i);
  };

  let pos = 0;
  writeStr(pos, 'RIFF');
  view.setUint32(pos + 4, brokenDataSize ? 0xffffffff : totalBytes - 8, true);
  writeStr(pos + 8, 'WAVE');
  pos += 12;

  // JUNK metadata chunk (common in Pro Tools / Logic / BWF bounces)
  writeStr(pos, 'JUNK');
  view.setUint32(pos + 4, junkBodyLen, true);
  pos += 8 + junkBodyLen;

  // fmt chunk
  writeStr(pos, 'fmt ');
  view.setUint32(pos + 4, 16, true);
  view.setUint16(pos + 8, 1, true); // PCM
  view.setUint16(pos + 10, numCh, true);
  view.setUint32(pos + 12, sampleRate, true);
  view.setUint32(pos + 16, sampleRate * numCh * bytesPerSample, true);
  view.setUint16(pos + 20, numCh * bytesPerSample, true);
  view.setUint16(pos + 22, bitsPerSample, true);
  pos += 24;

  // data chunk (with malformed 0xFFFFFFFF size when brokenDataSize=true)
  writeStr(pos, 'data');
  view.setUint32(pos + 4, brokenDataSize ? 0xffffffff : dataBytes, true);
  pos += 8;

  for (let i = 0; i < frames; i++) {
    const s = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    const int24 = Math.round(s * 8388607);
    for (let ch = 0; ch < numCh; ch++) {
      u8[pos++] = int24 & 0xff;
      u8[pos++] = (int24 >> 8) & 0xff;
      u8[pos++] = (int24 >> 16) & 0xff;
    }
  }
  return buf;
}

describe('Hardened Edge-Case Audio Decoding & Recovery', () => {
  test('detects WhatsApp .m4a (ftyp) & .ogg/.opus (OggS) magic bytes and trims leading garbage', () => {
    const oggWithJunk = new Uint8Array(64);
    oggWithJunk.set([0x00, 0x00, 0x11, 0x22, 0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00], 0);
    const trimmedOgg = trimContainerPrefixGarbage(oggWithJunk.buffer);
    expect(trimmedOgg).not.toBeNull();
    expect(detectAudioContainer(new Uint8Array(trimmedOgg!), 'PTT-2026-WA0001.opus')).toBe('ogg');

    const m4aWithJunk = new Uint8Array(64);
    // 6 bytes junk + 4 bytes atom size + 'ftyp'
    m4aWithJunk.set([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0);
    const trimmedM4a = trimContainerPrefixGarbage(m4aWithJunk.buffer);
    expect(trimmedM4a).not.toBeNull();
    expect(detectAudioContainer(new Uint8Array(trimmedM4a!), 'AUD-WA0012.m4a')).toBe('m4a');
  });

  test('pure-JS fallback WAV parser recovers malformed 24-bit BWF/JUNK WAV headers', () => {
    const wavRaw = build24BitWavWithJunkChunk(44100, 44100, true);
    const decoded = parseWavBufferFallback(wavRaw);
    expect(decoded).not.toBeNull();
    expect(decoded!.sampleRate).toBe(44100);
    expect(decoded!.numberOfChannels).toBe(2);
    expect(decoded!.length).toBe(44100);
    const peak = Math.max(...Array.from(decoded!.getChannelData(0).subarray(0, 1000)).map(Math.abs));
    expect(peak).toBeGreaterThan(0.45);
    expect(peak).toBeLessThan(0.55);
  });

  test('auto-recovers mono WhatsApp 16 kHz vocal with DC offset and NaN samples into clean 44.1 kHz stereo', () => {
    const sr = 16000;
    const len = sr * 2;
    const mono = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.08 + Math.sin((2 * Math.PI * 300 * i) / sr) * 0.35; // +0.08 DC offset
    }
    mono[100] = Number.NaN;
    mono[200] = Number.POSITIVE_INFINITY;

    const raw = createAudioBufferFromChannels([mono], sr);
    const { buffer, report } = sanitizeAndOptimizeAudioBuffer(raw, { containerFormat: 'ogg' });

    expect(report.wasMonoUpmixed).toBe(true);
    expect(report.dcOffsetRemoved).toBe(true);
    expect(report.nanSamplesRepaired).toBe(2);
    expect(buffer.numberOfChannels).toBe(2);
    expect(buffer.sampleRate).toBe(44100);
    // Confirm zero NaNs and DC offset removed
    let mean = 0;
    const ch0 = buffer.getChannelData(0);
    for (let i = 0; i < ch0.length; i++) {
      expect(Number.isFinite(ch0[i])).toBe(true);
      mean += ch0[i];
    }
    expect(Math.abs(mean / ch0.length)).toBeLessThan(0.005);
  });

  test('detects clipped beats and normalizes out-of-range float overs safely', () => {
    const sr = 44100;
    const len = sr * 2;
    const l = new Float32Array(len);
    const r = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const v = Math.max(-1.0, Math.min(1.0, Math.sin((2 * Math.PI * 100 * i) / sr) * 1.8));
      l[i] = v;
      r[i] = v;
    }
    const raw = createAudioBufferFromChannels([l, r], sr);
    const { buffer, report } = sanitizeAndOptimizeAudioBuffer(raw);
    expect(report.hadClippedPeaks).toBe(true);
    expect(report.clippedSampleCount).toBeGreaterThan(100);

    const analysis = analyzeAudioBuffer(buffer);
    const auto = applyMixHealthAutoFix(createBaseMasteringSettings(Genre.AFROBEATS), analysis);
    expect(auto.restoration.deClip).toBeGreaterThanOrEqual(30);
  });

  test('auto-downsamples 96 kHz studio files on constrained devices to 48 kHz without crash', () => {
    const sr = 96000;
    const len = sr * 2; // 2s @ 96 kHz
    const l = new Float32Array(len);
    const r = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      l[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.4;
      r[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.4;
    }
    const raw = createAudioBufferFromChannels([l, r], sr);
    const { buffer, report } = sanitizeAndOptimizeAudioBuffer(raw, { isConstrainedDevice: true });
    expect(report.originalSampleRate).toBe(96000);
    expect(report.finalSampleRate).toBe(48000);
    expect(report.wasDownsampledForMemory).toBe(true);
    expect(buffer.sampleRate).toBe(48000);
  });

  test('flags 10-minute (600 s) DJ/gospel mix as isLongMix cleanly without crash', () => {
    // Lightweight synthetic 600s mock AudioBuffer check (uses 10-min duration metadata safely)
    const sr = 44100;
    const frames = sr * 600;
    const l = new Float32Array(frames);
    const r = new Float32Array(frames);
    // Put audible tone in chunks so peak check passes cleanly
    for (let i = 0; i < frames; i += 97) {
      l[i] = 0.25;
      r[i] = 0.25;
    }
    const raw = createAudioBufferFromChannels([l, r], sr);
    const { buffer, report } = sanitizeAndOptimizeAudioBuffer(raw);
    expect(report.isLongMix).toBe(true);
    expect(buffer.duration).toBeGreaterThanOrEqual(600);
    expect(buffer.sampleRate).toBe(44100);
  });

  test('rejects pure digital silence with clear artist-facing message', () => {
    const silent = createAudioBufferFromChannels([new Float32Array(44100)], 44100);
    expect(() => sanitizeAndOptimizeAudioBuffer(silent)).toThrow(/silent/i);
  });
});

describe('Zero-Click 10 ms Per-Source Crossfade Controller', () => {
  function createMockAudioContext() {
    const createdGains: any[] = [];
    const createdSources: any[] = [];
    let currentTime = 1.0;

    const makeGain = () => {
      const node = {
        gain: {
          value: 1.0,
          cancelScheduledValues: jest.fn(),
          setValueAtTime: jest.fn(),
          linearRampToValueAtTime: jest.fn(),
        },
        connect: jest.fn(),
        disconnect: jest.fn(),
      };
      createdGains.push(node);
      return node;
    };

    const ctx = {
      get currentTime() {
        return currentTime;
      },
      setTime(t: number) {
        currentTime = t;
      },
      state: 'running',
      resume: jest.fn(async () => {}),
      destination: { id: 'dest' },
      createGain: jest.fn(makeGain),
      createBufferSource: jest.fn(() => {
        const src = {
          buffer: null as any,
          loop: false,
          onended: null as any,
          connect: jest.fn(),
          disconnect: jest.fn(),
          start: jest.fn(),
          stop: jest.fn(),
        };
        createdSources.push(src);
        return src;
      }),
    };
    return { ctx, createdGains, createdSources };
  }

  test('ramps previous source envGain down and new source envGain up simultaneously over 10 ms', () => {
    const { ctx, createdGains, createdSources } = createMockAudioContext();
    const controller = new CrossfadeAudioController(ctx as any, ctx.destination as any);
    const bufA = createAudioBufferFromChannels([new Float32Array(44100)], 44100);
    const bufB = createAudioBufferFromChannels([new Float32Array(44100)], 44100);

    // Start Original (bufA)
    controller.startOrCrossfade({ buffer: bufA, offsetSec: 0, targetGain: 1.0 });
    expect(createdSources.length).toBe(1);
    const envGainA = createdGains[1]; // index 0 = busGain, index 1 = envGainA
    expect(envGainA.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1.0, 1.0 + CROSSFADE_DURATION_SEC);

    // Switch to Mastered (bufB) at t = 2.0
    ctx.setTime(2.0);
    controller.startOrCrossfade({ buffer: bufB, offsetSec: 1.0, targetGain: 0.7 });
    expect(createdSources.length).toBe(2);
    const envGainB = createdGains[2];

    // Previous source fades out on its OWN envGainA over exactly 10 ms
    expect(envGainA.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0001, 2.0 + CROSSFADE_DURATION_SEC);
    expect(createdSources[0].stop).toHaveBeenCalledWith(2.0 + CROSSFADE_DURATION_SEC + 0.002);

    // New source fades in simultaneously on its OWN envGainB over 10 ms
    expect(envGainB.gain.setValueAtTime).toHaveBeenCalledWith(0.0001, 2.0);
    expect(envGainB.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1.0, 2.0 + CROSSFADE_DURATION_SEC);

    // Pause performs clickless 10 ms ramp-down too
    ctx.setTime(3.0);
    controller.stop(false);
    expect(envGainB.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0001, 3.0 + CROSSFADE_DURATION_SEC);
    expect(createdSources[1].stop).toHaveBeenCalledWith(3.0 + CROSSFADE_DURATION_SEC + 0.002);
  });
});

describe('Pre-Master Noise Cleanup Auto-Detection & Processing', () => {
  test('auto-enables preMasterNoiseCleanup on noisy bedroom recordings and reduces noise floor before mastering', async () => {
    const sr = 24000;
    const len = sr * 3;
    const l = new Float32Array(len);
    const r = new Float32Array(len);
    let seed = 42;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const hiss = ((seed / 0xffffffff) * 2 - 1) * 0.022;
      const hum = Math.sin(2 * Math.PI * 50 * t) * 0.025;
      const beat = t >= 1.0 && t <= 2.0 ? Math.sin(2 * Math.PI * 220 * t) * 0.35 : 0;
      l[i] = beat + hiss + hum;
      r[i] = beat * 0.95 + hiss + hum;
    }

    const buf = createAudioBufferFromChannels([l, r], sr);
    const analysis = analyzeAudioBuffer(buf);
    const settings = applyMixHealthAutoFix(createBaseMasteringSettings(Genre.AFROBEATS), analysis);
    expect(settings.preMasterNoiseCleanup?.enabled).toBe(true);
    expect(settings.preMasterNoiseCleanup?.autoDetected).toBe(true);

    const cleaned = await removeBedroomNoise(buf, {
      mode: settings.preMasterNoiseCleanup!.mode,
      strength: settings.preMasterNoiseCleanup!.strength,
      humFrequency: settings.preMasterNoiseCleanup!.humFrequency,
      rumbleFilter: true,
    });
    expect(cleaned.afterNoiseFloorDb).toBeLessThan(cleaned.beforeNoiseFloorDb - 4);
  });
});

describe('Premium 2-Credit Stem-Aware Mastering Tier & GPU Bridge', () => {
  test('runs 4-stem split, lifts buried vocals (+1.5 to +2.5 dB), tightens low end, and recombines stereo bus', async () => {
    const sr = 22050;
    const len = sr * 2;
    const l = new Float32Array(len);
    const r = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const bass = Math.sin(2 * Math.PI * 65 * t) * 0.45;
      const vocal = Math.sin(2 * Math.PI * 440 * t) * 0.08; // Buried vocal
      const padL = Math.sin(2 * Math.PI * 880 * t) * 0.15;
      const padR = Math.cos(2 * Math.PI * 880 * t) * 0.15;
      l[i] = bass + vocal + padL;
      r[i] = bass + vocal + padR;
    }
    const inputBuf = createAudioBufferFromChannels([l, r], sr);
    const settings = {
      ...createBaseMasteringSettings(Genre.AFROBEATS),
      masteringTier: 'stem-aware' as const,
    };

    const result = await runStemAwarePreMasterPass(inputBuf, 'buried_vocal_mix.wav', settings);
    expect(result.stemsCount).toBe(4);
    expect(result.stemEngineUsed).toBe('browser-4stem-dsp');
    expect(result.vocalLiftAppliedDb).toBeGreaterThanOrEqual(1.5);
    expect(result.vocalLiftAppliedDb).toBeLessThanOrEqual(2.5);
    expect(result.buffer.numberOfChannels).toBe(2);
    expect(result.buffer.length).toBe(len);
  });

  test('server /api/stem-master/status & /separate report 2-credit cost and graceful local fallback when GPU worker unset', async () => {
    const handler = createStemMasterHandler({ gpuWorkerUrl: '' });
    const statusRes = await invokeJsonRoute(handler, {
      method: 'GET',
      pathname: '/api/stem-master/status',
    });
    expect(statusRes.status).toBe(200);
    expect(statusRes.json.gpuWorkerConfigured).toBe(false);
    expect(statusRes.json.creditCost).toBe(2);

    const sepRes = await invokeJsonRoute(handler, {
      method: 'POST',
      pathname: '/api/stem-master/separate',
      body: JSON.stringify({ audioBase64: 'A'.repeat(128) }),
    });
    expect(sepRes.status).toBe(503);
    expect(sepRes.json.fallbackToLocal).toBe(true);
  });

  test('server /api/stem-master/separate dispatches to configured BS-RoFormer GPU worker cleanly', async () => {
    const mockFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        engine: 'bs-roformer-gpu',
        stems: {
          vocals: 'dm9jYWxz',
          drums: 'ZHJ1bXM=',
          bass: 'YmFzcw==',
          instruments: 'aW5zdA==',
        },
      }),
    }));
    const handler = createStemMasterHandler({
      gpuWorkerUrl: 'https://gpu.afromaster.internal',
      gpuWorkerToken: 'secret-token',
      fetchImpl: mockFetch as any,
    });
    const sepRes = await invokeJsonRoute(handler, {
      method: 'POST',
      pathname: '/api/stem-master/separate',
      body: JSON.stringify({ audioBase64: 'A'.repeat(128), sampleRate: 44100 }),
    });
    expect(sepRes.status).toBe(200);
    expect(sepRes.json.engine).toBe('bs-roformer-gpu');
    expect(sepRes.json.stems.vocals).toBe('dm9jYWxz');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test('server consumeExportInTransaction enforces 2 credits per track for stem-aware tier and rejects 1-credit balance with 402', async () => {
    const makeMockFs = (userCredits: number) =>
      jest.fn(async (url: string) => {
        if (url.endsWith(':beginTransaction')) {
          return { ok: true, status: 200, json: async () => ({ transaction: 'tx-stem' }) };
        }
        if (url.endsWith(':batchGet')) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                found: {
                  name: 'projects/p/databases/db/documents/users/u1',
                  fields: {
                    credits: { integerValue: String(userCredits) },
                    plan: { stringValue: 'free' },
                    unlockedProFeatures: { arrayValue: { values: [] } },
                    unlockedExports: { arrayValue: { values: [] } },
                  },
                },
              },
            ],
          };
        }
        if (url.endsWith(':rollback') || url.endsWith(':commit')) {
          return { ok: true, status: 200, json: async () => ({}) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });

    // Only 1 credit available -> Stem-Aware (2 credits) MUST fail with HTTP 402
    const denied = await consumeExportInTransaction({
      uid: 'u1',
      exportKey: 'track1_balanced_stem',
      trackCount: 1,
      masteringTier: 'stem-aware',
      projectId: 'p',
      databaseId: 'db',
      getAccessToken: async () => 'tok',
      fetchImpl: makeMockFs(1) as any,
    });
    expect(denied.ok).toBe(false);
    expect(denied.status).toBe(402);

    // 3 credits available -> Stem-Aware (2 credits) succeeds and leaves exactly 1 credit
    const ok = await consumeExportInTransaction({
      uid: 'u1',
      exportKey: 'track1_balanced_stem',
      trackCount: 1,
      masteringTier: 'stem-aware',
      projectId: 'p',
      databaseId: 'db',
      getAccessToken: async () => 'tok',
      fetchImpl: makeMockFs(3) as any,
    });
    expect(ok.ok).toBe(true);
    expect(ok.entitlements?.credits).toBe(1);
    expect(ok.entitlements?.unlockedExports).toContain('track1_balanced_stem');
  });
});
