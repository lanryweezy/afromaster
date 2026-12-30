/**
 * Real-time AudioWorkletProcessor running on the browser's dedicated audio render thread.
 * Provides zero-jank live auditioning of Afromaster's DSP chain while artists tweak knobs:
 * - L/R balance trim & 24 dB/oct Subsonic HPF
 * - 5-band Mastering EQ (Low Shelf, 280Hz, 1.2kHz, 3.5kHz, Air Shelf)
 * - Dynamic EQ (6.5kHz Sibilance De-Esser + 330Hz Boxiness Cut)
 * - Transient Shaper (Fast/Slow envelope attack & sustain punch)
 * - Mid/Side Parametric EQ + Elliptical Bass Mono + Stereo Width
 * - Sub & Air Harmonic Exciter + Analog Saturation (Tape/Tube/Transformer/Soft-Clip)
 * - Vinyl Pre-Master HF Side protection + Real-Time Brickwall Ceiling Limiter
 */

class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.z1 = 0;
    this.z2 = 0;
  }

  setCoeffs(c) {
    this.b0 = c.b0;
    this.b1 = c.b1;
    this.b2 = c.b2;
    this.a1 = c.a1;
    this.a2 = c.a2;
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

const SQRT1_2 = Math.SQRT1_2;
const dbToLin = (db) => Math.pow(10, db / 20);

function highPassCoeffs(fs, fc, Q = SQRT1_2) {
  const f = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cos) / 2 / a0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function lowPassCoeffs(fs, fc, Q = SQRT1_2) {
  const f = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cos) / 2 / a0,
    b1: (1 - cos) / a0,
    b2: (1 - cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function bandPassCoeffs(fs, fc, Q = 1.4) {
  const f = Math.max(20, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

function lowShelfCoeffs(fs, fc, gainDb, slope = 0.8) {
  const f = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const tsa = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 + (A - 1) * cos + tsa;
  return {
    b0: (A * (A + 1 - (A - 1) * cos + tsa)) / a0,
    b1: (2 * A * (A - 1 - (A + 1) * cos)) / a0,
    b2: (A * (A + 1 - (A - 1) * cos - tsa)) / a0,
    a1: (-2 * (A - 1 + (A + 1) * cos)) / a0,
    a2: (A + 1 + (A - 1) * cos - tsa) / a0,
  };
}

function highShelfCoeffs(fs, fc, gainDb, slope = 0.8) {
  const f = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const tsa = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cos + tsa;
  return {
    b0: (A * (A + 1 + (A - 1) * cos + tsa)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cos)) / a0,
    b2: (A * (A + 1 + (A - 1) * cos - tsa)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cos)) / a0,
    a2: (A + 1 - (A - 1) * cos - tsa) / a0,
  };
}

function peakingCoeffs(fs, fc, gainDb, Q = 1.0) {
  const f = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

class MasteringPreviewProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bypass = false;
    this.params = {
      gainL: 1,
      gainR: 1,
      makeupLin: 1,
      subsonicHz: 26,
      bassMonoHz: 115,
      stereoWidth: 1.08,
      satAmount: 0.14,
      satFlavor: 'tape',
      deEsser: 0.25,
      boxiness: 0.2,
      lowAttack: 0.12,
      midAttack: 0.08,
      subWarmth: 0.16,
      airSheen: 0.14,
      vinylEnabled: false,
      ceilingLin: dbToLin(-1.05),
    };

    // Stereo filter banks
    this.hpf1L = new Biquad();
    this.hpf1R = new Biquad();
    this.eqLowL = new Biquad();
    this.eqLowR = new Biquad();
    this.eqLowMidL = new Biquad();
    this.eqLowMidR = new Biquad();
    this.eqMidL = new Biquad();
    this.eqMidR = new Biquad();
    this.eqPresL = new Biquad();
    this.eqPresR = new Biquad();
    this.eqAirL = new Biquad();
    this.eqAirR = new Biquad();

    // Mid/Side filters
    this.msMidBass = new Biquad();
    this.msMidPres = new Biquad();
    this.msSideMud = new Biquad();
    this.msSideAir = new Biquad();
    this.msMonoHPF = new Biquad();
    this.msVinylLPF = new Biquad();

    // Dynamic EQ sidechain bandpass
    this.sibL = new Biquad();
    this.sibR = new Biquad();
    this.boxL = new Biquad();
    this.boxR = new Biquad();

    // Exciter isolation
    this.subLP_L = new Biquad();
    this.subLP_R = new Biquad();
    this.airHP_L = new Biquad();
    this.airHP_R = new Biquad();

    // Envelopes
    this.sibEnv = 0;
    this.boxEnv = 0;
    this.broadEnv = 1e-4;
    this.fastEnv = 0;
    this.slowEnv = 0;
    this.limGain = 1.0;
    this.meterCounter = 0;
    this.minLimGain = 1.0;

    this.initStaticFilters();

    this.port.onmessage = (e) => {
      const data = e.data;
      if (!data) return;
      if (data.type === 'bypass') {
        this.bypass = Boolean(data.value);
      } else if (data.type === 'settings') {
        this.applySettings(data.settings, data.estimatedGainDb || 0);
      }
    };
  }

  initStaticFilters() {
    const fs = sampleRate;
    const sibC = bandPassCoeffs(fs, 6500, 1.5);
    this.sibL.setCoeffs(sibC);
    this.sibR.setCoeffs(sibC);

    const boxC = bandPassCoeffs(fs, 330, 1.3);
    this.boxL.setCoeffs(boxC);
    this.boxR.setCoeffs(boxC);

    const subC = lowPassCoeffs(fs, 110, SQRT1_2);
    this.subLP_L.setCoeffs(subC);
    this.subLP_R.setCoeffs(subC);

    const airC = highPassCoeffs(fs, 7500, SQRT1_2);
    this.airHP_L.setCoeffs(airC);
    this.airHP_R.setCoeffs(airC);

    this.msVinylLPF.setCoeffs(lowPassCoeffs(fs, 10500, SQRT1_2));
  }

  applySettings(s, estimatedGainDb) {
    const fs = sampleRate;
    const halfBal = (s.lrBalanceTrimDb || 0) * 0.5;
    this.params.gainL = (s.preGain || 1) * dbToLin(-halfBal);
    this.params.gainR = (s.preGain || 1) * dbToLin(halfBal);
    this.params.makeupLin = dbToLin(Math.max(-12, Math.min(18, estimatedGainDb)));
    this.params.subsonicHz = s.subsonicFilterHz || 26;
    this.params.vinylEnabled = Boolean(s.vinylMode && s.vinylMode.enabled);
    this.params.bassMonoHz = this.params.vinylEnabled
      ? Math.max(s.bassMonoFreqHz || 115, (s.vinylMode && s.vinylMode.ellipticalMonoHz) || 150)
      : s.bassMonoFreqHz || 115;
    this.params.stereoWidth = Math.max(0, Math.min(1.5, (s.stereoWidthAmount || 108) / 100));
    this.params.satAmount = Math.max(0, Math.min(1, ((s.saturation && s.saturation.amount) || 0) / 100));
    this.params.satFlavor = (s.saturation && s.saturation.flavor) || 'tape';
    this.params.deEsser = Math.max(0, Math.min(1, ((s.dynamicEq && s.dynamicEq.deEsserAmount) || 0) / 100));
    this.params.boxiness = Math.max(0, Math.min(1, ((s.dynamicEq && s.dynamicEq.boxinessCutAmount) || 0) / 100));
    this.params.lowAttack = ((s.transientShaper && s.transientShaper.lowAttack) || 0) / 100;
    this.params.midAttack = ((s.transientShaper && s.transientShaper.midAttack) || 0) / 100;
    this.params.subWarmth = Math.max(0, Math.min(1, ((s.exciter && s.exciter.subWarmth) || 0) / 100));
    this.params.airSheen = Math.max(0, Math.min(1, ((s.exciter && s.exciter.airSheen) || 0) / 100));
    const ceilDb = this.params.vinylEnabled
      ? Math.min((s.limiter && s.limiter.threshold) || -1.0, -1.2)
      : (s.limiter && s.limiter.threshold) || -1.0;
    this.params.ceilingLin = dbToLin(Math.min(-0.1, ceilDb) - 0.05);

    const hpfC = highPassCoeffs(fs, Math.max(18, this.params.subsonicHz), SQRT1_2);
    this.hpf1L.setCoeffs(hpfC);
    this.hpf1R.setCoeffs(hpfC);

    const eq = s.eq || {};
    const lowC = lowShelfCoeffs(fs, eq.bassFreq || 95, eq.bassGain || 0, 0.78);
    this.eqLowL.setCoeffs(lowC);
    this.eqLowR.setCoeffs(lowC);

    const lmC = peakingCoeffs(fs, 280, eq.lowMidGain || 0, 1.15);
    this.eqLowMidL.setCoeffs(lmC);
    this.eqLowMidR.setCoeffs(lmC);

    const midC = peakingCoeffs(fs, 1200, eq.midGain || 0, 0.9);
    this.eqMidL.setCoeffs(midC);
    this.eqMidR.setCoeffs(midC);

    const presC = peakingCoeffs(fs, 3500, eq.presenceGain || 0, 1.05);
    this.eqPresL.setCoeffs(presC);
    this.eqPresR.setCoeffs(presC);

    const airC = highShelfCoeffs(fs, eq.trebleFreq || 9500, eq.trebleGain || 0, 0.75);
    this.eqAirL.setCoeffs(airC);
    this.eqAirR.setCoeffs(airC);

    const ms = s.midSideEq || {};
    this.msMidBass.setCoeffs(lowShelfCoeffs(fs, 100, ms.midBassGain || 0, 0.8));
    this.msMidPres.setCoeffs(peakingCoeffs(fs, 2800, ms.midPresenceGain || 0, 1.1));
    this.msSideMud.setCoeffs(peakingCoeffs(fs, 220, ms.sideMudCut || 0, 1.0));
    this.msSideAir.setCoeffs(highShelfCoeffs(fs, 8500, ms.sideAirGain || 0, 0.75));
    this.msMonoHPF.setCoeffs(highPassCoeffs(fs, Math.max(50, this.params.bassMonoHz), SQRT1_2));
  }

  shape(x, drive, flavor) {
    if (flavor === 'tube') {
      const b = x * drive + 0.08 * (drive - 1);
      return (Math.tanh(b) - Math.tanh(0.08 * (drive - 1))) / Math.tanh(drive);
    }
    if (flavor === 'transformer') {
      const d = x * drive;
      return ((d / (1 + 0.35 * Math.abs(d) + 0.15 * d * d)) * 1.5) / drive;
    }
    if (flavor === 'digital') {
      const d = x * drive;
      const ad = Math.abs(d);
      if (ad <= 0.72) return d / drive;
      return (Math.sign(d) * (0.72 + 0.28 * Math.tanh((ad - 0.72) / 0.28))) / Math.min(drive, 1.35);
    }
    return Math.tanh(x * drive) / Math.tanh(drive);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : input[0];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : output[0];
    const len = inL.length;

    if (this.bypass) {
      for (let i = 0; i < len; i++) {
        outL[i] = inL[i];
        outR[i] = inR[i];
      }
      return true;
    }

    const p = this.params;
    const fs = sampleRate;
    const fastAtt = Math.exp(-1 / (0.002 * fs));
    const fastRel = Math.exp(-1 / (0.025 * fs));
    const slowAtt = Math.exp(-1 / (0.03 * fs));
    const slowRel = Math.exp(-1 / (0.14 * fs));
    const limRel = Math.exp(-1 / (0.085 * fs));

    const satWet = p.satAmount * 0.45;
    const satDrive = 1.0 + p.satAmount * 2.2;
    const transPunch = (p.lowAttack * 0.55 + p.midAttack * 0.45) * 4.5;

    for (let i = 0; i < len; i++) {
      let l = inL[i] * p.gainL;
      let r = inR[i] * p.gainR;

      if (p.subsonicHz >= 18) {
        l = this.hpf1L.process(l);
        r = this.hpf1R.process(r);
      }

      // 5-band Mastering EQ
      l = this.eqAirL.process(this.eqPresL.process(this.eqMidL.process(this.eqLowMidL.process(this.eqLowL.process(l)))));
      r = this.eqAirR.process(this.eqPresR.process(this.eqMidR.process(this.eqLowMidR.process(this.eqLowR.process(r)))));

      // Dynamic EQ (De-Essing + Boxiness)
      const fullLvl = Math.max(Math.abs(l), Math.abs(r));
      this.broadEnv = slowRel * this.broadEnv + (1 - slowRel) * fullLvl;

      if (p.deEsser > 0.01) {
        const sL = this.sibL.process(l);
        const sR = this.sibR.process(r);
        const sLvl = Math.max(Math.abs(sL), Math.abs(sR));
        this.sibEnv = sLvl > this.sibEnv ? fastAtt * this.sibEnv + (1 - fastAtt) * sLvl : fastRel * this.sibEnv + (1 - fastRel) * sLvl;
        const ratio = this.sibEnv / Math.max(this.broadEnv, 1e-4);
        if (ratio > 0.22) {
          const ex = Math.min(1, (ratio - 0.22) / 0.35);
          const cut = 1 - dbToLin(-6.0 * p.deEsser * ex);
          l -= sL * cut;
          r -= sR * cut;
        }
      }

      if (p.boxiness > 0.01) {
        const bL = this.boxL.process(l);
        const bR = this.boxR.process(r);
        const bLvl = Math.max(Math.abs(bL), Math.abs(bR));
        this.boxEnv = bLvl > this.boxEnv ? slowAtt * this.boxEnv + (1 - slowAtt) * bLvl : slowRel * this.boxEnv + (1 - slowRel) * bLvl;
        const ratio = this.boxEnv / Math.max(this.broadEnv, 1e-4);
        if (ratio > 0.34) {
          const ex = Math.min(1, (ratio - 0.34) / 0.45);
          const cut = 1 - dbToLin(-4.5 * p.boxiness * ex);
          l -= bL * cut;
          r -= bR * cut;
        }
      }

      // Real-time Transient Shaper
      if (Math.abs(transPunch) > 0.05) {
        const det = Math.max(Math.abs(l), Math.abs(r));
        this.fastEnv = det > this.fastEnv ? fastAtt * this.fastEnv + (1 - fastAtt) * det : fastRel * this.fastEnv + (1 - fastRel) * det;
        this.slowEnv = det > this.slowEnv ? slowAtt * this.slowEnv + (1 - slowAtt) * det : slowRel * this.slowEnv + (1 - slowRel) * det;
        const delta = Math.max(0, (this.fastEnv - this.slowEnv) / Math.max(this.fastEnv, this.slowEnv, 1e-4));
        const tg = dbToLin(Math.max(-5, Math.min(5, transPunch * delta)));
        l *= tg;
        r *= tg;
      }

      // Mid/Side EQ + Bass Mono + Stereo Width + Vinyl Side LPF
      let mid = 0.5 * (l + r);
      let side = 0.5 * (l - r);
      mid = this.msMidPres.process(this.msMidBass.process(mid));
      side = this.msSideAir.process(this.msSideMud.process(side));
      if (p.bassMonoHz >= 50) side = this.msMonoHPF.process(side);
      if (p.vinylEnabled) side = this.msVinylLPF.process(side);
      side *= p.stereoWidth;
      l = mid + side;
      r = mid - side;

      // Multi-Band Harmonic Exciter (Sub Warmth + Air Sheen)
      if (p.subWarmth > 0.01) {
        const subL = this.subLP_L.process(l) * 2.2;
        const subR = this.subLP_R.process(r) * 2.2;
        l += (Math.tanh(subL) - subL * 0.65) * p.subWarmth * 0.2;
        r += (Math.tanh(subR) - subR * 0.65) * p.subWarmth * 0.2;
      }
      if (p.airSheen > 0.01) {
        const aL = this.airHP_L.process(l) * 2.4;
        const aR = this.airHP_R.process(r) * 2.4;
        l += (Math.tanh(aL) / 2.2) * p.airSheen * 0.18;
        r += (Math.tanh(aR) / 2.2) * p.airSheen * 0.18;
      }

      // Harmonic Saturation
      if (satWet > 0.005) {
        l = l * (1 - satWet) + this.shape(l, satDrive, p.satFlavor) * satWet;
        r = r * (1 - satWet) + this.shape(r, satDrive, p.satFlavor) * satWet;
      }

      // Loudness Makeup + Real-Time Brickwall Ceiling Limiter
      l *= p.makeupLin;
      r *= p.makeupLin;
      const pk = Math.max(Math.abs(l), Math.abs(r));
      const req = pk > p.ceilingLin ? p.ceilingLin / pk : 1.0;
      if (req < this.limGain) {
        this.limGain = req;
      } else {
        this.limGain = limRel * this.limGain + (1 - limRel) * req;
      }
      if (this.limGain < this.minLimGain) this.minLimGain = this.limGain;

      l *= this.limGain;
      r *= this.limGain;
      if (Math.abs(l) > p.ceilingLin) l = Math.sign(l) * p.ceilingLin;
      if (Math.abs(r) > p.ceilingLin) r = Math.sign(r) * p.ceilingLin;

      outL[i] = l;
      outR[i] = r;
    }

    this.meterCounter += len;
    if (this.meterCounter >= 2048) {
      const grDb = 20 * Math.log10(Math.max(this.minLimGain, 1e-4));
      this.port.postMessage({ type: 'meter', grDb });
      this.minLimGain = 1.0;
      this.meterCounter = 0;
    }

    return true;
  }
}

registerProcessor('mastering-preview-processor', MasteringPreviewProcessor);
