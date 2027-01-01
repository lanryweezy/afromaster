/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { detectBpmFromMono, detectKeyFromMono } from '../services/bpmKeyService';
import { estimateNoiseFloorDb, runSpectralWienerDenoiseChannels } from '../services/noiseRemovalService';
import {
  VALID_GENRES,
  VALID_PREMASTER_ACTIONS,
  buildSafeMixDoctorResult,
  createMixDoctorHandler,
} from '../server/mixDoctorApi.js';
import { createLeadsApiHandler } from '../server/leadsApi.js';
import { injectSeoMetaIntoHtml } from '../server/ogHtmlInjector.js';
import { getAllOgCardSpecs } from '../data/seoCatalog.js';

async function invokeHandler(
  handler: (req: any, res: any, pathname: string) => Promise<boolean>,
  {
    method = 'POST',
    pathname,
    headers = {},
    body = '',
  }: { method?: string; pathname: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; json: any }> {
  const req = new EventEmitter() as any;
  req.method = method;
  req.headers = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  req.socket = { remoteAddress: '102.89.10.5' };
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

  const promise = handler(req, res, pathname);
  process.nextTick(() => {
    if (body) req.emit('data', Buffer.from(body, 'utf8'));
    req.emit('end');
  });
  await promise;

  return {
    status: statusCode,
    json: rawOut ? JSON.parse(rawOut) : null,
  };
}

describe('Free SEO Audio Tools: BPM & Key Detector', () => {
  test('detects 120 BPM percussive pulse and A Minor harmonic triad accurately', () => {
    const sr = 22050;
    const durationSec = 8;
    const len = sr * durationSec;
    const mono = new Float32Array(len);

    // 120 BPM => 0.5 sec per beat
    const beatSamples = Math.round(sr * 0.5);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      // Percussive kick pulse every 0.5s (decays quickly in 70 ms)
      const beatPhase = (i % beatSamples) / sr;
      const kickEnv = Math.exp(-beatPhase * 42);
      const kick = Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-beatPhase * 50)) * beatPhase) * kickEnv * 0.65;

      // Clear A Minor chord (A3=220, C4=261.63, E4=329.63, A4=440)
      const chord =
        (Math.sin(2 * Math.PI * 220 * t) * 0.35 +
          Math.sin(2 * Math.PI * 261.63 * t) * 0.25 +
          Math.sin(2 * Math.PI * 329.63 * t) * 0.28 +
          Math.sin(2 * Math.PI * 440 * t) * 0.18) *
        0.3;

      mono[i] = kick + chord;
    }

    const bpmRes = detectBpmFromMono(mono, sr);
    expect(bpmRes.bpm).toBeGreaterThanOrEqual(118);
    expect(bpmRes.bpm).toBeLessThanOrEqual(122);
    expect(bpmRes.confidence).toBeGreaterThan(30);

    const keyRes = detectKeyFromMono(mono, sr);
    expect(['A Minor', 'C Major']).toContain(keyRes.key);
    expect(['8A', '8B']).toContain(keyRes.camelot);
    expect(keyRes.topKeys.length).toBe(3);
    expect(keyRes.chromaProfile.length).toBe(12);
  });
});

describe('Free SEO Audio Tools: Bedroom Noise Remover DSP', () => {
  test('reduces background noise floor & 50 Hz generator hum while preserving vocal tone', () => {
    const sr = 24000;
    const len = sr * 3; // 3 seconds: 1s quiet noise/hum + 1s vocal burst + 1s quiet noise/hum
    const ch = new Float32Array(len);

    // Deterministic pseudo-random noise (LCG) + 50 Hz & 100 Hz generator hum
    let seed = 1337;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = ((seed / 0xffffffff) * 2 - 1) * 0.025;
      const hum = Math.sin(2 * Math.PI * 50 * t) * 0.03 + Math.sin(2 * Math.PI * 100 * t) * 0.015;
      const vocal =
        t >= 1.0 && t <= 2.0
          ? Math.sin(2 * Math.PI * 330 * t) * 0.42 + Math.sin(2 * Math.PI * 660 * t) * 0.2
          : 0;
      ch[i] = vocal + white + hum;
    }

    const beforeFloor = estimateNoiseFloorDb([ch], sr);
    const cleaned = runSpectralWienerDenoiseChannels([ch], sr, {
      mode: 'vocal',
      strength: 75,
      humFrequency: '50hz',
      rumbleFilter: true,
    });
    const afterFloor = estimateNoiseFloorDb(cleaned, sr);

    // Noise floor drops meaningfully
    expect(afterFloor).toBeLessThan(beforeFloor - 5);

    // Vocal segment energy (1.15s..1.85s) stays strong
    let vocalRms = 0;
    const s0 = Math.floor(sr * 1.15);
    const s1 = Math.floor(sr * 1.85);
    for (let i = s0; i < s1; i++) vocalRms += cleaned[0][i] * cleaned[0][i];
    vocalRms = Math.sqrt(vocalRms / (s1 - s0));
    expect(vocalRms).toBeGreaterThan(0.2);
  });
});

describe('Server API: Hybrid Gemini Audio Mix Doctor (/api/mix-doctor)', () => {
  const noisyClippedMetrics = {
    integratedLufs: -15.5,
    truePeakDb: 0.2,
    dynamicRange: 7.2,
    noiseFloorDb: -42,
    clippedSamples: 64,
    stereoCorrelation: 0.88,
    subBassCorrelation: 0.3,
    lrBalanceDb: 2.2,
    sub30HzRumbleRatio: 0.52,
    mixHealthScore: 54,
    chorusDropSec: 44.5,
    duration: 190,
    spectralBalance: {
      sub: 0.19,
      bass: 0.26,
      lowMid: 0.19,
      mid: 0.14,
      upperMid: 0.09,
      presence: 0.08,
      air: 0.05,
    },
  };

  test('rejects missing dspMetrics with HTTP 400', async () => {
    const handler = createMixDoctorHandler({});
    const res = await invokeHandler(handler, {
      pathname: '/api/mix-doctor',
      body: JSON.stringify({ trackName: 'demo.wav' }),
    });
    expect(res.status).toBe(400);
  });

  test('returns deterministic diagnosis with safe actions when GEMINI_API_KEY is unset', async () => {
    const handler = createMixDoctorHandler({ geminiApiKey: '' });
    const res = await invokeHandler(handler, {
      pathname: '/api/mix-doctor',
      body: JSON.stringify({ dspMetrics: noisyClippedMetrics, preferredGenre: 'Afrobeats' }),
    });
    expect(res.status).toBe(200);
    expect(res.json.analysisMode).toBe('dsp_deterministic');
    expect(res.json.readinessScore).toBeGreaterThanOrEqual(20);
    expect(res.json.readinessScore).toBeLessThanOrEqual(99);
    const actionIds = res.json.preMasterActions.map((a: any) => a.id);
    expect(actionIds).toContain('denoise_bedroom');
    expect(actionIds).toContain('declip_peaks');
    expect(actionIds).toContain('mono_sub_bass');
    expect(actionIds).toContain('center_lr_balance');
  });

  test('applies strict guardrails to Gemini Audio JSON responses and strips hallucinated fields', async () => {
    const mockFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    readinessScore: 140,
                    detectedGenre: 'InventedSpaceJazz',
                    recommendedLoudness: 'Streaming Loud (-11 LUFS)',
                    recommendedTone: 'Warm',
                    chorusDropSec: 46,
                    vocalBalance: 'buried',
                    noiseSeverity: 'heavy',
                    suggestedActions: ['denoise_bedroom', 'hallucinated_hack_action', 'lift_vocal_presence'],
                    artistFeedback: [
                      'Your lead vocal sits behind the drum bus during the chorus.',
                      'Room noise is audible in the intro — clean it first.',
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    }));

    const handler = createMixDoctorHandler({
      geminiApiKey: 'test-gemini-key',
      fetchImpl: mockFetch as any,
    });

    const res = await invokeHandler(handler, {
      pathname: '/api/mix-doctor',
      body: JSON.stringify({
        dspMetrics: noisyClippedMetrics,
        audioBase64: Buffer.from('RIFFtest').toString('base64'),
        audioMime: 'audio/wav',
        preferredGenre: 'Amapiano',
      }),
    });

    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.json.analysisMode).toBe('gemini_audio');
    expect(VALID_GENRES.has(res.json.detectedGenre)).toBe(true);
    expect(res.json.readinessScore).toBeLessThanOrEqual(99);
    for (const action of res.json.preMasterActions) {
      expect(VALID_PREMASTER_ACTIONS.has(action.id)).toBe(true);
    }
    // Em-dashes are stripped from artist feedback automatically
    expect(res.json.artistFeedback.join(' ')).not.toContain('—');
  });

  test('enforces IP rate limit with HTTP 429', async () => {
    const handler = createMixDoctorHandler({ rateLimitMax: 2 });
    const body = JSON.stringify({ dspMetrics: noisyClippedMetrics });
    expect((await invokeHandler(handler, { pathname: '/api/mix-doctor', body })).status).toBe(200);
    expect((await invokeHandler(handler, { pathname: '/api/mix-doctor', body })).status).toBe(200);
    expect((await invokeHandler(handler, { pathname: '/api/mix-doctor', body })).status).toBe(429);
  });

  test('buildSafeMixDoctorResult keeps clean ready mix above 80 score', () => {
    const clean = buildSafeMixDoctorResult({
      integratedLufs: -17.8,
      truePeakDb: -4.2,
      dynamicRange: 11.4,
      noiseFloorDb: -76,
      clippedSamples: 0,
      subBassCorrelation: 0.96,
      lrBalanceDb: 0.1,
      sub30HzRumbleRatio: 0.06,
      mixHealthScore: 95,
    });
    expect(clean.readinessScore).toBeGreaterThanOrEqual(80);
    expect(clean.readinessVerdict).toBe('ready');
  });
});

describe('Server API: Release Checklist Lead Capture (/api/leads)', () => {
  test('rejects invalid email with HTTP 400', async () => {
    const handler = createLeadsApiHandler({});
    const res = await invokeHandler(handler, {
      pathname: '/api/leads',
      body: JSON.stringify({ email: 'not-an-email', distributor: 'DistroKid' }),
    });
    expect(res.status).toBe(400);
  });

  test('normalizes and stores valid artist lead', async () => {
    const storeLead = jest.fn(async () => true);
    const handler = createLeadsApiHandler({ storeLead });
    const res = await invokeHandler(handler, {
      pathname: '/api/leads',
      body: JSON.stringify({
        email: '  ARTIST@LagosSounds.com ',
        artistName: 'Tunde',
        distributor: 'Audiomack',
        source: 'release-checklist',
      }),
    });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.savedToCloud).toBe(true);
    expect(storeLead).toHaveBeenCalledWith({
      email: 'artist@lagossounds.com',
      artistName: 'Tunde',
      distributor: 'Audiomack',
      source: 'release-checklist',
    });
  });
});

describe('Dynamic SSR OpenGraph & WhatsApp Preview Cards', () => {
  const sampleTemplate = `<!DOCTYPE html><html><head>
    <title>Default</title>
    <meta name="description" content="old" />
    <meta property="og:title" content="old" />
    <meta property="og:image" content="/og/home.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">{"@type":"WebApplication"}</script>
  </head><body><div id="root"></div></body></html>`;

  test('injects exact route-specific OG, Twitter, canonical, and JSON-LD without duplicate tags', () => {
    const origin = 'https://afromaster-studio-la3urceaka-ey.a.run.app';

    const toolHtml = injectSeoMetaIntoHtml(sampleTemplate, '/tools/loudness-checker', origin);
    expect(toolHtml).toContain('Spotify &amp; Apple Music Loudness Checker');
    expect(toolHtml).toContain(`${origin}/og/tool-loudness-checker.jpg`);
    expect(toolHtml).toContain('<meta property="og:image:width" content="1200" />');
    expect(toolHtml).toContain('<meta property="og:image:height" content="630" />');
    expect(toolHtml).toContain(`"SoftwareApplication"`);
    expect((toolHtml.match(/property="og:title"/g) || []).length).toBe(1);
    expect((toolHtml.match(/<title>/g) || []).length).toBe(1);

    const blogHtml = injectSeoMetaIntoHtml(
      sampleTemplate,
      '/blog/prepare-your-mix-before-mastering',
      origin
    );
    expect(blogHtml).toContain('How to prepare your mix before mastering');
    expect(blogHtml).toContain(`${origin}/og/blog-prepare-your-mix-before-mastering.jpg`);
    expect(blogHtml).toContain(`"Article"`);
    expect(blogHtml).toContain(`"Dapo Amusun"`);
  });

  test('every OG preview JPG in seoCatalog exists in public/og/ and is under 300 KB for WhatsApp', () => {
    const specs = getAllOgCardSpecs();
    expect(specs.length).toBeGreaterThanOrEqual(14);
    for (const spec of specs) {
      const diskPath = path.join(process.cwd(), 'public', spec.ogImage.replace(/^\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      const sizeBytes = fs.statSync(diskPath).size;
      expect(sizeBytes).toBeGreaterThan(10_000);
      expect(sizeBytes).toBeLessThan(300_000);
    }
  });
});
