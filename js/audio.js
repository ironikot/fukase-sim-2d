'use strict';
// 簡易効果音 (WebAudio合成)
class AudioFX {
  constructor() { this.ctx = null; }
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 無音で続行 */ }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }
  beep(freq, dur, type, gain, slide) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(gain || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  plop() { this.beep(300, 0.12, 'sine', 0.15, -180); }
  splash() { this.beep(180, 0.25, 'triangle', 0.12, -120); }
  tick() { this.beep(1500, 0.025, 'square', 0.035, 0); }
  snap() { this.beep(220, 0.3, 'sawtooth', 0.2, -150); }
  chime() { this.beep(880, 0.15, 'sine', 0.1, 0); setTimeout(() => this.beep(1320, 0.3, 'sine', 0.1, 0), 130); }
  alert() { this.beep(660, 0.1, 'square', 0.06, 0); }
}
