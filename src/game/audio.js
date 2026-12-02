/** Procedural sound effects (Web Audio) — no asset files. Call resume() from a user gesture. */
export class Sfx {
  constructor() { this.ctx = null; this.volume = 0.6; }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = 0.7 * v; }
  resume() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = this.ctx = new AC(), n = ctx.sampleRate, buf = ctx.createBuffer(1, n, n), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf; this.master = ctx.createGain(); this.master.gain.value = 0.7 * this.volume; this.master.connect(ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  _noise(delay, dur, { type = 'lowpass', freq = 2000, gain = 0.5 } = {}) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  _tone(delay, dur, f0, f1, gain, type = 'sine') {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  click(delay = 0, pitch = 1) { this._noise(delay, 0.03, { type: 'highpass', freq: 3000 * pitch, gain: 0.35 }); this._tone(delay, 0.02, 1800 * pitch, 900 * pitch, 0.12, 'square'); }
  shot(s, vol = 1) {
    this._noise(0, s.dur, { freq: s.lp, gain: 0.9 * vol });
    this._noise(0, s.dur * 0.35, { type: 'highpass', freq: 1800, gain: 0.45 * vol });
    this._tone(0, s.dur, s.freq, s.freq * 0.3, 0.8 * vol);
  }
  dry() { this.click(0, 0.8); }
  reload(t, rack) { this.click(t * 0.2, 0.7); this._noise(t * 0.45, 0.08, { type: 'bandpass', freq: 800, gain: 0.25 }); this.click(t * 0.68, 1); if (rack) { this.click(t * 0.88, 0.6); this.click(t * 0.93, 1.2); } }
  switch() { this.click(0, 0.9); this._noise(0.12, 0.05, { type: 'bandpass', freq: 600, gain: 0.2 }); }
  hit() { this._tone(0, 0.06, 1500, 1100, 0.2, 'square'); }
  pickup() { this._tone(0, 0.12, 520, 900, 0.18, 'triangle'); this._tone(0.08, 0.14, 780, 1200, 0.15, 'triangle'); }
}
