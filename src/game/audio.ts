export type SfxName =
  | 'click'
  | 'join'
  | 'eliminate'
  | 'alarm'
  | 'caught'
  | 'success'
  | 'extract'
  | 'notice'
  | 'leave'
  | 'spotted'
  | 'print'
  | 'scan'
  | 'deny'
  | 'stash'
  | 'unlock'
  | 'escape'
  | 'clue'
  | 'bark'
  | 'phone'
  | 'crawl';

/**
 * Tiny synthesized soundtrack + SFX engine. No audio files needed.
 * The audio context is only created after a user gesture (Clock In / mute click).
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private timer: number | null = null;
  private nextStepTime = 0;
  private step = 0;
  private wanted = false;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('mpc-muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.2;
      this.musicGain.connect(this.master);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.62;
      this.sfxGain.connect(this.master);

      const len = Math.floor(this.ctx.sampleRate * 0.35);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem('mpc-muted', muted ? '1' : '0');
    } catch {
      // ignore storage failures
    }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
  }

  toggleMuted(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  startMusic(): void {
    this.unlock();
    this.wanted = true;
    if (!this.ctx || this.timer !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    this.step = 0;
    this.timer = window.setInterval(() => this.scheduler(), 80);
  }

  stopMusic(): void {
    this.wanted = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  // ------------------------------------------------------------- synth core

  private midi(note: number): number {
    return 440 * 2 ** ((note - 69) / 12);
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    bus: GainNode,
    when = 0,
    slideTo?: number,
    attack = 0.008,
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private noise(
    dur: number,
    gain: number,
    filterType: BiquadFilterType,
    freq: number,
    bus: GainNode,
    when = 0,
    q = 0.9,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, gain), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(bus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // ------------------------------------------------------------------ music

  private scheduler(): void {
    if (!this.ctx || !this.wanted) return;
    const stepDur = 60 / 104 / 2; // eighth notes at 104 BPM
    while (this.nextStepTime < this.ctx.currentTime + 0.25) {
      this.scheduleStep(this.step, this.nextStepTime, stepDur);
      this.step = (this.step + 1) % 32;
      this.nextStepTime += stepDur;
    }
  }

  private scheduleStep(step: number, when: number, stepDur: number): void {
    if (!this.ctx || !this.musicGain) return;
    const music = this.musicGain;

    // Sneaky bass line in A minor
    const bass = [
      45, null, 45, 48, null, 45, 43, null,
      41, null, 41, 43, null, 45, 47, null,
      45, null, 45, 48, null, 50, 48, null,
      43, null, 43, 45, null, 40, 43, 47,
    ];
    const b = bass[step];
    if (b != null) {
      const f = this.midi(b - 12);
      this.tone(f, stepDur * 0.92, 'triangle', 0.34, music, when, undefined, 0.012);
      this.tone(f * 2, stepDur * 0.5, 'square', 0.045, music, when, undefined, 0.01);
    }

    // Sparse pluck melody
    const melody = [
      69, null, null, 72, null, 76, null, null,
      null, null, 74, null, 72, null, 69, null,
      69, null, null, 72, null, 76, null, 79,
      null, 76, null, 74, null, 72, null, null,
    ];
    const m = melody[step];
    if (m != null) {
      this.tone(this.midi(m), stepDur * 0.85, 'triangle', 0.07, music, when, undefined, 0.01);
      this.tone(this.midi(m + 12), stepDur * 0.35, 'sine', 0.035, music, when + stepDur * 0.5, undefined, 0.01);
    }

    // Hats on every eighth, clap-ish noise on 2 and 4
    this.noise(0.035, step % 2 === 0 ? 0.055 : 0.03, 'highpass', 7200, music, when);
    if (step % 8 === 4) this.noise(0.09, 0.1, 'bandpass', 1800, music, when, 1.1);
    if (step % 8 === 0) this.tone(55, 0.13, 'sine', 0.26, music, when, 40, 0.005);
  }

  // -------------------------------------------------------------------- sfx

  play(name: SfxName): void {
    if (!this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const bus = this.sfxGain;
    const now = ctx.currentTime + 0.01;

    switch (name) {
      case 'click':
        this.tone(620, 0.06, 'square', 0.11, bus, now, 860);
        break;
      case 'join':
        this.tone(523, 0.09, 'triangle', 0.15, bus, now);
        this.tone(784, 0.13, 'triangle', 0.15, bus, now + 0.08);
        break;
      case 'leave':
        this.tone(392, 0.11, 'triangle', 0.1, bus, now, 294);
        break;
      case 'notice':
        this.tone(740, 0.07, 'sine', 0.12, bus, now);
        this.tone(988, 0.1, 'sine', 0.12, bus, now + 0.07);
        break;
      case 'eliminate':
        this.noise(0.2, 0.26, 'lowpass', 1400, bus, now);
        this.tone(320, 0.3, 'triangle', 0.3, bus, now, 70, 0.005);
        this.tone(1000, 0.07, 'square', 0.1, bus, now, 1500, 0.003);
        this.tone(1400, 0.13, 'sine', 0.08, bus, now + 0.14, 2100);
        break;
      case 'alarm':
        for (let i = 0; i < 3; i++) {
          this.tone(i % 2 === 0 ? 880 : 660, 0.13, 'square', 0.11, bus, now + i * 0.14);
        }
        break;
      case 'spotted':
        this.tone(932, 0.09, 'sawtooth', 0.09, bus, now);
        this.tone(1244, 0.12, 'sawtooth', 0.09, bus, now + 0.09);
        break;
      case 'caught':
        [440, 349, 262].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.22, bus, now + i * 0.17, f * 0.82));
        this.noise(0.2, 0.13, 'lowpass', 900, bus, now + 0.5);
        break;
      case 'success':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.17, bus, now + i * 0.085));
        this.tone(1568, 0.35, 'sine', 0.1, bus, now + 0.36);
        this.tone(2093, 0.3, 'sine', 0.06, bus, now + 0.44);
        this.noise(0.22, 0.06, 'highpass', 6000, bus, now + 0.02);
        break;
      case 'extract':
        this.tone(440, 0.28, 'sine', 0.16, bus, now, 880);
        this.tone(660, 0.25, 'triangle', 0.12, bus, now + 0.12, 1320);
        break;
      case 'print':
        // Badge printer whirr + success chirp
        this.noise(0.16, 0.1, 'bandpass', 1400, bus, now, 2.2);
        this.tone(300, 0.08, 'square', 0.06, bus, now + 0.04, 420);
        this.tone(880, 0.09, 'triangle', 0.12, bus, now + 0.18);
        this.tone(1175, 0.12, 'triangle', 0.12, bus, now + 0.26);
        break;
      case 'scan':
        this.tone(1568, 0.07, 'square', 0.08, bus, now);
        this.tone(2093, 0.14, 'triangle', 0.13, bus, now + 0.08);
        this.tone(620, 0.18, 'sine', 0.12, bus, now + 0.18, 280);
        break;
      case 'deny':
        this.tone(196, 0.14, 'sawtooth', 0.12, bus, now);
        this.tone(165, 0.18, 'sawtooth', 0.12, bus, now + 0.16);
        break;
      case 'stash':
        this.noise(0.12, 0.08, 'highpass', 3200, bus, now);
        this.tone(740, 0.07, 'triangle', 0.09, bus, now + 0.06);
        this.tone(988, 0.09, 'triangle', 0.09, bus, now + 0.13);
        break;
      case 'unlock':
        for (let i = 0; i < 3; i++) this.tone(1300 + i * 190, 0.045, 'square', 0.07, bus, now + i * 0.055);
        this.tone(320, 0.09, 'triangle', 0.14, bus, now + 0.2, 180);
        break;
      case 'escape':
        this.noise(0.26, 0.1, 'bandpass', 900, bus, now, 1.4);
        [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.15, bus, now + 0.12 + i * 0.07));
        break;
      case 'clue':
        this.tone(659, 0.1, 'triangle', 0.13, bus, now);
        this.tone(880, 0.1, 'triangle', 0.13, bus, now + 0.09);
        this.tone(1175, 0.22, 'sine', 0.12, bus, now + 0.18);
        break;
      case 'bark':
        this.tone(260, 0.07, 'square', 0.055, bus, now, 320);
        this.noise(0.05, 0.05, 'bandpass', 1100, bus, now, 1.6);
        break;
      case 'phone':
        this.tone(440, 0.09, 'sine', 0.11, bus, now);
        this.tone(480, 0.09, 'sine', 0.11, bus, now + 0.1);
        this.tone(440, 0.09, 'sine', 0.11, bus, now + 0.22);
        this.tone(480, 0.12, 'sine', 0.11, bus, now + 0.34);
        break;
      case 'crawl':
        this.noise(0.14, 0.07, 'lowpass', 700, bus, now);
        this.noise(0.1, 0.05, 'lowpass', 520, bus, now + 0.17);
        break;
      default:
        break;
    }
  }
}
