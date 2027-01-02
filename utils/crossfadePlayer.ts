/**
 * Dedicated per-source 10 ms crossfade controller for Web Audio A/B & variation switching.
 * Prevents audible headphone clicks, pops, and double-volume bumps when toggling
 * Original <-> Mastered, switching Balanced / Warm / Punchy, seeking, or pausing.
 */
export const CROSSFADE_DURATION_SEC = 0.01; // 10 ms studio crossfade
const MIN_GAIN = 0.0001;

export interface CrossfadeStartOptions {
  buffer: AudioBuffer;
  offsetSec: number;
  targetGain?: number;
  loop?: boolean;
  fadeSec?: number;
  onEnded?: () => void;
}

export class CrossfadeAudioController {
  private ctx: AudioContext;
  private busGain: GainNode;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeEnvGain: GainNode | null = null;
  private startedAtCtxTime = 0;
  private startOffsetSec = 0;
  private currentDuration = 0;
  private isLooping = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.busGain = ctx.createGain();
    this.busGain.gain.value = 1.0;
    this.busGain.connect(destination);
  }

  get outputGainNode(): GainNode {
    return this.busGain;
  }

  get playing(): boolean {
    return this.activeSource !== null;
  }

  getCurrentPosition(): number {
    if (!this.activeSource || this.currentDuration <= 0) {
      return this.startOffsetSec;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.startedAtCtxTime);
    const rawPos = this.startOffsetSec + elapsed;
    if (this.isLooping) {
      return ((rawPos % this.currentDuration) + this.currentDuration) % this.currentDuration;
    }
    return Math.min(this.currentDuration, rawPos);
  }

  setTargetGain(targetGain: number, rampSec = CROSSFADE_DURATION_SEC): void {
    const now = this.ctx.currentTime;
    const safeGain = Math.max(0, Math.min(2.5, targetGain));
    try {
      this.busGain.gain.cancelScheduledValues(now);
      this.busGain.gain.setValueAtTime(this.busGain.gain.value, now);
      this.busGain.gain.linearRampToValueAtTime(safeGain, now + Math.max(0.002, rampSec));
    } catch {
      this.busGain.gain.value = safeGain;
    }
  }

  /**
   * Crossfades seamlessly from any currently playing source into the new buffer/offset over 10 ms.
   */
  startOrCrossfade(options: CrossfadeStartOptions): number {
    const {
      buffer,
      offsetSec,
      targetGain,
      loop = false,
      fadeSec = CROSSFADE_DURATION_SEC,
      onEnded,
    } = options;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const fade = Math.max(0.004, Math.min(0.05, fadeSec));

    // 1. Fade out previous source cleanly on its OWN envelope gain node (never touches shared busGain)
    if (this.activeSource && this.activeEnvGain) {
      const oldSrc = this.activeSource;
      const oldEnv = this.activeEnvGain;
      oldSrc.onended = null;
      try {
        oldEnv.gain.cancelScheduledValues(now);
        oldEnv.gain.setValueAtTime(Math.max(MIN_GAIN, oldEnv.gain.value), now);
        oldEnv.gain.linearRampToValueAtTime(MIN_GAIN, now + fade);
        oldSrc.stop(now + fade + 0.002);
        oldSrc.onended = () => {
          try {
            oldSrc.disconnect();
            oldEnv.disconnect();
          } catch {}
        };
      } catch {
        try {
          oldSrc.stop();
          oldSrc.disconnect();
          oldEnv.disconnect();
        } catch {}
      }
    }

    // 2. Ramp shared bus gain smoothly to targetGain if provided
    if (typeof targetGain === 'number') {
      this.setTargetGain(targetGain, fade);
    }

    // 3. Start new source with its OWN 10 ms fade-in envelope gain node
    const dur = Math.max(0.05, buffer.duration);
    const safeOffset = loop
      ? ((offsetSec % dur) + dur) % dur
      : Math.max(0, Math.min(offsetSec, Math.max(0, dur - 0.05)));

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;

    const envGain = this.ctx.createGain();
    envGain.gain.setValueAtTime(MIN_GAIN, now);
    envGain.gain.linearRampToValueAtTime(1.0, now + fade);

    src.connect(envGain);
    envGain.connect(this.busGain);
    src.start(now, safeOffset);

    this.activeSource = src;
    this.activeEnvGain = envGain;
    this.startedAtCtxTime = now;
    this.startOffsetSec = safeOffset;
    this.currentDuration = dur;
    this.isLooping = loop;

    src.onended = () => {
      try {
        src.disconnect();
        envGain.disconnect();
      } catch {}
      if (this.activeSource === src) {
        this.activeSource = null;
        this.activeEnvGain = null;
        this.startOffsetSec = 0;
        onEnded?.();
      }
    };

    return safeOffset;
  }

  /**
   * Clickless 10 ms fade-out stop (used for Pause, unmount, or reset).
   */
  stop(immediate = false, fadeSec = CROSSFADE_DURATION_SEC): number {
    const pos = this.getCurrentPosition();
    if (!this.activeSource) {
      return pos;
    }

    const oldSrc = this.activeSource;
    const oldEnv = this.activeEnvGain;
    this.activeSource = null;
    this.activeEnvGain = null;
    oldSrc.onended = null;

    if (immediate || !oldEnv || this.ctx.state !== 'running') {
      try {
        oldSrc.stop();
        oldSrc.disconnect();
        oldEnv?.disconnect();
      } catch {}
      return pos;
    }

    const now = this.ctx.currentTime;
    const fade = Math.max(0.004, Math.min(0.05, fadeSec));
    try {
      oldEnv.gain.cancelScheduledValues(now);
      oldEnv.gain.setValueAtTime(Math.max(MIN_GAIN, oldEnv.gain.value), now);
      oldEnv.gain.linearRampToValueAtTime(MIN_GAIN, now + fade);
      oldSrc.stop(now + fade + 0.002);
      oldSrc.onended = () => {
        try {
          oldSrc.disconnect();
          oldEnv.disconnect();
        } catch {}
      };
    } catch {
      try {
        oldSrc.stop();
        oldSrc.disconnect();
        oldEnv.disconnect();
      } catch {}
    }

    return pos;
  }

  dispose(): void {
    this.stop(true);
    try {
      this.busGain.disconnect();
    } catch {}
  }
}
