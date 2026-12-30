import { AudioAnalysis, ExportBitDepth, MasteringSettings, ReleaseMetadata } from '../types';
import {
  buildBwfBextChunk,
  buildRiffId3Chunk,
  buildRiffListInfoChunk,
  hasAnyMetadata,
} from './metadataEncoder';

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function interleave(buffer: AudioBuffer): Float32Array {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const length = buffer.length;
  if (numChannels === 1) {
    return buffer.getChannelData(0);
  }
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const result = new Float32Array(length * 2);
  let idx = 0;
  for (let i = 0; i < length; i++) {
    result[idx++] = left[i];
    result[idx++] = right[i];
  }
  return result;
}

/**
 * Triangular Probability Density Function (TPDF) dither for 16-bit mastering export.
 * Eliminates harmonic quantization distortion on quiet fade-outs and reverb tails.
 */
function tpdfNoise(lsbScale: number): number {
  return (Math.random() - Math.random()) * lsbScale;
}

/**
 * Encodes an AudioBuffer to studio-grade WAV:
 * - 16-bit PCM with TPDF dithering (CD / Web)
 * - 24-bit PCM (Streaming Distributor Standard: DistroKid, TuneCore, Apple Digital Masters)
 * - 32-bit IEEE Float (Archival / DAW Stem Mastering)
 *
 * When `metadata` is provided, embeds EBU Broadcast Wave (`bext`), RIFF `LIST/INFO`,
 * and `id3 ` (ISRC + Title/Artist/Album/Producer + Cover Art APIC) chunks.
 */
export function encodeWAV(
  buffer: AudioBuffer,
  bitDepth: ExportBitDepth = 24,
  metadata?: ReleaseMetadata | null
): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const samples = interleave(buffer);
  const bytesPerSample = bitDepth / 8;
  const formatCode = bitDepth === 32 ? 3 : 1; // 3 = IEEE Float, 1 = Linear PCM

  const dataSize = samples.length * bytesPerSample;
  const dataPad = dataSize % 2;

  const extraChunks: Uint8Array[] = [];
  if (hasAnyMetadata(metadata) && metadata) {
    extraChunks.push(buildBwfBextChunk(metadata, sampleRate));
    const listInfo = buildRiffListInfoChunk(metadata);
    if (listInfo.length > 0) extraChunks.push(listInfo);
    const id3Chunk = buildRiffId3Chunk(metadata);
    if (id3Chunk.length > 0) extraChunks.push(id3Chunk);
  }

  const extraTotalBytes = extraChunks.reduce((sum, c) => sum + c.length, 0);
  const headerSize = 44;
  const totalBytes = headerSize + dataSize + dataPad + extraTotalBytes;
  const arrayBuffer = new ArrayBuffer(totalBytes);
  const view = new DataView(arrayBuffer);
  const byteArr = new Uint8Array(arrayBuffer);

  // RIFF chunk descriptor
  writeString(view, 0, 'RIFF');
  view.setUint32(4, totalBytes - 8, true);
  writeString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, formatCode, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);

  // data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitDepth === 16) {
    const lsb = 1 / 32768;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const dithered = Math.max(-1, Math.min(1, samples[i] + tpdfNoise(lsb)));
      const intVal = dithered < 0 ? Math.round(dithered * 0x8000) : Math.round(dithered * 0x7fff);
      view.setInt16(offset, Math.max(-32768, Math.min(32767, intVal)), true);
    }
  } else if (bitDepth === 24) {
    for (let i = 0; i < samples.length; i++, offset += 3) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const intVal = Math.max(-8388608, Math.min(8388607, Math.round(clamped * 8388607)));
      view.setUint8(offset, intVal & 0xff);
      view.setUint8(offset + 1, (intVal >> 8) & 0xff);
      view.setUint8(offset + 2, (intVal >> 16) & 0xff);
    }
  } else {
    for (let i = 0; i < samples.length; i++, offset += 4) {
      view.setFloat32(offset, samples[i], true);
    }
  }

  offset += dataPad;
  for (const chunk of extraChunks) {
    byteArr.set(chunk, offset);
    offset += chunk.length;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function generateMasteringCertificateText(
  trackName: string,
  variationName: string,
  settings: MasteringSettings,
  before?: AudioAnalysis | null,
  after?: AudioAnalysis | null,
  bitDepth: ExportBitDepth = 24
): string {
  const fmt = (n?: number, suffix = '') => (n !== undefined ? `${n.toFixed(2)}${suffix}` : 'N/A');
  const lines = [
    '============================================================',
    'AFROMASTER STUDIO: MASTERING REPORT',
    '============================================================',
    `Track:             ${trackName}`,
    `Master Profile:    ${variationName}`,
    `Genre Calibration: ${settings.genre}`,
    `Export Format:     WAV ${bitDepth}-bit ${bitDepth === 16 ? '(TPDF Dithered)' : bitDepth === 32 ? '(IEEE Float)' : '(Studio PCM)'}`,
    `Generated:         ${new Date().toISOString()}`,
    '',
    '--- LOUDNESS & DYNAMICS (ITU-R BS.1770-4) ---',
    `Integrated Loudness:  ${fmt(before?.integratedLufs, ' LUFS')}  ->  ${fmt(after?.integratedLufs, ' LUFS')}`,
    `Short-Term Max (3s):  ${fmt(before?.shortTermMaxLufs, ' LUFS')}  ->  ${fmt(after?.shortTermMaxLufs, ' LUFS')}`,
    `True Peak (4x OS):    ${fmt(before?.truePeakDb, ' dBTP')}  ->  ${fmt(after?.truePeakDb, ' dBTP')}`,
    `Dynamic Range (PLR):  ${fmt(before?.dynamicRange, ' dB')}    ->  ${fmt(after?.dynamicRange, ' dB')}`,
    `Loudness Range (LRA): ${fmt(before?.loudnessRange, ' LU')}    ->  ${fmt(after?.loudnessRange, ' LU')}`,
    `Stereo Correlation:   ${fmt(before?.stereoCorrelation)}      ->  ${fmt(after?.stereoCorrelation)}`,
    `Clipped Samples:      ${before?.clippedSamples ?? 'N/A'}  ->  ${after?.clippedSamples ?? 0}`,
    '',
    '--- SIGNAL CHAIN PARAMETERS ---',
    `Auto Gain-Staging:    ${settings.autoGainStaging ? 'ON (-18 LUFS / -3 dBTP sweet spot)' : 'OFF'} · L/R Trim: ${settings.lrBalanceTrimDb.toFixed(1)} dB`,
    `Subsonic HPF:         ${settings.subsonicFilterHz} Hz (24 dB/oct Butterworth)`,
    `Bass Mono Crossover:  ${settings.bassMonoFreqHz} Hz (Elliptical Side HPF)`,
    `EQ Phase Mode:        ${settings.eqPhaseMode === 'linear' ? 'Linear-Phase FIR (513-tap FFT Overlap-Add)' : 'Minimum-Phase IIR'}`,
    `5-Band EQ:            Low ${settings.eq.bassGain.toFixed(1)}dB@${settings.eq.bassFreq}Hz | LowMid ${settings.eq.lowMidGain.toFixed(1)}dB | Mid ${settings.eq.midGain.toFixed(1)}dB | Pres ${settings.eq.presenceGain.toFixed(1)}dB | Air ${settings.eq.trebleGain.toFixed(1)}dB@${settings.eq.trebleFreq}Hz`,
    `Mid/Side EQ:          MidBass ${settings.midSideEq.midBassGain.toFixed(1)}dB | MidPres ${settings.midSideEq.midPresenceGain.toFixed(1)}dB | SideMud ${settings.midSideEq.sideMudCut.toFixed(1)}dB | SideAir ${settings.midSideEq.sideAirGain.toFixed(1)}dB`,
    `Dynamic EQ:           De-Esser (5-8kHz) ${settings.dynamicEq.deEsserAmount}% | Boxiness (250-450Hz) ${settings.dynamicEq.boxinessCutAmount}%`,
    `Transient Shaper:     Low Att ${settings.transientShaper.lowAttack}% / Sus ${settings.transientShaper.lowSustain}% | Mid Att ${settings.transientShaper.midAttack}% / Sus ${settings.transientShaper.midSustain}%`,
    `Harmonic Exciter:     Sub Warmth ${settings.exciter.subWarmth}% (40-90Hz) | Air Sheen ${settings.exciter.airSheen}% (8-16kHz)`,
    `Multiband Crossover:  LR4 24 dB/oct @ ${settings.crossover.lowMidHz} Hz / ${settings.crossover.midHighHz} Hz`,
    `Harmonic Saturation:  ${settings.saturation.flavor.toUpperCase()} (${settings.saturation.amount}% @ 4x Polyphase FIR oversampled)`,
    `Vinyl Pre-Master:     ${settings.vinylMode.enabled ? `ON (Mono <${settings.vinylMode.ellipticalMonoHz}Hz + HF Sibilance Limiter ${settings.vinylMode.hfDeEssAmount}%)` : 'OFF'}`,
    `Reference Matching:   ${
      settings.referenceTrackAnalysis
        ? `${settings.curatedReferenceId || settings.referenceTrackFile?.name || 'Custom Ref'} (EQ:${settings.referenceMatch?.matchEq !== false ? 'ON' : 'OFF'} LUFS:${settings.referenceMatch?.matchLoudness ? 'ON' : 'OFF'} PLR:${settings.referenceMatch?.matchDynamics ? 'ON' : 'OFF'} Width:${settings.referenceMatch?.matchStereoWidth ? 'ON' : 'OFF'})`
        : 'OFF'
    }`,
    `Limiter Ceiling:      ${settings.limiter.threshold.toFixed(1)} dBTP (5ms lookahead 4x true-peak brickwall)`,
    '============================================================',
  ];
  return lines.join('\n');
}
