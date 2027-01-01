/**
 * Procedural Web Audio SFX + subtle forest ambience engine.
 * Keeps oscillators, noise buffers, and delayed note timers clean and mute-safe.
 */

export interface AmbienceState {
  playing: boolean;
  nightFactor: number; // 0 = full day, 1 = full night
  campProximity: number; // 0 = far, 1 = beside campfire
  swimming: boolean;
}

type AudioContextCtor = typeof AudioContext;

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  private birdCooldown = 3.5;
  private cricketCooldown = 1.8;
  private crackleCooldown = 0.7;

  public muted = false;
  public ambienceEnabled = true;

  public init(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const win = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
      const AC = win.AudioContext || win.webkitAudioContext;
      if (AC) {
        try {
          this.ctx = new AC();
        } catch {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.breezeGain) {
      this.setupAmbienceNodes();
    }
  }

  private setupAmbienceNodes(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // Soft brown-ish filtered noise for forest breeze / wind
        lastOut = (lastOut + 0.025 * white) / 1.025;
        ch[i] = lastOut * 2.8;
      }
      this.noiseBuffer = buf;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.6;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();

      this.breezeFilter = filter;
      this.breezeGain = gain;
    } catch {
      this.breezeGain = null;
      this.breezeFilter = null;
    }
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = Boolean(nextMuted);
    if (this.muted) {
      this.clearTimers();
      this.silenceAmbience();
    }
  }

  public setAmbienceEnabled(enabled: boolean): void {
    this.ambienceEnabled = Boolean(enabled);
    if (!this.ambienceEnabled) {
      this.silenceAmbience();
    }
  }

  private silenceAmbience(): void {
    if (!this.ctx || !this.breezeGain) return;
    try {
      this.breezeGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
    } catch {
      // Ignore audio teardown races
    }
  }

  public clearTimers(): void {
    this.pendingTimers.forEach((id) => clearTimeout(id));
    this.pendingTimers.clear();
  }

  private schedule(fn: () => void, ms: number): void {
    const id = setTimeout(() => {
      this.pendingTimers.delete(id);
      if (!this.muted) fn();
    }, ms);
    this.pendingTimers.add(id);
  }

  public tone(
    freq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType = 'sine',
    vol = 0.1,
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    gain.gain.setValueAtTime(Math.max(0.001, vol), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private playNoiseBurst(dur: number, filterFreq: number, vol: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, vol), t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    const offset = Math.random() * 1.4;
    src.start(t, offset, dur + 0.02);
  }

  public updateAmbience(dt: number, state: AmbienceState): void {
    if (this.muted || !this.ambienceEnabled || !state.playing || !this.ctx || this.ctx.state !== 'running') {
      this.silenceAmbience();
      return;
    }
    if (this.breezeGain && this.breezeFilter) {
      const targetVol = state.swimming ? 0.045 : (0.018 + state.nightFactor * 0.024);
      const targetFreq = state.swimming ? 520 : (280 + state.nightFactor * 160);
      try {
        this.breezeGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.35);
        this.breezeFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.35);
      } catch {
        // Ignore audio scheduling races
      }
    }

    // Soft daytime birdsong
    if (state.nightFactor < 0.45) {
      this.birdCooldown -= dt;
      if (this.birdCooldown <= 0) {
        this.birdCooldown = 4.8 + Math.random() * 6.5;
        const base = 1650 + Math.random() * 650;
        this.tone(base, base * 1.24, 0.09, 'sine', 0.018);
        this.schedule(() => this.tone(base * 1.18, base * 0.94, 0.11, 'sine', 0.015), 115);
      }
    } else {
      // Gentle evening crickets
      this.cricketCooldown -= dt;
      if (this.cricketCooldown <= 0) {
        this.cricketCooldown = 1.6 + Math.random() * 2.4;
        const f = 3200 + Math.random() * 450;
        this.tone(f, f * 0.98, 0.055, 'sine', 0.012);
        this.schedule(() => this.tone(f, f * 0.98, 0.055, 'sine', 0.01), 95);
      }
    }

    // Warm campfire crackle when standing near camp
    if (state.campProximity > 0.12) {
      this.crackleCooldown -= dt;
      if (this.crackleCooldown <= 0) {
        this.crackleCooldown = 0.35 + Math.random() * 0.95;
        this.playNoiseBurst(0.045, 1600 + Math.random() * 1200, 0.022 * state.campProximity);
      }
    }
  }

  public click(): void { this.tone(540, 740, 0.06, 'triangle', 0.08); }
  public swing(): void { this.tone(240, 100, 0.1, 'sawtooth', 0.05); }
  public chop(): void { this.tone(170, 58, 0.12, 'square', 0.1); }
  public pickup(): void { this.tone(520, 920, 0.11, 'sine', 0.1); }
  public splash(): void { this.tone(420, 150, 0.18, 'triangle', 0.09); }
  public eat(): void { this.tone(320, 560, 0.12, 'sine', 0.09); }
  public hurt(): void { this.tone(150, 55, 0.2, 'sawtooth', 0.13); }
  public jump(): void { this.tone(280, 640, 0.15, 'sine', 0.09); }
  public land(): void { this.tone(130, 70, 0.08, 'triangle', 0.07); }
  public hop(): void {
    this.tone(360, 760, 0.1, 'triangle', 0.1);
    this.schedule(() => this.tone(520, 1040, 0.1, 'sine', 0.09), 65);
  }
  public sit(): void { this.tone(260, 185, 0.14, 'sine', 0.07); }
  public lie(): void { this.tone(220, 140, 0.2, 'sine', 0.07); }
  public sleep(): void { this.tone(330, 250, 0.32, 'sine', 0.05); }
  public telegraph(): void { this.tone(210, 310, 0.12, 'sawtooth', 0.055); }
  public biome(): void {
    this.tone(392, 440, 0.22, 'sine', 0.045);
    this.schedule(() => this.tone(523, 587, 0.24, 'sine', 0.038), 110);
  }
  public flare(): void {
    this.tone(280, 880, 0.26, 'triangle', 0.09);
    this.schedule(() => this.tone(660, 990, 0.18, 'sine', 0.07), 120);
  }
  public bloodMoon(): void {
    this.tone(135, 92, 0.55, 'sawtooth', 0.1);
    this.schedule(() => this.tone(102, 74, 0.6, 'triangle', 0.08), 180);
  }
  public levelUp(): void {
    [440, 554, 659, 880].forEach((n, i) =>
      this.schedule(() => this.tone(n, n * 1.04, 0.22, 'triangle', 0.12), i * 85),
    );
  }
  public craft(): void {
    [392, 523, 659].forEach((n, i) =>
      this.schedule(() => this.tone(n, n * 1.02, 0.18, 'sine', 0.11), i * 70),
    );
  }
  public thunder(): void {
    // Sharp electric crack followed by deep rolling thunder rumble
    this.playNoiseBurst(0.14, 2400, 0.22);
    this.schedule(() => this.playNoiseBurst(0.45, 520, 0.18), 55);
    this.schedule(() => this.playNoiseBurst(1.15, 160, 0.16), 140);
    this.tone(110, 38, 0.55, 'sawtooth', 0.08);
    this.schedule(() => this.tone(68, 28, 0.9, 'triangle', 0.07), 160);
  }
  public frost(): void {
    this.playNoiseBurst(0.32, 3400, 0.08);
    [1318, 1760, 2093, 2637].forEach((n, i) =>
      this.schedule(() => this.tone(n, n * 1.08, 0.24, 'sine', 0.055), i * 42),
    );
  }
  public emberWave(): void {
    this.playNoiseBurst(0.55, 620, 0.18);
    this.tone(180, 62, 0.42, 'sawtooth', 0.1);
    this.schedule(() => this.tone(260, 95, 0.35, 'triangle', 0.08), 70);
  }
  public windDash(): void {
    this.playNoiseBurst(0.28, 1200, 0.12);
    this.tone(360, 740, 0.16, 'sine', 0.05);
  }
}
