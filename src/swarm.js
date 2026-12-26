import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export const MAX_SWARM_POOL = 16;

const ARCHETYPES = {
  shambler: {
    label: "Shambler",
    scale: 1.04,
    hp: 3,
    shambleSpeed: 0.72,
    walkSpeed: 1.28,
    damage: 18,
    knockResist: 1.0,
    attackRange: 1.85,
    tint: 0xffffff,
    pipColor: 0xef4444,
  },
  runner: {
    label: "Runner",
    scale: 0.94,
    hp: 2,
    shambleSpeed: 1.35,
    walkSpeed: 2.05,
    damage: 14,
    knockResist: 1.25,
    attackRange: 1.75,
    tint: 0xdcb4b4, // subtly darker crimson-stained runner
    pipColor: 0xf97316,
  },
  brute: {
    label: "Brute",
    scale: 1.26,
    hp: 6,
    shambleSpeed: 0.62,
    walkSpeed: 0.96,
    damage: 28,
    knockResist: 0.45,
    attackRange: 2.15,
    tint: 0xb8ccb8, // pale sickly heavy brute
    pipColor: 0xa855f7,
  },
};

// Perimeter warehouse spawn points (all safely clear of crates, columns & walls)
const SPAWN_POINTS = [
  { x: 5.2, z: -6.2 },
  { x: -5.4, z: -6.2 },
  { x: 8.4, z: -4.8 },
  { x: 8.6, z: 0.5 },
  { x: -8.6, z: -4.2 },
  { x: -8.4, z: 0.2 },
  { x: 3.4, z: -6.8 },
  { x: 2.2, z: 6.4 },
  { x: -4.2, z: 6.4 },
  { x: 6.2, z: 6.0 },
];

// Shared geometries for HP pips (zero per-zombie geometry duplication!)
const sharedPipGeom = new THREE.PlaneGeometry(0.15, 0.042);

export class ZombieSwarmManager {
  constructor({ scene, zombieGLTF, pbr, warehouse, resolveMovement, onPlayerHit, onWaveChange }) {
    this.scene = scene;
    this.pbr = pbr;
    this.warehouse = warehouse;
    this.resolveMovement = resolveMovement;
    this.onPlayerHit = onPlayerHit;
    this.onWaveChange = onWaveChange;

    this.pool = [];
    this.wave = 1;
    this.pendingSpawns = [];
    this.spawnTimer = 0;
    this.waveCooldown = 0;
    this.totalKills = 0;
    this.manualPreview = false;
    this.previewClip = "Shamble";

    // Pre-allocate full pool of 16 rigged zombies up front (ZERO runtime allocation spikes!)
    for (let i = 0; i < MAX_SWARM_POOL; i++) {
      this.pool.push(this._createPooledZombie(zombieGLTF, i));
    }

    this.startWave(1);
  }

  _createPooledZombie(zombieGLTF, id) {
    const root = SkeletonUtils.clone(zombieGLTF.scene);
    root.visible = false;

    const materials = [];
    root.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        c.frustumCulled = false;
        // Clone material per pooled zombie so hit-flash & archetype tint stay isolated
        c.material = c.material.clone();
        this.pbr.registerModelMaterial(c.material);
        materials.push(c.material);
      }
    });

    // Reusable 6-pip HP bar (up to Brute's 6 HP)
    const hpGroup = new THREE.Group();
    hpGroup.position.set(0, 2.02, 0);
    const hpPips = [];
    for (let i = 0; i < 6; i++) {
      const pip = new THREE.Mesh(
        sharedPipGeom,
        new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide })
      );
      hpGroup.add(pip);
      hpPips.push(pip);
    }
    hpGroup.visible = false;
    root.add(hpGroup);
    this.scene.add(root);

    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of zombieGLTF.animations) {
      const act = mixer.clipAction(clip);
      if (clip.name === "Fall" || clip.name === "Hit") {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      actions[clip.name] = act;
    }

    return {
      id,
      root,
      materials,
      hpGroup,
      hpPips,
      mixer,
      actions,
      currentAnim: null,
      active: false,
      dead: false,
      archetype: ARCHETYPES.shambler,
      archetypeKey: "shambler",
      hp: 3,
      maxHp: 3,
      hitTimer: 0,
      flashTimer: 0,
      whipTimer: 0,
      deadTimer: 0,
      attackCooldown: 0.5,
      alerted: false,
      knockVel: new THREE.Vector3(),
      // Anti-stuck obstacle tangent steering state
      lastCheckX: 0,
      lastCheckZ: 0,
      stuckCheckTimer: 0.45,
      detourTimer: 0,
      detourSide: id % 2 === 0 ? 1 : -1,
      splashTimer: Math.random() * 0.4,
    };
  }

  _setAnim(z, name, fadeSec = 0.2, forceRestart = false, randomPhase = false) {
    const next = z.actions[name];
    if (!next) return;
    if (z.currentAnim === name && !forceRestart) return;
    const prev = z.currentAnim ? z.actions[z.currentAnim] : null;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (randomPhase) {
      next.time = Math.random() * next.getClip().duration;
    }
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fadeSec, false);
    }
    z.currentAnim = name;
  }

  _updateHPBar(z) {
    if (z.dead || z.hp >= z.maxHp) {
      z.hpGroup.visible = false;
      return;
    }
    z.hpGroup.visible = true;
    const spacing = 0.175;
    const startX = -((z.maxHp - 1) * spacing) * 0.5;
    for (let i = 0; i < z.hpPips.length; i++) {
      const pip = z.hpPips[i];
      if (i < z.maxHp) {
        pip.visible = true;
        pip.position.x = startX + i * spacing;
        pip.material.color.setHex(i < z.hp ? z.archetype.pipColor : 0x222830);
      } else {
        pip.visible = false;
      }
    }
  }

  _findSpawnPoint(playerPos) {
    // Prefer spawn points far from the player & not already occupied by another zombie
    let best = SPAWN_POINTS[0];
    let bestScore = -1e9;
    for (const sp of SPAWN_POINTS) {
      const dPlayer = Math.hypot(sp.x - playerPos.x, sp.z - playerPos.z);
      if (dPlayer < 5.5) continue;
      let minZombieDist = 99;
      for (const z of this.pool) {
        if (!z.active || z.dead) continue;
        const dz = Math.hypot(sp.x - z.root.position.x, sp.z - z.root.position.z);
        if (dz < minZombieDist) minZombieDist = dz;
      }
      const score = Math.min(dPlayer, 11) + Math.min(minZombieDist, 4) * 2.5 + Math.random() * 2.5;
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    return best;
  }

  spawnOne(archetypeKey, playerPos, explicitPos = null) {
    const slot = this.pool.find((z) => !z.active);
    if (!slot) return null;

    const arch = ARCHETYPES[archetypeKey] || ARCHETYPES.shambler;
    const sp = explicitPos || this._findSpawnPoint(playerPos);

    slot.active = true;
    slot.dead = false;
    slot.archetype = arch;
    slot.archetypeKey = archetypeKey;
    slot.hp = arch.hp;
    slot.maxHp = arch.hp;
    slot.hitTimer = 0;
    slot.flashTimer = 0;
    slot.whipTimer = 0;
    slot.deadTimer = 0;
    slot.attackCooldown = 0.45 + Math.random() * 0.35;
    slot.alerted = archetypeKey === "runner";
    slot.knockVel.set(0, 0, 0);
    slot.detourTimer = 0;
    slot.stuckCheckTimer = 0.5;
    slot.root.visible = true;
    slot.root.scale.setScalar(arch.scale);
    slot.root.position.set(
      sp.x + (Math.random() - 0.5) * 0.4,
      0,
      sp.z + (Math.random() - 0.5) * 0.4
    );
    slot.root.rotation.set(0, Math.atan2(playerPos.x - sp.x, playerPos.z - sp.z), 0);
    slot.lastCheckX = slot.root.position.x;
    slot.lastCheckZ = slot.root.position.z;

    // Apply subtle archetype tint while keeping emissive clean
    for (const m of slot.materials) {
      if (m.emissive) m.emissive.setRGB(0, 0, 0);
      // Update registered default color so PBR Albedo toggle preserves archetype tint!
      const reg = this.pbr.entries.find((e) => e.mat === m);
      if (reg) reg.defaults.color.setHex(arch.tint);
      if (m.map !== null) m.color.setHex(arch.tint);
    }

    // CRITICAL: stopAllAction() clears any previously clamped Fall/Hit clip weights!
    slot.mixer.stopAllAction();

    // Ensure non-Fall clips loop properly when reused from pool
    for (const [cname, act] of Object.entries(slot.actions)) {
      act.enabled = true;
      act.setEffectiveWeight(1);
      const isOnce = cname === "Fall" || cname === "Hit";
      act.setLoop(isOnce ? THREE.LoopOnce : THREE.LoopRepeat, isOnce ? 1 : Infinity);
      act.clampWhenFinished = isOnce;
    }

    slot.currentAnim = null;
    this._setAnim(slot, archetypeKey === "runner" ? "Walk" : "Shamble", 0.0, true, true);
    slot.mixer.update(0);
    this._updateHPBar(slot);
    return slot;
  }

  startWave(waveNum, playerPos = { x: -3.4, z: 1.5 }) {
    this.wave = waveNum;
    this.pendingSpawns.length = 0;

    // Build wave composition escalating cleanly up to MAX_SWARM_POOL
    const total = Math.min(MAX_SWARM_POOL, 3 + waveNum * 2);
    for (let i = 0; i < total; i++) {
      if (waveNum >= 3 && i % 5 === 4) {
        this.pendingSpawns.push("brute");
      } else if (waveNum >= 2 && i % 3 === 1) {
        this.pendingSpawns.push("runner");
      } else {
        this.pendingSpawns.push("shambler");
      }
    }

    // Spawn an immediate first pack on Wave 1 so action starts right away!
    const initialBurst = waveNum === 1 ? 3 : 4;
    const starterSpots = [
      { x: 2.5, z: -2.0 },
      { x: 5.4, z: -4.2 },
      { x: -1.8, z: -5.2 },
      { x: 6.4, z: 1.2 },
    ];
    for (let k = 0; k < initialBurst && this.pendingSpawns.length > 0; k++) {
      const type = this.pendingSpawns.shift();
      this.spawnOne(type, playerPos, waveNum === 1 ? starterSpots[k] : null);
    }
    this.spawnTimer = 1.6;
    if (this.onWaveChange) this.onWaveChange(this.wave, false);
  }

  spawnExtraSwarm(count, playerPos) {
    const types = ["shambler", "runner", "shambler", "runner", "brute"];
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const z = this.spawnOne(types[i % types.length], playerPos);
      if (z) {
        z.alerted = true;
        spawned++;
      }
    }
    return spawned;
  }

  resetToWave1(playerPos) {
    this.manualPreview = false;
    this.totalKills = 0;
    this.waveCooldown = 0;
    for (const z of this.pool) {
      z.mixer.stopAllAction();
      z.currentAnim = null;
      z.active = false;
      z.dead = false;
      z.root.visible = false;
      z.root.position.y = 0;
      z.root.rotation.x = 0;
      z.hpGroup.visible = false;
    }
    this.startWave(1, playerPos);
  }

  /**
   * Radial knockback scatter (called on player recovery so downed dogpiles can't insta-kill!).
   */
  scatterAwayFrom(centerPos, radius = 4.6, force = 7.2) {
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      const dx = z.root.position.x - centerPos.x;
      const dz = z.root.position.z - centerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        const nx = d > 1e-4 ? dx / d : Math.cos(z.id);
        const nz = d > 1e-4 ? dz / d : Math.sin(z.id);
        z.knockVel.set(nx * force, 0, nz * force);
        z.hitTimer = 0.45;
        z.attackCooldown = 1.1;
        this._setAnim(z, "Hit", 0.1, true);
      }
    }
  }

  setManualPreview(clipName) {
    this.manualPreview = true;
    this.previewClip = clipName;
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      z.mixer.stopAllAction();
      z.currentAnim = null;
      const act = z.actions[clipName];
      if (act) {
        act.enabled = true;
        act.setLoop(clipName === "Fall" ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        act.clampWhenFinished = clipName === "Fall";
      }
      this._setAnim(z, clipName, 0.0, true);
    }
  }

  clearManualPreview() {
    this.manualPreview = false;
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      z.mixer.stopAllAction();
      z.currentAnim = null;
      for (const [cname, act] of Object.entries(z.actions)) {
        act.enabled = true;
        act.setEffectiveWeight(1);
        const isOnce = cname === "Fall" || cname === "Hit";
        act.setLoop(isOnce ? THREE.LoopOnce : THREE.LoopRepeat, isOnce ? 1 : Infinity);
        act.clampWhenFinished = isOnce;
      }
      this._setAnim(z, "Shamble", 0.0, true, true);
      z.mixer.update(0);
    }
  }

  getActiveAliveCount() {
    let n = 0;
    for (const z of this.pool) {
      if (z.active && !z.dead) n++;
    }
    return n;
  }

  getNearestLivingPosition(fromPos) {
    let best = null;
    let bestD = Infinity;
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      const d = Math.hypot(z.root.position.x - fromPos.x, z.root.position.z - fromPos.z);
      if (d < bestD) {
        bestD = d;
        best = z.root.position;
      }
    }
    return best;
  }

  /**
   * Raycast against ALL living zombies in the swarm and return the CLOSEST hit before maxDist.
   */
  raycastSwarm(ox, oz, dx, dz, maxDist) {
    let closestZ = null;
    let closestDist = maxDist;
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      const zx = z.root.position.x;
      const zz = z.root.position.z;
      const toZx = zx - ox;
      const toZz = zz - oz;
      const proj = toZx * dx + toZz * dz;
      if (proj > 0.1 && proj < closestDist) {
        const cx = ox + dx * proj;
        const cz = oz + dz * proj;
        const perp = Math.hypot(cx - zx, cz - zz);
        const hitRadius = 0.66 * z.archetype.scale;
        if (perp < hitRadius) {
          closestDist = proj;
          closestZ = z;
        }
      }
    }
    return closestZ ? { zombie: closestZ, dist: closestDist } : null;
  }

  /**
   * Apply bullet damage, knockback, crimson flash, Hit/Fall anim, and chain-alert nearby swarm!
   */
  damageZombie(z, forward, damage = 1) {
    if (!z || !z.active || z.dead) return { killed: false };

    z.hp -= damage;
    z.flashTimer = 0.11;
    z.whipTimer = 0.24;
    z.alerted = true;
    const isKill = z.hp <= 0;

    const knock = (isKill ? 5.6 : 4.2) * z.archetype.knockResist;
    z.knockVel.copy(forward).multiplyScalar(knock);

    // Chain-aggro nearby shamblers within 7.5m when a teammate takes gunfire!
    for (const other of this.pool) {
      if (!other.active || other.dead || other === z) continue;
      const d = Math.hypot(
        other.root.position.x - z.root.position.x,
        other.root.position.z - z.root.position.z
      );
      if (d < 7.5) other.alerted = true;
    }

    if (isKill) {
      z.dead = true;
      z.deadTimer = 3.0;
      this.totalKills += 1;
      this._setAnim(z, "Fall", 0.12, true);
    } else {
      z.hitTimer = 0.48 * z.archetype.knockResist;
      z.attackCooldown = Math.max(z.attackCooldown, 0.7);
      this._setAnim(z, "Hit", 0.08, true);
    }
    this._updateHPBar(z);
    return { killed: isKill };
  }

  update(dt, { aiEnabled, playerPos, playerDowned, camera, dripsEnabled }) {
    // 1. Handle Wave Spawner & Wave-Clear Progression
    if (aiEnabled && !this.manualPreview) {
      if (this.pendingSpawns.length > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          const type = this.pendingSpawns.shift();
          this.spawnOne(type, playerPos);
          this.spawnTimer = Math.max(0.75, 2.0 - this.wave * 0.18);
        }
      } else if (this.getActiveAliveCount() === 0) {
        if (this.waveCooldown <= 0) {
          this.waveCooldown = 2.6;
          if (this.onWaveChange) this.onWaveChange(this.wave, true); // wave cleared!
        } else {
          this.waveCooldown -= dt;
          if (this.waveCooldown <= 0) {
            this.startWave(this.wave + 1, playerPos);
          }
        }
      }
    }

    // Count currently alive zombies for even flank-ring distribution
    let aliveCount = 0;
    for (const z of this.pool) {
      if (z.active && !z.dead) aliveCount++;
    }
    let aliveIdx = 0;
    let attackersThisFrame = 0;

    // 2. Per-Zombie Update (Boids Separation + Flank Ring + Obstacle Tangent + Animation)
    for (const z of this.pool) {
      if (!z.active) continue;

      // Hit emissive flash decay
      if (z.flashTimer > 0) {
        z.flashTimer = Math.max(0, z.flashTimer - dt);
        const t = z.flashTimer / 0.11;
        for (const m of z.materials) {
          if (m.emissive) m.emissive.setRGB(1.1 * t, 0.18 * t, 0.12 * t);
        }
      }

      // Procedural upper-body bullet impact whip-back
      if (z.whipTimer > 0) {
        z.whipTimer = Math.max(0, z.whipTimer - dt);
        const w = z.whipTimer / 0.24;
        z.root.rotation.x = -0.32 * Math.sin(w * Math.PI);
      } else {
        z.root.rotation.x = 0;
      }

      // Dead corpse dwell -> sink -> recycle cleanly to pool
      if (z.dead) {
        z.deadTimer -= dt;
        if (z.knockVel.lengthSq() > 0.01) {
          this.resolveMovement(z.root.position, z.knockVel.x * dt, z.knockVel.z * dt, 0.38);
          z.knockVel.multiplyScalar(Math.exp(-7.5 * dt));
        }
        if (z.deadTimer < 0.55) {
          z.root.position.y = Math.max(-0.9, z.root.position.y - dt * 1.6);
        }
        if (z.deadTimer <= 0) {
          z.mixer.stopAllAction();
          z.currentAnim = null;
          z.active = false;
          z.dead = false;
          z.root.visible = false;
          z.root.position.y = 0;
          z.root.rotation.x = 0;
          z.hpGroup.visible = false;
          continue;
        }
        z.mixer.update(dt);
        continue;
      }

      if (this.manualPreview) {
        z.mixer.update(dt);
        if (z.hpGroup.visible) z.hpGroup.lookAt(camera.position);
        continue;
      }

      if (!aiEnabled) {
        if (z.hpGroup.visible) z.hpGroup.lookAt(camera.position);
        continue;
      }

      const mySlot = aliveIdx++;

      // Staggered from bullet hit
      if (z.hitTimer > 0) {
        z.hitTimer -= dt;
        this.resolveMovement(z.root.position, z.knockVel.x * dt, z.knockVel.z * dt, 0.40);
        z.knockVel.multiplyScalar(Math.exp(-7.5 * dt));
        z.mixer.update(dt);
        if (z.hpGroup.visible) z.hpGroup.lookAt(camera.position);
        continue;
      }

      const zx = z.root.position.x;
      const zz = z.root.position.z;
      const toPx = playerPos.x - zx;
      const toPz = playerPos.z - zz;
      const distToPlayer = Math.hypot(toPx, toPz);

      // Rotate smoothly toward player
      const targetYaw = Math.atan2(toPx, toPz);
      let diff = targetYaw - z.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      z.root.rotation.y += diff * Math.min(1, dt * 5.5);

      // Melee Attack Check (coordinated max 3 simultaneous attackers so swarm feels fair!)
      if (!playerDowned && distToPlayer <= z.archetype.attackRange && attackersThisFrame < 3) {
        attackersThisFrame++;
        this._setAnim(z, "Attack", 0.16);
        z.attackCooldown -= dt;
        if (z.attackCooldown <= 0) {
          if (this.onPlayerHit) this.onPlayerHit(z.archetype.damage, z.root.position);
          z.attackCooldown = 1.15 + Math.random() * 0.25;
        }
      } else {
        z.attackCooldown = Math.min(z.attackCooldown, 0.42);

        // ── Boids Swarm Flank-Ring Goal ──
        // When approaching within 6m with multiple zombies, spread around an encirclement ring!
        let goalX = playerPos.x;
        let goalZ = playerPos.z;
        if (aliveCount > 1 && distToPlayer > 1.9 && distToPlayer < 6.5) {
          const angle = (mySlot / aliveCount) * Math.PI * 2 + z.id * 0.4;
          const ringR = 1.45;
          goalX = playerPos.x + Math.cos(angle) * ringR;
          goalZ = playerPos.z + Math.sin(angle) * ringR;
        }

        let dirX = goalX - zx;
        let dirZ = goalZ - zz;
        const gLen = Math.hypot(dirX, dirZ) || 1;
        dirX /= gLen;
        dirZ /= gLen;

        // ── Boids Separation (Zero-Allocation O(N^2) push-apart so zombies never stack!) ──
        let sepX = 0;
        let sepZ = 0;
        const sepRadius = 1.02;
        for (const other of this.pool) {
          if (!other.active || other.dead || other === z) continue;
          const ox = zx - other.root.position.x;
          const oz = zz - other.root.position.z;
          const dSq = ox * ox + oz * oz;
          if (dSq > 1e-5 && dSq < sepRadius * sepRadius) {
            const d = Math.sqrt(dSq);
            const strength = (sepRadius - d) / sepRadius;
            sepX += (ox / d) * strength * 1.85;
            sepZ += (oz / d) * strength * 1.85;
          }
        }

        // ── Anti-Stuck Obstacle Tangent Detour ──
        z.stuckCheckTimer -= dt;
        if (z.stuckCheckTimer <= 0) {
          const moved = Math.hypot(zx - z.lastCheckX, zz - z.lastCheckZ);
          if (moved < 0.12 && distToPlayer > 2.2) {
            z.detourTimer = 1.0;
            // Occasionally flip detour side if still wedged
            if (Math.random() < 0.35) z.detourSide *= -1;
          }
          z.lastCheckX = zx;
          z.lastCheckZ = zz;
          z.stuckCheckTimer = 0.45;
        }

        if (z.detourTimer > 0) {
          z.detourTimer -= dt;
          // Perpendicular steering around crate/column
          const perpX = -dirZ * z.detourSide;
          const perpZ = dirX * z.detourSide;
          dirX = dirX * 0.25 + perpX * 0.95;
          dirZ = dirZ * 0.25 + perpZ * 0.95;
        }

        let moveX = dirX + sepX;
        let moveZ = dirZ + sepZ;
        const mLen = Math.hypot(moveX, moveZ) || 1;
        moveX /= mLen;
        moveZ /= mLen;

        const isAggressive = z.alerted || distToPlayer <= 5.8;
        const speed = isAggressive ? z.archetype.walkSpeed : z.archetype.shambleSpeed;
        this._setAnim(z, isAggressive ? "Walk" : "Shamble", 0.24);

        this.resolveMovement(z.root.position, moveX * speed * dt, moveZ * speed * dt, 0.38 * z.archetype.scale);

        // Puddle footstep ripples (throttled per zombie for 60fps performance!)
        z.splashTimer -= dt;
        if (dripsEnabled && z.splashTimer <= 0) {
          for (const p of this.warehouse.puddles) {
            if (Math.hypot(z.root.position.x - p.x, z.root.position.z - p.z) < p.r) {
              this.warehouse.spawnRipple(z.root.position.x, z.root.position.z, 3.8);
              z.splashTimer = 0.65 + Math.random() * 0.3;
              break;
            }
          }
        }
      }

      z.mixer.update(dt);
      if (z.hpGroup.visible) z.hpGroup.lookAt(camera.position);
    }

    // 3. Hard Positional Relaxation Pass (2 iterations):
    //    Guarantees ZERO zombie-on-zombie stacking, ZERO crate/barrel clipping, and ZERO operator dogpile!
    if (aiEnabled && !this.manualPreview) {
      const minPlayerDist = playerDowned ? 2.4 : 0.98;
      for (let iter = 0; iter < 2; iter++) {
        for (let i = 0; i < this.pool.length; i++) {
          const a = this.pool[i];
          if (!a.active || a.dead) continue;
          const radA = 0.42 * a.archetype.scale;

          // Pairwise zombie-vs-zombie hard separation
          for (let j = i + 1; j < this.pool.length; j++) {
            const b = this.pool[j];
            if (!b.active || b.dead) continue;
            const minPair = (radA + 0.42 * b.archetype.scale) * 1.02;
            const dx = b.root.position.x - a.root.position.x;
            const dz = b.root.position.z - a.root.position.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < minPair * minPair) {
              const d = Math.sqrt(dSq);
              const nx = d > 1e-4 ? dx / d : Math.cos(i * 1.7 + j);
              const nz = d > 1e-4 ? dz / d : Math.sin(i * 1.7 + j);
              const halfPush = (minPair - d) * 0.52;
              a.root.position.x -= nx * halfPush;
              a.root.position.z -= nz * halfPush;
              b.root.position.x += nx * halfPush;
              b.root.position.z += nz * halfPush;
            }
          }

          // Hard non-overlapping separation from Soldier torso (wider standoff while downed!)
          const pdx = a.root.position.x - playerPos.x;
          const pdz = a.root.position.z - playerPos.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd < minPlayerDist) {
            const nx = pd > 1e-4 ? pdx / pd : Math.cos(i);
            const nz = pd > 1e-4 ? pdz / pd : Math.sin(i);
            const push = minPlayerDist - pd;
            a.root.position.x += nx * push;
            a.root.position.z += nz * push;
          }

          // Re-clamp strictly outside every crate, barrel, column & warehouse wall!
          this.resolveMovement(a.root.position, 0, 0, radA);
        }
      }
    }
  }
}
