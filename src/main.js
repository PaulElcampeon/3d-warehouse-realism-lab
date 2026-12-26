import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

import { PBRMaterialRegistry, loadWaterAssets } from "./textures.js";
import {
  buildWarehouse,
  buildWarehouseEnvMap,
  createVolumetricBeamMaterial,
} from "./warehouse.js";
import { buildProceduralBiomes } from "./biomes.js";
import { ZombieSwarmManager, MAX_SWARM_POOL, MISSION_ZONES } from "./swarm.js";
import { VOCABULARY } from "./vocab.js";
import { sound } from "./audio.js";

// ─── Analytical 2-Bone Arm IK Solver (World-Space Delta Quaternions) ─────────
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBDes = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vTar = new THREE.Vector3();
const _qDelta = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qLocalDelta = new THREE.Quaternion();

function applyWorldDeltaToBone(bone, worldDeltaQuat) {
  bone.parent.getWorldQuaternion(_qParent);
  _qParentInv.copy(_qParent).invert();
  _qLocalDelta.copy(_qParentInv).multiply(worldDeltaQuat).multiply(_qParent);
  bone.quaternion.premultiply(_qLocalDelta);
  bone.updateMatrixWorld(true);
}

function solveTwoBoneIK(upperBone, lowerBone, handBone, targetWorld, poleWorld) {
  if (!upperBone || !lowerBone || !handBone) return;

  upperBone.getWorldPosition(_vA);
  lowerBone.getWorldPosition(_vB);
  handBone.getWorldPosition(_vC);

  const l1 = _vA.distanceTo(_vB);
  const l2 = _vB.distanceTo(_vC);
  if (l1 < 0.001 || l2 < 0.001) return;

  const rawDist = _vA.distanceTo(targetWorld);
  const d = THREE.MathUtils.clamp(rawDist, Math.abs(l1 - l2) + 0.015, l1 + l2 - 0.008);

  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const angleA = Math.acos(cosA);

  _vDir.copy(targetWorld).sub(_vA).normalize();
  _vPole.copy(poleWorld).sub(_vA);
  _vPole.addScaledVector(_vDir, -_vPole.dot(_vDir));
  if (_vPole.lengthSq() < 1e-6) _vPole.set(0, -1, 0);
  else _vPole.normalize();

  _vBDes
    .copy(_vA)
    .addScaledVector(_vDir, l1 * Math.cos(angleA))
    .addScaledVector(_vPole, l1 * Math.sin(angleA));

  _vCur.copy(_vB).sub(_vA).normalize();
  _vTar.copy(_vBDes).sub(_vA).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vTar);
  applyWorldDeltaToBone(upperBone, _qDelta);

  lowerBone.getWorldPosition(_vB);
  handBone.getWorldPosition(_vC);
  _vCur.copy(_vC).sub(_vB).normalize();
  _vTar.copy(targetWorld).sub(_vB).normalize();
  _qDelta.setFromUnitVectors(_vCur, _vTar);
  applyWorldDeltaToBone(lowerBone, _qDelta);
}

function createBloodDecalTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 46);
  g.addColorStop(0, "rgba(75, 4, 6, 0.92)");
  g.addColorStop(0.55, "rgba(55, 3, 5, 0.72)");
  g.addColorStop(1, "rgba(40, 2, 4, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.25;
    const dist = 24 + (i * 19) % 32;
    const r = 3 + (i * 7) % 8;
    ctx.fillStyle = "rgba(65, 4, 6, 0.78)";
    ctx.beginPath();
    ctx.arc(64 + Math.cos(a) * dist, 64 + Math.sin(a) * dist, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ─── Renderer & Scene Setup (Adaptive Desktop / Mobile GPU Profile) ─────────
const isTouchDevice =
  window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
const isMobile = isTouchDevice || window.innerWidth <= 920;

const canvas = document.getElementById("scene-canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080b0e);
const sceneFog = new THREE.FogExp2(0x0a0e13, 0.017);
scene.fog = sceneFog;

let envMap = buildWarehouseEnvMap(renderer);
scene.environment = envMap;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 140);
camera.position.set(-39.0, 21.5, 5.2);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.07;
orbit.maxPolarAngle = Math.PI / 2 - 0.06;
orbit.minDistance = 2.0;
orbit.maxDistance = 40;
orbit.target.set(0.0, 0.9, -0.2);
orbit.enabled = false;

let cameraMode = "topdown";
let topDownZoom = 21.5;

// Post-processing Pipeline
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
gtaoPass.output = GTAOPass.OUTPUT.Default;
gtaoPass.updateGtaoMaterial({
  radius: 0.42,
  distanceExponent: 1.6,
  thickness: 0.85,
  scale: 1.15,
  samples: 8,
});
gtaoPass.blendIntensity = 0.78;
composer.addPass(gtaoPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.26,
  0.40,
  1.35
);
// Sanitize NaN / Infinity and clamp HDR peaks BEFORE Bloom mip blurs (prevents FP16 black-square explosions on shot!)
if (bloomPass.materialHighPassFilter?.fragmentShader) {
  bloomPass.materialHighPassFilter.fragmentShader =
    bloomPass.materialHighPassFilter.fragmentShader.replace(
      "vec4 texel = texture2D( tDiffuse, vUv );",
      `vec4 texel = texture2D( tDiffuse, vUv );
      if (isnan(texel.r) || isinf(texel.r)) texel.r = 0.0;
      if (isnan(texel.g) || isinf(texel.g)) texel.g = 0.0;
      if (isnan(texel.b) || isinf(texel.b)) texel.b = 0.0;
      texel.rgb = clamp(texel.rgb, 0.0, 10.0);`
    );
}
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// Cinematic Film Finishing Pass: Adaptive 5-Tap Micro-Sharpen, Split-Tone, Vignette, Film Grain & Hit Chromatic Aberration!
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromatic: { value: 0.0012 },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uChromatic;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float rand(vec2 co) {
      vec3 p3 = fract(vec3(co.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 safeSample(vec2 uv) {
      vec3 c = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
      if (isnan(c.r) || isinf(c.r)) c.r = 0.0;
      if (isnan(c.g) || isinf(c.g)) c.g = 0.0;
      if (isnan(c.b) || isinf(c.b)) c.b = 0.0;
      return clamp(c, 0.0, 1.0);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Subtle radial edge chromatic aberration (spikes dynamically on zombie hit!)
      vec2 offset = centered * dist * uChromatic;
      vec3 col = vec3(
        safeSample(vUv + offset).r,
        safeSample(vUv).g,
        safeSample(vUv - offset).b
      );

      // Subtle 5-tap micro-contrast unsharp mask (makes 2K concrete cracks, timber planks & armor pop!)
      vec2 px = 1.0 / max(uResolution, vec2(1.0));
      vec3 blur = (
        safeSample(vUv + vec2(px.x, 0.0)) +
        safeSample(vUv - vec2(px.x, 0.0)) +
        safeSample(vUv + vec2(0.0, px.y)) +
        safeSample(vUv - vec2(0.0, px.y))
      ) * 0.25;
      col += (col - blur) * 0.22;

      // Subtle cinematic split-tone: deep cool steel-teal shadows, warm amber highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.93, 0.99, 1.05);
      vec3 highTint   = vec3(1.05, 1.00, 0.93);
      col *= mix(shadowTint, highTint, smoothstep(0.16, 0.78, lum));

      // Gentle S-curve contrast boost
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

      // Filmic lens vignette framing the dark warehouse edges
      float vig = smoothstep(0.96, 0.36, dist);
      col *= mix(0.66, 1.0, vig);

      // Ultra-fine animated analog film grain (highp-safe hash, zero mobile artifacts!)
      float grain = (rand(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5) * 0.022;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};
const filmGradePass = new ShaderPass(CinematicGradeShader);
composer.addPass(filmGradePass);

// ─── Realism State ───────────────────────────────────────────────────────────
const state = {
  scanned: true,
  albedo: true,
  normal: true,
  roughness: true,
  metallic: true,
  ao: true,
  shadows: true,
  ibl: true,
  overhead: true,
  flashlight: true,
  emergency: true,
  fog: true,
  puddles: true,
  planarReflect: !isMobile,
  drips: true,
  wetness: true,
  gtao: !isMobile,
  tonemapping: true,
  bloom: !isMobile,
  filmGrade: !isMobile,
  autoShot: true,
  zombieAI: true,
  normalScale: 1.2,
  exposure: 1.05,
};

const maxAniso = renderer.capabilities.getMaxAnisotropy();
const pbr = new PBRMaterialRegistry(maxAniso, isMobile);
const { waterNormal, puddleMask } = loadWaterAssets(maxAniso, isMobile);
const gltfLoader = new GLTFLoader();
const rgbeLoader = new RGBELoader();

const loadGLB = (url) =>
  new Promise((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject));
const loadHDR = (url) =>
  new Promise((resolve, reject) => rgbeLoader.load(url, resolve, undefined, reject));

async function init() {
  const [
    hdrTex,
    soldierGLTF,
    zombieShamblerGLTF,
    zombieRunnerGLTF,
    zombieBruteGLTF,
    gunGLTF,
    crateGLTF,
    palletGLTF,
    lampGLTF,
    valveGLTF,
    sconceGLTF,
    debrisGLTF,
    phBarrelGLTF,
    phCrateGLTF,
    phWetSignGLTF,
    phAmmoGLTF,
    rackShelfGLTF,
    breakerBoxGLTF,
    hardhatGLTF,
    shippingContainerGLTF,
    dockBollardGLTF,
    dockLampGLTF,
    dockBargeGLTF,
  ] = await Promise.all([
    loadHDR("/textures/hdri/warehouse.hdr").catch(() => null),
    loadGLB("/models/soldier_online.glb"),
    loadGLB("/models/zombie_shambler.glb"),
    loadGLB("/models/zombie_runner.glb"),
    loadGLB("/models/zombie_brute.glb"),
    loadGLB("/models/gun_online.glb"),
    loadGLB("/models/crate.glb"),
    loadGLB("/models/pallet.glb"),
    loadGLB("/models/lamp_fixture.glb"),
    loadGLB("/models/pipe_valve.glb"),
    loadGLB("/models/emergency_sconce.glb"),
    loadGLB("/models/debris.glb"),
    loadGLB("/models/ph_barrel.glb"),
    loadGLB("/models/ph_crate.glb"),
    loadGLB("/models/ph_wet_sign.glb"),
    loadGLB("/models/ph_ammo_box.glb"),
    loadGLB("/models/rack_shelf.glb"),
    loadGLB("/models/breaker_box.glb"),
    loadGLB("/models/hardhat.glb"),
    loadGLB("/models/shipping_container.glb"),
    loadGLB("/models/dock_bollard.glb"),
    loadGLB("/models/dock_lamp.glb"),
    loadGLB("/models/dock_barge.glb"),
  ]);

  if (hdrTex) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envMap = pmrem.fromEquirectangular(hdrTex).texture;
    hdrTex.dispose();
    pmrem.dispose();
    scene.environment = state.ibl ? envMap : null;
  }

  const warehouse = buildWarehouse({
    scene,
    pbr,
    waterNormal,
    puddleMask,
    isMobile,
    loadedProps: {
      crate: crateGLTF.scene,
      pallet: palletGLTF.scene,
      lampFixture: lampGLTF.scene,
      pipeValve: valveGLTF.scene,
      emergencySconce: sconceGLTF.scene,
      debris: debrisGLTF.scene,
      phBarrel: phBarrelGLTF.scene,
      phCrate: phCrateGLTF.scene,
      phWetSign: phWetSignGLTF.scene,
      phAmmoBox: phAmmoGLTF.scene,
      rackShelf: rackShelfGLTF.scene,
      breakerBox: breakerBoxGLTF.scene,
      shippingContainer: shippingContainerGLTF.scene,
      dockBollard: dockBollardGLTF.scene,
      dockLamp: dockLampGLTF.scene,
      dockBarge: dockBargeGLTF.scene,
    },
  });

  // Procedural Multi-Biome Open World: Harborview Town, Blackwood Pine Forest & Frostpeak Snowlands!
  const biomes = buildProceduralBiomes({
    scene,
    pbr,
    warehouse,
    isMobile,
    loadedProps: {
      phBarrel: phBarrelGLTF.scene,
    },
  });

  // Smooth Circle-vs-AABB collision + 3-zone Warehouse -> Dock Apron -> Harbor Pier clamping!
  function resolveMovement(pos, dx, dz, radius = 0.42) {
    pos.x += dx;
    pos.z += dz;
    warehouse.clampPlayablePosition(pos, radius);

    let nx = pos.x;
    let nz = pos.z;

    for (const c of warehouse.colliders) {
      const closestX = THREE.MathUtils.clamp(nx, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(nz, c.minZ, c.maxZ);
      const diffX = nx - closestX;
      const diffZ = nz - closestZ;
      const distSq = diffX * diffX + diffZ * diffZ;
      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          nx += (diffX / dist) * push;
          nz += (diffZ / dist) * push;
        } else {
          const penLeft = nx + radius - c.minX;
          const penRight = c.maxX - (nx - radius);
          const penTop = nz + radius - c.minZ;
          const penBot = c.maxZ - (nz - radius);
          const minPen = Math.min(penLeft, penRight, penTop, penBot);
          if (minPen === penLeft) nx -= penLeft;
          else if (minPen === penRight) nx += penRight;
          else if (minPen === penTop) nz -= penTop;
          else nz += penBot;
        }
      }
    }
    pos.x = nx;
    pos.z = nz;
    warehouse.clampPlayablePosition(pos, radius);
  }

  // ─── 1. Online Skinned Soldier + Two-Handed 2-Bone IK Rifle Stance ─────────
  const operator = new THREE.Group();
  operator.position.set(-40.5, 0, 1.2);
  operator.rotation.y = Math.PI * 0.5;
  scene.add(operator);

  const soldierMaterials = [];
  const soldierModel = soldierGLTF.scene;
  soldierModel.rotation.y = Math.PI;
  soldierModel.scale.setScalar(1.06);
  soldierModel.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
      c.frustumCulled = false;
      // Gritty weathered spec-ops armor tone + subtle NVG green visor glint
      if (c.material?.name?.includes("Visor")) {
        c.material.emissive = new THREE.Color(0x0b4a26);
        c.material.emissiveIntensity = 0.85;
      } else if (c.material?.color) {
        c.material.color.setHex(0xb8b2a2);
      }
      pbr.registerModelMaterial(c.material);
      if (c.material?.emissive) soldierMaterials.push(c.material);
    }
  });
  operator.add(soldierModel);

  const bSpine        = soldierModel.getObjectByName("mixamorigSpine");
  const bSpine1       = soldierModel.getObjectByName("mixamorigSpine1");
  const bSpine2       = soldierModel.getObjectByName("mixamorigSpine2");
  const bHead         = soldierModel.getObjectByName("mixamorigHead");
  const bRightArm     = soldierModel.getObjectByName("mixamorigRightArm");
  const bRightForeArm = soldierModel.getObjectByName("mixamorigRightForeArm");
  const bRightHand    = soldierModel.getObjectByName("mixamorigRightHand");
  const bLeftArm      = soldierModel.getObjectByName("mixamorigLeftArm");
  const bLeftForeArm  = soldierModel.getObjectByName("mixamorigLeftForeArm");
  const bLeftHand     = soldierModel.getObjectByName("mixamorigLeftHand");

  const rifleBasePos = new THREE.Vector3(-0.14, 1.32, 0.40);
  const rifle = gunGLTF.scene;
  rifle.scale.setScalar(0.84);
  rifle.position.copy(rifleBasePos);
  rifle.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
      pbr.registerModelMaterial(c.material);
    }
  });
  operator.add(rifle);

  const rightGripAnchor = new THREE.Object3D();
  rightGripAnchor.position.set(0.0, -0.09, -0.12);
  rifle.add(rightGripAnchor);

  const leftGripAnchor = new THREE.Object3D();
  leftGripAnchor.position.set(0.03, -0.04, 0.24);
  rifle.add(leftGripAnchor);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0.0, 0.05, 0.56);
  rifle.add(muzzleAnchor);

  const ejectAnchor = new THREE.Object3D();
  ejectAnchor.position.set(-0.07, 0.06, 0.05);
  rifle.add(ejectAnchor);

  const rightPoleAnchor = new THREE.Object3D();
  rightPoleAnchor.position.set(-0.58, 1.02, 0.05);
  operator.add(rightPoleAnchor);

  const leftPoleAnchor = new THREE.Object3D();
  leftPoleAnchor.position.set(0.45, 0.96, 0.28);
  operator.add(leftPoleAnchor);

  const opMixer = new THREE.AnimationMixer(soldierModel);
  const opActions = {};
  for (const clip of soldierGLTF.animations) {
    opActions[clip.name] = opMixer.clipAction(clip);
  }
  let currentOpAnim = "Idle";
  let currentMoveDirSign = 1;
  let smoothHipsTwist = 0;
  let smoothStrafeLean = 0;
  let smoothForwardLean = 0;
  if (opActions.Idle) opActions.Idle.play();

  const setOperatorAnim = (name, fadeSec = 0.16) => {
    if (currentOpAnim === name || !opActions[name]) return;
    const prev = opActions[currentOpAnim];
    const next = opActions[name];
    next.enabled = true;
    next.reset().setEffectiveWeight(1).play();
    if (prev) prev.crossFadeTo(next, fadeSec, false);
    currentOpAnim = name;
  };

  // Weapon-Mounted Tactical Flashlight + GLSL Volumetric Beam
  const flashLight = new THREE.SpotLight(0xeef7ff, 54, 22, Math.PI / 5.4, 0.62, 1.45);
  flashLight.position.set(0.04, 0.05, 0.45);
  flashLight.castShadow = true;
  const flashShadowRes = isMobile ? 1024 : 2048;
  flashLight.shadow.mapSize.set(flashShadowRes, flashShadowRes);
  flashLight.shadow.bias = -0.00035;
  flashLight.shadow.normalBias = 0.02;

  const flashTarget = new THREE.Object3D();
  flashTarget.position.set(0.0, -0.68, 9.2);
  rifle.add(flashLight);
  rifle.add(flashTarget);
  flashLight.target = flashTarget;

  const beamLen = 7.4;
  const beamGeom = new THREE.ConeGeometry(1.75, beamLen, 36, 1, true);
  beamGeom.translate(0, -beamLen / 2, 0);
  beamGeom.rotateX(-Math.PI / 2);
  const beamMat = createVolumetricBeamMaterial(0xcbeaff, 0.22);
  const flashBeam = new THREE.Mesh(beamGeom, beamMat);
  flashBeam.position.set(0.04, 0.05, 0.48);
  flashBeam.rotation.x = 0.07;
  rifle.add(flashBeam);

  // Dynamic World-Space Laser Sight
  const laserPositions = new Float32Array(6);
  const laserGeom = new THREE.BufferGeometry();
  laserGeom.setAttribute("position", new THREE.BufferAttribute(laserPositions, 3));
  const laserLine = new THREE.Line(
    laserGeom,
    new THREE.LineBasicMaterial({ color: 0xff2b2b, transparent: true, opacity: 0.72 })
  );
  laserLine.frustumCulled = false;
  scene.add(laserLine);

  // Projected glowing red laser dot pinned right onto the target impact point!
  const laserDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xff3b30 })
  );
  scene.add(laserDot);

  // Pre-allocated rising barrel gunsmoke wisp pool (zero per-shot SpriteMaterial creation!)
  const smokeCanvas = document.createElement("canvas");
  smokeCanvas.width = 64;
  smokeCanvas.height = 64;
  const sctx = smokeCanvas.getContext("2d");
  const sgrad = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  sgrad.addColorStop(0, "rgba(210, 220, 230, 0.42)");
  sgrad.addColorStop(1, "rgba(210, 220, 230, 0.0)");
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 64, 64);
  const smokeTex = new THREE.CanvasTexture(smokeCanvas);
  smokeTex.needsUpdate = true;
  const gunSmokes = [];
  let gunSmokeCursor = 0;
  function spawnGunSmoke(pos) {
    if (gunSmokes.length === 0) return;
    const gs = gunSmokes[gunSmokeCursor];
    gunSmokeCursor = (gunSmokeCursor + 1) % gunSmokes.length;
    gs.active = true;
    gs.age = 0;
    gs.life = 0.72;
    gs.sprite.position.copy(pos);
    gs.sprite.scale.setScalar(0.24);
    gs.sprite.material.opacity = 0.36;
    gs.sprite.visible = true;
    gs.vel.set((Math.random() - 0.5) * 0.25, 0.65 + Math.random() * 0.35, (Math.random() - 0.5) * 0.25);
  }

  // Soft Organic Radial Star-Burst Muzzle Flash Texture (no sharp geometric rectangles!)
  const mfCanvas = document.createElement("canvas");
  mfCanvas.width = 128;
  mfCanvas.height = 128;
  const mfCtx = mfCanvas.getContext("2d");
  const mfGrad = mfCtx.createRadialGradient(64, 64, 2, 64, 64, 60);
  mfGrad.addColorStop(0.0, "rgba(255, 252, 230, 1.0)");
  mfGrad.addColorStop(0.28, "rgba(255, 205, 105, 0.85)");
  mfGrad.addColorStop(0.65, "rgba(255, 130, 40, 0.25)");
  mfGrad.addColorStop(1.0, "rgba(255, 90, 20, 0.0)");
  mfCtx.fillStyle = mfGrad;
  mfCtx.fillRect(0, 0, 128, 128);
  const mfTex = new THREE.CanvasTexture(mfCanvas);

  const flashStarGroup = new THREE.Group();
  const flashStarMat = new THREE.MeshBasicMaterial({
    map: mfTex,
    color: 0xffdf96,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.22), flashStarMat);
    p.rotation.z = (i * Math.PI) / 3;
    flashStarGroup.add(p);
  }
  flashStarGroup.position.set(0.0, 0.05, 0.62);
  flashStarGroup.visible = false;
  rifle.add(flashStarGroup);

  // Linear decay (1.0) & safe offset prevent 0-distance inverse-square FP16 overflow (zero Bloom NaN black squares!)
  const muzzleLight = new THREE.PointLight(0xffb44c, 0, 11, 1.0);
  muzzleLight.position.set(0.0, 0.14, 0.86);
  rifle.add(muzzleLight);

  const impactLight = new THREE.PointLight(0xffb44c, 0, 6.5, 1.0);
  scene.add(impactLight);
  let impactLightTimer = 0;

  // 3D Tactical Floor Aim Reticle
  const reticleGroup = new THREE.Group();
  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const reticleRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.295, 32), reticleMat);
  reticleRing.rotation.x = -Math.PI / 2;
  const reticleDot = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16), reticleMat);
  reticleDot.rotation.x = -Math.PI / 2;
  reticleGroup.add(reticleRing, reticleDot);
  reticleGroup.position.set(2.5, 0.025, -2.0);
  scene.add(reticleGroup);

  // ─── 2. Player Combat, HUD & Wave Callbacks ────────────────────────────────
  let playerHP = 100;
  const playerMaxHP = 100;
  let timeSincePlayerHit = 99;
  let playerHurtFlash = 0;
  let playerDamageBannerTimer = 0;
  let playerArmorFlash = 0;
  let playerFlinchTimer = 0;
  let playerFlinchSide = 1;
  let playerDownedTimer = 0;
  let playerInvulnTimer = 0;
  const opVel = new THREE.Vector3();
  const opKnockVel = new THREE.Vector3();
  const dodgeDir = new THREE.Vector3();
  let dodgeTimer = 0;
  let dodgeCooldown = 0;
  let shoveTimer = 0;
  let shoveCooldown = 0;
  let timeSinceLastShot = 99;
  let gpConnectedAnnounced = false;
  let gpPrevDodge = false;
  let gpPrevShove = false;
  let gpPrevReload = false;
  let gpPrevAuto = false;

  let muzzleTimer = 0;
  let rifleRecoil = 0;
  let camShake = 0;
  const camKick = new THREE.Vector3();
  let hitstopTimer = 0;
  let fireCooldown = 0;
  let isPointerDown = false;
  let hitmarkerTimer = 0;
  let lastMouseScreenX = window.innerWidth * 0.5;
  let lastMouseScreenY = window.innerHeight * 0.5;

  // Tactical 30-Round Magazine, Reload & Kill-Streak Combo State
  const MAX_AMMO = 30;
  const RELOAD_DURATION = 1.15;
  let ammo = MAX_AMMO;
  let reloadTimer = 0;
  let comboCount = 0;
  let comboTimer = 0;

  // Dedicated dynamic explosion flash light (linear decay = zero FP16 NaN blowup!) & pooled shockwave rings
  const explosionLight = new THREE.PointLight(0xff6a1a, 0, 18.0, 1.0);
  scene.add(explosionLight);
  let explosionLightTimer = 0;
  const explosionRings = [];
  let explosionRingCursor = 0;
  const explosionRingGeom = new THREE.RingGeometry(0.28, 0.52, 32);
  explosionRingGeom.rotateX(-Math.PI / 2);

  const domVignette = document.getElementById("damage-vignette");
  const domBanner = document.getElementById("damage-banner");
  const domHitmarker = document.getElementById("hitmarker");
  const domCombatHud = document.getElementById("combat-hud");
  const domHpValue = document.getElementById("hp-value");
  const domHpFill = document.getElementById("hp-bar-fill");
  const domHpTrail = document.getElementById("hp-bar-trail");
  const domWaveNum = document.getElementById("wave-num");
  const domSwarmCount = document.getElementById("swarm-count");
  const domKillCount = document.getElementById("kill-count");
  const domFps = document.getElementById("fps-readout");
  const domStatusPill = document.getElementById("status-pill");
  const domAmmoValue = document.getElementById("ammo-value");
  const domAmmoFill = document.getElementById("ammo-bar-fill");
  const domComboBadge = document.getElementById("combo-badge");
  const domZoneBadge = document.getElementById("mission-zone-badge");
  const domMissionObj = document.getElementById("mission-objective");
  const domNavPill = document.getElementById("mission-nav-pill");
  const domNavArrow = document.getElementById("nav-compass-arrow");
  const domNavDist = document.getElementById("nav-distance");
  const domStreamPill = document.getElementById("stream-pill");
  const domStreamStatus = document.getElementById("stream-status");
  const domVictoryModal = document.getElementById("victory-modal");
  const domVicTime = document.getElementById("vic-time");
  const domVicKills = document.getElementById("vic-kills");
  const miniCanvas = document.getElementById("minimap-canvas");
  const miniCtx = miniCanvas ? miniCanvas.getContext("2d") : null;
  let missionStartTime = performance.now();

  // Diegetic 3D Navigation Chevron orbiting the Soldier + Pulsing Waypoint Gate Ring (excluded from GTAO!)
  const navArrowGroup = new THREE.Group();
  const navShape = new THREE.Shape();
  navShape.moveTo(0, 0.34);
  navShape.lineTo(0.24, -0.18);
  navShape.lineTo(0, -0.05);
  navShape.lineTo(-0.24, -0.18);
  navShape.closePath();
  const navArrowGeom = new THREE.ShapeGeometry(navShape);
  navArrowGeom.rotateX(Math.PI / 2); // +Y in shape maps to +Z world forward
  const navArrowMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const navArrowMesh = new THREE.Mesh(navArrowGeom, navArrowMat);
  navArrowMesh.position.set(0, 0.07, 1.48);
  navArrowGroup.add(navArrowMesh);
  scene.add(navArrowGroup);

  const waypointBeaconMat = new THREE.MeshBasicMaterial({
    color: 0x22f09a,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const waypointBeacon = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.85, 32).rotateX(-Math.PI / 2),
    waypointBeaconMat
  );
  waypointBeacon.position.y = 0.045;
  waypointBeacon.visible = false;
  scene.add(waypointBeacon);

  // 8-Node Pooled World-Projected Floating Damage Popups (zero per-shot DOM allocations!)
  const domPopContainer = document.getElementById("dmg-popups");
  const dmgPopPool = [];
  for (let i = 0; i < 8; i++) {
    const el = document.createElement("span");
    el.className = "dmg-pop";
    domPopContainer.appendChild(el);
    dmgPopPool.push({ el, active: false, age: 0, life: 0.65, worldPos: new THREE.Vector3() });
  }
  let dmgPopCursor = 0;
  function spawnDamagePopup(worldPos, text, kind = "") {
    const p = dmgPopPool[dmgPopCursor];
    dmgPopCursor = (dmgPopCursor + 1) % dmgPopPool.length;
    p.active = true;
    p.age = 0;
    p.life = kind === "boom" ? 0.95 : 0.62;
    p.worldPos.copy(worldPos);
    p.el.textContent = text;
    p.el.className = kind ? `dmg-pop ${kind}` : "dmg-pop";
    p.el.style.display = "block";
    p.el.style.opacity = "1";
  }

  let swarm = null;

  const updateAmmoHUD = () => {
    if (reloadTimer > 0) {
      const prog = Math.max(0, Math.min(100, (1.0 - reloadTimer / RELOAD_DURATION) * 100));
      domAmmoValue.textContent = "RELOADING...";
      domAmmoValue.classList.add("reloading");
      domAmmoFill.classList.add("reloading");
      domAmmoFill.style.width = `${prog}%`;
    } else {
      domAmmoValue.textContent = `${ammo} / ${MAX_AMMO}`;
      domAmmoValue.classList.remove("reloading");
      domAmmoFill.classList.remove("reloading");
      domAmmoFill.style.width = `${(ammo / MAX_AMMO) * 100}%`;
    }
    if (comboCount >= 2 && comboTimer > 0) {
      domComboBadge.textContent = comboCount >= 5 ? `×${comboCount} ON FIRE!` : `×${comboCount} STREAK`;
      domComboBadge.classList.remove("hidden");
    } else {
      domComboBadge.classList.add("hidden");
    }
  };

  function startReload() {
    if (reloadTimer > 0 || ammo >= MAX_AMMO || playerDownedTimer > 0) return;
    reloadTimer = RELOAD_DURATION;
    sound.playReload();
    updateAmmoHUD();
  }

  const updatePlayerHUD = () => {
    const pct = Math.max(0, Math.min(100, (playerHP / playerMaxHP) * 100));
    domHpValue.textContent = `${Math.ceil(playerHP)} / ${playerMaxHP}`;
    domHpFill.style.width = `${pct}%`;
    domHpTrail.style.width = `${pct}%`;
    domHpFill.classList.toggle("mid", pct <= 60 && pct > 30);
    domHpFill.classList.toggle("low", pct <= 30);
    if (swarm) {
      domWaveNum.textContent = `${swarm.wave}/${MISSION_ZONES.length}`;
      domSwarmCount.textContent = `${swarm.getActiveAliveCount()}`;
      domKillCount.textContent = String(swarm.totalKills);
    }
    updateAmmoHUD();
  };

  function showBanner(text, duration, isWave = false) {
    domBanner.textContent = text;
    domBanner.classList.toggle("wave", isWave);
    domBanner.classList.remove("hidden");
    playerDamageBannerTimer = duration;
  }

  function damagePlayer(amount, fromPos) {
    if (dodgeTimer > 0 || playerDownedTimer > 0 || playerInvulnTimer > 0) return;
    playerHP = Math.max(0, playerHP - amount);
    timeSincePlayerHit = 0;
    playerHurtFlash = 1.0;
    playerArmorFlash = 0.24;
    playerFlinchTimer = 0.38;
    playerFlinchSide = Math.random() < 0.5 ? 1 : -1;
    hitstopTimer = 0.04;
    camShake = 0.34;
    sound.playPlayerHurt();

    const away = operator.position.clone().sub(fromPos);
    away.y = 0;
    if (away.lengthSq() < 0.001) away.set(0, 0, 1);
    away.normalize();
    opKnockVel.copy(away).multiplyScalar(6.2);
    camKick.copy(away).multiplyScalar(0.55);

    spawnImpactBurst(
      new THREE.Vector3(operator.position.x, 1.2, operator.position.z),
      true,
      away
    );

    domCombatHud.classList.add("hurt");
    domStatusPill.className = "status-hurt";
    if (playerHP <= 0) {
      playerDownedTimer = 2.0;
      domStatusPill.textContent = "CRITICAL";
      showBanner("DOWNED — RECOVERING...", 2.0, false);
    } else {
      domStatusPill.textContent = playerHP <= 35 ? "LOW HEALTH" : "UNDER ATTACK";
      showBanner(`CLAW HIT! -${amount} HP`, 0.72, false);
    }
    updatePlayerHUD();
  }

  // Exclude all transparent FX, volumetric shafts, mist, smoke & floor decals from GTAOPass depth pre-pass!
  // (Prevents GTAO overrideMaterial from drawing transparent quads/sprites as solid black AO squares!)
  const fxOverlayGroup = new THREE.Group();
  scene.add(fxOverlayGroup);

  const noAOHideList = [
    ...warehouse.noAOMeshes,
    ...biomes.noAOMeshes,
    fxOverlayGroup,
    flashBeam,
    flashStarGroup,
    reticleGroup,
    laserLine,
    laserDot,
    navArrowGroup,
    waypointBeacon,
  ];
  const origGtaoRender = gtaoPass.render.bind(gtaoPass);
  gtaoPass.render = (rend, writeBuffer, readBuffer, deltaTime, maskActive) => {
    for (let i = 0; i < noAOHideList.length; i++) {
      const obj = noAOHideList[i];
      obj._prevGtaoVis = obj.visible;
      obj.visible = false;
    }
    origGtaoRender(rend, writeBuffer, readBuffer, deltaTime, maskActive);
    for (let i = 0; i < noAOHideList.length; i++) {
      const obj = noAOHideList[i];
      obj.visible = obj._prevGtaoVis;
    }
  };

  function restartFullMission() {
    playerHP = playerMaxHP;
    playerDownedTimer = 0;
    playerInvulnTimer = 0;
    playerFlinchTimer = 0;
    playerArmorFlash = 0;
    playerHurtFlash = 0;
    dodgeTimer = 0;
    dodgeCooldown = 0;
    shoveTimer = 0;
    shoveCooldown = 0;
    lockedAutoTarget = null;
    timeSinceLastShot = 99;
    hitstopTimer = 0;
    camShake = 0;
    camKick.set(0, 0, 0);
    explosionLightTimer = 0;
    explosionLight.intensity = 0;
    ammo = MAX_AMMO;
    reloadTimer = 0;
    comboCount = 0;
    comboTimer = 0;
    missionStartTime = performance.now();
    opVel.set(0, 0, 0);
    opKnockVel.set(0, 0, 0);
    operator.position.set(-40.5, 0, 1.2);
    operator.rotation.y = Math.PI * 0.5;
    warehouse.resetStreaming();
    biomes.resetStreaming();
    lastShotYaw = operator.rotation.y;
    holdingShotFacing = true;
    for (const m of soldierMaterials) m.emissive.setRGB(0, 0, 0);
    state.zombieAI = true;
    document.getElementById("opt-zombieAI").checked = true;
    domCombatHud.classList.remove("hurt");
    domStatusPill.className = "status-ok";
    domStatusPill.textContent = "COMBAT READY";
    domVictoryModal.classList.add("hidden");
    if (domStreamStatus) domStreamStatus.textContent = "Continuous World · Walk On Foot";
    setCameraMode("topdown");
    clearBloodDecals();
    warehouse.respawnExplosiveBarrels();
    swarm.restartMission(operator.position);
    syncAnimChips();
    showBanner("MISSION START — CLEAR SECTOR 1 RAILYARD", 1.5, true);
    updatePlayerHUD();
  }

  // ─── 3. Initialize Pre-Allocated 16-Zombie Pooled 5-Sector Mission Director ──
  swarm = new ZombieSwarmManager({
    scene,
    zombieModels: {
      shambler: zombieShamblerGLTF,
      runner: zombieRunnerGLTF,
      brute: zombieBruteGLTF,
    },
    hardhatScene: hardhatGLTF.scene,
    pbr,
    warehouse,
    resolveMovement,
    onPlayerHit: damagePlayer,
    onZoneCleared: (zone) => {
      playerHP = Math.min(playerMaxHP, playerHP + 25);
      sound.playGateUnlock();
      showBanner(zone.clearBanner, 2.5, true);
      updatePlayerHUD();
    },
    onZoneStarted: (zone) => {
      if (zone.number > 1) {
        showBanner(`SECTOR ${zone.number}: ${zone.name}`, 1.8, true);
      }
      updatePlayerHUD();
    },
    onMissionComplete: () => {
      sound.playExtractionVictory();
      const secs = Math.max(1, Math.round((performance.now() - missionStartTime) / 1000));
      const mm = String(Math.floor(secs / 60)).padStart(2, "0");
      const ss = String(secs % 60).padStart(2, "0");
      domVicTime.textContent = `${mm}:${ss}`;
      domVicKills.textContent = String(swarm.totalKills);
      domVictoryModal.classList.remove("hidden");
      showBanner("EXTRACTION COMPLETE!", 3.0, true);
      updatePlayerHUD();
    },
  });

  document.getElementById("btn-replay-mission").addEventListener("click", restartFullMission);

  const syncAnimChips = () => {
    document.querySelectorAll(".anim-chip[data-zanim]").forEach((b) => {
      b.classList.toggle("active", swarm.manualPreview && b.dataset.zanim === swarm.previewClip);
    });
  };
  syncAnimChips();

  document.querySelectorAll(".anim-chip[data-zanim]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const clipName = btn.dataset.zanim;
      state.zombieAI = false;
      document.getElementById("opt-zombieAI").checked = false;
      swarm.setManualPreview(clipName);
      syncAnimChips();
    });
  });

  document.getElementById("btn-spawn-swarm").addEventListener("click", () => {
    const added = swarm.spawnExtraSwarm(5, operator.position);
    if (added > 0) showBanner(`+${added} SWARM SPAWNED!`, 1.1, true);
    else showBanner(`SWARM AT MAX (${MAX_SWARM_POOL}/${MAX_SWARM_POOL})`, 1.1, true);
    updatePlayerHUD();
  });

  document.getElementById("btn-reset-wave").addEventListener("click", restartFullMission);

  // ─── 4. Pre-Allocated Zero-Allocation Combat FX Pools (Zero GC / Zero Black Squares!) ──
  const impactParticles = [];
  const particleGeom = new THREE.BoxGeometry(0.042, 0.042, 0.042);
  const particleMats = {
    blood: new THREE.MeshBasicMaterial({ color: 0xa31012 }),
    spark: new THREE.MeshBasicMaterial({ color: 0xffc857 }),
    emberHi: new THREE.MeshBasicMaterial({ color: 0xffdf70 }),
    emberMid: new THREE.MeshBasicMaterial({ color: 0xff5512 }),
    emberDark: new THREE.MeshBasicMaterial({ color: 0x33221a }),
  };
  const MAX_PARTICLES = isMobile ? 48 : 84;
  let particleCursor = 0;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const m = new THREE.Mesh(particleGeom, particleMats.spark);
    m.visible = false;
    fxOverlayGroup.add(m);
    impactParticles.push({ mesh: m, vel: new THREE.Vector3(), active: false, age: 0, life: 0.4, baseScale: 1.0 });
  }

  // Pre-allocated gunsmoke sprites (never create/dispose SpriteMaterial while shooting!)
  const MAX_SMOKES = isMobile ? 6 : 12;
  for (let i = 0; i < MAX_SMOKES; i++) {
    const smMat = new THREE.SpriteMaterial({
      map: smokeTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(smMat);
    sp.visible = false;
    fxOverlayGroup.add(sp);
    gunSmokes.push({ sprite: sp, vel: new THREE.Vector3(), active: false, age: 0, life: 0.72 });
  }

  // Pre-allocated shockwave rings (shove & barrel explosion!)
  const MAX_RINGS = 6;
  for (let i = 0; i < MAX_RINGS; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xff8a24,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rMesh = new THREE.Mesh(explosionRingGeom, rMat);
    rMesh.visible = false;
    fxOverlayGroup.add(rMesh);
    explosionRings.push({ mesh: rMesh, active: false, age: 0, life: 0.44, startScale: 1.0, maxScale: 9.5, startOpacity: 0.9 });
  }

  function spawnShockwaveRing(x, y, z, colorHex, life, startScale, maxScale, startOpacity) {
    const er = explosionRings[explosionRingCursor];
    explosionRingCursor = (explosionRingCursor + 1) % MAX_RINGS;
    er.active = true;
    er.age = 0;
    er.life = life;
    er.startScale = startScale;
    er.maxScale = maxScale;
    er.startOpacity = startOpacity;
    er.mesh.material.color.setHex(colorHex);
    er.mesh.material.opacity = startOpacity;
    er.mesh.position.set(x, y, z);
    er.mesh.scale.setScalar(startScale);
    er.mesh.visible = true;
  }

  // Pre-allocated bullet tracer pool (1 shared unit-length cylinder scaled along Z — zero per-shot CylinderGeometry!)
  const sharedTracerGeom = new THREE.CylinderGeometry(0.015, 0.008, 1.0, 6);
  sharedTracerGeom.rotateX(Math.PI / 2);
  const tracers = [];
  const MAX_TRACERS = 12;
  let tracerCursor = 0;
  for (let i = 0; i < MAX_TRACERS; i++) {
    const tMat = new THREE.MeshBasicMaterial({
      color: 0xffe494,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(sharedTracerGeom, tMat);
    m.visible = false;
    fxOverlayGroup.add(m);
    tracers.push({ mesh: m, active: false, age: 0, life: 0.085 });
  }

  const shellCasings = [];
  const shellGeom = new THREE.CylinderGeometry(0.008, 0.008, 0.036, 8);
  shellGeom.rotateZ(Math.PI / 2);
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    roughness: 0.28,
    metalness: 0.92,
  });
  const MAX_SHELLS = isMobile ? 16 : 32;
  let shellCursor = 0;
  for (let i = 0; i < MAX_SHELLS; i++) {
    const mesh = new THREE.Mesh(shellGeom, shellMat);
    mesh.visible = false;
    fxOverlayGroup.add(mesh);
    shellCasings.push({
      mesh,
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      active: false,
      age: 0,
      life: 2.0,
    });
  }

  const bloodDecalTex = createBloodDecalTexture();
  const bloodDecalGeom = new THREE.PlaneGeometry(1.15, 1.15);
  bloodDecalGeom.rotateX(-Math.PI / 2);
  const bloodDecalMat = new THREE.MeshStandardMaterial({
    map: bloodDecalTex,
    roughness: 0.48,
    metalness: 0.0,
    envMapIntensity: 0.25,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const bloodDecals = [];
  const MAX_BLOOD_DECALS = 12;
  let bloodDecalCursor = 0;
  for (let i = 0; i < MAX_BLOOD_DECALS; i++) {
    const m = new THREE.Mesh(bloodDecalGeom, bloodDecalMat);
    m.visible = false;
    fxOverlayGroup.add(m);
    bloodDecals.push({ mesh: m, active: false });
  }

  function clearBloodDecals() {
    for (const d of bloodDecals) {
      d.active = false;
      d.mesh.visible = false;
    }
  }

  function spawnBloodDecal(x, z, scale = 1.0) {
    const d = bloodDecals[bloodDecalCursor];
    bloodDecalCursor = (bloodDecalCursor + 1) % MAX_BLOOD_DECALS;
    d.active = true;
    d.mesh.position.set(x, 0.015, z);
    d.mesh.rotation.y = Math.random() * Math.PI * 2;
    d.mesh.scale.setScalar(scale * (0.75 + Math.random() * 0.45));
    d.mesh.visible = state.albedo;
  }

  const _shellPos = new THREE.Vector3();
  const _shellRight = new THREE.Vector3();
  function spawnShellCasing() {
    const s = shellCasings[shellCursor];
    shellCursor = (shellCursor + 1) % MAX_SHELLS;
    ejectAnchor.getWorldPosition(_shellPos);
    _shellRight.set(-1, 0, 0).applyQuaternion(operator.quaternion).normalize();
    s.active = true;
    s.age = 0;
    s.life = 2.0;
    s.mesh.position.copy(_shellPos);
    s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    s.mesh.visible = true;
    const spd = 1.8 + Math.random() * 1.1;
    s.vel.set(
      _shellRight.x * spd + (Math.random() - 0.5) * 0.6,
      1.5 + Math.random() * 0.8,
      _shellRight.z * spd + (Math.random() - 0.5) * 0.6
    );
    s.spin.set(14 + Math.random() * 12, 10 + Math.random() * 10, 12);
  }

  function spawnImpactBurst(pos, isBlood, dirHint = null) {
    const count = isMobile ? (isBlood ? 7 : 5) : (isBlood ? 12 : 8);
    const mat = isBlood ? particleMats.blood : particleMats.spark;
    for (let i = 0; i < count; i++) {
      const p = impactParticles[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.age = 0;
      p.life = 0.32 + Math.random() * 0.24;
      p.baseScale = isBlood ? 0.7 + Math.random() * 0.95 : 0.6 + Math.random() * 0.65;
      p.mesh.material = mat;
      p.mesh.position.copy(pos);
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      const speed = isBlood ? 2.4 + Math.random() * 3.6 : 2.8 + Math.random() * 3.4;
      const angle = Math.random() * Math.PI * 2;
      const spread = dirHint ? 0.55 : 1.0;
      p.vel.set(
        Math.cos(angle) * speed * spread,
        0.9 + Math.random() * 2.4,
        Math.sin(angle) * speed * spread
      );
      if (dirHint) p.vel.addScaledVector(dirHint, speed * 0.92);
    }
  }

  function intersectRayAABB2D(ox, oz, dx, dz, box, maxT) {
    let tmin = 0.0;
    let tmax = maxT;
    if (Math.abs(dx) < 1e-6) {
      if (ox < box.minX || ox > box.maxX) return null;
    } else {
      let t1 = (box.minX - ox) / dx;
      let t2 = (box.maxX - ox) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    if (Math.abs(dz) < 1e-6) {
      if (oz < box.minZ || oz > box.maxZ) return null;
    } else {
      let t1 = (box.minZ - oz) / dz;
      let t2 = (box.maxZ - oz) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
    return tmin > 0.05 ? tmin : null;
  }

  const _muzzleWorld = new THREE.Vector3();
  const _forwardWorld = new THREE.Vector3();
  const _rayEndWorld = new THREE.Vector3();
  const _rayResult = {
    start: _muzzleWorld,
    end: _rayEndWorld,
    forward: _forwardWorld,
    hitZombie: null,
    hitBarrel: null,
    hitObstacle: false,
  };
  function traceRifleRay() {
    muzzleAnchor.getWorldPosition(_muzzleWorld);
    _forwardWorld.set(0, 0, 1).applyQuaternion(operator.quaternion).normalize();
    let hitDist = 14.0;
    let hitObstacle = false;
    let hitBarrel = null;

    for (const box of warehouse.colliders) {
      const t = intersectRayAABB2D(
        _muzzleWorld.x,
        _muzzleWorld.z,
        _forwardWorld.x,
        _forwardWorld.z,
        box,
        hitDist
      );
      if (t !== null && t < hitDist) {
        hitDist = t;
        hitObstacle = true;
      }
    }

    // Check interactive explosive fuel barrels along the ray (tightened tolerance so walls always block!)
    for (const b of warehouse.explosiveBarrels) {
      if (b.exploded) continue;
      const t = intersectRayAABB2D(
        _muzzleWorld.x,
        _muzzleWorld.z,
        _forwardWorld.x,
        _forwardWorld.z,
        b.origCollider,
        hitDist + 0.005
      );
      if (t !== null && t <= hitDist + 0.005) {
        hitDist = t;
        hitBarrel = b;
        hitObstacle = true;
      }
    }

    const zHit = swarm.raycastSwarm(
      _muzzleWorld.x,
      _muzzleWorld.z,
      _forwardWorld.x,
      _forwardWorld.z,
      hitDist
    );

    let hitZombie = null;
    if (zHit) {
      hitDist = zHit.dist;
      hitZombie = zHit.zombie;
      hitBarrel = null;
      hitObstacle = false;
    }

    _rayEndWorld.copy(_muzzleWorld).addScaledVector(_forwardWorld, hitDist);
    _rayEndWorld.y = hitZombie
      ? 1.24
      : hitBarrel
        ? 0.72
        : hitObstacle
          ? 0.95
          : Math.max(0.14, _muzzleWorld.y - hitDist * 0.04);
    _rayResult.hitZombie = hitZombie;
    _rayResult.hitBarrel = hitBarrel;
    _rayResult.hitObstacle = hitObstacle;
    return _rayResult;
  }

  function detonateBarrel(barrel) {
    if (!barrel || barrel.exploded) return;
    warehouse.triggerBarrelExplosion(barrel);

    const center = new THREE.Vector3(barrel.x, 0.85, barrel.z);
    sound.playExplosion();
    explosionLight.position.set(barrel.x, 1.85, barrel.z);
    explosionLight.intensity = 48;
    explosionLightTimer = 0.42;
    camShake = Math.max(camShake, 0.52);
    hitstopTimer = 0.042;

    // Pooled fiery floor shockwave ring (zero runtime material allocation!)
    spawnShockwaveRing(barrel.x, 0.06, barrel.z, 0xff8a24, 0.44, 1.0, 9.5, 0.92);

    // Pooled fiery ember + smoke blast burst
    const blastCount = isMobile ? 14 : 22;
    for (let i = 0; i < blastCount; i++) {
      const p = impactParticles[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.age = 0;
      p.life = 0.42 + Math.random() * 0.32;
      p.baseScale = 1.4 + Math.random() * 1.6;
      p.mesh.material = i % 3 === 0 ? particleMats.emberHi : i % 3 === 1 ? particleMats.emberMid : particleMats.emberDark;
      p.mesh.position.copy(center);
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.2;
      p.vel.set(Math.cos(ang) * spd, 2.2 + Math.random() * 5.0, Math.sin(ang) * spd);
    }
    spawnGunSmoke(center);
    spawnDamagePopup(new THREE.Vector3(barrel.x, 1.5, barrel.z), "BOOM!", "boom");

    // AoE Blast Damage (4.2m radius -> 5 DMG + massive knockback to all nearby zombies!)
    let blastKills = 0;
    const blastDir = new THREE.Vector3();
    for (const z of swarm.pool) {
      if (!z.active || z.dead) continue;
      const dx = z.root.position.x - barrel.x;
      const dz = z.root.position.z - barrel.z;
      const d = Math.hypot(dx, dz);
      if (d <= 4.2) {
        blastDir.set(d > 0.01 ? dx / d : 1, 0, d > 0.01 ? dz / d : 0);
        const { killed } = swarm.damageZombie(z, blastDir, 5);
        spawnBloodDecal(z.root.position.x, z.root.position.z, 1.3);
        if (killed) {
          blastKills++;
          comboCount++;
          comboTimer = 4.2;
        }
      }
    }

    // Chain-detonate any neighboring explosive barrel within 4.0m!
    for (const other of warehouse.explosiveBarrels) {
      if (other === barrel || other.exploded || other.fuseTimer > 0) continue;
      if (Math.hypot(other.x - barrel.x, other.z - barrel.z) <= 4.0) {
        other.fuseTimer = 0.14;
      }
    }

    if (blastKills > 0) {
      showBanner(`BARREL BLAST! ×${blastKills} KILL${blastKills > 1 ? "S" : ""}`, 1.35, true);
    } else {
      showBanner("FUEL BARREL DETONATED!", 1.0, true);
    }
    updatePlayerHUD();
  }

  const _negFwd = new THREE.Vector3();
  const _popScratch = new THREE.Vector3();
  function fireWeapon() {
    if (playerDownedTimer > 0 || reloadTimer > 0) return;
    if (ammo <= 0) {
      startReload();
      return;
    }
    ammo--;
    fireCooldown = 0.175;
    muzzleTimer = 0.055;
    // Soft, eye-friendly linear-decay muzzle light (zero harsh strobe & zero FP16 Bloom NaN!)
    muzzleLight.intensity = 14;
    flashStarGroup.visible = true;
    flashStarGroup.rotation.z = Math.random() * Math.PI;
    flashStarGroup.scale.setScalar(0.8 + Math.random() * 0.35);
    rifleRecoil = 0.11;
    // ZERO random camera shake or camera kick on standard gunshots (eliminates motion-sickness/jaggedness during Auto-Shot!)

    sound.playGunshot();
    spawnShellCasing();

    const { start, end, forward, hitZombie, hitBarrel } = traceRifleRay();
    // Keep character cleanly positioned facing the exact direction they shot until mouse moves on canvas or a new target locks
    lastShotYaw = Math.atan2(forward.x, forward.z);
    holdingShotFacing = true;
    timeSinceLastShot = 0;
    spawnGunSmoke(start);

    // Offset impact light 0.45m back toward shooter so it NEVER sits at distance=0 inside hit geometry!
    impactLight.position.set(
      end.x - forward.x * 0.45,
      end.y + 0.25,
      end.z - forward.z * 0.45
    );
    impactLight.color.setHex(hitZombie ? 0xff4433 : hitBarrel ? 0xff7722 : 0xffc066);
    impactLight.intensity = hitZombie || hitBarrel ? 8 : 6;
    impactLightTimer = 0.05;

    if (hitZombie) {
      const shotDist = start.distanceTo(end);
      const isCrit = shotDist < 3.6 || Math.random() < 0.18;
      const dmg = isCrit ? 2 : 1;
      const { killed } = swarm.damageZombie(hitZombie, forward, dmg);
      sound.playZombieHit(killed, isCrit);
      spawnImpactBurst(end, true, forward);
      if (isCrit) spawnImpactBurst(end, false, _negFwd.copy(forward).negate());
      spawnBloodDecal(
        hitZombie.root.position.x + forward.x * 0.55,
        hitZombie.root.position.z + forward.z * 0.55,
        killed ? 1.35 : 0.85
      );
      _popScratch.set(hitZombie.root.position.x, 1.85, hitZombie.root.position.z);
      spawnDamagePopup(
        _popScratch,
        isCrit ? `CRIT -${dmg}!` : `-${dmg}`,
        isCrit ? "crit" : ""
      );
      if (killed) {
        comboCount++;
        comboTimer = 4.2;
      }

      domHitmarker.style.left = `${lastMouseScreenX}px`;
      domHitmarker.style.top = `${lastMouseScreenY}px`;
      domHitmarker.classList.toggle("kill", killed || isCrit);
      domHitmarker.classList.remove("hidden");
      hitmarkerTimer = killed || isCrit ? 0.24 : 0.14;
      updatePlayerHUD();
    } else if (hitBarrel) {
      sound.playSurfaceImpact();
      spawnImpactBurst(end, false, _negFwd.copy(forward).negate());
      hitBarrel.hp--;
      if (hitBarrel.hp <= 0) {
        detonateBarrel(hitBarrel);
      } else {
        _popScratch.set(hitBarrel.x, 1.35, hitBarrel.z);
        spawnDamagePopup(_popScratch, "IGNITING!", "crit");
      }
    } else {
      sound.playSurfaceImpact();
      spawnImpactBurst(end, false, _negFwd.copy(forward).negate());
    }

    if (ammo <= 0) startReload();
    else updateAmmoHUD();

    const rawDist = start.distanceTo(end);
    const dist = Number.isFinite(rawDist) ? Math.max(0.15, rawDist) : 4.0;
    const tr = tracers[tracerCursor];
    tracerCursor = (tracerCursor + 1) % MAX_TRACERS;
    tr.active = true;
    tr.age = 0;
    tr.life = 0.085;
    tr.mesh.position.copy(start).lerp(end, 0.5);
    tr.mesh.scale.set(1, 1, dist);
    tr.mesh.lookAt(end);
    tr.mesh.material.opacity = 0.96;
    tr.mesh.visible = true;
  }

  // ─── Camera Switcher & Input ───────────────────────────────────────────────
  const CAM_LABELS = {
    topdown: "Cam: Top-Down 3D",
    iso: "Cam: Isometric 3/4",
    orbit: "Cam: Orbit Inspect",
  };
  const CAM_ORDER = ["topdown", "iso", "orbit"];

  function setCameraMode(mode) {
    cameraMode = mode;
    orbit.enabled = mode === "orbit";
    if (mode === "orbit") {
      isPointerDown = false;
      const nearest = swarm.getNearestLivingPosition(operator.position);
      const useNearest =
        nearest && Math.hypot(nearest.x - operator.position.x, nearest.z - operator.position.z) < 14.0;
      const midX = useNearest ? operator.position.x * 0.65 + nearest.x * 0.35 : operator.position.x;
      const midZ = useNearest ? operator.position.z * 0.65 + nearest.z * 0.35 : operator.position.z;
      orbit.target.set(midX, 1.0, midZ);

      // Pick the first candidate Orbit camera offset whose line-of-sight isn't blocked by a column/building (works across full open world!)
      const candidates = [
        [2.4, 3.8, 4.6],
        [-2.4, 3.8, 4.6],
        [3.6, 4.2, -3.2],
        [-3.6, 4.2, -3.2],
      ];
      let chosen = candidates[0];
      for (const cand of candidates) {
        const cx = THREE.MathUtils.clamp(midX + cand[0], -73.0, 53.0);
        const cz = THREE.MathUtils.clamp(midZ + cand[2], -94.0, 9.5);
        const rdx = midX - cx;
        const rdz = midZ - cz;
        const rlen = Math.hypot(rdx, rdz) || 1;
        let blocked = false;
        for (const box of warehouse.colliders) {
          const hit = intersectRayAABB2D(cx, cz, rdx / rlen, rdz / rlen, box, rlen - 0.3);
          if (hit !== null) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          chosen = [cx - midX, cand[1], cz - midZ];
          break;
        }
      }
      camera.position.set(midX + chosen[0], chosen[1], midZ + chosen[2]);
      orbit.update();
    }
    reticleGroup.visible = mode !== "orbit";
    warehouse.setTopDownCutaway(mode === "topdown");
    document.getElementById("cam-mode-label").textContent = CAM_LABELS[mode];
    document.querySelectorAll("#camera-row [data-cam]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cam === mode);
    });
  }

  document.querySelectorAll("#camera-row [data-cam]").forEach((btn) => {
    btn.addEventListener("click", () => setCameraMode(btn.dataset.cam));
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      if (cameraMode === "orbit") return;
      topDownZoom = THREE.MathUtils.clamp(topDownZoom + e.deltaY * 0.012, 8.5, 32.0);
    },
    { passive: true }
  );

  const keys = new Set();
  const syncAutoShotUI = () => {
    const btn = document.getElementById("btn-autoshot");
    const chk = document.getElementById("opt-autoShot");
    if (btn) {
      btn.textContent = state.autoShot ? "Auto-Shot: ON" : "Auto-Shot: OFF";
      btn.classList.toggle("active", state.autoShot);
    }
    if (chk) chk.checked = state.autoShot;
  };

  // Mobile Virtual Twin-Stick & Touch Controls State
  let touchMoveX = 0;
  let touchMoveZ = 0;
  let touchMoveSprint = false;
  let touchFiring = false;

  function performDodge() {
    if (cameraMode === "orbit" || dodgeCooldown > 0 || playerDownedTimer > 0) return;
    let dx = touchMoveX, dz = touchMoveZ;
    if (keys.has("w") || keys.has("arrowup")) dz -= 1;
    if (keys.has("s") || keys.has("arrowdown")) dz += 1;
    if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
    if (keys.has("d") || keys.has("arrowright")) dx += 1;
    if (Math.hypot(dx, dz) < 0.12) {
      if (Math.hypot(opVel.x, opVel.z) > 0.35) {
        dodgeDir.set(opVel.x, 0, opVel.z).normalize();
      } else {
        dodgeDir.set(0, 0, -1).applyQuaternion(operator.quaternion).normalize();
      }
    } else {
      dodgeDir.set(dx, 0, dz).normalize();
    }
    dodgeTimer = 0.21;
    dodgeCooldown = 0.85;
    sound.playDodge();
    domStatusPill.className = "status-dodge";
    domStatusPill.textContent = "DODGING";
  }

  function performMeleeShove() {
    if (cameraMode === "orbit" || shoveCooldown > 0 || playerDownedTimer > 0) return;
    shoveTimer = 0.24;
    shoveCooldown = 0.92;
    timeSinceLastShot = 0;

    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(operator.quaternion).normalize();
    const pushDir = new THREE.Vector3();
    let hitCount = 0;

    for (const z of swarm.pool) {
      if (!z.active || z.dead) continue;
      const dx = z.root.position.x - operator.position.x;
      const dz = z.root.position.z - operator.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.85) continue;
      const nx = d > 1e-4 ? dx / d : fwd.x;
      const nz = d > 1e-4 ? dz / d : fwd.z;
      const dot = nx * fwd.x + nz * fwd.z;
      // 115° wide forward rifle-butt sweep (dot > 0.38) OR 1.45m close-quarters 360° panic shove!
      if (dot >= 0.38 || d <= 1.45) {
        // Line-of-sight wall/gate check so melee shove cannot hit zombies through locked steel gates or walls!
        let blockedByWall = false;
        if (d > 0.3) {
          for (const box of warehouse.colliders) {
            if (intersectRayAABB2D(operator.position.x, operator.position.z, nx, nz, box, d - 0.25) !== null) {
              blockedByWall = true;
              break;
            }
          }
        }
        if (blockedByWall) continue;

        pushDir.set(nx, 0, nz);
        const { killed } = swarm.damageZombie(z, pushDir, 1);
        z.knockVel.copy(pushDir).multiplyScalar(8.4 * z.archetype.knockResist);
        z.hitTimer = Math.max(z.hitTimer, 0.58 * z.archetype.knockResist);
        hitCount++;
        if (killed) {
          comboCount++;
          comboTimer = 4.2;
        }
        spawnImpactBurst(new THREE.Vector3(z.root.position.x, 1.15, z.root.position.z), true, pushDir);
        spawnDamagePopup(
          new THREE.Vector3(z.root.position.x, 1.85, z.root.position.z),
          killed ? "SMASH!" : "SHOVE!",
          "crit"
        );
      }
    }

    // Pooled kinetic shove shockwave ring (compact 3.2m max radius, zero material allocation!)
    spawnShockwaveRing(
      operator.position.x + fwd.x * 0.9,
      0.12,
      operator.position.z + fwd.z * 0.9,
      hitCount > 0 ? 0x38bdf8 : 0x94a3b8,
      0.24,
      0.6,
      2.6,
      0.72
    );

    sound.playShove(hitCount);
    domStatusPill.className = "status-dodge";
    domStatusPill.textContent = hitCount > 0 ? `BASH ×${hitCount}!` : "SHOVE";
    updatePlayerHUD();
  }

  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (k === "f") {
      state.flashlight = !state.flashlight;
      document.getElementById("opt-flashlight").checked = state.flashlight;
      applyAllSettings();
    } else if (k === "q") {
      state.autoShot = !state.autoShot;
      syncAutoShotUI();
      showVocab("autoShot");
    } else if (k === "r") {
      startReload();
    } else if (k === "e" || k === "v") {
      performMeleeShove();
    } else if (k === " ") {
      e.preventDefault();
      performDodge();
    } else if (k === "c") {
      const nextIdx = (CAM_ORDER.indexOf(cameraMode) + 1) % CAM_ORDER.length;
      setCameraMode(CAM_ORDER[nextIdx]);
    } else if (k === "-" || k === "_") {
      topDownZoom = THREE.MathUtils.clamp(topDownZoom + 1.8, 8.5, 32.0);
    } else if (k === "=" || k === "+") {
      topDownZoom = THREE.MathUtils.clamp(topDownZoom - 1.8, 8.5, 32.0);
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => {
    keys.clear();
    isPointerDown = false;
  });

  const mouseNDC = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const aimPoint = new THREE.Vector3(2.5, 0, -2.0);
  let hasMouseMoved = false;
  let timeSinceMouseMove = 99;
  let holdingShotFacing = false;
  let lastShotYaw = operator.rotation.y;
  let lastCanvasMouseX = -999;
  let lastCanvasMouseY = -999;
  let snapAimNextShot = false;

  window.addEventListener("pointermove", (e) => {
    // Ignore UI panel / HUD button hovers so clicking controls never twists the soldier away from their shot facing
    if (e.target !== canvas) return;
    const moved = Math.hypot(e.clientX - lastCanvasMouseX, e.clientY - lastCanvasMouseY);
    lastCanvasMouseX = e.clientX;
    lastCanvasMouseY = e.clientY;
    lastMouseScreenX = e.clientX;
    lastMouseScreenY = e.clientY;
    mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    if (moved > 2.5) {
      hasMouseMoved = true;
      timeSinceMouseMove = 0;
      holdingShotFacing = false;
    }
  });

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("pointerdown", (e) => {
    if (cameraMode === "orbit") return;
    // Touch drags on the canvas aim smoothly toward the touch point (firing is controlled by FIRE button or Auto-Shot!)
    if (e.pointerType === "touch") {
      lastCanvasMouseX = e.clientX;
      lastCanvasMouseY = e.clientY;
      lastMouseScreenX = e.clientX;
      lastMouseScreenY = e.clientY;
      mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
      hasMouseMoved = true;
      timeSinceMouseMove = 0;
      holdingShotFacing = false;
      return;
    }
    if (e.button === 0) {
      isPointerDown = true;
      lastCanvasMouseX = e.clientX;
      lastCanvasMouseY = e.clientY;
      lastMouseScreenX = e.clientX;
      lastMouseScreenY = e.clientY;
      mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
      hasMouseMoved = true;
      timeSinceMouseMove = 0;
      holdingShotFacing = false;
      snapAimNextShot = true;
    } else if (e.button === 2) {
      e.preventDefault();
      // Right-click turns cleanly toward cursor if moved, then performs Tactical Rifle-Butt Melee Shove!
      lastCanvasMouseX = e.clientX;
      lastCanvasMouseY = e.clientY;
      mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
      raycaster.setFromCamera(mouseNDC, camera);
      if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
        operator.rotation.y = Math.atan2(aimPoint.x - operator.position.x, aimPoint.z - operator.position.z);
        lastShotYaw = operator.rotation.y;
        holdingShotFacing = true;
      }
      performMeleeShove();
    }
  });
  window.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch") isPointerDown = false;
  });

  // ─── Virtual Floating Thumbstick & Mobile Tactical Action Buttons ──────────
  const touchMoveZone = document.getElementById("touch-move-zone");
  const joystickKnob = document.getElementById("joystick-knob");
  let movePointerId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  const JOY_MAX_R = 44;

  if (touchMoveZone && joystickKnob) {
    const resetJoystick = () => {
      movePointerId = null;
      touchMoveX = 0;
      touchMoveZ = 0;
      touchMoveSprint = false;
      touchMoveZone.classList.remove("active", "sprinting");
      joystickKnob.style.transform = "translate3d(0px, 0px, 0px)";
    };

    const updateJoystick = (clientX, clientY) => {
      const dx = clientX - joyOriginX;
      const dy = clientY - joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, JOY_MAX_R);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clamped;
      const ky = Math.sin(ang) * clamped;
      joystickKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0px)`;
      const mag = clamped / JOY_MAX_R;
      if (mag > 0.14) {
        touchMoveX = kx / JOY_MAX_R;
        touchMoveZ = ky / JOY_MAX_R;
        touchMoveSprint = mag > 0.76;
        touchMoveZone.classList.toggle("sprinting", touchMoveSprint);
      } else {
        touchMoveX = 0;
        touchMoveZ = 0;
        touchMoveSprint = false;
        touchMoveZone.classList.remove("sprinting");
      }
    };

    touchMoveZone.addEventListener("pointerdown", (e) => {
      if (movePointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      movePointerId = e.pointerId;
      touchMoveZone.setPointerCapture(e.pointerId);
      const rect = touchMoveZone.getBoundingClientRect();
      joyOriginX = rect.left + rect.width * 0.5;
      joyOriginY = rect.top + rect.height * 0.5;
      touchMoveZone.classList.add("active");
      updateJoystick(e.clientX, e.clientY);
    });
    touchMoveZone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== movePointerId) return;
      e.preventDefault();
      updateJoystick(e.clientX, e.clientY);
    });
    touchMoveZone.addEventListener("pointerup", (e) => {
      if (e.pointerId === movePointerId) resetJoystick();
    });
    touchMoveZone.addEventListener("pointercancel", (e) => {
      if (e.pointerId === movePointerId) resetJoystick();
    });
  }

  const btnTouchFire = document.getElementById("btn-touch-fire");
  if (btnTouchFire) {
    let firePointerId = null;
    btnTouchFire.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      firePointerId = e.pointerId;
      btnTouchFire.setPointerCapture(e.pointerId);
      touchFiring = true;
      btnTouchFire.classList.add("pressed");
    });
    const endFire = (e) => {
      if (e.pointerId !== firePointerId) return;
      firePointerId = null;
      touchFiring = false;
      btnTouchFire.classList.remove("pressed");
    };
    btnTouchFire.addEventListener("pointerup", endFire);
    btnTouchFire.addEventListener("pointercancel", endFire);
  }

  const bindTouchAction = (id, fn) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add("pressed");
      fn();
      setTimeout(() => el.classList.remove("pressed"), 140);
    });
  };
  bindTouchAction("btn-touch-shove", performMeleeShove);
  bindTouchAction("btn-touch-dodge", performDodge);
  bindTouchAction("btn-touch-reload", startReload);

  // ─── Realism Lab Toggles & Presets ─────────────────────────────────────────
  function applyAllSettings() {
    pbr.applySettings({
      useScanned: state.scanned,
      albedo: state.albedo,
      normal: state.normal,
      roughness: state.roughness,
      metallic: state.metallic,
      ao: state.ao,
      normalScale: state.normalScale,
    });

    renderer.shadowMap.enabled = state.shadows;
    flashLight.castShadow = state.shadows;
    warehouse.setShadowsEnabled(state.shadows);

    scene.environment = state.ibl ? envMap : null;

    warehouse.setOverheadVisible(state.overhead);
    warehouse.setEmergencyVisible(state.emergency);
    warehouse.setFogVisible(state.fog);
    warehouse.setAlbedoDecorVisible(state.albedo);
    flashLight.visible = state.flashlight;
    flashBeam.visible = state.flashlight && state.fog;
    laserLine.visible = state.flashlight;
    laserDot.visible = state.flashlight;
    scene.fog = state.fog ? sceneFog : null;

    warehouse.setPuddlesVisible(state.puddles);
    warehouse.setPlanarReflections(state.planarReflect);
    warehouse.setDripsVisible(state.drips);
    warehouse.setWetnessVisible(state.wetness);

    for (const d of bloodDecals) d.mesh.visible = state.albedo && d.active;
    if (swarm) swarm.setAlbedoEnabled(state.albedo);
    if (biomes) biomes.setAlbedoEnabled(state.albedo);

    gtaoPass.enabled = state.gtao;

    renderer.toneMapping = state.tonemapping
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    renderer.toneMappingExposure = state.exposure;

    bloomPass.enabled = state.bloom;
    filmGradePass.enabled = state.filmGrade;
  }

  const showVocab = (key) => {
    const v = VOCABULARY[key];
    if (!v) return;
    document.getElementById("vocab-term").textContent = v.term;
    document.getElementById("vocab-casual").textContent = v.casual;
    document.getElementById("vocab-gamedev").textContent = v.gamedev;
    document.getElementById("vocab-blender").textContent = v.blender;
  };

  document.querySelectorAll("[data-vocab]").forEach((el) => {
    el.addEventListener("mouseenter", () => showVocab(el.dataset.vocab));
  });

  const boolKeys = [
    "scanned", "albedo", "normal", "roughness", "metallic", "ao",
    "shadows", "ibl", "overhead", "flashlight", "emergency", "fog",
    "puddles", "planarReflect", "drips", "wetness", "gtao", "tonemapping", "bloom", "filmGrade", "autoShot", "zombieAI",
  ];

  for (const key of boolKeys) {
    const input = document.getElementById(`opt-${key}`);
    if (!input) continue;
    input.addEventListener("change", () => {
      state[key] = input.checked;
      if (key === "zombieAI" && input.checked) {
        swarm.clearManualPreview();
        syncAnimChips();
      }
      if (key === "autoShot") syncAutoShotUI();
      showVocab(key);
      applyAllSettings();
    });
  }

  const syncUI = () => {
    for (const key of boolKeys) {
      const input = document.getElementById(`opt-${key}`);
      if (input) input.checked = state[key];
    }
    document.getElementById("opt-normalScale").value = state.normalScale;
    document.getElementById("val-normalScale").textContent = state.normalScale.toFixed(1);
    document.getElementById("opt-exposure").value = state.exposure;
    document.getElementById("val-exposure").textContent = state.exposure.toFixed(2);
  };

  document.getElementById("opt-normalScale").addEventListener("input", (e) => {
    state.normalScale = parseFloat(e.target.value);
    document.getElementById("val-normalScale").textContent = state.normalScale.toFixed(1);
    showVocab("normalScale");
    applyAllSettings();
  });

  document.getElementById("opt-exposure").addEventListener("input", (e) => {
    state.exposure = parseFloat(e.target.value);
    document.getElementById("val-exposure").textContent = state.exposure.toFixed(2);
    showVocab("exposure");
    applyAllSettings();
  });

  const PRESETS = {
    full: {
      scanned: true, albedo: true, normal: true, roughness: true, metallic: true, ao: true,
      shadows: true, ibl: true, overhead: true, flashlight: true, emergency: true,
      fog: true, puddles: true, planarReflect: true, drips: true, wetness: true, gtao: true,
      tonemapping: true, bloom: true, filmGrade: true, normalScale: 1.2, exposure: 1.05,
    },
    ps2: {
      scanned: false, albedo: true, normal: false, roughness: false, metallic: false, ao: false,
      shadows: false, ibl: false, overhead: true, flashlight: true, emergency: true,
      fog: false, puddles: false, planarReflect: false, drips: false, wetness: false, gtao: false,
      tonemapping: false, bloom: false, filmGrade: false, normalScale: 0.0, exposure: 1.0,
    },
    clay: {
      scanned: true, albedo: false, normal: true, roughness: false, metallic: false, ao: true,
      shadows: true, ibl: true, overhead: true, flashlight: true, emergency: false,
      fog: false, puddles: false, planarReflect: false, drips: false, wetness: false, gtao: true,
      tonemapping: true, bloom: false, filmGrade: false, normalScale: 1.2, exposure: 1.05,
    },
  };

  document.querySelectorAll(".preset-btn[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".preset-btn[data-preset]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      Object.assign(state, PRESETS[btn.dataset.preset]);
      syncUI();
      applyAllSettings();
    });
  });

  document.getElementById("btn-autoshot").addEventListener("click", () => {
    state.autoShot = !state.autoShot;
    syncAutoShotUI();
    showVocab("autoShot");
  });

  document.getElementById("btn-audio").addEventListener("click", (e) => {
    const muted = sound.toggleMute();
    e.target.textContent = muted ? "SFX: OFF" : "SFX: ON";
  });

  const realismPanel = document.getElementById("realism-panel");
  const btnCollapse = document.getElementById("btn-collapse");
  const setPanelCollapsed = (collapsed) => {
    realismPanel.classList.toggle("collapsed", collapsed);
    btnCollapse.textContent = collapsed ? "+" : "−";
  };
  btnCollapse.addEventListener("click", () => {
    setPanelCollapsed(!realismPanel.classList.contains("collapsed"));
  });

  const btnMobileSettings = document.getElementById("btn-mobile-settings");
  if (btnMobileSettings) {
    btnMobileSettings.addEventListener("click", () => {
      setPanelCollapsed(!realismPanel.classList.contains("collapsed"));
    });
  }
  const btnMobileCam = document.getElementById("btn-mobile-cam");
  if (btnMobileCam) {
    btnMobileCam.addEventListener("click", () => {
      const nextIdx = (CAM_ORDER.indexOf(cameraMode) + 1) % CAM_ORDER.length;
      setCameraMode(CAM_ORDER[nextIdx]);
    });
  }
  if (isMobile) setPanelCollapsed(true);

  const conceptModal = document.getElementById("concept-modal");
  document.getElementById("btn-concept").addEventListener("click", () => conceptModal.classList.remove("hidden"));
  document.getElementById("btn-close-concept").addEventListener("click", () => conceptModal.classList.add("hidden"));
  conceptModal.addEventListener("click", (e) => {
    if (e.target === conceptModal) conceptModal.classList.add("hidden");
  });

  syncUI();
  applyAllSettings();
  syncAutoShotUI();
  updatePlayerHUD();
  setCameraMode("topdown");

  // Pre-compile all chunk, biome, zombie & FX shaders once up front to eliminate mid-gameplay freeze spikes!
  {
    const prevChunkVis = warehouse.worldChunks.map((c) => c.group.visible);
    const prevBiomeVis = biomes.biomeChunks.map((c) => c.group.visible);
    const prevZombieVis = swarm.pool.map((z) => z.root.visible);
    for (const c of warehouse.worldChunks) c.group.visible = true;
    for (const c of biomes.biomeChunks) c.group.visible = true;
    for (const z of swarm.pool) z.root.visible = true;
    flashStarGroup.visible = true;
    if (tracers[0]) tracers[0].mesh.visible = true;
    if (gunSmokes[0]) gunSmokes[0].sprite.visible = true;
    if (explosionRings[0]) explosionRings[0].mesh.visible = true;
    if (shellCasings[0]) shellCasings[0].mesh.visible = true;
    if (bloodDecals[0]) bloodDecals[0].mesh.visible = true;
    if (impactParticles[0]) impactParticles[0].mesh.visible = true;
    renderer.compile(scene, camera);
    for (let i = 0; i < warehouse.worldChunks.length; i++) warehouse.worldChunks[i].group.visible = prevChunkVis[i];
    for (let i = 0; i < biomes.biomeChunks.length; i++) biomes.biomeChunks[i].group.visible = prevBiomeVis[i];
    for (let i = 0; i < swarm.pool.length; i++) swarm.pool[i].root.visible = prevZombieVis[i];
    flashStarGroup.visible = false;
    if (tracers[0]) tracers[0].mesh.visible = false;
    if (gunSmokes[0]) gunSmokes[0].sprite.visible = false;
    if (explosionRings[0]) explosionRings[0].mesh.visible = false;
    if (shellCasings[0]) shellCasings[0].mesh.visible = false;
    if (bloodDecals[0]) bloodDecals[0].mesh.visible = false;
    if (impactParticles[0]) impactParticles[0].mesh.visible = false;
  }

  // Direct fast-path rendering when no post-processing passes are enabled (eliminates 14-pass FP16 overhead on mobile!)
  function renderFrame() {
    if (state.gtao || state.bloom || state.filmGrade) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  // Pre-allocated loop scratch objects (zero per-frame allocations!)
  const _wRightGrip = new THREE.Vector3();
  const _wLeftGrip = new THREE.Vector3();
  const _wRightPole = new THREE.Vector3();
  const _wLeftPole = new THREE.Vector3();
  const _aimForward = new THREE.Vector3();
  const _camLookAhead = new THREE.Vector3();
  const _screenProj = new THREE.Vector3();
  const _qFlinch = new THREE.Quaternion();
  const _eFlinch = new THREE.Euler();
  const _targetVel = new THREE.Vector3();
  const _moveDir = new THREE.Vector3();
  const _desiredCam = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();

  const clock = new THREE.Clock();
  let splashCooldown = 0;
  let opWetSteps = 0;
  let opFootprintTimer = 0;
  let opFootSide = 1;
  let fpsFrames = 0;
  let fpsAccum = 0;
  let lastFps = 60;
  let hudSyncTimer = 0;
  let miniMapTimer = 0;

  // 2D Open-World Multi-Biome Tactical Radar Mini-Map (Forest NW, Snowlands NE, Town Center, Harbor/Warehouse South!)
  function drawMiniMap(mission, elapsed) {
    if (!miniCtx) return;
    const W = miniCanvas.width;
    const H = miniCanvas.height;
    // Covers x: -78..+58 (136m), z: -98..+16 (114m)
    const mapX = (wx) => ((wx + 78.0) / 136.0) * W;
    const mapY = (wz) => ((wz + 98.0) / 114.0) * H;

    // 1. Deep Harbor Ocean Backdrop
    miniCtx.fillStyle = "#081524";
    miniCtx.fillRect(0, 0, W, H);

    // 2. North-West: Blackwood Pine Forest
    miniCtx.fillStyle = "#123222";
    miniCtx.fillRect(mapX(-76), mapY(-96), mapX(-6) - mapX(-76), mapY(-39) - mapY(-96));

    // 3. North-East: Frostpeak Snowlands + Frozen Pond + Alpine Lodge
    miniCtx.fillStyle = "#4d6d8c";
    miniCtx.fillRect(mapX(-6), mapY(-96), mapX(56) - mapX(-6), mapY(-39) - mapY(-96));
    miniCtx.fillStyle = "#7dd3fc";
    miniCtx.beginPath();
    miniCtx.ellipse(mapX(12), mapY(-64), 10, 5.5, 0, 0, Math.PI * 2);
    miniCtx.fill();
    miniCtx.fillStyle = "#fbbf24";
    miniCtx.fillRect(mapX(26), mapY(-80), 9, 5); // Alpine Lodge
    // Forest Ranger Cabin + Campfire glow
    miniCtx.fillStyle = "#fb923c";
    miniCtx.fillRect(mapX(-52), mapY(-68), 7, 4.5);
    miniCtx.beginPath();
    miniCtx.arc(mapX(-42), mapY(-61.5), 2.5, 0, Math.PI * 2);
    miniCtx.fill();

    // 4. Center: Harborview Town + Paved Roads + Town Buildings
    miniCtx.fillStyle = "#1c2532";
    miniCtx.fillRect(mapX(-72), mapY(-39), mapX(52) - mapX(-72), mapY(-9.5) - mapY(-39));
    miniCtx.strokeStyle = "#475569";
    miniCtx.lineWidth = 3.2;
    miniCtx.beginPath();
    miniCtx.moveTo(mapX(-64), mapY(-24));
    miniCtx.lineTo(mapX(44), mapY(-24));
    miniCtx.moveTo(mapX(-34), mapY(-64));
    miniCtx.lineTo(mapX(-34), mapY(-9));
    miniCtx.moveTo(mapX(19), mapY(-64));
    miniCtx.lineTo(mapX(19), mapY(-9));
    miniCtx.stroke();
    miniCtx.fillStyle = "rgba(251, 191, 36, 0.55)";
    for (const b of biomes.townBuildings) {
      miniCtx.fillRect(mapX(b.x - b.w / 2), mapY(b.z - b.d / 2), Math.max(3, (b.w / 136) * W), Math.max(2.5, (b.d / 114) * H));
    }

    // 5. South: 5 Harbor/Warehouse Sectors
    const chunkRects = [
      { id: 0, x0: -44, x1: -26, z0: -9.5, z1: 9.5, fill: "#243242" },
      { id: 1, x0: -26, x1: -11, z0: -9, z1: 9, fill: "#28384a" },
      { id: 2, x0: -11, x1: 11, z0: -9, z1: 9, fill: "#2d425a" },
      { id: 3, x0: 11, x1: 28, z0: -10, z1: 10, fill: "#2b3d4d" },
      { id: 4, x0: 28, x1: 40.5, z0: -7.5, z1: 7.5, fill: "#4a3625" },
    ];
    for (const cr of chunkRects) {
      const ch = warehouse.worldChunks[cr.id];
      const rx = mapX(cr.x0);
      const ry = mapY(cr.z0);
      const rw = mapX(cr.x1) - rx;
      const rh = mapY(cr.z1) - ry;
      miniCtx.fillStyle = ch?.loaded ? cr.fill : "#101822";
      miniCtx.fillRect(rx, ry, rw, rh);
      miniCtx.strokeStyle = ch?.loaded ? "rgba(148,163,184,0.38)" : "rgba(100,116,139,0.22)";
      miniCtx.lineWidth = 0.8;
      miniCtx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    }

    // 6. Security Gate Bars (Crimson = Locked, Emerald = Open)
    for (const g of warehouse.securityGates) {
      const gx = mapX(g.x);
      miniCtx.strokeStyle = g.open ? "#34d399" : "#f87171";
      miniCtx.lineWidth = 2;
      miniCtx.beginPath();
      miniCtx.moveTo(gx, mapY(-g.zSpan * 0.5));
      miniCtx.lineTo(gx, mapY(g.zSpan * 0.5));
      miniCtx.stroke();
    }

    // 7. Active Infected Hostiles (crimson dots)
    miniCtx.fillStyle = "#ef4444";
    for (const z of swarm.pool) {
      if (!z.active || z.dead) continue;
      miniCtx.beginPath();
      miniCtx.arc(mapX(z.root.position.x), mapY(z.root.position.z), z.archetypeKey === "brute" ? 2.6 : 1.9, 0, Math.PI * 2);
      miniCtx.fill();
    }

    // 8. Pulsing Objective Waypoint Beacon
    if (mission.waypoint) {
      const wx = mapX(mission.waypoint.x);
      const wy = mapY(mission.waypoint.z);
      const pulse = 2.6 + Math.sin(elapsed * 6.5) * 1.2;
      const wpCol = mission.phase === "advance" || mission.phase === "extract" ? "#34d399" : "#facc15";
      miniCtx.strokeStyle = wpCol;
      miniCtx.lineWidth = 1.3;
      miniCtx.beginPath();
      miniCtx.arc(wx, wy, pulse, 0, Math.PI * 2);
      miniCtx.stroke();
    }

    // 9. Operator Directional Chevron + Sight Cone
    const px = mapX(operator.position.x);
    const py = mapY(operator.position.z);
    const fx = Math.sin(operator.rotation.y);
    const fz = Math.cos(operator.rotation.y);
    const ang = Math.atan2(fz, fx);
    miniCtx.save();
    miniCtx.translate(px, py);
    miniCtx.rotate(ang);
    miniCtx.fillStyle = "rgba(56, 189, 248, 0.28)";
    miniCtx.beginPath();
    miniCtx.moveTo(0, 0);
    miniCtx.arc(0, 0, 11, -0.35, 0.35);
    miniCtx.closePath();
    miniCtx.fill();
    miniCtx.fillStyle = "#38bdf8";
    miniCtx.beginPath();
    miniCtx.moveTo(4.6, 0);
    miniCtx.lineTo(-3.0, -2.6);
    miniCtx.lineTo(-1.6, 0);
    miniCtx.lineTo(-3.0, 2.6);
    miniCtx.closePath();
    miniCtx.fill();
    miniCtx.restore();
  }

  function compassCardinal(dx, dz) {
    const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    return dirs[Math.round(deg / 45) % 8];
  }

  // Zero-allocation camera frustum check: ensures Auto-Shot only targets & fires at zombies actually ON SCREEN!
  function isZombieOnScreen(z) {
    if (!z || !z.active || z.dead) return false;
    _screenProj.set(z.root.position.x, 1.0, z.root.position.z).project(camera);
    return (
      _screenProj.z >= -1.0 &&
      _screenProj.z <= 1.0 &&
      _screenProj.x >= -0.96 &&
      _screenProj.x <= 0.96 &&
      _screenProj.y >= -0.96 &&
      _screenProj.y <= 0.96
    );
  }

  let lockedAutoTarget = null;
  const _smoothLookAhead = new THREE.Vector3();

  function hasClearLineOfSight(z) {
    if (!isZombieOnScreen(z)) return false;
    const dx = z.root.position.x - operator.position.x;
    const dz = z.root.position.z - operator.position.z;
    const d = Math.hypot(dx, dz);
    if (d > 12.5) return false;
    if (d > 0.25) {
      const ndx = dx / d;
      const ndz = dz / d;
      for (const box of warehouse.colliders) {
        if (intersectRayAABB2D(operator.position.x, operator.position.z, ndx, ndz, box, d - 0.35) !== null) {
          return false;
        }
      }
    }
    return true;
  }

  function animate() {
    requestAnimationFrame(animate);
    const rawDt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    beamMat.uniforms.uTime.value = elapsed;
    filmGradePass.uniforms.uTime.value = elapsed;
    filmGradePass.uniforms.uChromatic.value = 0.0012 + playerHurtFlash * 0.011;

    // Rolling FPS meter
    fpsFrames++;
    fpsAccum += rawDt;
    if (fpsAccum >= 0.35) {
      lastFps = Math.round(fpsFrames / fpsAccum);
      domFps.textContent = `${lastFps} FPS`;
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (hitstopTimer > 0) {
      hitstopTimer -= rawDt;
      renderFrame();
      return;
    }
    const dt = rawDt;

    fireCooldown = Math.max(0, fireCooldown - dt);

    // Tactical Reload Progress & Kill-Streak Combo Decay
    if (reloadTimer > 0) {
      reloadTimer = Math.max(0, reloadTimer - dt);
      if (reloadTimer <= 0) {
        ammo = MAX_AMMO;
      }
      updateAmmoHUD();
    }
    if (comboTimer > 0) {
      comboTimer = Math.max(0, comboTimer - dt);
      if (comboTimer <= 0) {
        comboCount = 0;
        updateAmmoHUD();
      }
    }

    // Chain-reaction explosive barrel fuses
    for (const b of warehouse.explosiveBarrels) {
      if (!b.exploded && b.fuseTimer > 0) {
        b.fuseTimer -= dt;
        if (b.fuseTimer <= 0) detonateBarrel(b);
      }
    }

    // Player downed auto-recovery (with radial scatter + 2.2s i-frames!) & regen
    playerInvulnTimer = Math.max(0, playerInvulnTimer - dt);
    if (playerDownedTimer > 0) {
      playerDownedTimer -= dt;
      if (playerDownedTimer <= 0) {
        playerHP = playerMaxHP;
        playerInvulnTimer = 2.2;
        swarm.scatterAwayFrom(operator.position, 5.2, 7.6);
        domCombatHud.classList.remove("hurt");
        domStatusPill.className = "status-dodge";
        domStatusPill.textContent = "SHIELDED";
        showBanner("RECOVERED — SWARM SCATTERED!", 1.2, true);
        updatePlayerHUD();
      }
    } else {
      if (playerInvulnTimer <= 0 && dodgeTimer <= 0 && domStatusPill.textContent === "SHIELDED") {
        domStatusPill.className = "status-ok";
        domStatusPill.textContent = "COMBAT READY";
      }
      timeSincePlayerHit += dt;
      if (timeSincePlayerHit > 4.0 && playerHP < playerMaxHP) {
        playerHP = Math.min(playerMaxHP, playerHP + dt * 14);
        updatePlayerHUD();
        if (playerHP > 60 && dodgeTimer <= 0) {
          domCombatHud.classList.remove("hurt");
          domStatusPill.className = "status-ok";
          domStatusPill.textContent = "COMBAT READY";
        }
      }
    }

    // 1. Silky Momentum Movement + Dodge + Shove + Native Twin-Stick Gamepad Support!
    dodgeCooldown = Math.max(0, dodgeCooldown - dt);
    shoveCooldown = Math.max(0, shoveCooldown - dt);
    timeSinceLastShot += dt;
    if (shoveTimer > 0) {
      shoveTimer = Math.max(0, shoveTimer - dt);
      if (shoveTimer <= 0 && dodgeTimer <= 0 && playerHP > 35) {
        domStatusPill.className = "status-ok";
        domStatusPill.textContent = "COMBAT READY";
      }
    }

    let mx = 0, mz = 0;
    let gpSprint = false;
    let gpFire = false;
    let gpRightAimX = 0, gpRightAimZ = 0;
    let gpRightStickActive = false;

    if (playerDownedTimer <= 0) {
      if (keys.has("w") || keys.has("arrowup")) mz -= 1;
      if (keys.has("s") || keys.has("arrowdown")) mz += 1;
      if (keys.has("a") || keys.has("arrowleft")) mx -= 1;
      if (keys.has("d") || keys.has("arrowright")) mx += 1;

      if (Math.hypot(touchMoveX, touchMoveZ) > 0.05) {
        mx += touchMoveX;
        mz += touchMoveZ;
      }

      // Native Browser Gamepad API (Twin-Stick: L-Stick Move, R-Stick Aim, RT Fire, A/B Dodge, RB Shove, X Reload, Y Auto-Shot)
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads && (pads[0] || pads[1] || pads[2] || pads[3]);
      if (pad && pad.connected) {
        if (!gpConnectedAnnounced) {
          gpConnectedAnnounced = true;
          showBanner("TWIN-STICK GAMEPAD CONNECTED", 1.8, true);
        }
        const dead = 0.18;
        const lx = Math.abs(pad.axes[0] || 0) > dead ? pad.axes[0] : 0;
        const ly = Math.abs(pad.axes[1] || 0) > dead ? pad.axes[1] : 0;
        if (lx !== 0 || ly !== 0) {
          mx += lx;
          mz += ly;
        }
        const rx = Math.abs(pad.axes[2] || 0) > dead ? pad.axes[2] : 0;
        const ry = Math.abs(pad.axes[3] || 0) > dead ? pad.axes[3] : 0;
        if (Math.hypot(rx, ry) > dead) {
          gpRightAimX = rx;
          gpRightAimZ = ry;
          gpRightStickActive = true;
          holdingShotFacing = false;
        }
        gpFire = Boolean(pad.buttons[7]?.pressed || (pad.buttons[7]?.value || 0) > 0.25);
        gpSprint = Boolean(pad.buttons[4]?.pressed || pad.buttons[6]?.pressed);
        const btnDodge = Boolean(pad.buttons[0]?.pressed || pad.buttons[1]?.pressed);
        const btnShove = Boolean(pad.buttons[5]?.pressed || pad.buttons[11]?.pressed);
        const btnReload = Boolean(pad.buttons[2]?.pressed);
        const btnAuto = Boolean(pad.buttons[3]?.pressed);
        if (btnDodge && !gpPrevDodge) performDodge();
        if (btnShove && !gpPrevShove) performMeleeShove();
        if (btnReload && !gpPrevReload) startReload();
        if (btnAuto && !gpPrevAuto) {
          state.autoShot = !state.autoShot;
          syncAutoShotUI();
        }
        gpPrevDodge = btnDodge;
        gpPrevShove = btnShove;
        gpPrevReload = btnReload;
        gpPrevAuto = btnAuto;
      }
    }

    const hasInput = Math.hypot(mx, mz) > 0.05;
    const sprinting = hasInput && (keys.has("shift") || gpSprint || touchMoveSprint);

    if (dodgeTimer > 0) {
      dodgeTimer -= dt;
      opVel.copy(dodgeDir).multiplyScalar(9.6);
      setOperatorAnim("Run", 0.08);
      if (dodgeTimer <= 0 && playerHP > 35) {
        domStatusPill.className = "status-ok";
        domStatusPill.textContent = "COMBAT READY";
      }
    } else {
      _targetVel.set(0, 0, 0);
      if (hasInput) {
        _moveDir.set(mx, 0, mz).normalize();
        _aimForward.set(0, 0, 1).applyQuaternion(operator.quaternion).normalize();
        const backpedalScale = _moveDir.dot(_aimForward) < -0.35 ? 0.84 : 1.0;
        const topSpeed = (sprinting ? 5.2 : 3.35) * backpedalScale;
        _targetVel.copy(_moveDir).multiplyScalar(topSpeed);
      }
      const rate = hasInput ? 22.0 : 18.0;
      opVel.lerp(_targetVel, 1.0 - Math.exp(-rate * dt));
    }

    resolveMovement(operator.position, (opVel.x + opKnockVel.x) * dt, (opVel.z + opKnockVel.z) * dt, 0.42);
    opKnockVel.multiplyScalar(Math.exp(-10.0 * dt));

    const speedMag = Math.hypot(opVel.x, opVel.z);

    // Compute movement relative to aim direction (Forward / Backpedal / Strafe) for AAA locomotion!
    _aimForward.set(0, 0, 1).applyQuaternion(operator.quaternion).normalize();
    const aimRightX = -_aimForward.z;
    const aimRightZ = _aimForward.x;
    let forwardDot = 0;
    let strafeDot = 0;
    if (speedMag > 0.2) {
      const vx = opVel.x / speedMag;
      const vz = opVel.z / speedMag;
      forwardDot = vx * _aimForward.x + vz * _aimForward.z;
      strafeDot = vx * aimRightX + vz * aimRightZ;
    }

    if (dodgeTimer <= 0) {
      if (speedMag > 4.0) setOperatorAnim("Run", 0.15);
      else if (speedMag > 0.32) setOperatorAnim("Walk", 0.15);
      else setOperatorAnim("Idle", 0.20);
    }

    // Reverse Walk/Run playback when backpedaling + sync playback speed to ground velocity (zero foot-skating!)
    const activeAct = opActions[currentOpAnim];
    if (activeAct) {
      if (currentOpAnim === "Walk" || currentOpAnim === "Run") {
        const wantSign = forwardDot < -0.25 ? -1 : 1;
        currentMoveDirSign = wantSign;
        const refSpeed = currentOpAnim === "Run" ? 4.8 : 2.9;
        const speedScale = THREE.MathUtils.clamp(speedMag / refSpeed, 0.55, 1.45);
        activeAct.setEffectiveTimeScale(speedScale * currentMoveDirSign);
      } else {
        activeAct.setEffectiveTimeScale(1.0);
      }
    }
    opMixer.update(dt);

    // Smooth Lower-Body Travel Yaw + Athletic Strafe/Acceleration Lean + Dodge Dive Posture!
    const targetHipsTwist =
      speedMag > 0.4 && dodgeTimer <= 0
        ? THREE.MathUtils.clamp(strafeDot * (forwardDot < -0.25 ? -0.46 : 0.46), -0.46, 0.46)
        : 0;
    const targetStrafeLean = speedMag > 0.35 ? strafeDot * 0.16 : 0;
    const targetForwardLean = speedMag > 0.35 ? forwardDot * 0.14 : 0;
    const blendRate = 1.0 - Math.exp(-10.0 * dt);
    smoothHipsTwist += (targetHipsTwist - smoothHipsTwist) * blendRate;
    smoothStrafeLean += (targetStrafeLean - smoothStrafeLean) * blendRate;
    smoothForwardLean += (targetForwardLean - smoothForwardLean) * blendRate;

    // Parabolic dodge dive curve (0 -> 1 -> 0 across 0.21s dodge)
    let dodgeCurve = 0;
    let dodgeLocalForward = 0;
    let dodgeLocalStrafe = 0;
    if (dodgeTimer > 0) {
      const du = THREE.MathUtils.clamp(1.0 - dodgeTimer / 0.21, 0, 1);
      dodgeCurve = Math.sin(du * Math.PI);
      dodgeLocalForward = dodgeDir.x * _aimForward.x + dodgeDir.z * _aimForward.z;
      dodgeLocalStrafe = dodgeDir.x * aimRightX + dodgeDir.z * aimRightZ;
    }

    // Procedural Soldier Skeletal Damage Flinch, Downed Pose, Breathing, Recoil Punch & Upper-Body Aim Offset!
    let flinchAmt = 0;
    if (playerFlinchTimer > 0) {
      playerFlinchTimer = Math.max(0, playerFlinchTimer - dt);
      const u = THREE.MathUtils.clamp(1.0 - playerFlinchTimer / 0.38, 0, 1);
      flinchAmt =
        u < 0.18
          ? u / 0.18
          : Math.pow(Math.max(0, 1.0 - (u - 0.18) / 0.82), 1.8);
    }
    const downedAmt =
      playerDownedTimer > 0
        ? Math.min(1.0, 1.0 - Math.max(0, (playerDownedTimer - 1.7) / 0.3))
        : 0.0;

    // Lower-body travel yaw (legs point slightly toward strafe direction while spine counter-twists onto target!)
    soldierModel.rotation.y = Math.PI + smoothHipsTwist;
    soldierModel.position.y = -0.44 * downedAmt - 0.06 * flinchAmt - 0.28 * dodgeCurve;
    soldierModel.rotation.x =
      0.26 * downedAmt - 0.10 * flinchAmt + 0.38 * dodgeCurve * dodgeLocalForward;
    soldierModel.rotation.z = -0.34 * dodgeCurve * dodgeLocalStrafe;

    // Subtle idle breathing & alert head scan + crisp gunfire shoulder punch!
    const breath = Math.sin(elapsed * 2.4) * 0.022;
    const idleScan = speedMag < 0.25 && flinchAmt < 0.01 ? Math.sin(elapsed * 0.9) * 0.07 : 0;
    const recoilKick = rifleRecoil * 1.45;

    if (bSpine) {
      _eFlinch.set(
        smoothForwardLean + breath - 0.42 * flinchAmt + 0.55 * downedAmt + 0.22 * dodgeCurve,
        -smoothHipsTwist * 0.55 + 0.22 * playerFlinchSide * flinchAmt,
        -smoothStrafeLean + 0.16 * playerFlinchSide * flinchAmt
      );
      bSpine.quaternion.multiply(_qFlinch.setFromEuler(_eFlinch));
    }
    if (bSpine1) {
      _eFlinch.set(
        breath * 1.2 - recoilKick * 0.55 - 0.34 * flinchAmt + 0.35 * downedAmt,
        -smoothHipsTwist * 0.45 + recoilKick * 0.28 + 0.18 * playerFlinchSide * flinchAmt,
        0
      );
      bSpine1.quaternion.multiply(_qFlinch.setFromEuler(_eFlinch));
    }
    if (bSpine2) {
      _eFlinch.set(-recoilKick * 0.65 - 0.24 * flinchAmt + 0.22 * downedAmt, recoilKick * 0.32, 0);
      bSpine2.quaternion.multiply(_qFlinch.setFromEuler(_eFlinch));
    }
    if (bHead) {
      _eFlinch.set(
        -recoilKick * 0.35 - 0.48 * flinchAmt + 0.45 * downedAmt - 0.18 * dodgeCurve,
        idleScan - 0.25 * playerFlinchSide * flinchAmt,
        0
      );
      bHead.quaternion.multiply(_qFlinch.setFromEuler(_eFlinch));
    }

    // Responsive mouse aim + Silky Sticky-Lock Auto-Shot (ZERO ping-ponging or jagged target snapping!)
    timeSinceMouseMove += dt;
    let usingAutoAim = false;
    if (cameraMode !== "orbit") {
      // Keep sticky lock on current zombie until dead/offscreen/blocked OR another threat is much closer (>2.0m closer or melee range)
      let lockedDist = Infinity;
      if (lockedAutoTarget && hasClearLineOfSight(lockedAutoTarget)) {
        lockedDist = Math.hypot(
          lockedAutoTarget.root.position.x - operator.position.x,
          lockedAutoTarget.root.position.z - operator.position.z
        );
      } else {
        lockedAutoTarget = null;
      }

      let nearestVisible = lockedAutoTarget ? lockedAutoTarget.root.position : null;
      let bestDist = lockedDist;
      for (const z of swarm.pool) {
        if (!z.active || z.dead || z === lockedAutoTarget) continue;
        if (!hasClearLineOfSight(z)) continue;
        const d = Math.hypot(z.root.position.x - operator.position.x, z.root.position.z - operator.position.z);
        const switchThreshold = lockedAutoTarget ? (d < 2.6 ? lockedDist - 0.4 : lockedDist - 2.0) : Infinity;
        if (d < bestDist && d < switchThreshold) {
          bestDist = d;
          lockedAutoTarget = z;
          nearestVisible = z.root.position;
        }
      }

      let targetYaw = operator.rotation.y;
      const mouseActivelyAiming = (hasMouseMoved && timeSinceMouseMove < 2.8) || isPointerDown;

      if (gpRightStickActive) {
        // Direct 360° Twin-Stick Gamepad Aiming!
        targetYaw = Math.atan2(gpRightAimX, gpRightAimZ);
        aimPoint.set(
          operator.position.x + Math.sin(targetYaw) * 5.5,
          0,
          operator.position.z + Math.cos(targetYaw) * 5.5
        );
      } else if (state.autoShot && state.zombieAI && !mouseActivelyAiming && nearestVisible) {
        // Keyboard-only / One-handed mode: silky sticky-lock Auto-Aim onto on-screen threats!
        usingAutoAim = true;
        aimPoint.copy(nearestVisible);
        targetYaw = Math.atan2(aimPoint.x - operator.position.x, aimPoint.z - operator.position.z);
      } else if (
        !mouseActivelyAiming &&
        !nearestVisible &&
        hasInput &&
        speedMag > 0.45 &&
        timeSinceLastShot > 1.2
      ) {
        // Smart Movement-Facing Out of Combat: smoothly face forward into your walking/sprinting direction in empty corridors!
        targetYaw = Math.atan2(opVel.x, opVel.z);
        lastShotYaw = targetYaw;
        aimPoint.set(
          operator.position.x + Math.sin(targetYaw) * 5.0,
          0,
          operator.position.z + Math.cos(targetYaw) * 5.0
        );
      } else if (holdingShotFacing && !isPointerDown) {
        // Stay cleanly positioned facing the exact direction you just shot!
        targetYaw = lastShotYaw;
        aimPoint.set(
          operator.position.x + Math.sin(lastShotYaw) * 5.0,
          0,
          operator.position.z + Math.cos(lastShotYaw) * 5.0
        );
      } else if (hasMouseMoved) {
        // Pure Twin-Stick Mouse Control: mouse stays 100% in charge whenever you're aiming manually!
        raycaster.setFromCamera(mouseNDC, camera);
        raycaster.ray.intersectPlane(groundPlane, aimPoint);
        targetYaw = Math.atan2(aimPoint.x - operator.position.x, aimPoint.z - operator.position.z);
      } else if (nearestVisible) {
        usingAutoAim = true;
        aimPoint.copy(nearestVisible);
        targetYaw = Math.atan2(aimPoint.x - operator.position.x, aimPoint.z - operator.position.z);
      }
      if (snapAimNextShot) {
        operator.rotation.y = targetYaw;
        snapAimNextShot = false;
      } else {
        let diff = targetYaw - operator.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turnRate = usingAutoAim ? 10.5 : 16.5;
        operator.rotation.y += diff * (1.0 - Math.exp(-turnRate * dt));
      }
    }

    // Rifle sway (step-bob synced!) + crisp recoil + tactical melee shove sweep + reload tilt + dodge tuck + damage flinch
    rifleRecoil = Math.max(0, rifleRecoil - dt * 1.15);
    const reloadCurve = reloadTimer > 0 ? Math.sin((1.0 - reloadTimer / RELOAD_DURATION) * Math.PI) : 0;
    const shoveCurve = shoveTimer > 0 ? Math.sin((1.0 - shoveTimer / 0.24) * Math.PI) : 0;
    const stepBobY = Math.sin(elapsed * (speedMag > 4.0 ? 13 : speedMag > 0.5 ? 8.5 : 2.4)) * (speedMag > 0.5 ? 0.018 : 0.006);
    const stepBobX = Math.cos(elapsed * (speedMag > 4.0 ? 6.5 : 4.25)) * (speedMag > 0.5 ? 0.014 : 0.0);
    rifle.position.set(
      rifleBasePos.x + stepBobX + 0.08 * playerFlinchSide * flinchAmt + 0.07 * dodgeCurve - 0.05 * reloadCurve - 0.14 * shoveCurve,
      rifleBasePos.y + stepBobY - 0.09 * flinchAmt - 0.42 * downedAmt - 0.26 * dodgeCurve - 0.14 * reloadCurve + 0.04 * shoveCurve,
      rifleBasePos.z - rifleRecoil - 0.14 * flinchAmt - 0.12 * dodgeCurve - 0.04 * reloadCurve + 0.28 * shoveCurve
    );
    rifle.rotation.set(
      -rifleRecoil * 1.35 - 0.42 * flinchAmt + 0.55 * downedAmt + 0.28 * dodgeCurve + 0.36 * reloadCurve - 0.18 * shoveCurve,
      0.28 * playerFlinchSide * flinchAmt - 0.35 * dodgeCurve - 0.42 * reloadCurve + 1.05 * shoveCurve,
      0.24 * playerFlinchSide * flinchAmt - smoothStrafeLean * 0.65 + 0.35 * reloadCurve + 0.35 * shoveCurve
    );

    // Two-Handed 2-Bone Arm IK
    operator.updateMatrixWorld(true);
    rightGripAnchor.getWorldPosition(_wRightGrip);
    leftGripAnchor.getWorldPosition(_wLeftGrip);
    rightPoleAnchor.getWorldPosition(_wRightPole);
    leftPoleAnchor.getWorldPosition(_wLeftPole);
    solveTwoBoneIK(bRightArm, bRightForeArm, bRightHand, _wRightGrip, _wRightPole);
    solveTwoBoneIK(bLeftArm, bLeftForeArm, bLeftHand, _wLeftGrip, _wLeftPole);

    // Dynamic laser sight, projected laser dot & floor reticle
    const rayInfo = traceRifleRay();
    if (state.flashlight) {
      const lp = laserGeom.attributes.position.array;
      lp[0] = rayInfo.start.x;
      lp[1] = rayInfo.start.y;
      lp[2] = rayInfo.start.z;
      lp[3] = rayInfo.end.x;
      lp[4] = rayInfo.end.y;
      lp[5] = rayInfo.end.z;
      laserGeom.attributes.position.needsUpdate = true;
      laserDot.position.copy(rayInfo.end);
      laserDot.visible = Boolean(rayInfo.hitZombie || rayInfo.hitObstacle);
    }
    reticleGroup.position.set(aimPoint.x, 0.025, aimPoint.z);
    reticleGroup.scale.setScalar(
      reloadTimer > 0 ? 1.0 + Math.sin(elapsed * 14.0) * 0.14 : 1.0 + rifleRecoil * 3.8
    );
    reticleMat.color.setHex(
      reloadTimer > 0 ? 0xfbbf24 : rayInfo.hitBarrel ? 0xff7722 : rayInfo.hitZombie ? 0xff3333 : 0x38bdf8
    );

    // Unified Manual Hold-Fire (Mouse / Gamepad RT / Mobile FIRE Button) & Smart Auto-Shot AFTER rifle & IK matrices are up-to-date!
    const wantManualFire = (isPointerDown || gpFire || touchFiring) && cameraMode !== "orbit";
    const wantAutoFire =
      state.autoShot &&
      state.zombieAI &&
      cameraMode !== "orbit" &&
      Boolean(rayInfo.hitZombie) &&
      isZombieOnScreen(rayInfo.hitZombie);

    if (playerDownedTimer <= 0 && fireCooldown <= 0 && (wantManualFire || wantAutoFire)) {
      if (wantAutoFire && !wantManualFire) {
        _screenProj.copy(rayInfo.end).project(camera);
        lastMouseScreenX = (_screenProj.x * 0.5 + 0.5) * window.innerWidth;
        lastMouseScreenY = (-_screenProj.y * 0.5 + 0.5) * window.innerHeight;
      }
      fireWeapon();
    }

    // Soldier armor hurt flash
    if (playerArmorFlash > 0) {
      playerArmorFlash = Math.max(0, playerArmorFlash - dt);
      const t = playerArmorFlash / 0.24;
      for (const m of soldierMaterials) {
        m.emissive.setRGB(0.85 * t, 0.06 * t, 0.04 * t);
      }
    }

    // Screen-space damage vignette & banners
    playerHurtFlash = Math.max(0, playerHurtFlash - dt * 2.2);
    const lowHpPulse =
      playerHP <= 35 && playerHP > 0
        ? 0.26 + 0.16 * (0.5 + 0.5 * Math.sin(elapsed * 6.5))
        : 0.0;
    domVignette.style.opacity = String(Math.min(1, Math.max(playerHurtFlash * 0.92, lowHpPulse)));

    if (playerDamageBannerTimer > 0) {
      playerDamageBannerTimer -= dt;
      if (playerDamageBannerTimer <= 0) {
        domBanner.classList.add("hidden");
        if (playerHP > 35) domCombatHud.classList.remove("hurt");
      }
    }

    if (hitmarkerTimer > 0) {
      hitmarkerTimer -= dt;
      if (hitmarkerTimer <= 0) domHitmarker.classList.add("hidden");
    }

    // 2. 2D Proximity Chunk Streaming (Harbor + Procedural Town/Forest/Snow Biomes!)
    const newlyStreamed =
      warehouse.updateStreaming(operator.position.x, operator.position.z) ||
      biomes.updateStreaming(operator.position.x, operator.position.z);
    if (newlyStreamed && domStreamStatus) {
      domStreamStatus.textContent = `Streamed in: ${newlyStreamed.code} ${newlyStreamed.name}`;
    }

    const activeBiome = biomes.update(dt, elapsed, operator.position, {
      sceneFog,
      dripsEnabled: state.drips,
    });

    swarm.update(dt, {
      aiEnabled: state.zombieAI,
      playerPos: operator.position,
      playerDowned: playerDownedTimer > 0,
      camera,
      dripsEnabled: state.drips,
    });

    const mission = swarm.getMissionState(operator.position);
    if (mission.waypoint && cameraMode !== "orbit" && !mission.missionComplete) {
      const wdx = mission.waypoint.x - operator.position.x;
      const wdz = mission.waypoint.z - operator.position.z;
      const wDist = Math.hypot(wdx, wdz);
      const navYaw = Math.atan2(wdx, wdz);

      // Update diegetic 3D Navigation Chevron orbiting the Soldier
      navArrowGroup.visible = wDist > 1.8;
      navArrowGroup.position.set(operator.position.x, 0, operator.position.z);
      navArrowGroup.rotation.y = navYaw;
      const isNavPriority = mission.phase === "advance" || mission.phase === "extract";
      navArrowMat.color.setHex(isNavPriority ? 0x34d399 : 0x38bdf8);
      navArrowMat.opacity = isNavPriority
        ? 0.72 + 0.25 * Math.sin(elapsed * 6.0)
        : 0.26;
      navArrowMesh.position.z = 1.44 + (isNavPriority ? Math.sin(elapsed * 6.0) * 0.14 : 0);

      // Show pulsing 3D floor waypoint ring at the open gate threshold during "advance" phase!
      waypointBeacon.visible = mission.phase === "advance";
      if (waypointBeacon.visible) {
        waypointBeacon.position.set(mission.waypoint.x, 0.045, mission.waypoint.z);
        const bp = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
        waypointBeacon.scale.setScalar(0.92 + bp * 0.16);
        waypointBeaconMat.opacity = 0.45 + bp * 0.4;
      }

      // Rotate top-center compass arrow & distance readout
      const screenAngDeg = (Math.atan2(wdz, wdx) * 180) / Math.PI;
      domNavArrow.style.transform = `rotate(${screenAngDeg.toFixed(0)}deg)`;
      domNavDist.textContent = `${Math.round(wDist)}m ${compassCardinal(wdx, wdz)}`;
      domNavPill.classList.toggle("extract", isNavPriority);
    } else {
      navArrowGroup.visible = false;
      waypointBeacon.visible = false;
    }

    miniMapTimer -= dt;
    if (miniMapTimer <= 0) {
      drawMiniMap(mission, elapsed);
      miniMapTimer = 0.05;
    }

    hudSyncTimer -= dt;
    if (hudSyncTimer <= 0) {
      domWaveNum.textContent = `${mission.zoneNumber}/${mission.totalZones}`;
      domSwarmCount.textContent = `${mission.remaining}`;
      const inOuterBiome = activeBiome.id === "town" || activeBiome.id === "forest" || activeBiome.id === "snow";
      domZoneBadge.textContent = inOuterBiome
        ? `${activeBiome.icon} ${activeBiome.name} · ${activeBiome.weather}`
        : `SECTOR ${mission.zoneNumber}/${mission.totalZones} · ${mission.zoneName}`;
      domZoneBadge.classList.toggle("advance", mission.phase === "advance" || mission.phase === "extract" || inOuterBiome);
      domMissionObj.textContent = inOuterBiome
        ? `Exploring ${activeBiome.name} (Walk S for Harbor)`
        : mission.objectiveText;
      if (domStreamPill) {
        const allChunks = [...warehouse.worldChunks, ...biomes.biomeChunks];
        const loadedCount = allChunks.filter((c) => c.loaded).length;
        domStreamPill.textContent = `CHUNKS ${loadedCount}/${allChunks.length} · ${activeBiome.icon} ${activeBiome.weather}`;
      }
      hudSyncTimer = 0.15;
    }

    // Player footstep puddle ripples + wet bootprints trailing out of puddles + splash SFX
    splashCooldown -= dt;
    if (speedMag > 0.5) {
      let opInPuddle = false;
      for (const p of warehouse.puddles) {
        if (Math.hypot(operator.position.x - p.x, operator.position.z - p.z) < p.r) {
          opInPuddle = true;
          opWetSteps = 5;
          if (state.drips && splashCooldown <= 0) {
            warehouse.spawnRipple(operator.position.x, operator.position.z, 4.5);
            sound.playSplash();
            splashCooldown = 0.36;
          }
          break;
        }
      }
      if (!opInPuddle && opWetSteps > 0) {
        opFootprintTimer -= dt;
        if (opFootprintTimer <= 0) {
          opFootSide *= -1;
          warehouse.spawnFootprint(
            operator.position.x,
            operator.position.z,
            operator.rotation.y,
            0.13 * opFootSide
          );
          opWetSteps--;
          opFootprintTimer = 0.28;
        }
      }
    }

    // Pooled rising barrel gunsmoke wisps
    for (let i = 0; i < gunSmokes.length; i++) {
      const gs = gunSmokes[i];
      if (!gs.active) continue;
      gs.age += dt;
      if (gs.age >= gs.life) {
        gs.active = false;
        gs.sprite.visible = false;
      } else {
        const gt = gs.age / gs.life;
        gs.sprite.position.addScaledVector(gs.vel, dt);
        gs.sprite.scale.setScalar(0.24 + gt * 0.72);
        gs.sprite.material.opacity = (1.0 - gt) * 0.34;
      }
    }

    // Muzzle flash (smooth eye-friendly exponential decay, zero strobe!), impact light, tracers, particles & shell casings
    if (muzzleTimer > 0) {
      muzzleTimer -= dt;
      muzzleLight.intensity *= Math.exp(-24.0 * dt);
      if (muzzleTimer <= 0) {
        muzzleLight.intensity = 0;
        flashStarGroup.visible = false;
      }
    }
    if (impactLightTimer > 0) {
      impactLightTimer -= dt;
      impactLight.intensity *= Math.exp(-24.0 * dt);
      if (impactLightTimer <= 0) impactLight.intensity = 0;
    }
    if (explosionLightTimer > 0) {
      explosionLightTimer = Math.max(0, explosionLightTimer - dt);
      explosionLight.intensity = 48 * Math.pow(explosionLightTimer / 0.42, 1.6);
    }
    for (let i = 0; i < explosionRings.length; i++) {
      const er = explosionRings[i];
      if (!er.active) continue;
      er.age += dt;
      if (er.age >= er.life) {
        er.active = false;
        er.mesh.visible = false;
      } else {
        const et = er.age / er.life;
        er.mesh.scale.setScalar((er.startScale ?? 1.0) + et * (er.maxScale ?? 9.5));
        er.mesh.material.opacity = (1.0 - et) * (er.startOpacity ?? 0.9);
      }
    }
    // Update pooled world-projected floating damage popups
    for (let i = 0; i < dmgPopPool.length; i++) {
      const p = dmgPopPool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.el.style.display = "none";
      } else {
        const pt = p.age / p.life;
        _screenProj.copy(p.worldPos);
        _screenProj.y += pt * 0.85;
        _screenProj.project(camera);
        if (_screenProj.z > 1) {
          p.el.style.display = "none";
        } else {
          p.el.style.display = "block";
          p.el.style.left = `${(_screenProj.x * 0.5 + 0.5) * window.innerWidth}px`;
          p.el.style.top = `${(-_screenProj.y * 0.5 + 0.5) * window.innerHeight}px`;
          p.el.style.opacity = String(1.0 - pt * pt);
        }
      }
    }
    for (let i = 0; i < tracers.length; i++) {
      const tr = tracers[i];
      if (!tr.active) continue;
      tr.age += dt;
      if (tr.age >= tr.life) {
        tr.active = false;
        tr.mesh.visible = false;
      } else {
        tr.mesh.material.opacity = 1.0 - tr.age / tr.life;
      }
    }
    for (let i = 0; i < impactParticles.length; i++) {
      const p = impactParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
      } else {
        p.vel.y -= 10.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.mesh.position.y < 0.02) {
          p.mesh.position.y = 0.02;
          p.vel.multiplyScalar(0.28);
        }
        p.mesh.scale.setScalar(p.baseScale * Math.max(0.05, 1.0 - p.age / p.life));
      }
    }
    for (let i = 0; i < shellCasings.length; i++) {
      const s = shellCasings[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        s.vel.y -= 11.0 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.spin.x * dt;
        s.mesh.rotation.y += s.spin.y * dt;
        if (s.mesh.position.y < 0.015) {
          s.mesh.position.y = 0.015;
          s.vel.y = Math.abs(s.vel.y) * 0.42;
          s.vel.x *= 0.65;
          s.vel.z *= 0.65;
          s.spin.multiplyScalar(0.6);
        }
      }
    }

    // 3. Silky Steadicam Camera Modes (ZERO white-noise jitter or target-switch camera lurch!)
    camShake = Math.max(0, camShake - dt * 1.6);
    camKick.multiplyScalar(Math.exp(-10.0 * dt));
    // Smooth low-frequency sinusoidal tremor ONLY on big explosions/claw hits (never dizzy random white-noise!)
    const sx = camShake > 0.005 ? Math.sin(elapsed * 26.0) * camShake * 0.42 : 0;
    const sy = camShake > 0.005 ? Math.cos(elapsed * 21.0) * camShake * 0.30 : 0;

    const effectiveZoom =
      camera.aspect < 0.85
        ? topDownZoom * 1.38
        : camera.aspect < 1.15
          ? topDownZoom * 1.16
          : topDownZoom;

    if (cameraMode === "topdown") {
      // Gentle damped look-ahead (clamped to ±0.85m and slowly smoothed so Auto-Shot target switches NEVER jerk the camera!)
      const rawAheadX = usingAutoAim ? 0 : (aimPoint.x - operator.position.x) * 0.14;
      const rawAheadZ = usingAutoAim ? 0 : (aimPoint.z - operator.position.z) * 0.14;
      _camLookAhead.set(
        THREE.MathUtils.clamp(rawAheadX, -0.85, 0.85),
        0,
        THREE.MathUtils.clamp(rawAheadZ, -0.85, 0.85)
      );
      _smoothLookAhead.lerp(_camLookAhead, 1.0 - Math.exp(-2.8 * dt));

      const zTilt = effectiveZoom * 0.24;
      const focusX = operator.position.x + _smoothLookAhead.x;
      const focusZ = operator.position.z + _smoothLookAhead.z - 0.3;

      _desiredCam.set(focusX + camKick.x + sx, effectiveZoom + sy, focusZ + zTilt + camKick.z);
      camera.position.lerp(_desiredCam, 1.0 - Math.exp(-6.2 * dt));

      _lookTarget.set(focusX + camKick.x * 0.25, 0.5, focusZ + camKick.z * 0.25);
      camera.lookAt(_lookTarget);
    } else if (cameraMode === "iso") {
      const rawAheadX = usingAutoAim ? 0 : (aimPoint.x - operator.position.x) * 0.12;
      const rawAheadZ = usingAutoAim ? 0 : (aimPoint.z - operator.position.z) * 0.12;
      _camLookAhead.set(
        THREE.MathUtils.clamp(rawAheadX, -0.75, 0.75),
        0,
        THREE.MathUtils.clamp(rawAheadZ, -0.75, 0.75)
      );
      _smoothLookAhead.lerp(_camLookAhead, 1.0 - Math.exp(-2.8 * dt));

      const scale = effectiveZoom / 14.2;
      const focusX = operator.position.x + _smoothLookAhead.x + 0.6;
      const focusZ = operator.position.z + _smoothLookAhead.z - 0.5;

      _desiredCam.set(
        focusX - 0.6 + camKick.x + sx,
        10.0 * scale + sy,
        focusZ + 10.6 * scale + camKick.z
      );
      camera.position.lerp(_desiredCam, 1.0 - Math.exp(-5.8 * dt));

      _lookTarget.set(focusX + camKick.x * 0.25, 0.55, focusZ + camKick.z * 0.25);
      camera.lookAt(_lookTarget);
    } else {
      orbit.update();
    }

    warehouse.update(dt, elapsed);
    renderFrame();
  }

  window.addEventListener("resize", () => {
    const mobileNow = isTouchDevice || window.innerWidth <= 920;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobileNow ? 1.5 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    filmGradePass.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
  });

  window.__REALISM_LAB__ = {
    state,
    PRESETS,
    applyAllSettings,
    syncUI,
    setOperatorAnim,
    setCameraMode,
    setZoom: (z) => {
      topDownZoom = THREE.MathUtils.clamp(z, 8.5, 32.0);
    },
    fireWeapon,
    damagePlayer,
    getPlayerHP: () => playerHP,
    getFPS: () => lastFps,
    swarm,
    operator,
    warehouse,
    biomes,
    renderer,
    camera,
    scene,
  };

  animate();
}

init().catch((err) => console.error("Failed to initialize Warehouse Realism Lab:", err));
