/**
 * Adaptive render resolution: if the frame rate stays low, lower the pixel ratio a little; if it stays high, raise it back.
 * Measured over 1-second windows; hitches (tab switches, long frames) are ignored. Pure logic, no DOM.
 */
export class DynamicResolution {
  constructor({ max = 1, min = 0.5, lowFps = 45, highFps = 57, window = 1 } = {}) {
    Object.assign(this, { max, min: Math.min(min, max), lowFps, highFps, window, ratio: max, enabled: true, t: 0, n: 0, good: 0 });
  }
  /** Turn adaptation on/off. Returns the ratio to apply when turned off (back to full resolution), else null. */
  setEnabled(on) { this.enabled = on; if (!on && this.ratio !== this.max) { this.ratio = this.max; return this.max; } return null; }
  /** Call every frame with the RAW frame time (seconds). Returns a new pixel ratio when it should change, else null. */
  tick(dt) {
    if (!this.enabled) return null;
    if (dt > 0.25) { this.t = 0; this.n = 0; return null; }
    this.t += dt; this.n++; if (this.t < this.window) return null;
    const fps = this.n / this.t; this.t = 0; this.n = 0;
    let next = this.ratio;
    if (fps < this.lowFps) { next = Math.max(this.min, this.ratio * 0.85); this.good = 0; }
    else if (fps > this.highFps) { if (++this.good >= 4) { next = Math.min(this.max, this.ratio * 1.1); this.good = 0; } }
    else this.good = 0;
    next = Math.round(next * 100) / 100;
    if (next === this.ratio) return null; this.ratio = next; return next;
  }
}
