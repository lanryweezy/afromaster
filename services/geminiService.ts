import { GoogleGenAI } from '@google/genai';
import { AudioAnalysis, MasteringSettings } from '../types';
import { GEMINI_MODEL_NAME, parseTargetLufs } from '../constants';

/**
 * Generates a concise, factual engineering summary of the mastering decisions.
 * Uses local DSP telemetry immediately, and optionally enriches with Gemini if an API key is configured.
 */
export function buildLocalMasteringSummary(
  trackName: string,
  settings: MasteringSettings,
  before?: AudioAnalysis | null
): string {
  const targetLufs = parseTargetLufs(settings.loudnessTarget, settings.customLoudnessValue);
  const parts: string[] = [];

  if (before) {
    const gainNeeded = targetLufs - before.integratedLufs;
    parts.push(
      `Measured input at ${before.integratedLufs.toFixed(1)} LUFS (${before.truePeakDb.toFixed(1)} dBTP, ${before.dynamicRange.toFixed(1)} dB PLR).`
    );
    if (before.clippedSamples > 25) {
      parts.push(`Detected ${before.clippedSamples} clipped samples; applied cubic Hermite peak reconstruction.`);
    }
    if (Math.abs(gainNeeded) > 0.5) {
      parts.push(
        `Calibrating closed-loop loudness by ${gainNeeded > 0 ? '+' : ''}${gainNeeded.toFixed(1)} LU to hit ${targetLufs.toFixed(1)} LUFS at ${settings.limiter.threshold.toFixed(1)} dBTP ceiling.`
      );
    }
  } else {
    parts.push(`Calibrating "${trackName}" to ${targetLufs.toFixed(1)} LUFS with ${settings.limiter.threshold.toFixed(1)} dBTP true-peak protection.`);
  }

  const eqLabel =
    settings.eqPhaseMode === 'linear' ? 'Linear-Phase FIR EQ' : 'Minimum-Phase 5-band EQ';
  const vinylLabel = settings.vinylMode.enabled ? ' + Vinyl lathe compliance (<150Hz mono & HF limiter)' : '';

  parts.push(
    `Applied ${settings.genre} ${eqLabel}, Dynamic EQ (De-Ess ${settings.dynamicEq.deEsserAmount}% / Boxiness ${settings.dynamicEq.boxinessCutAmount}%), LR4 3-band dynamics + transient punch, Mid/Side EQ, mono sub below ${settings.bassMonoFreqHz} Hz, and ${settings.saturation.amount}% 4x polyphase ${settings.saturation.flavor} saturation${vinylLabel}.`
  );

  return parts.join(' ');
}

export const generateMasteringReport = async (
  trackName: string,
  settings: MasteringSettings,
  apiKey: string | undefined,
  before?: AudioAnalysis | null
): Promise<string> => {
  const localSummary = buildLocalMasteringSummary(trackName, settings, before);
  if (!apiKey) return localSummary;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const targetLufs = parseTargetLufs(settings.loudnessTarget, settings.customLoudnessValue);
    const analysisStr = before
      ? `Input LUFS: ${before.integratedLufs}, True Peak: ${before.truePeakDb} dBTP, DR: ${before.dynamicRange} dB, Stereo Corr: ${before.stereoCorrelation}.`
      : '';

    const prompt = `You are a senior mastering engineer. Write 2 concise, factual sentences summarizing the mastering treatment for "${trackName}" (${settings.genre}, target ${targetLufs} LUFS, ceiling ${settings.limiter.threshold} dBTP, ${settings.tonePreference} tone, ${settings.saturation.flavor} saturation at ${settings.saturation.amount}%). ${analysisStr} Avoid hype or marketing buzzwords. Plain text only.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_NAME,
      contents: prompt,
      config: { temperature: 0.4, maxOutputTokens: 180 },
    });

    const text = response.text?.trim();
    return text && text.length > 20 ? text : localSummary;
  } catch {
    return localSummary;
  }
};
