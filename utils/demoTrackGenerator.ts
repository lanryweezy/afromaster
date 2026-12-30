/**
 * Synthesizes a realistic, unmastered 8-second Afrobeats / Amapiano demo mix
 * (punchy kick, log drum bassline, rimshot, shaker groove, warm electric piano chords,
 * and stereo pluck) with realistic unmastered headroom (~ -21 LUFS, -5 dBFS peak)
 * so customers can immediately audition the real mastering engine without uploading a file.
 */
export function generateAfrobeatsDemoBuffer(sampleRate = 44100): AudioBuffer {
  const bpm = 112;
  const beatsPerBar = 4;
  const bars = 4;
  const secondsPerBeat = 60 / bpm;
  const duration = bars * beatsPerBar * secondsPerBeat; // ~8.57 seconds
  const length = Math.ceil(duration * sampleRate);

  const left = new Float32Array(length);
  const right = new Float32Array(length);

  const stepDur = secondsPerBeat / 4; // 16th note
  const totalSteps = bars * 16;

  // Deterministic PRNG for crisp shaker & snare texture
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646 * 2 - 1;
  };

  // 1. Afrobeats Kick (syncopated 1, 4, 7, 11, 13 feel)
  const kickSteps = new Set([0, 3, 6, 10, 12]);
  // 2. Classic Afrobeats Rimshot / Clave (3+3+2+3+2+3 pattern)
  const rimSteps = new Set([3, 6, 10, 12, 15]);
  // 3. Amapiano Log Drum bassline (midi notes per 16th step)
  const logDrumNotes: Record<number, number> = {
    0: 41,  // F2
    6: 41,
    10: 44, // Ab2
    14: 43, // G2
  };
  // 4. Warm Rhodes minor-9 chord progression (1 chord per bar: Fm9 -> DbMaj9 -> Bbm9 -> C7#9)
  const barChords = [
    [53, 56, 60, 63, 67],
    [49, 53, 56, 60, 63],
    [46, 49, 53, 56, 60],
    [48, 52, 55, 58, 63],
  ];

  const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

  // Render warm stereo electric piano chords (slightly muddy unmastered tone)
  for (let bar = 0; bar < bars; bar++) {
    const barStart = Math.floor(bar * 16 * stepDur * sampleRate);
    const barLen = Math.floor(16 * stepDur * sampleRate);
    const chord = barChords[bar];

    for (let i = 0; i < barLen && barStart + i < length; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.025) * Math.exp(-t * 0.9);
      let sL = 0;
      let sR = 0;
      for (let n = 0; n < chord.length; n++) {
        const hz = midiToHz(chord[n]);
        // Slight chorus detune L/R
        const oscL = Math.sin(2 * Math.PI * hz * t) + 0.25 * Math.sin(2 * Math.PI * hz * 2 * t) * Math.exp(-t * 3);
        const oscR = Math.sin(2 * Math.PI * (hz * 1.003) * t + 0.4) + 0.25 * Math.sin(2 * Math.PI * hz * 2 * t) * Math.exp(-t * 3);
        const pan = (n / (chord.length - 1)) * 0.6 - 0.3;
        sL += oscL * (0.5 - pan * 0.4);
        sR += oscR * (0.5 + pan * 0.4);
      }
      left[barStart + i] += sL * env * 0.045;
      right[barStart + i] += sR * env * 0.045;
    }
  }

  // Render percussion, log drum, and syncopated pluck per 16th step
  for (let step = 0; step < totalSteps; step++) {
    const stepInBar = step % 16;
    const startIdx = Math.floor(step * stepDur * sampleRate);

    // Shaker on every 16th with groove accent
    const shakerGain = stepInBar % 2 === 0 ? 0.032 : 0.018;
    const shakerLen = Math.floor(0.055 * sampleRate);
    const panShaker = stepInBar % 2 === 0 ? 0.25 : -0.25;
    let prevNoise = 0;
    for (let i = 0; i < shakerLen && startIdx + i < length; i++) {
      const t = i / sampleRate;
      const white = rand();
      // High-pass differentiate for shaker air
      const hp = white - prevNoise * 0.85;
      prevNoise = white;
      const env = Math.exp(-t * 55) * Math.min(1, t / 0.004);
      left[startIdx + i] += hp * env * shakerGain * (1 - panShaker);
      right[startIdx + i] += hp * env * shakerGain * (1 + panShaker);
    }

    // Kick
    if (kickSteps.has(stepInBar)) {
      const kickLen = Math.floor(0.28 * sampleRate);
      let phase = 0;
      for (let i = 0; i < kickLen && startIdx + i < length; i++) {
        const t = i / sampleRate;
        const freq = 48 + 115 * Math.exp(-t * 36);
        phase += (2 * Math.PI * freq) / sampleRate;
        const body = Math.sin(phase) * Math.exp(-t * 11);
        const click = Math.sin(2 * Math.PI * 1200 * t) * Math.exp(-t * 120) * 0.2;
        const sample = (body + click) * 0.28;
        left[startIdx + i] += sample;
        right[startIdx + i] += sample;
      }
    }

    // Rimshot
    if (rimSteps.has(stepInBar)) {
      const rimLen = Math.floor(0.09 * sampleRate);
      for (let i = 0; i < rimLen && startIdx + i < length; i++) {
        const t = i / sampleRate;
        const wood = (Math.sin(2 * Math.PI * 420 * t) + 0.6 * Math.sin(2 * Math.PI * 1080 * t)) * Math.exp(-t * 65);
        const snap = rand() * Math.exp(-t * 95) * 0.35;
        const sample = (wood + snap) * 0.14;
        left[startIdx + i] += sample * 0.92;
        right[startIdx + i] += sample * 1.08;
      }
    }

    // Amapiano Log Drum (FM woody punch + sub decay)
    const note = logDrumNotes[stepInBar];
    if (note !== undefined) {
      const baseHz = midiToHz(note);
      const logLen = Math.floor(0.36 * sampleRate);
      let phase = 0;
      for (let i = 0; i < logLen && startIdx + i < length; i++) {
        const t = i / sampleRate;
        const pitchDrop = 1 + 1.8 * Math.exp(-t * 55);
        const fm = Math.sin(2 * Math.PI * baseHz * 2.5 * t) * 2.4 * Math.exp(-t * 32);
        phase += (2 * Math.PI * baseHz * pitchDrop) / sampleRate;
        const val = Math.sin(phase + fm) * Math.exp(-t * 7.5) * 0.22;
        left[startIdx + i] += val;
        right[startIdx + i] += val;
      }
    }

    // Syncopated stereo guitar/kalimba pluck
    if (stepInBar === 2 || stepInBar === 5 || stepInBar === 9 || stepInBar === 13) {
      const bar = Math.floor(step / 16);
      const chord = barChords[bar];
      const pluckMidi = chord[(stepInBar + bar) % chord.length] + 12;
      const hz = midiToHz(pluckMidi);
      const pLen = Math.floor(0.24 * sampleRate);
      const pan = stepInBar % 2 === 0 ? -0.35 : 0.35;
      for (let i = 0; i < pLen && startIdx + i < length; i++) {
        const t = i / sampleRate;
        const s = (Math.sin(2 * Math.PI * hz * t) + 0.3 * Math.sin(2 * Math.PI * hz * 3 * t) * Math.exp(-t * 18)) * Math.exp(-t * 14) * 0.085;
        left[startIdx + i] += s * (1 - pan);
        right[startIdx + i] += s * (1 + pan);
      }
    }
  }

  // Create Web AudioBuffer
  if (typeof AudioBuffer !== 'undefined') {
    const buf = new AudioBuffer({ numberOfChannels: 2, length, sampleRate });
    buf.copyToChannel(left, 0);
    buf.copyToChannel(right, 1);
    return buf;
  }
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const buf = ctx.createBuffer(2, length, sampleRate);
  buf.copyToChannel(left, 0);
  buf.copyToChannel(right, 1);
  return buf;
}
