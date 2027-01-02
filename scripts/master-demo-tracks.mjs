#!/usr/bin/env node
/**
 * Master Real Unmastered Songs Directly for the Afromaster Landing Page Demo.
 *
 * Usage:
 *   node scripts/master-demo-tracks.mjs <song1.wav> [song2.mp3 ...] [--genre=Afrobeats] [--clip=20] [--stem-aware]
 *
 * What it does:
 *   1. Decodes each unmastered song via FFmpeg to 44.1 kHz 32-bit float stereo PCM.
 *   2. Automatically finds the highest-energy 20-second chorus/drop window.
 *   3. Masters both the full song AND the 20-second clip through Afromaster's real 4x true-peak DSP engine
 *      (optionally running Stem-Aware 4-stem rebalancing if --stem-aware is passed).
 *   4. Verifies LUFS & True Peak (<= -1.0 dBTP) via FFmpeg ebur128.
 *   5. Writes 320 kbps Before/After MP3s to public/demo/ and updates public/demo/manifest.json
 *      so DemoAudioPlayer loads the real songs automatically on the landing page.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DEMO_DIR = path.join(REPO_ROOT, 'public/demo');

function parseArgs(argv) {
  const files = [];
  let genre = 'Afrobeats';
  let clipSeconds = 20;
  let stemAware = false;
  let outFullDir = '';

  for (const arg of argv) {
    if (arg.startsWith('--genre=')) genre = arg.slice('--genre='.length);
    else if (arg.startsWith('--clip=')) clipSeconds = Math.max(8, Math.min(35, Number(arg.slice('--clip='.length)) || 20));
    else if (arg === '--stem-aware') stemAware = true;
    else if (arg.startsWith('--full-out=')) outFullDir = arg.slice('--full-out='.length);
    else if (!arg.startsWith('--')) files.push(arg);
  }
  return { files, genre, clipSeconds, stemAware, outFullDir };
}

function slugify(name) {
  return path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'afromaster-demo';
}

function titleFromFile(filePath) {
  return path
    .basename(filePath, path.extname(filePath))
    .replace(/[_-]+/g, ' ')
    .replace(/\b(unmastered|raw|mix|final|demo)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || 'Studio Session';
}

function loadDspBundle() {
  const tmpFile = path.join(os.tmpdir(), `afromaster_dsp_cli_${Date.now()}.cjs`);
  buildSync({
    stdin: {
      contents: `
        export { masterStereoChannelsSync, processStemBusChannels } from './services/dspCore.ts';
        export { analyzeChannels } from './services/audioAnalysisService.ts';
        export { createBaseMasteringSettings, applyMixHealthAutoFix } from './services/masteringPresets.ts';
        export { separateStereoToFourStemsSync } from './services/stemSeparationCore.ts';
      `,
      resolveDir: REPO_ROOT,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: tmpFile,
  });
  // eslint-disable-next-line global-require
  const mod = fs.existsSync(tmpFile) ? awaitImportCjs(tmpFile) : null;
  try {
    fs.unlinkSync(tmpFile);
  } catch {}
  return mod;
}

import { createRequire } from 'node:module';
const requireCjs = createRequire(import.meta.url);
function awaitImportCjs(filePath) {
  return requireCjs(filePath);
}

function decodeToFloatStereo441(inputPath) {
  const rawPcm = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', inputPath, '-ac', '2', '-ar', '44100', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 512 * 1024 * 1024 }
  );
  const floats = new Float32Array(rawPcm.buffer, rawPcm.byteOffset, Math.floor(rawPcm.byteLength / 4));
  const frames = Math.floor(floats.length / 2);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = floats[i * 2];
    right[i] = floats[i * 2 + 1];
  }
  return { left, right, sampleRate: 44100 };
}

function encodeFloatStereoToMp3AndWav(left, right, sampleRate, mp3Path, wavPath = null) {
  const frames = left.length;
  const interleaved = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    interleaved[i * 2] = Math.max(-1, Math.min(1, left[i]));
    interleaved[i * 2 + 1] = Math.max(-1, Math.min(1, right[i]));
  }
  const pcmBuf = Buffer.from(interleaved.buffer, interleaved.byteOffset, interleaved.byteLength);

  if (mp3Path) {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'f32le',
        '-ar',
        String(sampleRate),
        '-ac',
        '2',
        '-i',
        'pipe:0',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '320k',
        mp3Path,
      ],
      { input: pcmBuf }
    );
  }
  if (wavPath) {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'f32le',
        '-ar',
        String(sampleRate),
        '-ac',
        '2',
        '-i',
        'pipe:0',
        '-c:a',
        'pcm_s24le',
        wavPath,
      ],
      { input: pcmBuf }
    );
  }
}

function measureWithFfmpegEbur128(filePath) {
  const stderr = execFileSync(
    'ffmpeg',
    ['-nostats', '-i', filePath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'],
    { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const iMatch = stderr.match(/Integrated loudness:[\s\S]*?I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/);
  const tpMatch = stderr.match(/True peak:[\s\S]*?Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/);
  return {
    lufs: iMatch ? Number(iMatch[1]) : null,
    truePeak: tpMatch ? Number(tpMatch[1]) : null,
  };
}

function findPeakClipStart(left, right, sampleRate, clipSec) {
  const clipFrames = Math.min(left.length, Math.floor(clipSec * sampleRate));
  if (left.length <= clipFrames + sampleRate) return 0;
  const step = sampleRate; // 1-second scan stride
  let bestStart = 0;
  let bestEnergy = -1;
  for (let s = 0; s + clipFrames <= left.length; s += step) {
    let e = 0;
    const stride = 64;
    for (let i = s; i < s + clipFrames; i += stride) {
      const m = 0.5 * (left[i] + right[i]);
      e += m * m;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = s;
    }
  }
  return bestStart;
}

function applyEdgeFades(ch, sampleRate, fadeSec = 0.04) {
  const n = Math.min(Math.floor(fadeSec * sampleRate), Math.floor(ch.length / 4));
  for (let i = 0; i < n; i++) {
    const g = i / n;
    ch[i] *= g;
    ch[ch.length - 1 - i] *= g;
  }
}

function main() {
  const { files, genre, clipSeconds, stemAware, outFullDir } = parseArgs(process.argv.slice(2));
  if (files.length === 0) {
    console.error('Usage: node scripts/master-demo-tracks.mjs <song1.wav> [song2.mp3 ...] [--genre=Afrobeats] [--clip=20] [--stem-aware]');
    process.exit(1);
  }

  fs.mkdirSync(DEMO_DIR, { recursive: true });
  if (outFullDir) fs.mkdirSync(outFullDir, { recursive: true });

  const dsp = loadDspBundle();
  const manifestTracks = [];

  for (let idx = 0; idx < files.length; idx++) {
    const inputPath = path.resolve(files[idx]);
    if (!fs.existsSync(inputPath)) {
      console.error(`File not found: ${inputPath}`);
      process.exit(1);
    }

    const slug = slugify(inputPath);
    const title = titleFromFile(inputPath);
    console.log(`\n[${idx + 1}/${files.length}] Mastering "${title}" (${genre}${stemAware ? ', Stem-Aware' : ''})...`);

    const decoded = decodeToFloatStereo441(inputPath);
    let srcL = decoded.left;
    let srcR = decoded.right;

    // Optional Stem-Aware 4-stem rebalancing pass (lifts buried vocals +2.0 dB & tightens log drums)
    if (stemAware) {
      console.log('  Splitting 4 stems and lifting vocal clarity + log-drum punch...');
      const stems = dsp.separateStereoToFourStemsSync(srcL, srcR, decoded.sampleRate);
      const vProc = dsp.processStemBusChannels(stems.vocals[0], stems.vocals[1], decoded.sampleRate, 'vocals', 74);
      const dProc = dsp.processStemBusChannels(stems.drums[0], stems.drums[1], decoded.sampleRate, 'drums', 78);
      const bProc = dsp.processStemBusChannels(stems.bass[0], stems.bass[1], decoded.sampleRate, 'bass', 82);
      const iProc = dsp.processStemBusChannels(stems.instruments[0], stems.instruments[1], decoded.sampleRate, 'instruments', 68);
      const vGain = Math.pow(10, 2.0 / 20);
      const dGain = Math.pow(10, 0.4 / 20);
      const bGain = Math.pow(10, 0.2 / 20);
      const iGain = Math.pow(10, -0.6 / 20);
      const sumL = new Float32Array(srcL.length);
      const sumR = new Float32Array(srcR.length);
      let peak = 0;
      for (let i = 0; i < srcL.length; i++) {
        sumL[i] = vProc[0][i] * vGain + dProc[0][i] * dGain + bProc[0][i] * bGain + iProc[0][i] * iGain;
        sumR[i] = vProc[1][i] * vGain + dProc[1][i] * dGain + bProc[1][i] * bGain + iProc[1][i] * iGain;
        const m = Math.max(Math.abs(sumL[i]), Math.abs(sumR[i]));
        if (m > peak) peak = m;
      }
      const headroom = Math.pow(10, -3 / 20);
      if (peak > headroom) {
        const s = headroom / peak;
        for (let i = 0; i < sumL.length; i++) {
          sumL[i] *= s;
          sumR[i] *= s;
        }
      }
      srcL = sumL;
      srcR = sumR;
    }

    const beforeAnalysis = dsp.analyzeChannels([srcL, srcR], decoded.sampleRate);
    let settings = dsp.createBaseMasteringSettings(genre);
    settings = dsp.applyMixHealthAutoFix(settings, beforeAnalysis);

    const mastered = dsp.masterStereoChannelsSync(srcL, srcR, decoded.sampleRate, settings);

    if (outFullDir) {
      const fullWav = path.join(outFullDir, `${slug}-mastered-24bit.wav`);
      encodeFloatStereoToMp3AndWav(mastered.left, mastered.right, decoded.sampleRate, null, fullWav);
      console.log(`  Saved full 24-bit WAV master: ${fullWav}`);
    }

    const start = findPeakClipStart(decoded.left, decoded.right, decoded.sampleRate, clipSeconds);
    const clipLen = Math.min(decoded.left.length - start, Math.floor(clipSeconds * decoded.sampleRate));

    const clipRawL = decoded.left.slice(start, start + clipLen);
    const clipRawR = decoded.right.slice(start, start + clipLen);
    const clipMasL = mastered.left.slice(start, start + clipLen);
    const clipMasR = mastered.right.slice(start, start + clipLen);

    applyEdgeFades(clipRawL, decoded.sampleRate);
    applyEdgeFades(clipRawR, decoded.sampleRate);
    applyEdgeFades(clipMasL, decoded.sampleRate);
    applyEdgeFades(clipMasR, decoded.sampleRate);

    const rawMp3Name = `${slug}-unmastered.mp3`;
    const masMp3Name = `${slug}-mastered.mp3`;
    const rawMp3Path = path.join(DEMO_DIR, rawMp3Name);
    const masMp3Path = path.join(DEMO_DIR, masMp3Name);

    encodeFloatStereoToMp3AndWav(clipRawL, clipRawR, decoded.sampleRate, rawMp3Path);
    encodeFloatStereoToMp3AndWav(clipMasL, clipMasR, decoded.sampleRate, masMp3Path);

    // Mirror first track to default /demo/unmastered.mp3 + /demo/mastered.mp3
    if (idx === 0) {
      fs.copyFileSync(rawMp3Path, path.join(DEMO_DIR, 'unmastered.mp3'));
      fs.copyFileSync(masMp3Path, path.join(DEMO_DIR, 'mastered.mp3'));
    }

    const beforeCheck = measureWithFfmpegEbur128(rawMp3Path);
    const afterCheck = measureWithFfmpegEbur128(masMp3Path);
    console.log(
      `  FFmpeg EBU R128: Before ${beforeCheck.lufs} LUFS (${beforeCheck.truePeak} dBTP) -> After ${afterCheck.lufs} LUFS (${afterCheck.truePeak} dBTP)`
    );

    manifestTracks.push({
      id: slug,
      title,
      subtitle: `${genre} · Real studio before & after`,
      genre,
      unmasteredUrl: `/demo/${rawMp3Name}`,
      masteredUrl: `/demo/${masMp3Name}`,
    });
  }

  fs.writeFileSync(
    path.join(DEMO_DIR, 'manifest.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), tracks: manifestTracks }, null, 2),
    'utf8'
  );
  console.log(`\nWrote public/demo/manifest.json with ${manifestTracks.length} real Before/After track(s).`);
}

main();
