import { AlbumTrackSequence, AudioAnalysis, UploadedTrack } from '../types';
import { createAudioBufferFromChannels } from './audioProcessingService';

export const DEFAULT_TRACK_SEQUENCE: AlbumTrackSequence = {
  transitionMode: 'gap',
  gapSec: 1.5,
  crossfadeSec: 2.0,
  fadeInSec: 0,
  fadeOutSec: 0,
};

export function getTrackSequence(track: UploadedTrack): AlbumTrackSequence {
  return {
    ...DEFAULT_TRACK_SEQUENCE,
    ...(track.sequence || {}),
  };
}

export interface TrackFlowMetric {
  trackId: string;
  trackNumber: number;
  name: string;
  lufs: number;
  truePeakDb: number;
  deltaFromMedianDb: number;
  jumpFromPrevDb: number;
  smooth: boolean;
  startTimeSec: number;
  durationSec: number;
}

export interface AlbumFlowSummary {
  medianLufs: number;
  maxJumpDb: number;
  totalDurationSec: number;
  allTransitionsSmooth: boolean;
  tracks: TrackFlowMetric[];
}

export function computeAlbumFlowMetrics(
  tracks: UploadedTrack[],
  analysesByTrackId?: Record<string, AudioAnalysis>
): AlbumFlowSummary {
  if (tracks.length === 0) {
    return {
      medianLufs: -14,
      maxJumpDb: 0,
      totalDurationSec: 0,
      allTransitionsSmooth: true,
      tracks: [],
    };
  }

  const lufsVals = tracks.map(
    (t) => (analysesByTrackId?.[t.id] || t.analysis).integratedLufs
  );
  const sorted = [...lufsVals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianLufs =
    sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);

  let cursor = 0;
  let maxJumpDb = 0;
  const metrics: TrackFlowMetric[] = [];

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const a = analysesByTrackId?.[t.id] || t.analysis;
    const seq = getTrackSequence(t);
    const prevLufs = i > 0 ? lufsVals[i - 1] : a.integratedLufs;
    const jumpFromPrevDb = i > 0 ? a.integratedLufs - prevLufs : 0;
    const deltaFromMedianDb = a.integratedLufs - medianLufs;
    maxJumpDb = Math.max(maxJumpDb, Math.abs(jumpFromPrevDb));

    const smooth = Math.abs(deltaFromMedianDb) <= 1.2 && Math.abs(jumpFromPrevDb) <= 1.5;

    metrics.push({
      trackId: t.id,
      trackNumber: i + 1,
      name: t.name,
      lufs: a.integratedLufs,
      truePeakDb: a.truePeakDb,
      deltaFromMedianDb,
      jumpFromPrevDb,
      smooth,
      startTimeSec: cursor,
      durationSec: t.duration,
    });

    cursor += t.duration;
    if (i < tracks.length - 1) {
      if (seq.transitionMode === 'crossfade') {
        const safeXfade = Math.min(seq.crossfadeSec, t.duration * 0.4, tracks[i + 1].duration * 0.4);
        cursor = Math.max(0, cursor - safeXfade);
      } else {
        cursor += Math.max(0, seq.gapSec);
      }
    }
  }

  return {
    medianLufs,
    maxJumpDb,
    totalDurationSec: cursor,
    allTransitionsSmooth: metrics.every((m) => m.smooth),
    tracks: metrics,
  };
}

export interface TrackCuePoint {
  trackNumber: number;
  title: string;
  startSec: number;
}

/**
 * Renders a continuous stereo AudioBuffer for a sequenced Album/EP with exact
 * silence gaps, equal-power cosine crossfades, and fade-in/fade-out envelopes.
 */
export function renderSequencedAlbumBuffer(
  tracks: UploadedTrack[],
  buffersByTrackId: Record<string, AudioBuffer>
): { buffer: AudioBuffer; cuePoints: TrackCuePoint[] } {
  const validTracks = tracks.filter((t) => buffersByTrackId[t.id] || t.audioBuffer);
  if (validTracks.length === 0) {
    throw new Error('No tracks available for album sequencing.');
  }

  const firstBuf = buffersByTrackId[validTracks[0].id] || validTracks[0].audioBuffer;
  const sampleRate = firstBuf.sampleRate;

  // 1. Compute exact sample offsets for each track
  const offsets: number[] = [];
  const xfadeSamplesList: number[] = [];
  let cursorSamples = 0;

  for (let i = 0; i < validTracks.length; i++) {
    const track = validTracks[i];
    const buf = buffersByTrackId[track.id] || track.audioBuffer;
    const seq = getTrackSequence(track);

    offsets.push(cursorSamples);
    cursorSamples += buf.length;

    if (i < validTracks.length - 1) {
      const nextBuf = buffersByTrackId[validTracks[i + 1].id] || validTracks[i + 1].audioBuffer;
      if (seq.transitionMode === 'crossfade') {
        const reqXfade = Math.round(Math.max(0.1, seq.crossfadeSec) * sampleRate);
        const maxSafe = Math.floor(Math.min(buf.length, nextBuf.length) * 0.45);
        const xfadeSamples = Math.min(reqXfade, maxSafe);
        xfadeSamplesList.push(xfadeSamples);
        cursorSamples = Math.max(0, cursorSamples - xfadeSamples);
      } else {
        xfadeSamplesList.push(0);
        cursorSamples += Math.round(Math.max(0, seq.gapSec) * sampleRate);
      }
    } else {
      xfadeSamplesList.push(0);
    }
  }

  const totalSamples = Math.max(1, cursorSamples);
  const outL = new Float32Array(totalSamples);
  const outR = new Float32Array(totalSamples);
  const cuePoints: TrackCuePoint[] = [];

  for (let i = 0; i < validTracks.length; i++) {
    const track = validTracks[i];
    const buf = buffersByTrackId[track.id] || track.audioBuffer;
    const seq = getTrackSequence(track);
    const startOffset = offsets[i];

    cuePoints.push({
      trackNumber: i + 1,
      title: track.name.replace(/\.[^/.]+$/, ''),
      startSec: startOffset / sampleRate,
    });

    const srcL = buf.getChannelData(0);
    const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
    const len = buf.length;

    const prevXfade = i > 0 ? xfadeSamplesList[i - 1] : 0;
    const nextXfade = xfadeSamplesList[i];
    const fadeInSamples = Math.min(Math.floor(len * 0.3), Math.round(seq.fadeInSec * sampleRate));
    const fadeOutSamples = Math.min(Math.floor(len * 0.3), Math.round(seq.fadeOutSec * sampleRate));

    for (let n = 0; n < len; n++) {
      let env = 1.0;

      // Equal-power fade-in from previous track crossfade
      if (prevXfade > 0 && n < prevXfade) {
        env *= Math.sin(((n / prevXfade) * Math.PI) / 2);
      } else if (fadeInSamples > 0 && n < fadeInSamples) {
        env *= n / fadeInSamples;
      }

      // Equal-power fade-out into next track crossfade
      const rem = len - 1 - n;
      if (nextXfade > 0 && rem < nextXfade) {
        env *= Math.sin(((rem / nextXfade) * Math.PI) / 2);
      } else if (fadeOutSamples > 0 && rem < fadeOutSamples) {
        env *= rem / fadeOutSamples;
      }

      const destIdx = startOffset + n;
      if (destIdx < totalSamples) {
        outL[destIdx] += srcL[n] * env;
        outR[destIdx] += srcR[n] * env;
      }
    }
  }

  // Soft ceiling guard in case a crossfade sums slightly above -0.3 dBFS
  for (let i = 0; i < totalSamples; i++) {
    if (outL[i] > 0.985) outL[i] = 0.985;
    else if (outL[i] < -0.985) outL[i] = -0.985;
    if (outR[i] > 0.985) outR[i] = 0.985;
    else if (outR[i] < -0.985) outR[i] = -0.985;
  }

  return {
    buffer: createAudioBufferFromChannels([outL, outR], sampleRate),
    cuePoints,
  };
}

/**
 * Renders a quick audition snippet of the transition between Track A and Track B
 * (last `snippetSec` of Track A -> exact gap/crossfade -> first `snippetSec` of Track B).
 */
export function renderTransitionPreviewBuffer(
  trackA: UploadedTrack,
  bufA: AudioBuffer,
  trackB: UploadedTrack,
  bufB: AudioBuffer,
  snippetSec = 4.0
): AudioBuffer {
  const sampleRate = bufA.sampleRate;
  const snipSamples = Math.round(snippetSec * sampleRate);
  const tailLen = Math.min(bufA.length, snipSamples);
  const headLen = Math.min(bufB.length, snipSamples);
  const tailStart = bufA.length - tailLen;

  const tailL = bufA.getChannelData(0).slice(tailStart, bufA.length);
  const tailR = (bufA.numberOfChannels > 1 ? bufA.getChannelData(1) : bufA.getChannelData(0)).slice(
    tailStart,
    bufA.length
  );
  const headL = bufB.getChannelData(0).slice(0, headLen);
  const headR = (bufB.numberOfChannels > 1 ? bufB.getChannelData(1) : bufB.getChannelData(0)).slice(
    0,
    headLen
  );

  const subA = createAudioBufferFromChannels([tailL, tailR], sampleRate);
  const subB = createAudioBufferFromChannels([headL, headR], sampleRate);

  const fakeA: UploadedTrack = { ...trackA, audioBuffer: subA, duration: subA.duration };
  const fakeB: UploadedTrack = { ...trackB, audioBuffer: subB, duration: subB.duration };

  const { buffer } = renderSequencedAlbumBuffer([fakeA, fakeB], {
    [fakeA.id]: subA,
    [fakeB.id]: subB,
  });
  return buffer;
}

function formatCueTimestamp(sec: number): string {
  const totalFrames = Math.max(0, Math.round(sec * 75));
  const frames = totalFrames % 75;
  const totalSec = Math.floor(totalFrames / 75);
  const seconds = totalSec % 60;
  const minutes = Math.floor(totalSec / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

export function generateAlbumCueSheet(
  albumTitle: string,
  wavFilename: string,
  cuePoints: TrackCuePoint[]
): string {
  const lines = [
    `REM GENERATOR "Afromaster Studio Album Sequencer"`,
    `TITLE "${albumTitle}"`,
    `FILE "${wavFilename}" WAVE`,
  ];

  for (const cp of cuePoints) {
    lines.push(`  TRACK ${String(cp.trackNumber).padStart(2, '0')} AUDIO`);
    lines.push(`    TITLE "${cp.title}"`);
    lines.push(`    INDEX 01 ${formatCueTimestamp(cp.startSec)}`);
  }

  return lines.join('\n') + '\n';
}
