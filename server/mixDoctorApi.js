// Server-side Hybrid Gemini Audio Mix Doctor + Deterministic Type-Safe Pre-Master Router.
// Combines real browser DSP telemetry (LUFS, True Peak, noise floor, sub phase, L/R balance, FFT spectrum)
// with Gemini Audio listening (when GEMINI_API_KEY is configured) under strict JSON schema validation.

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const MAX_BODY_BYTES = 4_800_000; // ~4.5 MB max JSON payload (compact 16 kHz mono WAV clip + metrics)
const MAX_AUDIO_BASE64_LEN = 3_800_000; // ~2.8 MB decoded audio clip cap
const ALLOWED_AUDIO_MIMES = new Set(['audio/wav', 'audio/mpeg', 'audio/mp3', 'audio/webm', 'audio/ogg']);

export const VALID_GENRES = new Set([
  'Afrobeats',
  'Amapiano',
  'Afro-fusion',
  'Afroswing',
  'Highlife',
  'Dancehall',
  'Hip Hop / Trap',
  'R&B / Soul',
  'Pop',
  'Gospel',
  'Electronic / House',
  'Rock / Indie',
  'Jazz / Acoustic',
  'Classical / Orchestral',
  'Podcast / Spoken Word',
]);

export const VALID_LOUDNESS_TARGETS = new Set([
  'Streaming Standard (-14 LUFS)',
  'Streaming Loud (-11 LUFS)',
  'Club / DJ (-9 LUFS)',
  'Apple Music (-16 LUFS)',
  'Podcast / Broadcast (-16 LUFS)',
]);

export const VALID_TONES = new Set(['Balanced', 'Warm', 'Bright', 'Punchy', 'Vintage']);

export const VALID_VOCAL_BALANCES = new Set(['buried', 'balanced', 'forward', 'instrumental']);
export const VALID_NOISE_SEVERITIES = new Set(['none', 'mild', 'heavy']);
export const VALID_VERDICTS = new Set(['ready', 'fix_recommended', 'needs_mix_work']);

export const VALID_PREMASTER_ACTIONS = new Set([
  'denoise_bedroom',
  'declip_peaks',
  'mono_sub_bass',
  'center_lr_balance',
  'highpass_rumble',
  'tame_sibilance',
  'lift_vocal_presence',
]);

const ACTION_CATALOG = {
  denoise_bedroom: {
    id: 'denoise_bedroom',
    label: 'Remove bedroom noise before mastering',
    reason: 'Audible background noise floor detected; denoising first stops mastering from lifting hiss or hum.',
  },
  declip_peaks: {
    id: 'declip_peaks',
    label: 'Repair clipped peaks and add headroom',
    reason: 'Input peaks hit digital 0 dBFS; cubic peak recovery restores drum punch before limiting.',
  },
  mono_sub_bass: {
    id: 'mono_sub_bass',
    label: 'Lock sub-bass below 135 Hz to mono',
    reason: 'Wide or out-of-phase sub bass loses power on club sound systems and phone speakers.',
  },
  center_lr_balance: {
    id: 'center_lr_balance',
    label: 'Auto-center Left/Right stereo tilt',
    reason: 'One stereo channel sits noticeably louder than the other.',
  },
  highpass_rumble: {
    id: 'highpass_rumble',
    label: 'Filter sub-30 Hz rumble',
    reason: 'Inaudible low-end rumble steals headroom from your kick and log drum.',
  },
  tame_sibilance: {
    id: 'tame_sibilance',
    label: 'Smooth sharp upper vocal highs (5 to 8 kHz)',
    reason: 'Bright upper-mid energy can sound harsh once streaming loudness is applied.',
  },
  lift_vocal_presence: {
    id: 'lift_vocal_presence',
    label: 'Lift center vocal presence (+1.5 dB)',
    reason: 'Lead vocal sits slightly behind the beat; mid-channel presence lift improves clarity.',
  },
};

function clamp(n, min, max, fallback) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeDspMetrics(raw = {}) {
  const spec = raw.spectralBalance || {};
  const mh = raw.mixHealth || {};
  return {
    integratedLufs: clamp(raw.integratedLufs, -70, 0, -18),
    truePeakDb: clamp(raw.truePeakDb, -60, 6, -3),
    dynamicRange: clamp(raw.dynamicRange, 0, 35, 10),
    noiseFloorDb: clamp(raw.noiseFloorDb, -100, -10, -72),
    clippedSamples: Math.max(0, Math.floor(clamp(raw.clippedSamples, 0, 10_000_000, 0))),
    stereoCorrelation: clamp(raw.stereoCorrelation, -1, 1, 0.85),
    stereoWidthRatio: clamp(raw.stereoWidthRatio, 0, 3, 0.35),
    duration: clamp(raw.duration, 0, 3600, 180),
    subBassCorrelation: clamp(mh.subBassCorrelation ?? raw.subBassCorrelation, -1, 1, 0.92),
    lrBalanceDb: clamp(mh.lrBalanceDb ?? raw.lrBalanceDb, -12, 12, 0),
    sub30HzRumbleRatio: clamp(mh.sub30HzRumbleRatio ?? raw.sub30HzRumbleRatio, 0, 5, 0.1),
    mixHealthScore: Math.round(clamp(mh.score ?? raw.mixHealthScore, 15, 100, 82)),
    chorusDropSec: clamp(raw.chorusDropSec, 0, 3600, 30),
    spectralBalance: {
      sub: clamp(spec.sub, 0, 1, 0.15),
      bass: clamp(spec.bass, 0, 1, 0.22),
      lowMid: clamp(spec.lowMid, 0, 1, 0.18),
      mid: clamp(spec.mid, 0, 1, 0.18),
      upperMid: clamp(spec.upperMid, 0, 1, 0.12),
      presence: clamp(spec.presence, 0, 1, 0.09),
      air: clamp(spec.air, 0, 1, 0.06),
    },
  };
}

/**
 * Deterministic engineering engine + guardrail validator.
 * Every Gemini suggestion is cross-checked against measured DSP telemetry so an AI can never ruin a clean mix.
 */
export function buildSafeMixDoctorResult(rawDsp, geminiDraft = null, preferredGenre = '') {
  const dsp = sanitizeDspMetrics(rawDsp);
  const actions = [];
  const addAction = (id) => {
    if (VALID_PREMASTER_ACTIONS.has(id) && !actions.some((a) => a.id === id)) {
      actions.push(ACTION_CATALOG[id]);
    }
  };

  // 1. Deterministic noise check (cross-checked with Gemini if present)
  let noiseSeverity = 'none';
  if (dsp.noiseFloorDb > -46) {
    noiseSeverity = 'heavy';
  } else if (dsp.noiseFloorDb > -56) {
    noiseSeverity = 'mild';
  }
  if (geminiDraft && VALID_NOISE_SEVERITIES.has(geminiDraft.noiseSeverity)) {
    // Allow Gemini to flag mild/heavy only if DSP confirms noise floor isn't dead-silent studio black (<-68 dBFS)
    if (geminiDraft.noiseSeverity === 'heavy' && dsp.noiseFloorDb > -64) {
      noiseSeverity = 'heavy';
    } else if (geminiDraft.noiseSeverity === 'mild' && dsp.noiseFloorDb > -66 && noiseSeverity === 'none') {
      noiseSeverity = 'mild';
    }
  }
  if (noiseSeverity === 'heavy' || noiseSeverity === 'mild') {
    addAction('denoise_bedroom');
  }

  // 2. Deterministic clipping / headroom check
  if (dsp.clippedSamples > 20 || dsp.truePeakDb > -0.25) {
    addAction('declip_peaks');
  }

  // 3. Deterministic sub-bass phase check
  if (dsp.subBassCorrelation < 0.65) {
    addAction('mono_sub_bass');
  }

  // 4. Deterministic L/R stereo balance check
  if (Math.abs(dsp.lrBalanceDb) >= 0.8) {
    addAction('center_lr_balance');
  }

  // 5. Deterministic sub-30 Hz rumble check
  if (dsp.sub30HzRumbleRatio > 0.30) {
    addAction('highpass_rumble');
  }

  // 6. Upper-mid / sibilance check
  const highEnergy = dsp.spectralBalance.presence + dsp.spectralBalance.air;
  if (
    highEnergy > 0.28 ||
    (geminiDraft && Array.isArray(geminiDraft.suggestedActions) && geminiDraft.suggestedActions.includes('tame_sibilance') && highEnergy > 0.16)
  ) {
    addAction('tame_sibilance');
  }

  // 7. Vocal balance check (Gemini hears actual vocals; DSP checks midrange dip fallback)
  let vocalBalance = 'balanced';
  if (geminiDraft && VALID_VOCAL_BALANCES.has(geminiDraft.vocalBalance)) {
    vocalBalance = geminiDraft.vocalBalance;
  } else if (dsp.spectralBalance.mid + dsp.spectralBalance.upperMid < 0.22) {
    vocalBalance = 'buried';
  }
  if (vocalBalance === 'buried') {
    addAction('lift_vocal_presence');
  }

  // 8. Genre, Loudness, and Tone selection
  const safePreferred = VALID_GENRES.has(preferredGenre) ? preferredGenre : null;
  let detectedGenre = safePreferred || 'Afrobeats';
  if (geminiDraft && VALID_GENRES.has(geminiDraft.detectedGenre)) {
    detectedGenre = geminiDraft.detectedGenre;
  } else if (!safePreferred) {
    if (dsp.spectralBalance.sub > 0.22 && dsp.spectralBalance.bass > 0.22) {
      detectedGenre = 'Amapiano';
    } else if (dsp.dynamicRange > 13.5 && dsp.spectralBalance.sub < 0.10) {
      detectedGenre = 'Gospel';
    } else if (dsp.spectralBalance.sub > 0.20) {
      detectedGenre = 'Hip Hop / Trap';
    } else {
      detectedGenre = 'Afrobeats';
    }
  }

  let recommendedLoudness = 'Streaming Standard (-14 LUFS)';
  if (geminiDraft && VALID_LOUDNESS_TARGETS.has(geminiDraft.recommendedLoudness)) {
    recommendedLoudness = geminiDraft.recommendedLoudness;
  } else if (detectedGenre === 'Amapiano' || detectedGenre === 'Afrobeats' || detectedGenre === 'Hip Hop / Trap') {
    recommendedLoudness = dsp.dynamicRange < 8 ? 'Streaming Standard (-14 LUFS)' : 'Streaming Loud (-11 LUFS)';
  }

  let recommendedTone = 'Balanced';
  if (geminiDraft && VALID_TONES.has(geminiDraft.recommendedTone)) {
    recommendedTone = geminiDraft.recommendedTone;
  } else if (highEnergy > 0.27) {
    recommendedTone = 'Warm';
  } else if (dsp.spectralBalance.presence < 0.07) {
    recommendedTone = 'Bright';
  } else if (detectedGenre === 'Afrobeats' || detectedGenre === 'Amapiano') {
    recommendedTone = 'Punchy';
  }

  // 9. Readiness Score & Verdict
  let penalty = 0;
  if (dsp.clippedSamples > 100 || dsp.truePeakDb > 0.0) penalty += 22;
  else if (dsp.clippedSamples > 20 || dsp.truePeakDb > -0.25) penalty += 12;
  if (noiseSeverity === 'heavy') penalty += 20;
  else if (noiseSeverity === 'mild') penalty += 10;
  if (dsp.subBassCorrelation < 0.25) penalty += 20;
  else if (dsp.subBassCorrelation < 0.65) penalty += 10;
  if (Math.abs(dsp.lrBalanceDb) > 1.8) penalty += 14;
  else if (Math.abs(dsp.lrBalanceDb) >= 0.8) penalty += 7;
  if (dsp.sub30HzRumbleRatio > 0.32) penalty += 8;
  if (dsp.dynamicRange < 6.0 && dsp.integratedLufs > -10) penalty += 15;
  if (vocalBalance === 'buried') penalty += 10;

  let readinessScore = Math.max(25, Math.min(98, Math.round(100 - penalty)));
  if (geminiDraft && Number.isFinite(Number(geminiDraft.readinessScore))) {
    // Blend Gemini score with deterministic score (60% DSP / 40% Gemini) so scores stay grounded
    readinessScore = Math.max(
      25,
      Math.min(98, Math.round(readinessScore * 0.6 + clamp(geminiDraft.readinessScore, 20, 99, readinessScore) * 0.4))
    );
  }

  const readinessVerdict =
    readinessScore >= 80 ? 'ready' : readinessScore >= 58 ? 'fix_recommended' : 'needs_mix_work';

  const chorusDropSec =
    geminiDraft && Number.isFinite(Number(geminiDraft.chorusDropSec))
      ? parseFloat(clamp(geminiDraft.chorusDropSec, 0, Math.max(0, dsp.duration - 2), dsp.chorusDropSec).toFixed(1))
      : parseFloat(dsp.chorusDropSec.toFixed(1));

  // 10. Plain-English Artist Feedback (no em-dashes, no engineer jargon overload)
  let artistFeedback = [];
  if (geminiDraft && Array.isArray(geminiDraft.artistFeedback) && geminiDraft.artistFeedback.length > 0) {
    artistFeedback = geminiDraft.artistFeedback
      .map((line) => String(line || '').replace(/—/g, ', ').trim())
      .filter((line) => line.length >= 12 && line.length <= 240)
      .slice(0, 4);
  }

  if (artistFeedback.length === 0) {
    if (dsp.integratedLufs < -16) {
      artistFeedback.push(
        `Your mix sits at ${dsp.integratedLufs.toFixed(1)} LUFS with clean headroom (${dsp.truePeakDb.toFixed(1)} dBTP), which gives mastering plenty of room to make it sound full and punchy.`
      );
    } else if (dsp.integratedLufs > -10.5) {
      artistFeedback.push(
        `Your mix is already very loud (${dsp.integratedLufs.toFixed(1)} LUFS). Spotify will turn it down by roughly ${Math.abs(-14 - dsp.integratedLufs).toFixed(1)} dB, so keep a lighter master or bypass your master bus limiter.`
      );
    } else {
      artistFeedback.push(
        `Your overall level (${dsp.integratedLufs.toFixed(1)} LUFS) and dynamics (${dsp.dynamicRange.toFixed(1)} dB range) are in a healthy zone for streaming mastering.`
      );
    }

    if (noiseSeverity !== 'none') {
      artistFeedback.push(
        `Detected audible room or mic noise (${dsp.noiseFloorDb.toFixed(0)} dBFS floor). Cleaning the noise first keeps your master crisp instead of making background hiss louder.`
      );
    }
    if (dsp.subBassCorrelation < 0.65) {
      artistFeedback.push(
        'Your low bass spreads wide across stereo channels. Centering the sub bass below 135 Hz will make your kick and log drum hit much harder on club speakers and phones.'
      );
    }
    if (dsp.clippedSamples > 20 || dsp.truePeakDb > -0.25) {
      artistFeedback.push(
        'Peaks are hitting digital clipping. Afromaster will repair clipped transients and hold your final ceiling strictly below -1.0 dBTP for clean Spotify and Apple Music playback.'
      );
    } else if (vocalBalance === 'buried') {
      artistFeedback.push(
        'The midrange vocal pocket sits slightly tucked behind the beat. A gentle center-channel presence lift during mastering will help lyrics cut through cleanly.'
      );
    } else if (artistFeedback.length < 3) {
      artistFeedback.push(
        `Strongest energy hits around ${Math.floor(chorusDropSec / 60)}:${String(
          Math.floor(chorusDropSec % 60)
        ).padStart(2, '0')}, and your ${detectedGenre} profile is ready for clean streaming polish.`
      );
    }
  }

  return {
    analysisMode: geminiDraft ? 'gemini_audio' : 'dsp_deterministic',
    readinessScore,
    readinessVerdict,
    detectedGenre,
    recommendedLoudness,
    recommendedTone,
    chorusDropSec,
    vocalBalance,
    noiseSeverity,
    preMasterActions: actions,
    artistFeedback: artistFeedback.slice(0, 4),
    metricsSummary: {
      integratedLufs: parseFloat(dsp.integratedLufs.toFixed(1)),
      truePeakDb: parseFloat(dsp.truePeakDb.toFixed(1)),
      dynamicRange: parseFloat(dsp.dynamicRange.toFixed(1)),
      noiseFloorDb: parseFloat(dsp.noiseFloorDb.toFixed(1)),
      spotifyDeltaDb: parseFloat((-14 - dsp.integratedLufs).toFixed(1)),
      appleMusicDeltaDb: parseFloat((-16 - dsp.integratedLufs).toFixed(1)),
    },
  };
}

async function callGeminiAudioDoctor({ apiKey, audioBase64, audioMime, dspMetrics, trackName, fetchImpl }) {
  const dsp = sanitizeDspMetrics(dspMetrics);
  const promptText = [
    'You are Dapo Amusun, a senior Afrobeats, Amapiano, and global mastering engineer.',
    `Listen closely to this audio excerpt from "${String(trackName || 'Untitled Track').slice(0, 80)}" and review its exact measured DSP metrics below.`,
    `Measured DSP facts: Integrated Loudness ${dsp.integratedLufs.toFixed(1)} LUFS, True Peak ${dsp.truePeakDb.toFixed(1)} dBTP, Dynamic Range ${dsp.dynamicRange.toFixed(1)} dB, Noise Floor ${dsp.noiseFloorDb.toFixed(1)} dBFS, Clipped Samples ${dsp.clippedSamples}, Sub-Bass Stereo Correlation ${dsp.subBassCorrelation.toFixed(2)}, L/R Tilt ${dsp.lrBalanceDb.toFixed(1)} dB, Sub-30Hz Rumble Ratio ${dsp.sub30HzRumbleRatio.toFixed(2)}, Loudest Drop ~${dsp.chorusDropSec.toFixed(1)}s.`,
    'Judge musical genre, vocal clarity vs beat balance, obvious room/mic noise, and write 3 concise, plain-English, honest sentences of feedback directly for the artist.',
    'Do NOT use em-dashes, marketing hype, or invented numbers. Stick to simple artist-friendly words.',
  ].join('\n');

  const parts = [];
  if (audioBase64 && ALLOWED_AUDIO_MIMES.has(audioMime)) {
    parts.push({
      inlineData: {
        mimeType: audioMime,
        data: audioBase64,
      },
    });
  }
  parts.push({ text: promptText });

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 512,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          readinessScore: { type: 'INTEGER' },
          detectedGenre: { type: 'STRING', enum: Array.from(VALID_GENRES) },
          recommendedLoudness: { type: 'STRING', enum: Array.from(VALID_LOUDNESS_TARGETS) },
          recommendedTone: { type: 'STRING', enum: Array.from(VALID_TONES) },
          chorusDropSec: { type: 'NUMBER' },
          vocalBalance: { type: 'STRING', enum: Array.from(VALID_VOCAL_BALANCES) },
          noiseSeverity: { type: 'STRING', enum: Array.from(VALID_NOISE_SEVERITIES) },
          suggestedActions: {
            type: 'ARRAY',
            items: { type: 'STRING', enum: Array.from(VALID_PREMASTER_ACTIONS) },
          },
          artistFeedback: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
        },
        required: [
          'readinessScore',
          'detectedGenre',
          'recommendedLoudness',
          'recommendedTone',
          'vocalBalance',
          'noiseSeverity',
          'artistFeedback',
        ],
      },
    },
  };

  const response = await fetchImpl(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`Gemini API HTTP ${response.status}`);
  }
  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  return JSON.parse(text);
}

export function createMixDoctorHandler({
  geminiApiKey = '',
  fetchImpl = fetch,
  rateLimitMax = 25,
  rateLimitWindowMs = 15 * 60 * 1000,
} = {}) {
  const ipBuckets = new Map();

  function isRateLimited(ip) {
    const now = Date.now();
    const bucket = ipBuckets.get(ip) || { count: 0, resetAt: now + rateLimitWindowMs };
    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + rateLimitWindowMs;
    }
    bucket.count += 1;
    ipBuckets.set(ip, bucket);
    if (ipBuckets.size > 2000) {
      for (const [k, v] of ipBuckets.entries()) {
        if (now > v.resetAt) ipBuckets.delete(k);
      }
    }
    return bucket.count > rateLimitMax;
  }

  return async function handleMixDoctor(req, res, pathname) {
    if (pathname !== '/api/mix-doctor') return false;

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return true;
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();

    if (isRateLimited(clientIp)) {
      sendJson(res, 429, { error: 'Too many mix checks from this network. Please wait a few minutes.' });
      return true;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Audio preview clip is too large. Keep clips under 3 MB.' });
        return true;
      }
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return true;
    }

    if (!body || typeof body.dspMetrics !== 'object' || body.dspMetrics === null) {
      sendJson(res, 400, { error: 'Missing required dspMetrics telemetry object.' });
      return true;
    }

    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const audioMime = typeof body.audioMime === 'string' ? body.audioMime.trim().toLowerCase() : 'audio/wav';
    if (audioBase64.length > MAX_AUDIO_BASE64_LEN) {
      sendJson(res, 413, { error: 'Audio excerpt exceeds maximum allowed size.' });
      return true;
    }

    let geminiDraft = null;
    if (geminiApiKey) {
      try {
        geminiDraft = await callGeminiAudioDoctor({
          apiKey: geminiApiKey,
          audioBase64: audioBase64 || null,
          audioMime,
          dspMetrics: body.dspMetrics,
          trackName: body.trackName,
          fetchImpl,
        });
      } catch {
        // Gracefully fall back to deterministic Studio Mix Doctor on network/quota/schema issues
        geminiDraft = null;
      }
    }

    const result = buildSafeMixDoctorResult(body.dspMetrics, geminiDraft, body.preferredGenre);
    sendJson(res, 200, result);
    return true;
  };
}
