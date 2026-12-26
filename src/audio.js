/**
 * Zero-dependency procedural Web Audio synthesizer for tactical combat feedback:
 * - Tactical carbine shot (sub-bass punch + crisp transient crack + warehouse slapback)
 * - Wet meaty hitmarker thud + crisp tick on zombie hit
 * - Metallic/concrete ricochet ping on miss
 * - Zombie claw slash + heavy player damage thump
 * - Tactical dodge whoosh & puddle splash
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      // Pre-build 1.5s white noise buffer for gunshots, impacts & splashes
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playGunshot() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Sub-bass chest punch (150Hz -> 42Hz)
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
    oscGain.gain.setValueAtTime(0.45, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);

    // 2. Crisp mechanical gunshot crack (bandpass noise burst)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1600 + Math.random() * 250, now);
    bp.Q.value = 0.85;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.38, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(bp).connect(nGain).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.18);

    // 3. Warehouse concrete slapback tail (delayed lowpass echo)
    const tail = ctx.createBufferSource();
    tail.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(650, now + 0.06);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, now);
    tGain.gain.linearRampToValueAtTime(0.11, now + 0.07);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    tail.connect(lp).connect(tGain).connect(ctx.destination);
    tail.start(now);
    tail.stop(now + 0.38);
  }

  playZombieHit(isKill = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp tactical hitmarker tick
    const tick = ctx.createOscillator();
    const tGain = ctx.createGain();
    tick.type = "sine";
    tick.frequency.setValueAtTime(isKill ? 1480 : 1950, now);
    tick.frequency.exponentialRampToValueAtTime(isKill ? 620 : 1100, now + 0.055);
    tGain.gain.setValueAtTime(0.22, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    tick.connect(tGain).connect(ctx.destination);
    tick.start(now);
    tick.stop(now + 0.07);

    // Meaty wet impact thump
    const thud = ctx.createOscillator();
    const thGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(120, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + (isKill ? 0.22 : 0.12));
    thGain.gain.setValueAtTime(isKill ? 0.42 : 0.28, now);
    thGain.gain.exponentialRampToValueAtTime(0.001, now + (isKill ? 0.24 : 0.13));
    thud.connect(thGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.26);
  }

  playSurfaceImpact() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    noise.connect(hp).connect(g).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.07);
  }

  playPlayerHurt() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Heavy dull body blow
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.24);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(lp).connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);

    // Claw slash rasp
    const rasp = ctx.createBufferSource();
    rasp.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.18);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.32, now);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    rasp.connect(bp).connect(rGain).connect(ctx.destination);
    rasp.start(now);
    rasp.stop(now + 0.22);
  }

  playDodge() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    noise.connect(bp).connect(g).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.16);
  }

  playSplash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1250, now);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    noise.connect(bp).connect(g).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.12);
  }
}

export const sound = new SoundEngine();
