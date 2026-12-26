import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export const MAX_SWARM_POOL = 16;

const ARCHETYPES = {
  shambler: {
    label: "Shambler",
    scale: 1.02,
    hp: 3,
    shambleSpeed: 0.78,
    walkSpeed: 1.32,
    damage: 18,
    knockResist: 1.0,
    attackRange: 1.85,
    pipColor: 0xef4444,
  },
  runner: {
    label: "Runner",
    scale: 0.98,
    hp: 2,
    shambleSpeed: 1.45,
    walkSpeed: 2.15,
    damage: 14,
    knockResist: 1.25,
    attackRange: 1.75,
    pipColor: 0xf97316,
  },
  brute: {
    label: "Brute",
    scale: 1.04, // Already sculpted 2.03m tall!
    hp: 6,
    shambleSpeed: 0.68,
    walkSpeed: 1.02,
    damage: 28,
    knockResist: 0.45,
    attackRange: 2.2,
    pipColor: 0xa855f7,
  },
};

// 5-Sector Continuous Streamed World Encounters (ZERO teleportation — walk seamlessly from Railyard to Harbor Pier!)
export const MISSION_ZONES = [
  {
    id: 0,
    number: 1,
    name: "OUTER RAILYARD",
    minX: -44.0,
    maxX: -26.0,
    triggerX: -999, // Active immediately at insertion (-40.5, 1.2)
    gateIndex: 0,
    gateWaypoint: { x: -24.2, z: 0.0 },
    clearBanner: "WEST ENTRY GATE UNLOCKED — ENTER CARGO ANNEX!",
    nextObjective: "Move East → Enter West Cargo Annex",
    enemies: ["shambler", "shambler", "runner", "shambler"],
    initialBurst: 3,
    spawns: [
      { x: -32.4, z: -2.2 },
      { x: -30.6, z: 2.8 },
      { x: -34.2, z: -5.8 },
      { x: -28.4, z: -0.6 },
    ],
  },
  {
    id: 1,
    number: 2,
    name: "WEST CARGO ANNEX",
    minX: -26.0,
    maxX: -11.0,
    triggerX: -24.4,
    gateIndex: 1,
    gateWaypoint: { x: -9.2, z: 0.0 },
    clearBanner: "SECURITY GATE 1 UNLOCKED — BREACH MAIN WAREHOUSE!",
    nextObjective: "Proceed East → Breach Main Warehouse",
    enemies: ["shambler", "runner", "shambler", "shambler", "runner"],
    initialBurst: 3,
    spawns: [
      { x: -14.2, z: -3.4 },
      { x: -13.6, z: 2.2 },
      { x: -16.8, z: -6.2 },
      { x: -18.0, z: 5.8 },
      { x: -12.8, z: -0.4 },
    ],
  },
  {
    id: 2,
    number: 3,
    name: "MAIN WAREHOUSE",
    minX: -11.0,
    maxX: 11.0,
    triggerX: -9.4,
    gateIndex: 2,
    gateWaypoint: { x: 12.6, z: 0.0 },
    clearBanner: "LOADING BAY OPEN — MOVE TO CONTAINER DOCKS!",
    nextObjective: "Exit East Loading Bay → Container Docks",
    enemies: ["shambler", "runner", "shambler", "brute", "runner", "shambler", "shambler"],
    initialBurst: 4,
    spawns: [
      { x: 2.5, z: -2.0 },
      { x: 5.4, z: -4.6 },
      { x: -1.8, z: -5.4 },
      { x: 6.4, z: 2.2 },
      { x: 8.2, z: -5.2 },
      { x: 3.4, z: 6.0 },
      { x: -4.2, z: 6.2 },
    ],
  },
  {
    id: 3,
    number: 4,
    name: "CONTAINER DOCKS",
    minX: 11.0,
    maxX: 28.0,
    triggerX: 12.0,
    gateIndex: 3,
    gateWaypoint: { x: 29.6, z: 0.0 },
    clearBanner: "PIER ACCESS GRANTED — ADVANCE TO EXTRACTION BOAT!",
    nextObjective: "Cross Pier Barrier → Timber Harbor Pier",
    enemies: ["runner", "shambler", "runner", "brute", "shambler", "runner", "shambler"],
    initialBurst: 4,
    spawns: [
      { x: 17.5, z: -3.2 },
      { x: 19.6, z: 2.4 },
      { x: 24.4, z: -2.8 },
      { x: 25.2, z: 3.2 },
      { x: 21.8, z: 0.2 },
      { x: 15.8, z: 7.4 },
      { x: 26.2, z: -6.8 },
    ],
  },
  {
    id: 4,
    number: 5,
    name: "HARBOR PIER",
    minX: 28.0,
    maxX: 40.5,
    triggerX: 29.0,
    gateIndex: -1, // Final sector activates the Extraction Boat!
    gateWaypoint: { x: 38.4, z: -1.2 },
    clearBanner: "PIER CLEAR — BOARD THE EXTRACTION BOAT!",
    nextObjective: "Board Extraction Boat on East Pier",
    enemies: ["runner", "shambler", "brute", "runner", "shambler"],
    initialBurst: 4,
    spawns: [
      { x: 34.8, z: -3.2 },
      { x: 36.2, z: 2.8 },
      { x: 37.8, z: -0.8 },
      { x: 33.4, z: 4.4 },
      { x: 35.4, z: -5.2 },
    ],
  },
];

// Fallback spawn points by sector for optional +5 Swarm stress button
const SPAWN_POINTS = [
  { x: -32.4, z: -2.2 },
  { x: -14.2, z: -3.4 },
  { x: 5.2, z: -6.2 },
  { x: 8.4, z: -4.8 },
  { x: 21.8, z: 0.2 },
  { x: 25.2, z: 3.2 },
  { x: 35.4, z: 1.8 },
];

// Shared geometry & pre-allocated scratch math (zero per-frame GC!)
const sharedPipGeom = new THREE.PlaneGeometry(0.15, 0.042);

const _zEuler = new THREE.Euler();
const _zQuat = new THREE.Quaternion();

export class ZombieSwarmManager {
  constructor({
    scene,
    zombieModels,
    hardhatScene = null,
    pbr,
    warehouse,
    resolveMovement,
    onPlayerHit,
    onWaveChange,
    onZoneCleared,
    onZoneStarted,
    onMissionComplete,
  }) {
    this.scene = scene;
    this.hardhatScene = hardhatScene;
    this.pbr = pbr;
    this.warehouse = warehouse;
    this.resolveMovement = resolveMovement;
    this.onPlayerHit = onPlayerHit;
    this.onWaveChange = onWaveChange;
    this.onZoneCleared = onZoneCleared;
    this.onZoneStarted = onZoneStarted;
    this.onMissionComplete = onMissionComplete;

    this.pool = [];
    this.wave = 1; // Current mission sector number (1..5)
    this.currentZoneIdx = 0;
    this.zonePhase = "combat"; // "combat" | "advance" | "extract" | "complete"
    this.missionComplete = false;
    this.zoneTotalEnemies = 0;
    this.pendingSpawns = [];
    this.spawnTimer = 0;
    this.biomePatrolTimer = 2.0;
    this.totalKills = 0;
    this.manualPreview = false;
    this.previewClip = "Shamble";
    this.albedoEnabled = true;

    // Pre-allocate full 16-zombie pool with 3 distinct high-detail MIT sculpted models:
    // 8x Shambler (23.5K tris), 5x Runner (23.5K tris), 3x Brute (33K tris, 2.03m butcher!)
    const poolRecipe = [
      "shambler", "shambler", "shambler", "shambler",
      "shambler", "shambler", "shambler", "shambler",
      "runner", "runner", "runner", "runner", "runner",
      "brute", "brute", "brute",
    ];
    for (let i = 0; i < MAX_SWARM_POOL; i++) {
      const modelKey = poolRecipe[i];
      const gltf = zombieModels[modelKey] || zombieModels.shambler;
      this.pool.push(this._createPooledZombie(gltf, i, modelKey));
    }

    this.startZone(0, { x: -40.5, z: 1.2 });
  }

  _createPooledZombie(zombieGLTF, id, modelKey = "shambler") {
    const root = SkeletonUtils.clone(zombieGLTF.scene);
    root.visible = false;

    const materials = [];
    root.traverse((c) => {
      if (c.isMesh) {
        // Hide unused Blender custom-bone-shape Icosphere helper meshes!
        if (c.name.toLowerCase().includes("icosphere") || !c.material) {
          c.visible = false;
          return;
        }
        c.castShadow = true;
        c.receiveShadow = true;
        c.frustumCulled = false;
        // Clone material per pooled zombie so hit-flash stays isolated per zombie
        c.material = c.material.clone();
        this.pbr.registerModelMaterial(c.material);
        materials.push(c.material);
      }
    });

    // Reusable 6-pip HP bar (positioned cleanly above Brute 2.15m or Shambler/Runner 1.92m)
    const hpGroup = new THREE.Group();
    hpGroup.position.set(0, modelKey === "brute" ? 2.22 : 1.96, 0);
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
      const isOnce =
        clip.name === "Fall" ||
        clip.name === "Hit" ||
        clip.name.startsWith("Death") ||
        clip.name.startsWith("Hit");
      if (isOnce) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      actions[clip.name] = act;
    }

    // Cache procedural secondary-motion bones (supports both PascalCase Valle Morta & lowercase rigs!)
    const findBone = (a, b) => root.getObjectByName(a) || root.getObjectByName(b) || null;
    const bones = {
      spine: findBone("Spine", "spine"),
      chest: findBone("Chest", "chest"),
      neck: findBone("Neck", "neck"),
      head: findBone("Head", "head"),
      jaw: findBone("Jaw", "jaw"),
    };

    // Subtle dockworker hard-hat accent on ~1/3 of Shamblers for dockyard storytelling
    let hardHat = null;
    if (modelKey === "shambler" && this.hardhatScene && bones.head && id % 3 === 0) {
      hardHat = this.hardhatScene.clone(true);
      hardHat.scale.setScalar(1.0);
      hardHat.position.set(0, 0.14, 0.01);
      hardHat.rotation.set(-0.12, 0.12, -0.08);
      hardHat.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          this.pbr.registerModelMaterial(c.material);
        }
      });
      hardHat.visible = true;
      bones.head.add(hardHat);
    }

    return {
      id,
      modelKey,
      root,
      bones,
      gear: { hardHat },
      materials,
      hpGroup,
      hpPips,
      mixer,
      actions,
      currentAnim: null,
      active: false,
      dead: false,
      isBiomePatrol: false,
      archetype: ARCHETYPES[modelKey] || ARCHETYPES.shambler,
      archetypeKey: modelKey,
      hp: 3,
      maxHp: 3,
      hitTimer: 0,
      flashTimer: 0,
      whipTimer: 0,
      whipSide: 1,
      spawnAnim: 0,
      deadTimer: 0,
      attackHitDone: false,
      lastAttackPhase: 0,
      alerted: false,
      animSeed: id * 1.73 + Math.random() * 6.28,
      speedJitter: 0.92 + Math.random() * 0.16,
      wetSteps: 0,
      stepPrintTimer: 0.4,
      stepFootSide: 1,
      knockVel: new THREE.Vector3(),
      lastCheckX: 0,
      lastCheckZ: 0,
      stuckCheckTimer: 0.45,
      detourTimer: 0,
      detourSide: id % 2 === 0 ? 1 : -1,
      splashTimer: Math.random() * 0.4,
    };
  }

  /**
   * Procedural secondary skeletal animation layer per zombie:
   * - Eerie uneven head-tilt & occasional sudden twitch (randomized per zombie!)
   * - Snarling jaw snap when attacking or sprinting as a Runner
   * - Aggressive forward hunch on Runners, weighty stomping roll on Brutes
   * - Directional shoulder/head twist on bullet hit!
   */
  _applySecondaryBones(z, nowSec, isAttacking, whipAmt) {
    const b = z.bones;
    if (!b) return;
    const t = nowSec + z.animSeed;

    // Occasional eerie undead head twitch (short sharp burst every few seconds)
    const twitchTrig = Math.sin(t * 2.3) * Math.sin(t * 5.7);
    const twitch = twitchTrig > 0.86 ? (twitchTrig - 0.86) * 2.4 : 0;

    if (b.chest) {
      const runnerHunch = z.archetypeKey === "runner" ? 0.24 : 0.0;
      const bruteRoll = z.archetypeKey === "brute" ? Math.sin(t * 4.2) * 0.14 : Math.sin(t * 3.1) * 0.05;
      _zEuler.set(runnerHunch - 0.34 * whipAmt, 0.32 * z.whipSide * whipAmt, bruteRoll);
      b.chest.quaternion.multiply(_zQuat.setFromEuler(_zEuler));
    }

    if (b.head) {
      const eerieTilt = Math.sin(z.animSeed) * 0.18 + twitch * (z.id % 2 === 0 ? 1 : -1);
      const bob = Math.sin(t * 3.6) * 0.06;
      _zEuler.set(bob - 0.38 * whipAmt, -0.28 * z.whipSide * whipAmt + twitch * 0.6, eerieTilt);
      b.head.quaternion.multiply(_zQuat.setFromEuler(_zEuler));
    }

    if (b.jaw) {
      const snarl = isAttacking
        ? 0.48 + 0.16 * Math.sin(t * 14.0)
        : z.archetypeKey === "runner" || z.alerted
          ? 0.22 + 0.10 * Math.sin(t * 8.0)
          : 0.06 + 0.05 * Math.sin(t * 3.0);
      _zEuler.set(snarl, 0, 0);
      b.jaw.quaternion.multiply(_zQuat.setFromEuler(_zEuler));
    }
  }

  _resolveClipName(z, logicalName) {
    // Map logical animation states cleanly onto Valle Morta's 9-clip library (with legacy fallback!)
    if (z.actions[logicalName]) return logicalName;
    if (logicalName === "Shamble") return z.actions.Walk ? "Walk" : "Idle";
    if (logicalName === "Hit") return z.actions.HitBody ? "HitBody" : "Hit";
    if (logicalName === "Fall") return z.actions.DeathBack ? "DeathBack" : "Fall";
    return Object.keys(z.actions)[0];
  }

  _setAnim(z, name, fadeSec = 0.2, forceRestart = false, randomPhase = false) {
    const resolved = this._resolveClipName(z, name);
    const next = z.actions[resolved];
    if (!next) return;
    if (z.currentAnim === resolved && !forceRestart) return;
    const prev = z.currentAnim ? z.actions[z.currentAnim] : null;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (randomPhase) {
      next.time = Math.random() * next.getClip().duration;
    }
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fadeSec, false);
    }
    z.currentAnim = resolved;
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

  _findSpawnPoint(playerPos, zoneOverride = null) {
    const zone = zoneOverride || MISSION_ZONES[this.currentZoneIdx] || MISSION_ZONES[0];
    const candidates = zone?.spawns || SPAWN_POINTS;
    let best = candidates[0];
    let bestScore = -1e9;
    for (const sp of candidates) {
      const dPlayer = Math.hypot(sp.x - playerPos.x, sp.z - playerPos.z);
      let minZombieDist = 99;
      for (const z of this.pool) {
        if (!z.active || z.dead) continue;
        const dz = Math.hypot(sp.x - z.root.position.x, sp.z - z.root.position.z);
        if (dz < minZombieDist) minZombieDist = dz;
      }
      const distPenalty = dPlayer < 3.6 ? -10 : 0;
      const score = Math.min(dPlayer, 10) + Math.min(minZombieDist, 4) * 2.5 + distPenalty + Math.random() * 2.0;
      if (score > bestScore) {
        bestScore = score;
        best = sp;
      }
    }
    return best;
  }

  spawnOne(archetypeKey, playerPos, explicitPos = null) {
    // Match the exact sculpted GLB archetype pool slot (Shambler / Runner / Brute) first!
    let slot = this.pool.find((z) => !z.active && z.modelKey === archetypeKey);
    if (!slot) slot = this.pool.find((z) => !z.active);
    if (!slot) return null;

    const arch = ARCHETYPES[archetypeKey] || ARCHETYPES.shambler;
    const sp = explicitPos || this._findSpawnPoint(playerPos);

    slot.active = true;
    slot.dead = false;
    slot.isBiomePatrol = false;
    slot.archetype = arch;
    slot.archetypeKey = archetypeKey;
    slot.hp = arch.hp;
    slot.maxHp = arch.hp;
    slot.hitTimer = 0;
    slot.flashTimer = 0;
    slot.whipTimer = 0;
    slot.whipSide = 1;
    slot.spawnAnim = 0.42; // smooth rising emerge-from-shadow spawn!
    slot.deadTimer = 0;
    slot.attackHitDone = false;
    slot.lastAttackPhase = 0;
    slot.alerted = archetypeKey === "runner";
    slot.knockVel.set(0, 0, 0);
    slot.detourTimer = 0;
    slot.stuckCheckTimer = 0.5;
    slot.root.visible = true;
    slot.root.scale.setScalar(arch.scale * 0.45);
    slot.root.position.set(
      sp.x + (Math.random() - 0.5) * 0.4,
      -0.32,
      sp.z + (Math.random() - 0.5) * 0.4
    );
    this.resolveMovement(slot.root.position, 0, 0, 0.42 * arch.scale);
    slot.root.rotation.set(0, Math.atan2(playerPos.x - slot.root.position.x, playerPos.z - slot.root.position.z), 0);
    slot.lastCheckX = slot.root.position.x;
    slot.lastCheckZ = slot.root.position.z;

    for (const m of slot.materials) {
      if (m.emissive) m.emissive.setRGB(0, 0, 0);
    }
    slot.wetSteps = 0;

    // CRITICAL: stopAllAction() clears any previously clamped Death/Hit clip weights!
    slot.mixer.stopAllAction();

    // Ensure non-Death/Hit clips loop cleanly when reused from pool
    for (const [cname, act] of Object.entries(slot.actions)) {
      act.enabled = true;
      act.setEffectiveWeight(1);
      const isOnce =
        cname === "Fall" ||
        cname === "Hit" ||
        cname.startsWith("Death") ||
        cname.startsWith("Hit");
      act.setLoop(isOnce ? THREE.LoopOnce : THREE.LoopRepeat, isOnce ? 1 : Infinity);
      act.clampWhenFinished = isOnce;
    }

    slot.currentAnim = null;
    this._setAnim(slot, archetypeKey === "runner" ? "Sprint" : "Walk", 0.0, true, true);
    slot.mixer.update(0);
    this._updateHPBar(slot);
    return slot;
  }

  startZone(zoneIdx, playerPos = { x: -40.5, z: 1.2 }) {
    const zone = MISSION_ZONES[zoneIdx];
    if (!zone) return;
    this.currentZoneIdx = zoneIdx;
    this.wave = zone.number;
    this.zonePhase = "combat";
    this.missionComplete = false;
    this.zoneTotalEnemies = zone.enemies.length;
    this.pendingSpawns = [...zone.enemies];

    for (let k = 0; k < zone.initialBurst && this.pendingSpawns.length > 0; k++) {
      const type = this.pendingSpawns.shift();
      const sp = zone.spawns[k % zone.spawns.length];
      const z = this.spawnOne(type, playerPos, sp);
      if (z && zoneIdx >= 2) z.alerted = true;
    }
    this.spawnTimer = 1.65;
    if (this.onZoneStarted) this.onZoneStarted(zone);
    if (this.onWaveChange) this.onWaveChange(this.wave, false);
  }

  startWave(waveNum, playerPos = { x: -40.5, z: 1.2 }) {
    this.startZone(Math.max(0, Math.min(MISSION_ZONES.length - 1, waveNum - 1)), playerPos);
  }

  spawnExtraSwarm(count, playerPos) {
    const types = ["shambler", "runner", "shambler", "runner", "brute"];
    // Spawn extra stress-test enemies inside the player's current physical zone!
    const physZone =
      MISSION_ZONES.find((z) => playerPos.x >= z.minX && playerPos.x <= z.maxX) ||
      MISSION_ZONES[this.currentZoneIdx];
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const sp = this._findSpawnPoint(playerPos, physZone);
      const z = this.spawnOne(types[i % types.length], playerPos, sp);
      if (z) {
        z.alerted = true;
        spawned++;
      }
    }
    return spawned;
  }

  restartMission(playerPos = { x: -40.5, z: 1.2 }) {
    this.manualPreview = false;
    this.totalKills = 0;
    this.missionComplete = false;
    this.pendingSpawns.length = 0;
    if (this.warehouse.resetGates) this.warehouse.resetGates();
    if (this.warehouse.setExtractionReady) this.warehouse.setExtractionReady(false);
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
    this.startZone(0, playerPos);
  }

  resetToWave1(playerPos) {
    this.restartMission(playerPos);
  }

  getMissionState(playerPos) {
    const zone = MISSION_ZONES[this.currentZoneIdx] || MISSION_ZONES[0];
    const remaining = this.getActiveAliveCount() + this.pendingSpawns.length;
    let objectiveText = "";
    let waypoint = zone.gateWaypoint;

    if (this.zonePhase === "complete") {
      objectiveText = "EXTRACTION COMPLETE!";
      waypoint = this.warehouse.extractionPos;
    } else if (this.zonePhase === "extract") {
      objectiveText = "BOARD EXTRACTION BOAT ON EAST PIER";
      waypoint = this.warehouse.extractionPos;
    } else if (this.zonePhase === "advance") {
      objectiveText = zone.nextObjective;
      waypoint = zone.gateWaypoint;
    } else {
      objectiveText = `Clear ${zone.name} (${remaining} hostiles left)`;
      // Point toward nearest living zombie in combat, or zone center while reinforcements spawn
      const nearest = this.getNearestLivingPosition(playerPos);
      waypoint = nearest
        ? { x: nearest.x, z: nearest.z }
        : { x: (zone.minX + zone.maxX) * 0.5, z: 0 };
    }

    return {
      zoneIndex: this.currentZoneIdx,
      zoneNumber: zone.number,
      totalZones: MISSION_ZONES.length,
      zoneName: zone.name,
      phase: this.zonePhase,
      remaining,
      objectiveText,
      waypoint,
      extractionReady: this.zonePhase === "extract",
      missionComplete: this.missionComplete,
    };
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
        z.attackHitDone = false;
        this._setAnim(z, "Hit", 0.1, true);
      }
    }
  }

  setAlbedoEnabled(v) {
    this.albedoEnabled = v;
  }

  setManualPreview(clipName) {
    this.manualPreview = true;
    this.previewClip = clipName;
    for (const z of this.pool) {
      if (!z.active || z.dead) continue;
      z.spawnAnim = 0;
      z.root.position.y = 0;
      z.root.scale.setScalar(z.archetype.scale);
      z.mixer.stopAllAction();
      z.currentAnim = null;
      const resolved = this._resolveClipName(z, clipName);
      const act = z.actions[resolved];
      if (act) {
        act.enabled = true;
        const isOnce = resolved === "Fall" || resolved.startsWith("Death");
        act.setLoop(isOnce ? THREE.LoopOnce : THREE.LoopRepeat, isOnce ? 1 : Infinity);
        act.clampWhenFinished = isOnce;
      }
      this._setAnim(z, resolved, 0.0, true);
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
        const isOnce =
          cname === "Fall" ||
          cname === "Hit" ||
          cname.startsWith("Death") ||
          cname.startsWith("Hit");
        act.setLoop(isOnce ? THREE.LoopOnce : THREE.LoopRepeat, isOnce ? 1 : Infinity);
        act.clampWhenFinished = isOnce;
      }
      this._setAnim(z, "Walk", 0.0, true, true);
      z.mixer.update(0);
    }
  }

  getActiveAliveCount(excludeBiomePatrols = false) {
    let n = 0;
    for (const z of this.pool) {
      if (z.active && !z.dead && (!excludeBiomePatrols || !z.isBiomePatrol)) n++;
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
    z.whipTimer = 0.28;
    // Compute directional hit side (left vs right shoulder twist!)
    const zRightX = Math.cos(z.root.rotation.y);
    const zRightZ = -Math.sin(z.root.rotation.y);
    const sideDot = forward.x * zRightX + forward.z * zRightZ;
    z.whipSide = sideDot >= 0 ? 1 : -1;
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
      const deathClip = Math.random() < 0.55 ? "DeathBack" : "DeathFront";
      this._setAnim(z, z.actions[deathClip] ? deathClip : "Fall", 0.12, true);
    } else {
      z.hitTimer = 0.42 * z.archetype.knockResist;
      z.attackHitDone = false;
      const hitClip = damage >= 2 && z.actions.HitHead ? "HitHead" : "HitBody";
      this._setAnim(z, z.actions[hitClip] ? hitClip : "Hit", 0.08, true);
    }
    this._updateHPBar(z);
    return { killed: isKill };
  }

  update(dt, { aiEnabled, playerPos, playerDowned, camera, dripsEnabled }) {
    // 1. Zone-Gated Mission Director (Clear zone -> Unlock security gate -> Advance to next zone -> Extract!)
    if (aiEnabled && !this.manualPreview && !this.missionComplete) {
      const zone = MISSION_ZONES[this.currentZoneIdx];
      if (this.zonePhase === "combat") {
        if (this.pendingSpawns.length > 0) {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            const type = this.pendingSpawns.shift();
            const z = this.spawnOne(type, playerPos);
            if (z) z.alerted = true;
            this.spawnTimer = 1.45;
          }
        } else if (this.getActiveAliveCount(true) === 0) {
          // Current Zone Cleared! Unlock the security gate (or activate the Extraction Boat!)
          if (zone.gateIndex >= 0) {
            this.zonePhase = "advance";
            if (this.warehouse.unlockGate) this.warehouse.unlockGate(zone.gateIndex);
          } else {
            this.zonePhase = "extract";
            if (this.warehouse.setExtractionReady) this.warehouse.setExtractionReady(true);
          }
          if (this.onZoneCleared) this.onZoneCleared(zone);
          if (this.onWaveChange) this.onWaveChange(zone.number, true);
        }
      } else if (this.zonePhase === "advance") {
        const nextZone = MISSION_ZONES[this.currentZoneIdx + 1];
        if (nextZone && playerPos.x >= nextZone.triggerX) {
          this.startZone(this.currentZoneIdx + 1, playerPos);
        }
      } else if (this.zonePhase === "extract") {
        const ep = this.warehouse.extractionPos;
        if (ep && Math.hypot(playerPos.x - ep.x, playerPos.z - ep.z) <= ep.radius) {
          this.zonePhase = "complete";
          this.missionComplete = true;
          if (this.onMissionComplete) this.onMissionComplete();
        }
      }
      // Cleanly recycle distant open-world biome patrol zombies (>48m away) so pool stays fresh for Harbor sectors!
      for (const z of this.pool) {
        if (z.active && !z.dead && z.isBiomePatrol) {
          const dFar = Math.hypot(z.root.position.x - playerPos.x, z.root.position.z - playerPos.z);
          if (dFar > 48.0) {
            z.mixer.stopAllAction();
            z.currentAnim = null;
            z.active = false;
            z.isBiomePatrol = false;
            z.root.visible = false;
            z.hpGroup.visible = false;
          }
        }
      }

      // Open-World Biome Patrols when exploring Harborview Town, Blackwood Forest & Frostpeak Snowlands!
      if (playerPos.z < -13.0) {
        this.biomePatrolTimer -= dt;
        if (this.biomePatrolTimer <= 0) {
          let nearbyCount = 0;
          for (const z of this.pool) {
            if (z.active && !z.dead && Math.hypot(z.root.position.x - playerPos.x, z.root.position.z - playerPos.z) < 28) {
              nearbyCount++;
            }
          }
          if (nearbyCount < 3) {
            const ang = Math.random() * Math.PI * 2;
            const dist = 13.5 + Math.random() * 6.5;
            const sx = THREE.MathUtils.clamp(playerPos.x + Math.cos(ang) * dist, -70, 50);
            const sz = THREE.MathUtils.clamp(playerPos.z + Math.sin(ang) * dist, -92, -13.0);
            const isSnow = sz < -39 && sx > -6;
            const isForest = sz < -39 && sx <= -6;
            const type = isSnow
              ? Math.random() < 0.35 ? "brute" : "shambler"
              : isForest
                ? Math.random() < 0.55 ? "runner" : "shambler"
                : Math.random() < 0.35 ? "runner" : "shambler";
            const spawned = this.spawnOne(type, playerPos, { x: sx, z: sz });
            if (spawned) {
              spawned.isBiomePatrol = true;
              spawned.alerted = true;
            }
          }
          this.biomePatrolTimer = 4.2;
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

    const nowSec = performance.now() * 0.001;

    // 2. Per-Zombie Update (Archetype Gait + Secondary Bone Motion + Synced Claw Swings + Boids)
    for (const z of this.pool) {
      if (!z.active) continue;

      // Smooth emerge-from-shadow spawn entrance
      if (z.spawnAnim > 0) {
        z.spawnAnim = Math.max(0, z.spawnAnim - dt);
        const st = 1.0 - z.spawnAnim / 0.45;
        const ease = 1.0 - Math.pow(1.0 - st, 3);
        z.root.scale.setScalar(z.archetype.scale * (0.4 + 0.6 * ease));
        z.root.position.y = -0.35 * (1.0 - ease);
      }

      // Hit emissive flash decay
      if (z.flashTimer > 0) {
        z.flashTimer = Math.max(0, z.flashTimer - dt);
        const t = z.flashTimer / 0.11;
        for (const m of z.materials) {
          if (m.emissive) m.emissive.setRGB(1.1 * t, 0.18 * t, 0.12 * t);
        }
      }

      // Procedural directional upper-body whip-back
      let whipAmt = 0;
      if (z.whipTimer > 0) {
        z.whipTimer = Math.max(0, z.whipTimer - dt);
        const w = z.whipTimer / 0.28;
        whipAmt = Math.sin(w * Math.PI);
        z.root.rotation.x = -0.26 * whipAmt;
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
      let isAttackingNow = false;

      // Staggered from bullet hit
      if (z.hitTimer > 0) {
        z.hitTimer -= dt;
        this.resolveMovement(z.root.position, z.knockVel.x * dt, z.knockVel.z * dt, 0.40);
        z.knockVel.multiplyScalar(Math.exp(-7.5 * dt));
        z.mixer.update(dt);
        this._applySecondaryBones(z, nowSec, false, whipAmt);
        if (z.hpGroup.visible) z.hpGroup.lookAt(camera.position);
        continue;
      }

      const zx = z.root.position.x;
      const zz = z.root.position.z;
      const toPx = playerPos.x - zx;
      const toPz = playerPos.z - zz;
      const distToPlayer = Math.hypot(toPx, toPz);

      const targetYaw = Math.atan2(toPx, toPz);
      let diff = targetYaw - z.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      z.root.rotation.y += diff * Math.min(1, dt * 5.8);

      // Melee Attack synchronized directly to the Attack clip's actual claw-swipe apex (~46%)!
      if (!playerDowned && distToPlayer <= z.archetype.attackRange && attackersThisFrame < 3) {
        attackersThisFrame++;
        isAttackingNow = true;
        this._setAnim(z, "Attack", 0.16);
        const act = z.actions.Attack;
        if (act) {
          const atkSpeed =
            z.archetypeKey === "runner" ? 1.28 : z.archetypeKey === "brute" ? 0.82 : 1.04;
          act.setEffectiveTimeScale(atkSpeed);
          const dur = act.getClip().duration || 1.333;
          const phase = (act.time % dur) / dur;
          if (phase < z.lastAttackPhase) z.attackHitDone = false; // new swing loop started
          if (!z.attackHitDone && phase >= 0.44 && phase <= 0.68) {
            z.attackHitDone = true;
            if (this.onPlayerHit) this.onPlayerHit(z.archetype.damage, z.root.position);
          }
          z.lastAttackPhase = phase;
        }
      } else {
        z.attackHitDone = false;
        z.lastAttackPhase = 0;

        // Smart Multi-Sector Gate Funneling ONLY inside the Harbor/Warehouse strip (z > -9.5)!
        // In open-world Town/Forest/Snowlands (z <= -9.5), zombies chase directly with Boids + tangent obstacle detour!
        let goalX = playerPos.x;
        let goalZ = playerPos.z;
        const gateXs = [-26.0, -11.0, 11.0, 28.0];
        let funneled = false;
        if (zz > -9.5 && playerPos.z > -9.5) {
          for (const gx of gateXs) {
            if ((zx < gx - 0.35 && playerPos.x > gx + 0.35) || (zx > gx + 0.35 && playerPos.x < gx - 0.35)) {
              if (Math.abs(zz) > 2.0 || Math.abs(playerPos.z) > 2.0) {
                goalX = gx;
                goalZ = THREE.MathUtils.clamp(playerPos.z, -1.6, 1.6);
                funneled = true;
                break;
              }
            }
          }
        }
        if (!funneled && aliveCount > 1 && distToPlayer > 1.9 && distToPlayer < 6.5) {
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

        // Boids Separation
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

        // Anti-Stuck Obstacle Tangent Detour
        z.stuckCheckTimer -= dt;
        if (z.stuckCheckTimer <= 0) {
          const moved = Math.hypot(zx - z.lastCheckX, zz - z.lastCheckZ);
          if (moved < 0.12 && distToPlayer > 2.2) {
            z.detourTimer = 1.0;
            if (Math.random() < 0.35) z.detourSide *= -1;
          }
          z.lastCheckX = zx;
          z.lastCheckZ = zz;
          z.stuckCheckTimer = 0.45;
        }

        if (z.detourTimer > 0) {
          z.detourTimer -= dt;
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
        // Distinct gait clips across our 3 sculpted zombie archetypes: Sprint for Runners, Run/Walk for Shamblers & Brutes!
        const clipName =
          z.archetypeKey === "runner"
            ? isAggressive ? "Sprint" : "Run"
            : isAggressive ? "Run" : "Walk";
        this._setAnim(z, clipName, 0.22);

        const gaitAct = z.actions[this._resolveClipName(z, clipName)];
        if (gaitAct) {
          const baseScale =
            z.archetypeKey === "runner"
              ? 1.12
              : z.archetypeKey === "brute"
                ? 0.86
                : isAggressive
                  ? 1.02
                  : 0.88;
          gaitAct.setEffectiveTimeScale(baseScale * z.speedJitter);
        }

        this.resolveMovement(z.root.position, moveX * speed * dt, moveZ * speed * dt, 0.38 * z.archetype.scale);

        // Puddle footstep ripples + wet glossy bootprints trailing out of puddles!
        z.splashTimer -= dt;
        let inPuddle = false;
        for (const p of this.warehouse.puddles) {
          if (Math.hypot(z.root.position.x - p.x, z.root.position.z - p.z) < p.r) {
            inPuddle = true;
            z.wetSteps = 4;
            if (dripsEnabled && z.splashTimer <= 0) {
              this.warehouse.spawnRipple(z.root.position.x, z.root.position.z, 3.8);
              z.splashTimer = 0.65 + Math.random() * 0.3;
            }
            break;
          }
        }
        if (!inPuddle && z.wetSteps > 0) {
          z.stepPrintTimer -= dt;
          if (z.stepPrintTimer <= 0 && this.warehouse.spawnFootprint) {
            z.stepFootSide *= -1;
            this.warehouse.spawnFootprint(
              z.root.position.x,
              z.root.position.z,
              z.root.rotation.y,
              0.12 * z.stepFootSide
            );
            z.wetSteps--;
            z.stepPrintTimer = 0.48;
          }
        }
      }

      z.mixer.update(dt);
      this._applySecondaryBones(z, nowSec, isAttackingNow, whipAmt);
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
