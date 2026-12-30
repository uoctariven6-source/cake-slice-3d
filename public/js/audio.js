// Web Audio procedural sound: airy sponge-slicing scrape, board tap, ceramic clink,
// cake thump/squish, crumb scatter — all synthesized, no samples.
export class CakeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.sliceNodes = null;
    this.noiseBuf = null;
    this.master = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      // noise buffer (2s white)
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (_) { this.ctx = null; return false; }
    return true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
    if (m) this.stopSlice();
  }

  _noise(rate = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = rate;
    return src;
  }

  // --------------------------------------------------------- slicing scrape
  startSlice() {
    if (!this.ensure() || this.muted) return;
    if (this.sliceNodes) return;
    const c = this.ctx;
    const src = this._noise(1);
    const srcBody = this._noise(0.6);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.75;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const g = c.createGain(); g.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const gBody = c.createGain(); gBody.gain.value = 0;
    // gentle creamy crackle: slight tremolo LFO for fibrous sponge texture
    const lfo = c.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 34;
    const lfoGain = c.createGain(); lfoGain.gain.value = 0.0;
    const trem = c.createGain(); trem.gain.value = 1;
    lfo.connect(lfoGain); lfoGain.connect(trem.gain);
    src.connect(bp); bp.connect(hp); hp.connect(trem); trem.connect(g); g.connect(this.master);
    srcBody.connect(lp); lp.connect(gBody); gBody.connect(this.master);
    src.start(); srcBody.start(); lfo.start();
    this.sliceNodes = { src, srcBody, bp, lp, g, gBody, lfo, lfoGain, trem };
  }

  updateSlice(speed) {
    if (!this.sliceNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.6, speed));
    const vol = Math.min(0.36, 0.05 + s * 0.2);
    this.sliceNodes.g.gain.setTargetAtTime(this.muted ? 0 : vol, t, 0.045);
    this.sliceNodes.gBody.gain.setTargetAtTime(this.muted ? 0 : vol * 0.42, t, 0.05);
    this.sliceNodes.bp.frequency.setTargetAtTime(1400 + s * 1900, t, 0.05);
    this.sliceNodes.lp.frequency.setTargetAtTime(320 + s * 420, t, 0.05);
    this.sliceNodes.lfo.frequency.setTargetAtTime(22 + s * 46, t, 0.05);
    this.sliceNodes.lfoGain.gain.setTargetAtTime(0.06 + s * 0.12, t, 0.05);
  }

  stopSlice() {
    if (!this.sliceNodes || !this.ctx) return;
    const n = this.sliceNodes; this.sliceNodes = null;
    const t = this.ctx.currentTime;
    try {
      n.g.gain.setTargetAtTime(0, t, 0.035);
      n.gBody.gain.setTargetAtTime(0, t, 0.04);
      setTimeout(() => { try { n.src.stop(); n.srcBody.stop(); n.lfo.stop(); } catch (_) {} }, 260);
    } catch (_) {}
  }

  // --------------------------------------------------------- board tap "tok"
  tapWood(strength = 1) {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.07);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.32 * strength, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.12);
    const n = this._noise(1.2); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 1.1;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.18 * strength, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    n.connect(bp); bp.connect(ng); ng.connect(this.master); n.start(t); n.stop(t + 0.06);
  }

  // --------------------------------------------------------- drop: cake thump / squish
  dropCake(strength = 1) {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const s = Math.max(0.25, Math.min(1.6, strength));
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.45 * Math.min(1, s * 0.8), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.24);
    // wet squish
    const n = this._noise(0.8); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.12);
    const ng = c.createGain(); ng.gain.setValueAtTime(0.3 * Math.min(1, s), t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    n.connect(lp); lp.connect(ng); ng.connect(this.master); n.start(t); n.stop(t + 0.18);
  }

  // --------------------------------------------------------- ceramic clink
  clink(strength = 1) {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const s = Math.max(0.3, Math.min(1.4, strength));
    for (const [f, a, d] of [[2140, 0.14, 0.16], [3380, 0.1, 0.12], [4850, 0.06, 0.08], [6100, 0.03, 0.05]]) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f * (0.985 + Math.random() * 0.03);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(a * s, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.02);
    }
  }

  // --------------------------------------------------------- crumb scatter rustle
  crumbScatter(amount = 1) {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const n = this._noise(1.5); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3600; bp.Q.value = 0.9;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16 * Math.min(1.5, amount), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    n.connect(bp); bp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.22);
  }

  // --------------------------------------------------------- crisp fracture crack
  crack(strength = 1) {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const n = this._noise(1.8); const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g = c.createGain(); g.gain.setValueAtTime(0.22 * Math.min(1.4, strength), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    n.connect(hp); hp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.08);
    this.crumbScatter(strength * 0.9);
  }

  // --------------------------------------------------------- stage transition whoosh
  transition() {
    if (!this.ensure() || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const n = this._noise(0.7); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(1600, t + 0.28); bp.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    n.connect(bp); bp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.4);
  }
}
