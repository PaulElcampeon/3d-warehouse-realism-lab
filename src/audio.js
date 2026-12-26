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

  playZombieHit(isKill = false, isCrit = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp tactical hitmarker tick (higher harmonic ring on critical hits!)
    const tick = ctx.createOscillator();
    const tGain = ctx.createGain();
    tick.type = isCrit ? "triangle" : "sine";
    tick.frequency.setValueAtTime(isCrit ? 2450 : isKill ? 1480 : 1950, now);
    tick.frequency.exponentialRampToValueAtTime(isCrit ? 1280 : isKill ? 620 : 1100, now + 0.065);
    tGain.gain.setValueAtTime(isCrit ? 0.28 : 0.22, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    tick.connect(tGain).connect(ctx.destination);
    tick.start(now);
    tick.stop(now + 0.08);

    // Meaty wet impact thump
    const thud = ctx.createOscillator();
    const thGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(isCrit ? 145 : 120, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + (isKill ? 0.22 : 0.12));
    thGain.gain.setValueAtTime(isKill || isCrit ? 0.44 : 0.28, now);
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

  playShove(hitCount = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Heavy rifle-butt swing whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(340, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.11);
    bp.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.24, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    noise.connect(bp).connect(ng).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.16);

    // Extra meaty kinetic impact thump when bashing infected!
    if (hitCount > 0) {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(140, now + 0.02);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
      og.gain.setValueAtTime(0.48, now + 0.02);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
      osc.connect(og).connect(ctx.destination);
      osc.start(now + 0.015);
      osc.stop(now + 0.21);
    }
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

  playReload() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Stage 1: Mag release click (0.0s)
    const click1 = ctx.createBufferSource();
    click1.buffer = this.noiseBuffer;
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.setValueAtTime(2200, now);
    bp1.Q.value = 2.4;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.18, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    click1.connect(bp1).connect(g1).connect(ctx.destination);
    click1.start(now);
    click1.stop(now + 0.06);

    // Stage 2: Fresh magazine lock thump (0.55s)
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(220, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.62);
    og.gain.setValueAtTime(0.0001, now);
    og.gain.setValueAtTime(0.24, now + 0.55);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.63);
    osc.connect(og).connect(ctx.destination);
    osc.start(now + 0.54);
    osc.stop(now + 0.65);

    // Stage 3: Metallic bolt rack clack (0.88s)
    const bolt = ctx.createBufferSource();
    bolt.buffer = this.noiseBuffer;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = "bandpass";
    bp2.frequency.setValueAtTime(3100, now + 0.88);
    bp2.Q.value = 1.8;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.setValueAtTime(0.22, now + 0.88);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.99);
    bolt.connect(bp2).connect(g2).connect(ctx.destination);
    bolt.start(now + 0.87);
    bolt.stop(now + 1.0);
  }

  playExplosion() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Massive sub-bass concussion drop (96Hz -> 20Hz)
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(96, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + 0.52);
    sg.gain.setValueAtTime(0.85, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    sub.connect(sg).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.65);

    // 2. Roaring fireball blast + concrete reverberation tail
    const blast = ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.85);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.72, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    blast.connect(lp).connect(bg).connect(ctx.destination);
    blast.start(now);
    blast.stop(now + 1.0);
  }

  playGateUnlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Electronic unlock chime (two ascending tones) + hydraulic shutter slide rumble
    [520, 780].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.22, now + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.16);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.18);
    });
    const motor = ctx.createBufferSource();
    motor.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(190, now + 0.15);
    bp.frequency.linearRampToValueAtTime(340, now + 0.85);
    bp.Q.value = 2.0;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.0001, now);
    mg.gain.linearRampToValueAtTime(0.18, now + 0.24);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    motor.connect(bp).connect(mg).connect(ctx.destination);
    motor.start(now + 0.14);
    motor.stop(now + 0.95);
  }

  playExtractionVictory() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.24, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.55);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.58);
    });
  }
}

export const sound = new SoundEngine();
