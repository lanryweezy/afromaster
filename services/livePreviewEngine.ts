import { AudioAnalysis, MasteringSettings } from '../types';
import { parseTargetLufs } from '../constants';
import { resolveEffectiveSettings } from './masteringPresets';
import { MASTERING_WORKLET_SOURCE } from './masteringWorkletSource';

export interface LivePreviewCallbacks {
  onTimeUpdate?: (seconds: number) => void;
  onGainReduction?: (grDb: number) => void;
  onEnded?: () => void;
}

/**
 * Manages real-time AudioWorkletNode playback inside the Mastering Console
 * so artists can hear every DSP knob change live while playing with instant Bypass.
 */
export class LivePreviewEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private outputGain: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private inputAnalysis: AudioAnalysis | null = null;
  private isLoaded = false;
  private isPlaying = false;
  private bypass = false;
  private offsetSec = 0;
  private startedAtSec = 0;
  private rafId = 0;
  private callbacks: LivePreviewCallbacks = {};
  private latestSettings: MasteringSettings | null = null;

  async init(buffer: AudioBuffer, analysis: AudioAnalysis, settings: MasteringSettings, callbacks: LivePreviewCallbacks = {}): Promise<boolean> {
    this.buffer = buffer;
    this.inputAnalysis = analysis;
    this.latestSettings = settings;
    this.callbacks = callbacks;

    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.outputGain = this.ctx.createGain();
      this.outputGain.gain.value = 0.92;
      this.outputGain.connect(this.ctx.destination);

      if (this.ctx.audioWorklet) {
        let blobUrl: string | null = null;
        try {
          const blob = new Blob([MASTERING_WORKLET_SOURCE], {
            type: 'application/javascript',
          });
          blobUrl = URL.createObjectURL(blob);
          await this.ctx.audioWorklet.addModule(blobUrl);
          this.workletNode = new AudioWorkletNode(this.ctx, 'mastering-preview-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.workletNode.connect(this.outputGain);
          this.workletNode.port.onmessage = (e) => {
            if (e.data?.type === 'meter') {
              this.callbacks.onGainReduction?.(e.data.grDb);
            }
          };
          this.isLoaded = true;
        } catch (err) {
          console.warn('AudioWorklet unavailable, falling back to direct preview:', err);
          this.workletNode = null;
        } finally {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
        }
      }
    }

    this.updateSettings(settings);
    return this.isLoaded;
  }

  updateSettings(settings: MasteringSettings): void {
    this.latestSettings = settings;
    if (!this.workletNode) return;
    const effective = resolveEffectiveSettings(settings);
    const targetLufs = parseTargetLufs(effective.loudnessTarget, effective.customLoudnessValue);
    const inputLufs = this.inputAnalysis?.integratedLufs ?? -18;
    const estimatedGainDb = Math.max(-10, Math.min(16, (targetLufs - inputLufs) * 0.85));

    const { referenceTrackFile: _f, referenceTrackBuffer: _b, ...safe } = effective;
    this.workletNode.port.postMessage({
      type: 'settings',
      settings: safe,
      estimatedGainDb,
    });
  }

  setBypass(bypass: boolean): void {
    this.bypass = bypass;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'bypass', value: bypass });
    }
  }

  async play(startOffset?: number): Promise<void> {
    if (!this.ctx || !this.buffer) return;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (startOffset !== undefined) {
      this.offsetSec = Math.max(0, Math.min(this.buffer.duration - 0.05, startOffset));
    }

    this.stopSourceOnly();

    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = true;

    if (this.workletNode) {
      src.connect(this.workletNode);
    } else if (this.outputGain) {
      src.connect(this.outputGain);
    }

    const pos = this.offsetSec % this.buffer.duration;
    src.start(0, pos);
    this.sourceNode = src;
    this.startedAtSec = this.ctx.currentTime - pos;
    this.isPlaying = true;

    if (this.latestSettings) this.updateSettings(this.latestSettings);
    this.setBypass(this.bypass);

    cancelAnimationFrame(this.rafId);
    const tick = () => {
      if (!this.isPlaying || !this.ctx || !this.buffer) return;
      const elapsed = (this.ctx.currentTime - this.startedAtSec) % this.buffer.duration;
      this.offsetSec = elapsed;
      this.callbacks.onTimeUpdate?.(elapsed);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  pause(): void {
    cancelAnimationFrame(this.rafId);
    this.stopSourceOnly();
    this.isPlaying = false;
  }

  seek(seconds: number): void {
    if (!this.buffer) return;
    this.offsetSec = Math.max(0, Math.min(this.buffer.duration - 0.05, seconds));
    this.callbacks.onTimeUpdate?.(this.offsetSec);
    if (this.isPlaying) {
      this.play(this.offsetSec);
    }
  }

  getPlaying(): boolean {
    return this.isPlaying;
  }

  getWorkletActive(): boolean {
    return this.isLoaded && Boolean(this.workletNode);
  }

  private stopSourceOnly(): void {
    if (this.sourceNode) {
      this.sourceNode.onended = null;
      try {
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.sourceNode = null;
    }
  }

  dispose(): void {
    this.pause();
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
