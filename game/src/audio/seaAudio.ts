export interface BgmTheme {
  sourceTrack: number;
  channels: Array<Array<[number, number]>>; // [midiNote, durationSec]
}

export interface BgmFile {
  trackCount: number;
  themes: Record<string, BgmTheme>;
}

/** Procedural Web Audio SFX + D2.MML 2-op FM BGM synthesizer. */
class SeaAudio {
  private ctx: AudioContext | null = null;
  public muted = false;
  private bgmData: BgmFile | null = null;
  private currentTheme: string | null = null;
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  public loadBgmData(data: BgmFile) {
    this.bgmData = data;
  }

  public stopBgm() {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.currentTheme = null;
  }

  public playBgm(theme: string) {
    if (this.muted || !this.bgmData) return;
    if (this.currentTheme === theme && this.bgmTimer !== null) return;
    this.stopBgm();
    const t = this.bgmData.themes[theme] || this.bgmData.themes['port'];
    if (!t || !t.channels[0] || t.channels[0].length === 0) return;
    this.currentTheme = theme;
    this.bgmStep = 0;

    const tick = () => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const mel = t.channels[0];
      const bass = t.channels[1] || [];
      if (mel.length > 0) {
        const [midi, dur] = mel[this.bgmStep % mel.length];
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        this.tone(freq, freq, Math.min(0.28, dur), 'triangle', 0.022);
      }
      if (bass.length > 0 && this.bgmStep % 2 === 0) {
        const [midi] = bass[Math.floor(this.bgmStep / 2) % bass.length];
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        this.tone(freq, freq, 0.34, 'sine', 0.018);
      }
      this.bgmStep++;
    };

    tick();
    this.bgmTimer = window.setInterval(tick, 280);
  }

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock() {
    this.ensure();
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (m) this.stopBgm();
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, vol = 0.08, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private noise(dur: number, vol = 0.12, cutoff = 650) {
    const ctx = this.ensure();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  public playClick() {
    this.tone(540, 620, 0.05, 'triangle', 0.05);
  }

  public playCoin() {
    this.tone(988, 988, 0.07, 'square', 0.045, 0);
    this.tone(1318, 1318, 0.12, 'square', 0.045, 0.06);
  }

  public playBell() {
    this.tone(660, 650, 0.35, 'triangle', 0.08, 0);
    this.tone(990, 975, 0.28, 'sine', 0.04, 0.02);
  }

  public playCannon() {
    this.noise(0.32, 0.18, 420);
    this.tone(120, 38, 0.24, 'sawtooth', 0.09);
  }

  public playSword() {
    this.noise(0.08, 0.09, 2600);
    this.tone(1480, 620, 0.12, 'square', 0.05);
  }

  public playSplash() {
    this.noise(0.22, 0.08, 1400);
  }

  public playFanfare() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => this.tone(n, n, 0.18, 'triangle', 0.07, i * 0.09));
  }
}

export const seaAudio = new SeaAudio();
