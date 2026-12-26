import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

/**
 * Ensures uv2 exists so Three.js aoMap works cleanly on all geometries.
 */
function ensureUV2(geom) {
  if (geom && geom.attributes.uv && !geom.attributes.uv2) {
    geom.setAttribute("uv2", geom.attributes.uv);
  }
  return geom;
}

function createHazardStripeTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#b88a14";
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = "#141618";
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x - 8, 64);
    ctx.lineTo(x - 32, 64);
    ctx.closePath();
    ctx.fill();
  }
  // Chipped paint & gritty industrial wear
  for (let i = 0; i < 420; i++) {
    const px = (i * 53) % 256;
    const py = (i * 29) % 64;
    const r = 1 + (i % 5);
    ctx.fillStyle = i % 2 === 0 ? "rgba(28,30,32,0.52)" : "rgba(70,64,54,0.38)";
    ctx.fillRect(px, py, r * 1.4, r);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialSoftTexture(r, g, b, innerAlpha = 0.45) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0.0, `rgba(${r},${g},${b},${innerAlpha})`);
  grad.addColorStop(0.45, `rgba(${r},${g},${b},${innerAlpha * 0.45})`);
  grad.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * Custom GLSL Volumetric Light Shaft shader with smooth Fresnel edge falloff,
 * axial distance decay, and subtle drifting dust haze (eliminates hard cone edges!).
 */
export function createVolumetricBeamMaterial(colorHex, opacity = 0.22) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // vUv.y = 1 at cone tip (light source), 0 at cone far base
        vec3 V = normalize(vViewPos);
        vec3 N = normalize(vNormalView);
        float fresnel = pow(abs(dot(N, V)), 2.1);

        // Smooth fade at both tip and far end
        float tipFade = smoothstep(1.0, 0.86, vUv.y);
        float distFade = pow(smoothstep(0.0, 0.85, vUv.y), 1.55);

        // Drifting dusty warehouse haze inside the beam
        float dust = 0.78 + 0.22 * noise(vec2(vUv.x * 8.0 + uTime * 0.08, vUv.y * 5.0 - uTime * 0.14));

        float alpha = fresnel * tipFade * distFade * dust * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Balanced procedural Warehouse HDRI Environment for PMREMGenerator.
 * Gives realistic soft reflections of overhead fluorescent strips and red emergency glow
 * without creating blown-out white circular blobs in puddles.
 */
export function buildWarehouseEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090d12);

  const box = new THREE.Mesh(
    new THREE.BoxGeometry(28, 12, 24),
    new THREE.MeshBasicMaterial({ color: 0x0e1319, side: THREE.BackSide })
  );
  envScene.add(box);

  // Subtle elongated fluorescent ceiling strips
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.9, 3.3) });
  for (const [x, z] of [[-4.2, -2.0], [3.0, -2.5], [-0.5, 2.8]]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.28), stripMat);
    strip.position.set(x, 5.7, z);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Soft red industrial accent on northeast wall
  const redGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 1.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.45, 0.22), side: THREE.DoubleSide })
  );
  redGlow.position.set(8.2, 3.2, -7.8);
  envScene.add(redGlow);

  // Subtle warm-slate concrete floor bounce
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 22),
    new THREE.MeshBasicMaterial({ color: 0x13171c })
  );
  floorBounce.rotation.x = -Math.PI / 2;
  floorBounce.position.y = -5.5;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return rt.texture;
}

export function buildWarehouse({ scene, pbr, waterNormal, puddleMask, loadedProps, isMobile = false }) {
  const shadowRes = isMobile ? 1024 : 2048;
  const reflectorRes = isMobile ? 512 : 1024;
  const colliders = [];
  const addCollider = (cx, cz, halfW, halfD) => {
    colliders.push({
      minX: cx - halfW,
      maxX: cx + halfW,
      minZ: cz - halfD,
      maxZ: cz + halfD,
    });
  };

  // ── 1. Dual-Source PBR Materials (2K Poly Haven Scans + Rust Procedural) ───
  const concreteMat = pbr.createSet("concrete", {
    scannedName: "concrete_scanned",
    scannedRepeatX: 5.5,
    scannedRepeatY: 4.5,
    scannedMetalness: 0.0,
    repeatX: 4.5,
    repeatY: 3.7,
    normalScale: 1.25,
    roughness: 1.0,
    metalness: 0.0,
    aoIntensity: 1.15,
  });

  const corrugatedMat = pbr.createSet("corrugated", {
    scannedName: "corrugated_scanned",
    scannedRepeatX: 4.5,
    scannedRepeatY: 1.5,
    scannedMetalness: 0.58,
    repeatX: 5,
    repeatY: 1.5,
    normalScale: 1.35,
    roughness: 1.0,
    metalness: 1.0,
    aoIntensity: 1.15,
  });

  const woodMat = pbr.createSet("wood", {
    repeatX: 1.1,
    repeatY: 1.1,
    normalScale: 1.15,
    roughness: 1.0,
    metalness: 0.0,
    aoIntensity: 1.0,
  });

  const rustMetalMat = pbr.createSet("rust_metal", {
    scannedName: "rust_metal_scanned",
    scannedRepeatX: 2.0,
    scannedRepeatY: 2.0,
    scannedMetalness: 0.55,
    repeatX: 1.8,
    repeatY: 1.8,
    normalScale: 1.25,
    roughness: 1.0,
    metalness: 1.0,
    aoIntensity: 1.0,
  });

  // ── 2. Continuous 5-Sector Streamed World Partition Groups ──────────────────
  // Each sector lives in its own chunk group that streams IN/OUT dynamically by player proximity!
  const chunkRailyard = new THREE.Group(); // Sector 1: x -44 -> -26
  const chunkAnnex = new THREE.Group();    // Sector 2: x -26 -> -11
  const chunkWarehouse = new THREE.Group();// Sector 3: x -11 -> +11 (Main Leaking Warehouse)
  const chunkDocks = new THREE.Group();    // Sector 4: x +11 -> +28 (Container Docks Apron)
  const chunkPier = new THREE.Group();     // Sector 5: x +28 -> +40.5 (Timber Harbor Pier & Boat)
  scene.add(chunkRailyard, chunkAnnex, chunkWarehouse, chunkDocks, chunkPier);

  const W = 22;
  const D = 18;
  const H = 5.4;

  const floor = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(W, D)), concreteMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  chunkWarehouse.add(floor);

  const northWall = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(W, H, 0.35)), corrugatedMat);
  northWall.position.set(0, H / 2, -D / 2);
  northWall.receiveShadow = true;
  northWall.castShadow = true;
  chunkWarehouse.add(northWall);

  // West Wall between Sector 2 (West Cargo Annex) & Sector 3 (Main Warehouse) with 5.0m Security Bulkhead Gate 1!
  const westWallN = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, H, 6.5)), corrugatedMat);
  westWallN.position.set(-W / 2, H / 2, -5.75);
  westWallN.receiveShadow = true;
  westWallN.castShadow = true;
  chunkWarehouse.add(westWallN);
  addCollider(-W / 2, -5.75, 0.28, 3.25);

  const westWallS = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, 1.55, 6.5)), corrugatedMat);
  westWallS.position.set(-W / 2, 0.775, 5.75);
  westWallS.receiveShadow = true;
  westWallS.castShadow = true;
  chunkWarehouse.add(westWallS);
  addCollider(-W / 2, 5.75, 0.28, 3.25);

  // ── SECTOR 2: WEST CARGO ANNEX (x: -26.0 -> -11.0, z: -9.0 -> +9.0) ─────────
  const ANNEX_W = 15.0;
  const RAIL_W = 18.0; // Sector 1 Outer Railyard: x: -44.0 -> -26.0
  const annexFloor = new THREE.Mesh(ensureUV2(new THREE.PlaneGeometry(ANNEX_W, D)), concreteMat);
  annexFloor.rotation.x = -Math.PI / 2;
  annexFloor.position.set(-W / 2 - ANNEX_W / 2, 0, 0);
  annexFloor.receiveShadow = true;
  chunkAnnex.add(annexFloor);

  const annexNorthWall = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(ANNEX_W, H, 0.35)), corrugatedMat);
  annexNorthWall.position.set(-W / 2 - ANNEX_W / 2, H / 2, -D / 2);
  annexNorthWall.receiveShadow = true;
  annexNorthWall.castShadow = true;
  chunkAnnex.add(annexNorthWall);

  // Split West Annex Entry Wall at x = -26.0 (5.0m Security Gate 0 opening from Sector 1 Railyard!)
  const annexWestN = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, H, 6.5)), corrugatedMat);
  annexWestN.position.set(-26.0, H / 2, -5.75);
  annexWestN.receiveShadow = true;
  annexWestN.castShadow = true;
  chunkAnnex.add(annexWestN);
  addCollider(-26.0, -5.75, 0.28, 3.25);

  const annexWestS = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, 1.55, 6.5)), corrugatedMat);
  annexWestS.position.set(-26.0, 0.775, 5.75);
  annexWestS.receiveShadow = true;
  annexWestS.castShadow = true;
  chunkAnnex.add(annexWestS);
  addCollider(-26.0, 5.75, 0.28, 3.25);

  const annexSouthWall = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(ANNEX_W, 0.85, 0.35)), corrugatedMat);
  annexSouthWall.position.set(-W / 2 - ANNEX_W / 2, 0.425, D / 2);
  annexSouthWall.receiveShadow = true;
  chunkAnnex.add(annexSouthWall);

  const annexLampLight = new THREE.SpotLight(0xffcb8c, 52, 24, Math.PI * 0.46, 0.72, 1.35);
  annexLampLight.position.set(-18.2, 4.9, -0.5);
  annexLampLight.target.position.set(-18.2, 0, -0.5);
  chunkAnnex.add(annexLampLight);
  chunkAnnex.add(annexLampLight.target);

  const annexAccentLight = new THREE.PointLight(0x38bdf8, 12, 13, 1.6);
  annexAccentLight.position.set(-24.2, 3.2, -6.5);
  chunkAnnex.add(annexAccentLight);

  // ── SECTOR 1: OUTER RAILYARD & LOADING ROAD (x: -44.0 -> -26.0, z: -9.5 -> +9.5) ──
  const railyardFloor = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(RAIL_W, 1.6, 19.0)), concreteMat);
  railyardFloor.position.set(-35.0, -0.8, 0);
  railyardFloor.receiveShadow = true;
  chunkRailyard.add(railyardFloor);

  // Embedded twin rusted industrial steel rail tracks + timber ties + steel Rail Buffer Stop!
  const tieGeom = new THREE.BoxGeometry(0.32, 0.035, 2.25);
  for (let rx = -42.4; rx <= -27.2; rx += 1.05) {
    const tie = new THREE.Mesh(tieGeom, woodMat);
    tie.position.set(rx, 0.012, -3.4);
    tie.receiveShadow = true;
    chunkRailyard.add(tie);
  }
  const railGeom = new THREE.BoxGeometry(15.8, 0.065, 0.09);
  for (const rz of [-4.15, -2.65]) {
    const rail = new THREE.Mesh(railGeom, rustMetalMat);
    rail.position.set(-34.8, 0.038, rz);
    rail.receiveShadow = true;
    chunkRailyard.add(rail);
  }
  // Steel Rail Buffer Stop at West end of track so tracks end cleanly instead of clipping into the wall!
  const bufferBar = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.22, 0.24, 2.2)), rustMetalMat);
  bufferBar.position.set(-42.75, 0.62, -3.4);
  bufferBar.castShadow = true;
  chunkRailyard.add(bufferBar);
  for (const rz of [-4.15, -2.65]) {
    const strut = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.14, 0.72, 0.14)), rustMetalMat);
    strut.position.set(-42.75, 0.36, rz);
    strut.rotation.z = -0.25;
    strut.castShadow = true;
    chunkRailyard.add(strut);
  }

  // Clean weathered concrete perimeter curbs with dark steel coping caps along West & North edges
  const yardBarrierW = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.55, 1.25, 19.0)), concreteMat);
  yardBarrierW.position.set(-44.0, 0.625, 0);
  yardBarrierW.castShadow = true;
  yardBarrierW.receiveShadow = true;
  chunkRailyard.add(yardBarrierW);
  const yardCapW = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 19.1), rustMetalMat);
  yardCapW.position.set(-44.0, 1.28, 0);
  chunkRailyard.add(yardCapW);

  // Split North Railyard Concrete Barrier cleanly around the 7.6m West Harbor Road Gateway (x: -37.8 -> -30.2) leading straight into Harborview Town!
  for (const [bx, bw] of [[-41.0, 6.4], [-28.1, 4.2]]) {
    const bMesh = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(bw, 1.25, 0.45)), concreteMat);
    bMesh.position.set(bx, 0.625, -9.4);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    chunkRailyard.add(bMesh);
    const bCap = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.08, 0.52), rustMetalMat);
    bCap.position.set(bx, 1.28, -9.4);
    chunkRailyard.add(bCap);
    addCollider(bx, -9.4, bw / 2, 0.3);
  }
  // Steel road bollards framing the wide-open North road exit to Harborview Town
  const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.05, 10);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.4 });
  for (const gx of [-37.7, -30.3]) {
    const bPost = new THREE.Mesh(bollardGeo, bollardMat);
    bPost.position.set(gx, 0.525, -9.4);
    chunkRailyard.add(bPost);
    addCollider(gx, -9.4, 0.2, 0.2);
  }

  const yardLampSpot = new THREE.SpotLight(0xffb45c, 58, 28, Math.PI * 0.48, 0.85, 1.3);
  yardLampSpot.position.set(-36.5, 5.2, -7.2);
  yardLampSpot.target.position.set(-34.5, 0, -0.5);
  chunkRailyard.add(yardLampSpot);
  chunkRailyard.add(yardLampSpot.target);

  const yardCoolFill = new THREE.PointLight(0x5fa8e8, 16, 20, 1.5);
  yardCoolFill.position.set(-30.5, 4.2, 4.5);
  chunkRailyard.add(yardCoolFill);

  // East Wall with WIDE OPEN 5.6m Loading Bay Outlet (z = -2.8 to +2.8) leading out to the Harbor Docks!
  const eastWallN = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, H, 6.2)), corrugatedMat);
  eastWallN.position.set(W / 2, H / 2, -5.9);
  eastWallN.receiveShadow = true;
  eastWallN.castShadow = true;
  chunkWarehouse.add(eastWallN);
  addCollider(W / 2, -5.9, 0.28, 3.12);

  const eastWallS = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.35, 1.55, 6.2)), corrugatedMat);
  eastWallS.position.set(W / 2, 0.775, 5.9);
  eastWallS.receiveShadow = true;
  eastWallS.castShadow = true;
  chunkWarehouse.add(eastWallS);
  addCollider(W / 2, 5.9, 0.28, 3.12);

  // Loading bay doorway steel jambs, overhead lintel + partially rolled-up shutter & glowing green EXIT sign
  const doorHeaderGroup = new THREE.Group();
  const shutterMat = pbr.createSet("rust_metal", {
    scannedName: "rust_metal_scanned",
    scannedRepeatX: 3.0,
    scannedRepeatY: 1.0,
    scannedMetalness: 0.65,
    repeatX: 2.5,
    repeatY: 1.0,
    normalScale: 1.1,
  });
  const doorLintel = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.55, 1.45, 5.9)), shutterMat);
  doorLintel.position.set(W / 2, H - 0.725, 0);
  doorLintel.castShadow = true;
  doorHeaderGroup.add(doorLintel);

  // Crisp illuminated green "EXIT" industrial sign on BOTH interior and exterior faces of loading bay!
  const exitCanvas = document.createElement("canvas");
  exitCanvas.width = 256;
  exitCanvas.height = 96;
  const ectx = exitCanvas.getContext("2d");
  ectx.fillStyle = "#062e1c";
  ectx.fillRect(0, 0, 256, 96);
  ectx.strokeStyle = "#34d399";
  ectx.lineWidth = 6;
  ectx.strokeRect(6, 6, 244, 84);
  ectx.fillStyle = "#6ee7b7";
  ectx.font = "bold 46px -apple-system, BlinkMacSystemFont, sans-serif";
  ectx.textAlign = "center";
  ectx.textBaseline = "middle";
  ectx.fillText("EXIT", 128, 50);
  const exitTex = new THREE.CanvasTexture(exitCanvas);
  exitTex.colorSpace = THREE.SRGBColorSpace;

  const exitSignMat = new THREE.MeshStandardMaterial({
    map: exitTex,
    emissive: new THREE.Color(0x10e890),
    emissiveMap: exitTex,
    emissiveIntensity: 2.6,
    roughness: 0.25,
  });
  const exitSignCaseMat = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.5, metalness: 0.7 });
  const exitSignMats = [exitSignMat, exitSignMat, exitSignCaseMat, exitSignCaseMat, exitSignCaseMat, exitSignCaseMat];

  const exitSignMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 1.05), exitSignMats);
  exitSignMesh.position.set(W / 2 - 0.35, 3.88, 0);
  doorHeaderGroup.add(exitSignMesh);
  const exitSignOuter = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 1.05), exitSignMats);
  exitSignOuter.position.set(W / 2 + 0.35, 3.88, 0);
  doorHeaderGroup.add(exitSignOuter);
  chunkWarehouse.add(doorHeaderGroup);

  const exitSignLight = new THREE.PointLight(0x22f09a, 8, 7.5, 1.7);
  exitSignLight.position.set(W / 2 - 0.55, 3.65, 0);
  scene.add(exitSignLight);

  for (const jz of [-2.85, 2.85]) {
    const jamb = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.46, H, 0.22)), rustMetalMat);
    jamb.position.set(W / 2, H / 2, jz);
    jamb.castShadow = true;
    jamb.receiveShadow = true;
    chunkWarehouse.add(jamb);
  }

  const southWall = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(W, 0.85, 0.35)), corrugatedMat);
  southWall.position.set(0, 0.425, D / 2);
  southWall.receiveShadow = true;
  chunkWarehouse.add(southWall);

  // Architectural concrete wall curbs anchoring North & split West walls cleanly around Gate 1 (zero doorway curb obstruction!)
  const curbNorth = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(W - 0.3, 0.24, 0.42)), concreteMat);
  curbNorth.position.set(0, 0.12, -D / 2 + 0.18);
  curbNorth.receiveShadow = true;
  chunkWarehouse.add(curbNorth);

  for (const cz of [-5.75, 5.75]) {
    const curbW = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.42, 0.24, 6.2)), concreteMat);
    curbW.position.set(-W / 2 + 0.18, 0.12, cz);
    curbW.receiveShadow = true;
    chunkWarehouse.add(curbW);
  }

  // Faded Yellow/Black Industrial Safety Hazard Floor Stripes (bay lane markings)
  const decorGroup = new THREE.Group();
  const hazardTex = createHazardStripeTexture();
  hazardTex.repeat.set(9, 1);
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.82,
    metalness: 0.04,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  const northStripe = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 0.26), hazardMat);
  northStripe.rotation.x = -Math.PI / 2;
  northStripe.position.set(0, 0.008, -6.25);
  northStripe.receiveShadow = true;
  decorGroup.add(northStripe);

  const southStripe = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 0.26), hazardMat);
  southStripe.rotation.x = -Math.PI / 2;
  southStripe.position.set(0, 0.008, 6.75);
  southStripe.receiveShadow = true;
  decorGroup.add(southStripe);

  const westStripeTex = hazardTex.clone();
  westStripeTex.needsUpdate = true;
  westStripeTex.repeat.set(6.5, 1);
  const westHazardMat = hazardMat.clone();
  westHazardMat.map = westStripeTex;
  const westStripe = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 0.26), westHazardMat);
  westStripe.rotation.x = -Math.PI / 2;
  westStripe.rotation.z = Math.PI / 2;
  westStripe.position.set(-8.85, 0.008, 0.25);
  westStripe.receiveShadow = true;
  decorGroup.add(westStripe);

  // Loading Bay Outlet Threshold Stripe leading out to the Harbor Docks
  const bayStripeTex = hazardTex.clone();
  bayStripeTex.needsUpdate = true;
  bayStripeTex.repeat.set(3.0, 1);
  const bayHazardMat = hazardMat.clone();
  bayHazardMat.map = bayStripeTex;
  const bayStripe = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 0.34), bayHazardMat);
  bayStripe.rotation.x = -Math.PI / 2;
  bayStripe.rotation.z = Math.PI / 2;
  bayStripe.position.set(W / 2, 0.009, 0);
  bayStripe.receiveShadow = true;
  decorGroup.add(bayStripe);

  // Dark vertical damp water-leak stains streaking down the North corrugated wall
  const leakStainTex = createRadialSoftTexture(8, 10, 12, 0.82);
  const leakStainMat = new THREE.MeshStandardMaterial({
    map: leakStainTex,
    roughness: 0.24,
    metalness: 0.1,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  for (const lx of [-3.8, 1.4, 2.4, 6.0]) {
    const stain = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.8), leakStainMat);
    stain.position.set(lx, 2.4, -D / 2 + 0.21);
    decorGroup.add(stain);
  }
  scene.add(decorGroup);

  // ── 3. Structural Steel I-Beam Columns & Back Bay Girder ────────────────────
  const buildIBeam = (x, z) => {
    const g = new THREE.Group();
    const web = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.12, H, 0.36)), rustMetalMat);
    const fl1 = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.36, H, 0.06)), rustMetalMat);
    fl1.position.z = 0.18;
    const fl2 = fl1.clone();
    fl2.position.z = -0.18;
    const base = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.58, 0.08, 0.58)), rustMetalMat);
    base.position.y = -H / 2 + 0.04;
    for (const m of [web, fl1, fl2, base]) {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    g.position.set(x, H / 2, z);
    chunkWarehouse.add(g);
    addCollider(x, z, 0.35, 0.35);
  };

  for (const [cx, cz] of [
    [-7.5, -5.0],
    [0.0, -5.0],
    [7.5, -5.0],
    [-7.5, 2.5],
    [7.5, 2.5],
  ]) {
    buildIBeam(cx, cz);
  }

  const backGirder = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(W - 0.5, 0.32, 0.28)), rustMetalMat);
  backGirder.position.set(0, H - 0.35, -5.0);
  backGirder.castShadow = true;
  chunkWarehouse.add(backGirder);

  // ── 4. Overhead Leaking Pipe Network + Blender Red Gate Valves ──────────────
  const pipeGroup = new THREE.Group();
  const pipeY = 4.68;

  const mainPipe1 = new THREE.Mesh(
    ensureUV2(new THREE.CylinderGeometry(0.11, 0.11, 20.5, 18)),
    rustMetalMat
  );
  mainPipe1.rotation.z = Math.PI / 2;
  mainPipe1.position.set(0, pipeY, -3.4);
  mainPipe1.castShadow = true;
  pipeGroup.add(mainPipe1);

  const mainPipe2 = new THREE.Mesh(
    ensureUV2(new THREE.CylinderGeometry(0.085, 0.085, 17.5, 18)),
    rustMetalMat
  );
  mainPipe2.rotation.z = Math.PI / 2;
  mainPipe2.position.set(1.0, pipeY + 0.18, -1.5);
  mainPipe2.castShadow = true;
  pipeGroup.add(mainPipe2);

  const crossPipe = new THREE.Mesh(
    ensureUV2(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 14)),
    rustMetalMat
  );
  crossPipe.rotation.x = Math.PI / 2;
  crossPipe.position.set(2.4, pipeY + 0.06, -2.45);
  pipeGroup.add(crossPipe);

  const leakDefs = [
    { x: 2.4, z: -2.0, pipeZ: -3.4, sx: 5.4, sz: 4.5, rot: 0.3 },  // Center-right main puddle
    { x: 1.6, z: 1.4, pipeZ: -1.5, sx: 4.8, sz: 3.9, rot: -0.5 },  // Foreground puddle (drips from overhead pipe/truss)
    { x: -3.8, z: -3.4, pipeZ: -3.4, sx: 4.0, sz: 3.3, rot: 1.1 }, // Back-left puddle
    { x: 6.0, z: -3.4, pipeZ: -3.4, sx: 4.4, sz: 3.7, rot: 2.1 },  // Red sconce reflection puddle
  ];

  // Mount Blender pipe_valve.glb directly ON the overhead pipes!
  for (const lk of leakDefs) {
    if (loadedProps.pipeValve) {
      const valve = loadedProps.pipeValve.clone(true);
      const vy = lk.pipeZ === -1.5 ? pipeY + 0.18 : pipeY;
      valve.position.set(lk.x, vy, lk.pipeZ);
      valve.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          pbr.registerModelMaterial(c.material);
        }
      });
      pipeGroup.add(valve);
    }
  }
  chunkWarehouse.add(pipeGroup);

  // ── 5. Organically Feathered Reflective Water Puddles & Wet Concrete Halos ──
  const puddleGroup = new THREE.Group();
  const wetnessGroup = new THREE.Group();
  const dripGroup = new THREE.Group();

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x060b10),
    roughness: 0.14,
    metalness: 0.10,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
    reflectivity: 0.72,
    envMapIntensity: 0.78,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.38, 0.38),
    alphaMap: puddleMask,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
  });

  const wetHaloMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x090c10),
    roughness: 0.36,
    metalness: 0.02,
    envMapIntensity: 0.45,
    alphaMap: puddleMask,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const puddles = [];
  const droplets = [];
  const ripples = [];

  const dropGeom = new THREE.SphereGeometry(0.025, 8, 8);
  dropGeom.scale(0.6, 2.4, 0.6);
  const dropMat = new THREE.MeshStandardMaterial({
    color: 0xbce6ff,
    roughness: 0.08,
    metalness: 0.1,
    emissive: 0x3b6e8c,
    emissiveIntensity: 0.75,
  });

  const rippleGeom = new THREE.RingGeometry(0.095, 0.106, 32);
  rippleGeom.rotateX(-Math.PI / 2);

  // Pre-allocated ripple pool (zero runtime material creation/disposal!)
  const MAX_RIPPLES = 24;
  let rippleCursor = 0;
  for (let i = 0; i < MAX_RIPPLES; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xaad8f5,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(rippleGeom, mat);
    ring.visible = false;
    dripGroup.add(ring);
    ripples.push({ mesh: ring, active: false, age: 0, life: 1.2, maxScale: 6.5 });
  }

  const spawnRipple = (x, z, maxScale = 6.5) => {
    const r = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
    r.active = true;
    r.age = 0;
    r.life = 1.2;
    r.maxScale = maxScale;
    r.mesh.position.set(x, 0.018, z);
    r.mesh.scale.set(1, 1, 1);
    r.mesh.material.opacity = 0.28;
    r.mesh.visible = true;
  };

  const quadGeom = new THREE.PlaneGeometry(1, 1);
  quadGeom.rotateX(-Math.PI / 2);

  for (const lk of leakDefs) {
    // Larger damp-concrete porosity halo feathered smoothly via puddleMask
    const wetMesh = new THREE.Mesh(quadGeom, wetHaloMat);
    wetMesh.scale.set(lk.sx * 1.28, 1, lk.sz * 1.28);
    wetMesh.position.set(lk.x, 0.005, lk.z);
    wetMesh.rotation.y = lk.rot;
    wetMesh.receiveShadow = true;
    wetnessGroup.add(wetMesh);

    // Reflective water puddle feathered smoothly into wet concrete
    const waterMesh = new THREE.Mesh(quadGeom, waterMat);
    waterMesh.scale.set(lk.sx, 1, lk.sz);
    waterMesh.position.set(lk.x, 0.011, lk.z);
    waterMesh.rotation.y = lk.rot;
    waterMesh.receiveShadow = true;
    puddleGroup.add(waterMesh);

    puddles.push({ x: lk.x, z: lk.z, r: (lk.sx + lk.sz) * 0.20 });

    for (let k = 0; k < 2; k++) {
      const drop = new THREE.Mesh(dropGeom, dropMat);
      drop.position.set(
        lk.x + (Math.random() - 0.5) * 0.10,
        pipeY - 0.25 - k * 2.2,
        lk.z + (Math.random() - 0.5) * 0.10
      );
      dripGroup.add(drop);
      droplets.push({
        mesh: drop,
        originX: lk.x,
        originZ: lk.z,
        vy: -1.4 - k * 2.4,
      });
    }
  }

  scene.add(wetnessGroup);
  scene.add(puddleGroup);
  scene.add(dripGroup);

  // ── 5b. Real-Time Planar Reflection Water Sheet (1 Pass for All 4 Puddles!) ─
  // Evaluates the exact same 4 feathered puddle masks in world space with live mirrored
  // scene reflections (tDiffuse), animated water normal distortion, and Schlick Fresnel!
  const puddleCenters = leakDefs.map((lk) => new THREE.Vector4(lk.x, lk.z, lk.sx, lk.sz));
  const puddleRots = leakDefs.map((lk) => lk.rot);

  const planarPuddleShader = {
    name: "PlanarPuddleReflectorShader",
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tNormal: { value: waterNormal },
      tMask: { value: puddleMask },
      uTime: { value: 0 },
      uRipplesOn: { value: 1.0 },
      uPuddles: { value: puddleCenters },
      uPuddleRots: { value: puddleRots },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvProj;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        vUvProj = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tNormal;
      uniform sampler2D tMask;
      uniform float uTime;
      uniform float uRipplesOn;
      uniform vec4 uPuddles[4];
      uniform float uPuddleRots[4];

      varying vec4 vUvProj;
      varying vec3 vWorldPos;

      float samplePuddleMask(vec2 wp) {
        float m = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 d = wp - uPuddles[i].xy;
          float c = cos(uPuddleRots[i]);
          float s = sin(uPuddleRots[i]);
          vec2 rd = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
          vec2 uv = rd / uPuddles[i].zw + 0.5;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            float borderFade = smoothstep(0.50, 0.34, length(uv - 0.5));
            m = max(m, texture2D(tMask, uv).r * borderFade);
          }
        }
        return m;
      }

      void main() {
        float mask = samplePuddleMask(vWorldPos.xz);
        if (mask < 0.02) discard;

        // Dual-layer animated capillary ripple normal map
        vec2 nUv1 = vWorldPos.xz * 0.42 + vec2(uTime * 0.032, uTime * 0.021) * uRipplesOn;
        vec2 nUv2 = vWorldPos.xz * 0.68 - vec2(uTime * 0.022, -uTime * 0.028) * uRipplesOn;
        vec3 n1 = texture2D(tNormal, nUv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(tNormal, nUv2).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((n1.xy + n2.xy) * 0.16 * uRipplesOn, 1.0));
        vec3 worldN = normalize(vec3(N.x, 1.0, N.y));

        // Sample live mirrored scene with organic water ripple distortion
        vec4 proj = vUvProj;
        proj.xy += (n1.xy + n2.xy) * 0.042 * uRipplesOn * proj.w;
        vec3 refl = texture2DProj(tDiffuse, proj).rgb;
        // Softly compress ultra-bright specular peaks so reflections stay rich & filmic
        refl = refl / (1.0 + refl * 0.28);

        // Physical Schlick Fresnel (grazing camera angle -> crisp mirror; steep angle -> dark depth)
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(worldN, V), 0.0, 1.0);
        float fresnel = 0.24 + 0.72 * pow(1.0 - ndotv, 3.2);

        // Deep dark muddy-concrete water absorption color
        vec3 waterTint = vec3(0.018, 0.026, 0.034);
        vec3 finalCol = mix(waterTint, refl * 0.92, fresnel);

        float alpha = smoothstep(0.03, 0.55, mask) * 0.93;
        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
  };

  const planarReflector = new Reflector(new THREE.PlaneGeometry(W - 1.2, D - 1.2), {
    clipBias: 0.003,
    textureWidth: reflectorRes,
    textureHeight: reflectorRes,
    multisample: isMobile ? 0 : 2,
    shader: planarPuddleShader,
  });
  planarReflector.rotation.x = -Math.PI / 2;
  planarReflector.position.y = 0.013;
  planarReflector.material.transparent = true;
  planarReflector.material.depthWrite = false;
  scene.add(planarReflector);

  // Default: Real-Time Planar Reflections ON (streamed dynamically with Sector 3 Main Warehouse!)
  let puddlesEnabled = true;
  let planarEnabled = true;
  let warehouseChunkActive = true;
  let wetnessEnabled = true;
  puddleGroup.visible = false;
  planarReflector.visible = true;

  const syncPuddleVisibility = () => {
    planarReflector.visible = warehouseChunkActive && puddlesEnabled && planarEnabled;
    puddleGroup.visible = warehouseChunkActive && puddlesEnabled && !planarEnabled;
  };

  // ── 6. Floating Atmospheric Dust Motes (Soft Circular Bokeh Sprite) ─────────
  const dustCanvas = document.createElement("canvas");
  dustCanvas.width = 64;
  dustCanvas.height = 64;
  const dctx = dustCanvas.getContext("2d");
  const grad = dctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0.0, "rgba(235, 248, 255, 1.0)");
  grad.addColorStop(0.35, "rgba(190, 225, 245, 0.55)");
  grad.addColorStop(1.0, "rgba(190, 225, 245, 0.0)");
  dctx.fillStyle = grad;
  dctx.fillRect(0, 0, 64, 64);
  const dustTex = new THREE.CanvasTexture(dustCanvas);

  const dustCount = isMobile ? 90 : 240;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * (W - 2);
    dustPos[i * 3 + 1] = 0.4 + Math.random() * 4.2;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * (D - 2);
  }
  const dustGeom = new THREE.BufferGeometry();
  dustGeom.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xdaf0ff,
    map: dustTex,
    size: 0.085,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeom, dustMat);
  scene.add(dustPoints);

  // Low-lying drifting mist wisps (THREE.Sprite so GTAOPass depth pre-pass never casts square shadows!)
  const mistGroup = new THREE.Group();
  const mistTex = createRadialSoftTexture(165, 200, 225, 0.24);
  const mistWisps = [];
  for (let i = 0; i < 7; i++) {
    const lk = leakDefs[i % leakDefs.length];
    const mMat = new THREE.SpriteMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Sprite(mMat);
    m.scale.set(4.6, 2.4, 1);
    m.position.set(
      lk.x + (Math.random() - 0.5) * 2.2,
      0.55 + (i % 3) * 0.14,
      lk.z + (Math.random() - 0.5) * 1.8
    );
    mistGroup.add(m);
    mistWisps.push({
      mesh: m,
      baseX: m.position.x,
      baseZ: m.position.z,
      phase: i * 1.37,
      speed: 0.22 + (i % 3) * 0.08,
    });
  }
  scene.add(mistGroup);

  // Pre-allocated pooled glossy wet bootprint decals (zero runtime material creation/disposal!)
  const footprintTex = createRadialSoftTexture(10, 12, 16, 0.92);
  const footprintGeom = new THREE.CircleGeometry(0.14, 14);
  footprintGeom.scale(0.65, 1.35, 1);
  footprintGeom.rotateX(-Math.PI / 2);
  const footprintsGroup = new THREE.Group();
  scene.add(footprintsGroup);
  const footprints = [];
  const MAX_FOOTPRINTS = 24;
  let footprintCursor = 0;
  let footprintsAlbedoOn = true;

  for (let i = 0; i < MAX_FOOTPRINTS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      map: footprintTex,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const m = new THREE.Mesh(footprintGeom, mat);
    m.visible = false;
    footprintsGroup.add(m);
    footprints.push({ mesh: m, active: false, age: 0, life: 5.5 });
  }

  function spawnFootprint(x, z, yaw, sideOffset = 0.11) {
    const fp = footprints[footprintCursor];
    footprintCursor = (footprintCursor + 1) % MAX_FOOTPRINTS;
    const rx = Math.cos(yaw) * sideOffset;
    const rz = -Math.sin(yaw) * sideOffset;
    fp.active = true;
    fp.age = 0;
    fp.life = 5.5;
    fp.mesh.position.set(x + rx, 0.004, z + rz);
    fp.mesh.rotation.y = yaw;
    fp.mesh.material.opacity = 0.58;
    fp.mesh.visible = footprintsAlbedoOn;
  }

  // ── 7. Place Upgraded Blender Props (Crates, Barrels, Pallets, Debris) ──────
  const mapPropMaterials = (obj, overrides) => {
    obj.traverse((child) => {
      if (!child.isMesh) return;
      ensureUV2(child.geometry);
      const mname = child.material?.name || "";
      let replaced = false;
      for (const [key, mat] of Object.entries(overrides)) {
        if (mname.includes(key)) {
          child.material = mat;
          replaced = true;
          break;
        }
      }
      if (!replaced) pbr.registerModelMaterial(child.material);
      child.castShadow = true;
      child.receiveShadow = true;
    });
  };

  if (loadedProps.crate) {
    const cratePlacements = [
      { x: -8.6, z: 3.4, s: 1.15, ry: 0.15 },
      { x: -1.6, z: -6.4, s: 1.1, ry: 0.08 },
      { x: -0.4, z: -6.5, s: 1.05, ry: -0.12 },
      { x: -1.0, z: -6.4, y: 1.08, s: 1.0, ry: 0.22 },
      { x: 0.6, z: -2.4, s: 1.05, ry: 0.35 },
      { x: 7.4, z: 4.0, s: 1.25, ry: -0.25 },
      { x: 8.8, z: 2.8, s: 0.95, ry: 0.4 },
    ];
    for (const c of cratePlacements) {
      const clone = loadedProps.crate.clone(true);
      mapPropMaterials(clone, { CrateWood: woodMat, CrateMetal: rustMetalMat });
      clone.scale.setScalar(c.s);
      clone.position.set(c.x, c.y || 0, c.z);
      clone.rotation.y = c.ry;
      chunkWarehouse.add(clone);
      if (!c.y) addCollider(c.x, c.z, c.s * 0.54, c.s * 0.54);
    }
  }

  const registerPhotogrammetryProp = (obj) => {
    obj.traverse((child) => {
      if (!child.isMesh) return;
      ensureUV2(child.geometry);
      child.castShadow = true;
      child.receiveShadow = true;
      pbr.registerModelMaterial(child.material);
    });
  };

  // Poly Haven CC0 Photogrammetry Barrels (real scanned steel drums + 4 interactive EXPLOSIVE fuel drums!)
  const explosiveBarrels = [];
  const hazardRingGeom = new THREE.TorusGeometry(0.315, 0.018, 8, 28);
  hazardRingGeom.rotateX(Math.PI / 2);
  const hazardRingMat = new THREE.MeshStandardMaterial({
    color: 0xff6b1a,
    emissive: new THREE.Color(0xff4d00),
    emissiveIntensity: 1.85,
    roughness: 0.35,
  });
  const scorchTex = createRadialSoftTexture(12, 10, 8, 0.94);
  const scorchGeom = new THREE.CircleGeometry(1.95, 24);
  scorchGeom.rotateX(-Math.PI / 2);
  const scorchMat = new THREE.MeshStandardMaterial({
    map: scorchTex,
    color: 0x12100e,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  const addBarrelProp = (b, parentGroup, explosive = false) => {
    const clone = loadedProps.phBarrel.clone(true);
    registerPhotogrammetryProp(clone);
    clone.position.set(b.x, 0, b.z);
    clone.rotation.y = b.ry;
    parentGroup.add(clone);
    const colBox = {
      minX: b.x - 0.36,
      maxX: b.x + 0.36,
      minZ: b.z - 0.36,
      maxZ: b.z + 0.36,
    };
    colliders.push(colBox);

    if (explosive) {
      const ring = new THREE.Mesh(hazardRingGeom, hazardRingMat);
      ring.position.y = 0.78;
      clone.add(ring);
      const scorch = new THREE.Mesh(scorchGeom, scorchMat);
      scorch.position.set(b.x, 0.014, b.z);
      scorch.visible = false;
      decorGroup.add(scorch);
      explosiveBarrels.push({
        x: b.x,
        z: b.z,
        radius: 0.44,
        mesh: clone,
        ring,
        scorch,
        collider: colBox,
        origCollider: { ...colBox },
        hp: 2,
        maxHp: 2,
        exploded: false,
        fuseTimer: 0,
      });
    }
  };

  if (loadedProps.phBarrel) {
    // Sector 1 Railyard explosive barrel + drums
    for (const b of [
      { x: -32.2, z: 1.6, ry: 0.7, explosive: true },
      { x: -38.4, z: -5.4, ry: 1.3, explosive: false },
    ]) {
      addBarrelProp(b, chunkRailyard, b.explosive);
    }
    // Sector 2 West Cargo Annex barrels
    for (const b of [
      { x: -15.4, z: -1.1, ry: 0.9, explosive: true },
      { x: -23.5, z: -5.4, ry: 1.6, explosive: false },
      { x: -22.7, z: -5.8, ry: 0.4, explosive: false },
    ]) {
      addBarrelProp(b, chunkAnnex, b.explosive);
    }
    // Sector 3 Main Warehouse barrels
    for (const b of [
      { x: -6.3, z: 2.1, ry: 0.2, explosive: true },
      { x: -7.9, z: -2.4, ry: 1.1, explosive: false },
      { x: -7.2, z: -2.9, ry: 2.4, explosive: false },
      { x: 8.6, z: -1.8, ry: 0.5, explosive: true },
      { x: 9.2, z: -2.4, ry: 1.9, explosive: false },
    ]) {
      addBarrelProp(b, chunkWarehouse, b.explosive);
    }
  }

  // Rich 2K Corrugated PBR Shipping Container Materials (Maritime Slate-Blue & Weathered Oxide-Red!)
  const containerBlueMat = pbr.createSet("corrugated", {
    scannedName: "corrugated_scanned",
    scannedRepeatX: 2.5,
    scannedRepeatY: 1.5,
    scannedMetalness: 0.35,
    repeatX: 2.4,
    repeatY: 1.4,
    color: 0x7ea8c9,
    normalScale: 1.35,
    roughness: 0.72,
    metalness: 0.38,
    aoIntensity: 0.9,
  });
  const containerRedMat = pbr.createSet("corrugated", {
    scannedName: "corrugated_scanned",
    scannedRepeatX: 2.5,
    scannedRepeatY: 1.5,
    scannedMetalness: 0.35,
    repeatX: 2.4,
    repeatY: 1.4,
    color: 0xc76b5a,
    normalScale: 1.35,
    roughness: 0.74,
    metalness: 0.35,
    aoIntensity: 0.9,
  });

  // Sector 1 Outer Railyard Props: Weathered Corrugated Shipping Container, Yard Floodlight Pole & Crates!
  if (loadedProps.shippingContainer) {
    const yCont = loadedProps.shippingContainer.clone(true);
    yCont.position.set(-34.8, 0, 5.8);
    yCont.rotation.y = -0.12;
    yCont.traverse((c) => {
      if (c.isMesh) {
        ensureUV2(c.geometry);
        c.castShadow = true;
        c.receiveShadow = true;
        c.material = c.material?.name?.includes("Frame") ? rustMetalMat : containerBlueMat;
      }
    });
    chunkRailyard.add(yCont);
    addCollider(-34.8, 5.8, 2.48, 1.18);
  }
  if (loadedProps.dockLamp) {
    const yPole = loadedProps.dockLamp.clone(true);
    yPole.position.set(-36.8, 0, -7.8);
    yPole.rotation.y = -Math.PI * 0.35;
    yPole.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        if (!c.material?.name?.includes("SodiumBulb")) pbr.registerModelMaterial(c.material);
      }
    });
    chunkRailyard.add(yPole);
    addCollider(-36.8, -7.8, 0.24, 0.24);
  }
  if (loadedProps.crate) {
    for (const c of [
      { x: -38.2, z: 3.4, s: 1.25, ry: 0.2 },
      { x: -31.0, z: -5.8, s: 1.3, ry: -0.25 },
      { x: -29.4, z: 4.8, s: 1.15, ry: 0.4 },
    ]) {
      const clone = loadedProps.crate.clone(true);
      mapPropMaterials(clone, { CrateWood: woodMat, CrateMetal: rustMetalMat });
      clone.scale.setScalar(c.s);
      clone.position.set(c.x, 0, c.z);
      clone.rotation.y = c.ry;
      chunkRailyard.add(clone);
      addCollider(c.x, c.z, c.s * 0.54, c.s * 0.54);
    }
  }

  // Sector 2 West Cargo Annex cover crates & shelving (reusing loaded GLBs!)
  if (loadedProps.crate) {
    for (const c of [
      { x: -16.8, z: -4.2, s: 1.25, ry: 0.25 },
      { x: -19.8, z: 3.6, s: 1.35, ry: -0.3 },
      { x: -14.2, z: 4.5, s: 1.15, ry: 0.5 },
      { x: -23.4, z: 5.2, s: 1.25, ry: 0.1 },
    ]) {
      const clone = loadedProps.crate.clone(true);
      mapPropMaterials(clone, { CrateWood: woodMat, CrateMetal: rustMetalMat });
      clone.scale.setScalar(c.s);
      clone.position.set(c.x, 0, c.z);
      clone.rotation.y = c.ry;
      chunkAnnex.add(clone);
      addCollider(c.x, c.z, c.s * 0.54, c.s * 0.54);
    }
  }
  if (loadedProps.rackShelf) {
    for (const r of [
      { x: -20.5, z: -8.0, ry: 0, hw: 1.5, hd: 0.5 },
      { x: -24.9, z: 5.4, ry: Math.PI / 2, hw: 0.5, hd: 1.5 },
    ]) {
      const rack = loadedProps.rackShelf.clone(true);
      rack.position.set(r.x, 0, r.z);
      rack.rotation.y = r.ry;
      rack.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          pbr.registerModelMaterial(c.material);
        }
      });
      chunkAnnex.add(rack);
      addCollider(r.x, r.z, r.hw, r.hd);
    }
  }

  // Poly Haven CC0 Photogrammetry Wooden Supply Crates
  if (loadedProps.phCrate) {
    const phCratePlacements = [
      { x: -4.1, z: -5.7, y: 0.14, s: 1.15, ry: 0.25 },
      { x: 4.4, z: 4.1, y: 0.14, s: 1.15, ry: -0.25 },
      { x: -5.7, z: 2.8, y: 0, s: 1.2, ry: 0.85 },
    ];
    for (const c of phCratePlacements) {
      const clone = loadedProps.phCrate.clone(true);
      registerPhotogrammetryProp(clone);
      clone.scale.setScalar(c.s);
      clone.position.set(c.x, c.y, c.z);
      clone.rotation.y = c.ry;
      chunkWarehouse.add(clone);
      if (c.y === 0) addCollider(c.x, c.z, 0.45, 0.35);
    }
  }

  // Poly Haven CC0 Yellow Wet Floor Caution Signs right beside the leaking puddles!
  if (loadedProps.phWetSign) {
    const signPlacements = [
      { x: 0.4, z: 2.4, ry: 0.55 },
      { x: -2.4, z: -2.2, ry: -0.65 },
    ];
    for (const s of signPlacements) {
      const clone = loadedProps.phWetSign.clone(true);
      registerPhotogrammetryProp(clone);
      clone.scale.setScalar(1.15);
      clone.position.set(s.x, 0, s.z);
      clone.rotation.y = s.ry;
      chunkWarehouse.add(clone);
      addCollider(s.x, s.z, 0.24, 0.24);
    }
  }

  // Poly Haven CC0 Military Ammo Boxes perched on crates
  if (loadedProps.phAmmoBox) {
    const ammoPlacements = [
      { x: 0.62, y: 1.05, z: -2.42, ry: 0.7 },
      { x: -8.55, y: 1.15, z: 3.35, ry: -0.4 },
    ];
    for (const a of ammoPlacements) {
      const clone = loadedProps.phAmmoBox.clone(true);
      registerPhotogrammetryProp(clone);
      clone.scale.setScalar(1.45);
      clone.position.set(a.x, a.y, a.z);
      clone.rotation.y = a.ry;
      chunkWarehouse.add(clone);
    }
  }

  if (loadedProps.pallet) {
    const palletPlacements = [
      { x: -4.2, z: -5.8, ry: 0.18 },
      { x: 4.5, z: 4.2, ry: -0.35 },
    ];
    for (const p of palletPlacements) {
      const clone = loadedProps.pallet.clone(true);
      mapPropMaterials(clone, { PalletWood: woodMat });
      clone.position.set(p.x, 0, p.z);
      clone.rotation.y = p.ry;
      chunkWarehouse.add(clone);
    }
  }

  // Clean edge-placed rubble clusters tucked neatly beside columns/walls (keeps main floor lanes sharp & uncluttered!)
  if (loadedProps.debris) {
    const debrisPlacements = [
      { x: -6.8, z: -7.4, s: 0.9, ry: 0.4 },
      { x: 6.8, z: -6.8, s: 0.95, ry: -1.8 },
      { x: 5.2, z: 5.6, s: 0.9, ry: 1.2 },
    ];
    for (const d of debrisPlacements) {
      const clone = loadedProps.debris.clone(true);
      mapPropMaterials(clone, {
        RubbleConcrete: concreteMat,
        ScrapMetal: rustMetalMat,
        BrokenWood: woodMat,
      });
      clone.scale.setScalar(d.s);
      clone.position.set(d.x, 0, d.z);
      clone.rotation.y = d.ry;
      clone.traverse((child) => {
        if (child.isMesh) child.castShadow = false;
      });
      chunkWarehouse.add(clone);
    }
  }

  // Blender Stocked Steel Warehouse Shelving Racks along North & West walls!
  if (loadedProps.rackShelf) {
    const rackPlacements = [
      { x: -5.2, z: -8.25, ry: 0, hw: 1.42, hd: 0.48 },
      { x: 3.9, z: -8.25, ry: 0, hw: 1.42, hd: 0.48 },
      // Positioned cleanly along South-West wall (z = 5.6) so Security Gate 1 (z ∈ [-2.5, +2.5]) is 100% unobstructed!
      { x: -10.22, z: 5.6, ry: Math.PI / 2, hw: 0.48, hd: 1.42 },
    ];
    for (const r of rackPlacements) {
      const clone = loadedProps.rackShelf.clone(true);
      mapPropMaterials(clone, { RackSteel: rustMetalMat, RackWood: woodMat });
      clone.position.set(r.x, 0, r.z);
      clone.rotation.y = r.ry;
      chunkWarehouse.add(clone);
      addCollider(r.x, r.z, r.hw, r.hd);
    }
  }

  // Blender Wall-Mounted Sparking Electrical Breaker Box near leaky pipes!
  const breakerPos = new THREE.Vector3(1.4, 2.05, -D / 2 + 0.20);
  if (loadedProps.breakerBox) {
    const box = loadedProps.breakerBox.clone(true);
    box.position.copy(breakerPos);
    box.traverse((c) => {
      if (!c.isMesh) return;
      c.castShadow = true;
      c.receiveShadow = true;
      if (!c.material?.name?.includes("BreakerLED")) {
        pbr.registerModelMaterial(c.material);
      }
    });
    chunkWarehouse.add(box);
  }

  const sparkLight = new THREE.PointLight(0x7dd3fc, 0, 8.5, 1.0);
  sparkLight.position.set(breakerPos.x, breakerPos.y - 0.1, breakerPos.z + 0.55);
  scene.add(sparkLight);

  // Pre-allocated electrical spark pool (zero runtime material creation/disposal!)
  const elecSparkGroup = new THREE.Group();
  scene.add(elecSparkGroup);
  const elecSparks = [];
  const sparkGeom = new THREE.BoxGeometry(0.028, 0.028, 0.09);
  const sparkMatLight = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMatCyan = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const MAX_ELEC_SPARKS = 16;
  let elecSparkCursor = 0;
  for (let i = 0; i < MAX_ELEC_SPARKS; i++) {
    const m = new THREE.Mesh(sparkGeom, i % 2 === 0 ? sparkMatLight : sparkMatCyan);
    m.visible = false;
    elecSparkGroup.add(m);
    elecSparks.push({ mesh: m, vel: new THREE.Vector3(), active: false, age: 0, life: 0.5 });
  }
  let nextSparkTimer = 2.6;
  let sparkLightTimer = 0;

  function triggerElectricalSparks() {
    sparkLight.intensity = 16;
    sparkLightTimer = 0.14;
    for (let i = 0; i < 8; i++) {
      const sp = elecSparks[elecSparkCursor];
      elecSparkCursor = (elecSparkCursor + 1) % MAX_ELEC_SPARKS;
      sp.active = true;
      sp.age = 0;
      sp.life = 0.45 + Math.random() * 0.3;
      sp.mesh.position.set(
        breakerPos.x + (Math.random() - 0.5) * 0.35,
        breakerPos.y - 0.15 + (Math.random() - 0.5) * 0.25,
        breakerPos.z + 0.34
      );
      sp.mesh.scale.setScalar(1.0);
      sp.mesh.visible = true;
      sp.vel.set(
        (Math.random() - 0.5) * 2.8,
        0.5 + Math.random() * 1.8,
        0.8 + Math.random() * 2.2
      );
    }
  }

  // ── 8. Warm Amber Sodium vs. Cool Cyan Fluorescent Fixtures + Shafts ────────
  const overheadLights = [];
  const overheadShafts = [];
  const overheadTubeMats = [];
  const volMaterials = [];

  const lampConfigs = [
    // Cool cyan-white industrial fluorescent on left bay
    { x: -4.0, z: -1.8, intensity: 44, color: 0xbfe6ff, shaftColor: 0x8fd2f7, tubeColor: 0xc8ecff, tubeIntensity: 4.2 },
    // Warm amber sodium work-lamp on right bay for cinematic warm/cool color contrast!
    { x: 3.2, z: -2.6, intensity: 46, color: 0xffbc70, shaftColor: 0xffa852, tubeColor: 0xffc67d, tubeIntensity: 4.4 },
  ];

  for (const cfg of lampConfigs) {
    const fixGroup = new THREE.Group();
    if (loadedProps.lampFixture) {
      const mesh = loadedProps.lampFixture.clone(true);
      mesh.traverse((c) => {
        if (!c.isMesh) return;
        if (c.material?.name?.includes("LampTube")) {
          c.material = c.material.clone();
          c.material.color.setHex(cfg.tubeColor);
          c.material.emissive.setHex(cfg.tubeColor);
          c.material.emissiveIntensity = cfg.tubeIntensity;
          overheadTubeMats.push({ mat: c.material, baseIntensity: cfg.tubeIntensity });
        } else {
          pbr.registerModelMaterial(c.material);
        }
      });
      fixGroup.add(mesh);
    }

    const shaftMat = createVolumetricBeamMaterial(cfg.shaftColor, 0.145);
    volMaterials.push(shaftMat);
    const shaft = new THREE.Mesh(new THREE.ConeGeometry(2.8, 4.3, 32, 1, true), shaftMat);
    shaft.position.y = -2.22;
    fixGroup.add(shaft);
    overheadShafts.push(shaft);

    fixGroup.position.set(cfg.x, 4.38, cfg.z);
    chunkWarehouse.add(fixGroup);

    const spot = new THREE.SpotLight(cfg.color, cfg.intensity, 18, Math.PI / 2.55, 0.68, 1.45);
    spot.position.set(cfg.x, 4.25, cfg.z);
    spot.target.position.set(cfg.x, 0, cfg.z + 0.5);
    spot.castShadow = !isMobile;
    spot.shadow.mapSize.set(shadowRes, shadowRes);
    spot.shadow.bias = -0.0004;
    spot.shadow.normalBias = 0.025;
    scene.add(spot);
    scene.add(spot.target);
    overheadLights.push(spot);
  }

  // Blender Caged Industrial Emergency Bulkhead Sconce (Northeast Wall)
  let emergencyLensMat = null;
  if (loadedProps.emergencySconce) {
    const sconce = loadedProps.emergencySconce.clone(true);
    sconce.position.set(7.2, 3.55, -D / 2 + 0.22);
    sconce.traverse((c) => {
      if (!c.isMesh) return;
      if (c.material?.name?.includes("SconceLens")) {
        c.material = c.material.clone();
        emergencyLensMat = c.material;
      } else {
        pbr.registerModelMaterial(c.material);
      }
    });
    chunkWarehouse.add(sconce);
  }

  const emergencyLight = new THREE.PointLight(0xff2c1a, 19, 13, 1.6);
  emergencyLight.position.set(7.2, 3.35, -D / 2 + 0.72);
  scene.add(emergencyLight);

  const hemiLight = new THREE.HemisphereLight(0x455d73, 0x13161b, 0.42);
  scene.add(hemiLight);

  // ── 9. SECTOR 4 (EXPANDED CONTAINER DOCKS) & SECTOR 5 (LONG HARBOR PIER, SEA & BOAT) ──
  const docksGroup = new THREE.Group(); // Global water/horizon/rain container

  // 9a. Expanded Concrete Container Yard & Dock Apron (x: 11.0 -> 28.0, z: -10 -> +10)
  const apronMat = pbr.createSet("concrete", {
    scannedName: "concrete_scanned",
    scannedRepeatX: 5.0,
    scannedRepeatY: 4.8,
    scannedMetalness: 0.0,
    repeatX: 4.5,
    repeatY: 4.2,
    normalScale: 1.25,
    roughness: 1.0,
    metalness: 0.0,
    aoIntensity: 1.15,
  });
  const dockApron = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(17.0, 1.8, 20.0)), apronMat);
  dockApron.position.set(19.5, -0.9, 0);
  dockApron.receiveShadow = true;
  chunkDocks.add(dockApron);

  // Seawall yellow/black safety stripe running along the concrete quay edge (x = 27.65)
  const seawallStripe = new THREE.Mesh(new THREE.PlaneGeometry(18.0, 0.28), westHazardMat);
  seawallStripe.rotation.x = -Math.PI / 2;
  seawallStripe.rotation.z = Math.PI / 2;
  seawallStripe.position.set(27.65, 0.009, 0);
  seawallStripe.receiveShadow = true;
  decorGroup.add(seawallStripe);

  // 9b. Extended Weathered Timber Harbor Pier extending over the sea (x: 28.0 -> 40.5, z: -7.5 -> +7.5)
  const pierWoodMat = pbr.createSet("wood", {
    repeatX: 6.2,
    repeatY: 7.5,
    normalScale: 1.35,
    roughness: 1.0,
    metalness: 0.0,
    aoIntensity: 1.1,
    color: 0xb8a894,
  });
  const pierDeck = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(12.5, 0.26, 15.0)), pierWoodMat);
  pierDeck.position.set(34.25, -0.13, 0);
  pierDeck.receiveShadow = true;
  pierDeck.castShadow = true;
  chunkPier.add(pierDeck);

  // Heavy dark timber bumper curbs along the outer edges of the pier
  const curbTimberMat = new THREE.MeshStandardMaterial({ color: 0x3b2e22, roughness: 0.88, metalness: 0.05 });
  const pierCurbE = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.20, 15.0), curbTimberMat);
  pierCurbE.position.set(40.38, 0.08, 0);
  pierCurbE.castShadow = true;
  pierCurbE.receiveShadow = true;
  chunkPier.add(pierCurbE);

  for (const pz of [-7.38, 7.38]) {
    const pierCurbSide = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.20, 0.24), curbTimberMat);
    pierCurbSide.position.set(34.25, 0.08, pz);
    pierCurbSide.castShadow = true;
    pierCurbSide.receiveShadow = true;
    chunkPier.add(pierCurbSide);
  }

  // Heavy weathered wooden pier pilings tucked cleanly beneath the timber deck down into the sea!
  const pilingGeom = new THREE.CylinderGeometry(0.22, 0.25, 3.6, 12);
  const pilingMat = new THREE.MeshStandardMaterial({ color: 0x26201b, roughness: 0.86, metalness: 0.05 });
  for (const px of [28.6, 32.4, 36.2, 40.0]) {
    for (const pz of [-7.1, -2.5, 2.5, 7.1]) {
      const piling = new THREE.Mesh(pilingGeom, pilingMat);
      piling.position.set(px, -1.94, pz);
      piling.castShadow = true;
      chunkPier.add(piling);
    }
  }

  // 9c. Sector 4 Container Yard Tactical Lanes: 3 Weathered Corrugated Shipping Containers (leaving open 5m North Dock Road at x: 16.5..21.5!)
  if (loadedProps.shippingContainer) {
    for (const sc of [
      { x: 13.8, z: -6.2, ry: 0.06, mat: containerBlueMat },
      { x: 21.4, z: 5.5, ry: -0.08, mat: containerRedMat },
      { x: 24.4, z: -5.8, ry: 0.14, mat: containerBlueMat },
    ]) {
      const cont = loadedProps.shippingContainer.clone(true);
      cont.position.set(sc.x, 0, sc.z);
      cont.rotation.y = sc.ry;
      cont.traverse((c) => {
        if (c.isMesh) {
          ensureUV2(c.geometry);
          c.castShadow = true;
          c.receiveShadow = true;
          c.material = c.material?.name?.includes("Frame") ? rustMetalMat : sc.mat;
        }
      });
      chunkDocks.add(cont);
      addCollider(sc.x, sc.z, 2.48, 1.18);
    }
  }

  // Outdoor cargo crates & barrels across Sector 4 Docks & Sector 5 Pier
  if (loadedProps.crate) {
    for (const c of [
      { x: 14.0, z: 6.4, s: 1.15, ry: -0.2, grp: chunkDocks },
      { x: 15.2, z: 6.6, s: 1.0, ry: 0.35, grp: chunkDocks },
      { x: 18.8, z: -0.8, s: 1.2, ry: 0.25, grp: chunkDocks },
      { x: 31.8, z: -5.2, s: 1.05, ry: 0.15, grp: chunkPier },
      { x: 33.4, z: 4.8, s: 1.15, ry: -0.3, grp: chunkPier },
    ]) {
      const clone = loadedProps.crate.clone(true);
      mapPropMaterials(clone, { CrateWood: woodMat, CrateMetal: rustMetalMat });
      clone.scale.setScalar(c.s);
      clone.position.set(c.x, 0, c.z);
      clone.rotation.y = c.ry;
      c.grp.add(clone);
      addCollider(c.x, c.z, c.s * 0.54, c.s * 0.54);
    }
  }

  if (loadedProps.phBarrel) {
    addBarrelProp({ x: 16.4, z: 5.8, ry: 0.6 }, chunkDocks, true);
    addBarrelProp({ x: 24.0, z: -1.4, ry: 1.4 }, chunkDocks, true);
    addBarrelProp({ x: 33.2, z: -5.0, ry: 1.7 }, chunkPier, true);
  }

  // Cast-iron mooring bollards along the seaward pier edge (x = 39.75)
  if (loadedProps.dockBollard) {
    for (const bz of [-5.8, 0.0, 5.8]) {
      const bol = loadedProps.dockBollard.clone(true);
      bol.position.set(39.75, 0, bz);
      bol.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          pbr.registerModelMaterial(c.material);
        }
      });
      chunkPier.add(bol);
      addCollider(39.75, bz, 0.34, 0.34);
    }
  }

  // Tall Harbor Sodium Floodlight Poles across Sector 4 Docks & Sector 5 Pier (clear of East Dock Road x: 16.5..21.5!)
  const dockLampSpots = [];
  const dockLampPositions = [
    { x: 15.6, z: -8.2, ry: Math.PI * 0.25, grp: chunkDocks },
    { x: 26.8, z: 7.4, ry: -Math.PI * 0.72, grp: chunkDocks },
    { x: 31.0, z: -6.8, ry: Math.PI * 0.22, grp: chunkPier },
    { x: 38.6, z: 6.7, ry: -Math.PI * 0.75, grp: chunkPier },
  ];
  for (const dl of dockLampPositions) {
    if (loadedProps.dockLamp) {
      const pole = loadedProps.dockLamp.clone(true);
      pole.position.set(dl.x, 0, dl.z);
      pole.rotation.y = dl.ry;
      pole.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          if (!c.material?.name?.includes("SodiumBulb")) pbr.registerModelMaterial(c.material);
        }
      });
      dl.grp.add(pole);
      addCollider(dl.x, dl.z, 0.24, 0.24);
    }

    const dSpot = new THREE.SpotLight(0xffb45c, 54, 28, Math.PI / 2.1, 0.92, 1.35);
    dSpot.position.set(dl.x + Math.cos(dl.ry) * 0.9, 5.05, dl.z - Math.sin(dl.ry) * 0.9);
    dSpot.target.position.set(dl.x + Math.cos(dl.ry) * 2.5, 0, dl.z - Math.sin(dl.ry) * 2.5);
    dSpot.castShadow = false;
    dl.grp.add(dSpot);
    dl.grp.add(dSpot.target);
    dockLampSpots.push(dSpot);

    const dShaftMat = createVolumetricBeamMaterial(0xffaa50, 0.13);
    volMaterials.push(dShaftMat);
    const dShaft = new THREE.Mesh(new THREE.ConeGeometry(3.2, 5.1, 28, 1, true), dShaftMat);
    dShaft.position.set(dSpot.position.x, 2.5, dSpot.position.z);
    dl.grp.add(dShaft);
    overheadShafts.push(dShaft);
  }

  // Cool Moonlit Harbor Directional Rim Light casting dramatic nighttime atmosphere over the docks & sea
  const moonLight = new THREE.DirectionalLight(0x7aa8db, 0.75);
  moonLight.position.set(48, 22, -16);
  docksGroup.add(moonLight);

  // 9d. Moored Harbor Extraction Workboat / Barge bobbing gently on the waves alongside the Pier!
  let dockBarge = null;
  if (loadedProps.dockBarge) {
    dockBarge = loadedProps.dockBarge.clone(true);
    dockBarge.position.set(42.7, -0.62, -1.2);
    dockBarge.traverse((c) => {
      if (c.isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        if (
          !c.material?.name?.includes("Nav") &&
          !c.material?.name?.includes("Glass")
        ) {
          pbr.registerModelMaterial(c.material);
        }
      }
    });
    chunkPier.add(dockBarge);

    // Warm cabin glow light from the moored boat onto the pier & water
    const boatLight = new THREE.PointLight(0xffa44a, 14, 14, 1.5);
    boatLight.position.set(41.5, 1.5, -2.6);
    chunkPier.add(boatLight);
  }

  // 9e. Custom GLSL Animated Harbor Sea (3D Rolling Waves + Shoreline Foam + Moon/Sodium Glints!)
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      tNormal: { value: waterNormal },
      uFogColor: { value: new THREE.Color(0x0a0e13) },
      uFogDensity: { value: 0.017 },
      uMoonDir: { value: new THREE.Vector3(0.65, 0.55, -0.45).normalize() },
      uDockLamp1: { value: new THREE.Vector3(31.0, 5.0, -6.8) },
      uDockLamp2: { value: new THREE.Vector3(38.6, 5.0, 6.7) },
      uBoatLight: { value: new THREE.Vector3(41.5, 1.8, -2.5) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Multi-directional rolling harbor swells
        float w1 = sin(wp.x * 0.42 + uTime * 1.15 + wp.z * 0.16) * 0.14;
        float w2 = cos(wp.z * 0.58 - uTime * 0.92 + wp.x * 0.22) * 0.10;
        float w3 = sin((wp.x - wp.z) * 0.85 + uTime * 1.55) * 0.05;
        float h = w1 + w2 + w3;
        wp.y += h;
        vWaveH = h;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D tNormal;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uMoonDir;
      uniform vec3 uDockLamp1;
      uniform vec3 uDockLamp2;
      uniform vec3 uBoatLight;

      varying vec3 vWorldPos;
      varying float vWaveH;

      vec3 calcLampSpec(vec3 wp, vec3 N, vec3 V, vec3 lampPos, vec3 lampCol, float strength) {
        vec3 toL = lampPos - wp;
        float dist = length(toL);
        vec3 L = toL / max(dist, 0.001);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 48.0);
        float atten = 1.0 / (1.0 + 0.018 * dist * dist);
        return lampCol * spec * atten * strength;
      }

      void main() {
        // Dual-scrolling high-detail water capillary ripples
        vec2 uv1 = vWorldPos.xz * 0.13 + vec2(uTime * 0.032, uTime * 0.020);
        vec2 uv2 = vWorldPos.xz * 0.21 - vec2(uTime * 0.024, -uTime * 0.030);
        vec3 n1 = texture2D(tNormal, uv1).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(tNormal, uv2).xyz * 2.0 - 1.0;
        vec3 N = normalize(vec3((n1.x + n2.x) * 0.34, 1.0, (n1.y + n2.y) * 0.34));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.06 + 0.88 * pow(1.0 - ndotv, 3.6);

        // Deep cold industrial harbor sea palette
        vec3 deepSea = vec3(0.012, 0.034, 0.050);
        vec3 moonSky = vec3(0.11, 0.20, 0.30);
        vec3 col = mix(deepSea, moonSky, fresnel);

        // Subtle crest illumination
        col += vec3(0.015, 0.035, 0.045) * smoothstep(-0.1, 0.22, vWaveH);

        // Moonlit specular shimmer path across the rolling sea
        vec3 Hmoon = normalize(uMoonDir + V);
        float moonSpec = pow(max(dot(N, Hmoon), 0.0), 96.0);
        col += vec3(0.55, 0.72, 0.92) * moonSpec * 0.9;

        // Warm sodium harbor lamp & moored workboat reflections shimmering on the water!
        col += calcLampSpec(vWorldPos, N, V, uDockLamp1, vec3(1.0, 0.68, 0.30), 1.9);
        col += calcLampSpec(vWorldPos, N, V, uDockLamp2, vec3(1.0, 0.68, 0.30), 1.9);
        col += calcLampSpec(vWorldPos, N, V, uBoatLight, vec3(1.0, 0.50, 0.22), 1.8);

        // True SDF shoreline foam lapping ONLY along the continuous landmass (x: -44 -> +28) & Pier (x: +28 -> +40.5)!
        float waveRipple = sin((vWorldPos.z + vWorldPos.x * 0.4) * 1.4 + uTime * 2.4 + n1.x * 4.0) * 0.14;
        vec2 quayD = abs(vWorldPos.xz - vec2(-8.0, 0.0)) - vec2(36.05, 10.0);
        float quaySigned = length(max(quayD, 0.0)) + min(max(quayD.x, quayD.y), 0.0);
        float wallFoam = smoothstep(0.55, 0.0, abs(quaySigned + waveRipple)) * smoothstep(-0.25, 0.05, quaySigned);

        // Foam lapping along the outer timber pier edges (x: 28.0 -> 40.5, z: -7.5 -> +7.5)
        vec2 pierD = abs(vWorldPos.xz - vec2(34.25, 0.0)) - vec2(6.25, 7.5);
        float pierSigned = length(max(pierD, 0.0)) + min(max(pierD.x, pierD.y), 0.0);
        float pierFoam = smoothstep(0.42, 0.0, abs(pierSigned + waveRipple * 0.6)) * smoothstep(-0.15, 0.1, pierSigned) * smoothstep(27.8, 28.6, vWorldPos.x);

        float foam = clamp(max(wallFoam, pierFoam) * (0.42 + 0.52 * smoothstep(-0.15, 0.25, n2.x)), 0.0, 0.72);
        col = mix(col, vec3(0.58, 0.70, 0.78), foam * 0.58);

        // Seamless exponential harbor night fog fade into distant horizon
        float camDist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Wide 240×130m ocean wrapping cleanly along the South & East Harbor Coastline (never clips under Northern Town/Forest/Snowlands!)
  const seaGeom = new THREE.PlaneGeometry(240, 130, 110, 90);
  seaGeom.rotateX(-Math.PI / 2);
  const seaMesh = new THREE.Mesh(seaGeom, seaMat);
  seaMesh.position.set(28.0, -0.78, 55.8);
  docksGroup.add(seaMesh);

  // 9f. Cool Moonlight Shaft Pouring Diagonally Through the Open 5.6m East EXIT Loading Bay!
  const doorMoonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0x5ea2e8) },
      uOpacity: { value: 0.13 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNorm = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        float edge = pow(abs(dot(vNorm, vView)), 1.5);
        float lenFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
        gl_FragColor = vec4(uColor, edge * lenFade * uOpacity);
      }
    `,
  });
  const doorMoonShaft = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.2, 7.6, 20, 1, true), doorMoonMat);
  doorMoonShaft.position.set(9.8, 1.85, 0);
  doorMoonShaft.rotation.z = -0.72;
  docksGroup.add(doorMoonShaft);

  const doorMoonBounce = new THREE.PointLight(0x66a3e0, 11, 11.5, 1.6);
  doorMoonBounce.position.set(11.8, 2.7, 0);
  docksGroup.add(doorMoonBounce);

  // 9g. Distant Harbor Breakwater & Blinking Red Lighthouse Beacon Across the Bay (horizon depth!)
  const horizonGroup = new THREE.Group();
  const distantDarkMat = new THREE.MeshStandardMaterial({ color: 0x111822, roughness: 0.9, metalness: 0.2 });
  const breakwater = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 26.0), distantDarkMat);
  breakwater.position.set(68.0, 0.2, -16.0);
  horizonGroup.add(breakwater);
  const beaconTower = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.95, 7.8, 10), distantDarkMat);
  beaconTower.position.set(67.0, 4.2, -10.0);
  horizonGroup.add(beaconTower);
  const beaconLampMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  const beaconLamp = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 10), beaconLampMat);
  beaconLamp.position.set(67.0, 8.2, -10.0);
  horizonGroup.add(beaconLamp);
  // Second distant warm harbor gantry light across South bay
  const gantryPillar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9.5, 1.2), distantDarkMat);
  gantryPillar.position.set(64.0, 4.0, 21.0);
  horizonGroup.add(gantryPillar);
  const gantryBoom = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.7, 0.9), distantDarkMat);
  gantryBoom.position.set(61.0, 8.2, 21.0);
  horizonGroup.add(gantryBoom);
  const gantryLamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
  gantryLamp.position.set(58.0, 7.7, 21.0);
  horizonGroup.add(gantryLamp);
  chunkPier.add(horizonGroup);

  // 9h. GPU-Friendly Falling Harbor Night Rain Streaks over BOTH Outdoor Sectors (S1 West Railyard + S4/S5 East Docks, dry indoors!)
  const RAIN_COUNT = 320;
  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainSpeeds = new Float32Array(RAIN_COUNT);
  const pickRainX = (i) => (i < 110 ? -44.0 + Math.random() * 17.8 : 11.2 + Math.random() * 38.0);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = pickRainX(i);
    const ry = Math.random() * 11.5;
    const rz = (Math.random() - 0.5) * 32.0;
    const len = 0.52 + Math.random() * 0.34;
    rainPositions[i * 6 + 0] = rx;
    rainPositions[i * 6 + 1] = ry;
    rainPositions[i * 6 + 2] = rz;
    rainPositions[i * 6 + 3] = rx - 0.08;
    rainPositions[i * 6 + 4] = ry - len;
    rainPositions[i * 6 + 5] = rz + 0.05;
    rainSpeeds[i] = 11.5 + Math.random() * 5.0;
  }
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute("position", new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0x8bbce6,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const rainLines = new THREE.LineSegments(rainGeom, rainMat);
  rainLines.frustumCulled = false;
  docksGroup.add(rainLines);

  scene.add(docksGroup);

  // ── 9i. 3 Animated Zone Security Gates (Gate 1: Annex->Warehouse, Gate 2: Warehouse->Docks, Gate 3: Docks->Pier) ──
  const securityGates = [];
  const createSecurityGate = ({ id, name, x, zSpan, height = 3.9, hasSideRails = false }) => {
    const group = new THREE.Group();
    const doorMesh = new THREE.Mesh(
      ensureUV2(new THREE.BoxGeometry(0.28, height, zSpan)),
      shutterMat
    );
    doorMesh.position.set(x, height / 2, 0);
    doorMesh.castShadow = true;
    doorMesh.receiveShadow = true;
    group.add(doorMesh);

    const statusMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
    const barW = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, zSpan * 0.86), statusMat);
    barW.position.set(x, 1.55, 0);
    doorMesh.add(barW);
    barW.position.set(0, -0.35, 0);

    const statusLight = new THREE.PointLight(0xff2b2b, 10, 6.5, 1.8);
    statusLight.position.set(x - 0.7, 2.5, 0);
    group.add(statusLight);

    // Crisp industrial steel doorway jambs + overhead lintel on indoor bulkhead gates (zero raw thin wall cuts!)
    if (!hasSideRails && id < 2) {
      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.46, H, 0.24)), rustMetalMat);
        jamb.position.set(x, H / 2, side * (zSpan * 0.5 + 0.06));
        jamb.castShadow = true;
        jamb.receiveShadow = true;
        group.add(jamb);
      }
      const lintel = new THREE.Mesh(ensureUV2(new THREE.BoxGeometry(0.52, 1.3, zSpan + 0.35)), shutterMat);
      lintel.position.set(x, H - 0.65, 0);
      lintel.castShadow = true;
      group.add(lintel);
      const threshStripe = new THREE.Mesh(new THREE.PlaneGeometry(zSpan, 0.30), westHazardMat);
      threshStripe.rotation.x = -Math.PI / 2;
      threshStripe.rotation.z = Math.PI / 2;
      threshStripe.position.set(x, 0.011, 0);
      decorGroup.add(threshStripe);
    }

    // Sleek open-sightline steel post-and-rail harbor fencing flanking Pier Gate 3 (clean industrial look!)
    if (hasSideRails) {
      for (const side of [-1, 1]) {
        const zStart = side * (zSpan * 0.5);
        const zEnd = side * (zSpan * 0.5 + 4.7);
        const railCenterZ = (zStart + zEnd) * 0.5;
        // 4 upright steel stanchion posts
        for (let p = 0; p <= 3; p++) {
          const pz = zStart + ((zEnd - zStart) * p) / 3;
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.18, 0.11), rustMetalMat);
          post.position.set(x, 0.59, pz);
          post.castShadow = true;
          group.add(post);
        }
        // Top & mid horizontal steel safety rails
        for (const ry of [0.55, 1.08]) {
          const hRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 4.72), rustMetalMat);
          hRail.position.set(x, ry, railCenterZ);
          hRail.castShadow = true;
          group.add(hRail);
        }
        addCollider(x, railCenterZ, 0.22, 2.35);
      }
    }

    scene.add(group);
    const colBox = {
      minX: x - 0.28,
      maxX: x + 0.28,
      minZ: -zSpan * 0.5,
      maxZ: zSpan * 0.5,
    };
    colliders.push(colBox);

    const gate = {
      id,
      name,
      x,
      zSpan,
      height,
      group,
      doorMesh,
      statusMat,
      statusLight,
      collider: colBox,
      origCollider: { ...colBox },
      open: false,
      openProgress: 0,
    };
    securityGates.push(gate);
    return gate;
  };

  createSecurityGate({ id: 0, name: "WEST ANNEX ENTRY GATE", x: -26.0, zSpan: 5.0, height: 4.1 });
  createSecurityGate({ id: 1, name: "SECURITY GATE 1", x: -11.0, zSpan: 5.0, height: 4.1 });
  createSecurityGate({ id: 2, name: "EAST LOADING BAY SHUTTER", x: 11.0, zSpan: 5.6, height: 3.95 });
  createSecurityGate({ id: 3, name: "PIER ACCESS BARRIER", x: 28.0, zSpan: 5.0, height: 2.3, hasSideRails: true });

  function unlockGate(idx) {
    const g = securityGates[idx];
    if (!g || g.open) return false;
    g.open = true;
    g.statusMat.color.setHex(0x22f09a);
    g.statusLight.color.setHex(0x22f09a);
    g.collider.minX = 9999;
    g.collider.maxX = 9999;
    g.collider.minZ = 9999;
    g.collider.maxZ = 9999;
    return true;
  }

  function resetGates() {
    for (const g of securityGates) {
      g.open = false;
      g.openProgress = 0;
      g.doorMesh.position.y = g.height / 2;
      g.doorMesh.visible = true;
      g.statusMat.color.setHex(0xff2b2b);
      g.statusLight.color.setHex(0xff2b2b);
      g.collider.minX = g.origCollider.minX;
      g.collider.maxX = g.origCollider.maxX;
      g.collider.minZ = g.origCollider.minZ;
      g.collider.maxZ = g.origCollider.maxZ;
    }
  }

  // ── 9j. Extraction Zone Pad & Pulsing Beacon beside the Moored Pier Workboat ──
  const EXTRACTION_POS = { x: 38.4, z: -1.2, radius: 2.35 };
  const extractionZoneGroup = new THREE.Group();
  extractionZoneGroup.position.set(EXTRACTION_POS.x, 0.03, EXTRACTION_POS.z);

  const extOuterRingMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const extOuterRing = new THREE.Mesh(
    new THREE.RingGeometry(1.75, 2.05, 40).rotateX(-Math.PI / 2),
    extOuterRingMat
  );
  extractionZoneGroup.add(extOuterRing);

  const extInnerDiscMat = new THREE.MeshBasicMaterial({
    color: 0x22f09a,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const extInnerDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.75, 36).rotateX(-Math.PI / 2),
    extInnerDiscMat
  );
  extractionZoneGroup.add(extInnerDisc);

  // Soft vertical-fade Fresnel holographic extraction light column (zero sharp top cutoff!)
  const extBeaconMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xf59e0b) },
      uOpacity: { value: 0.14 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNorm = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        float fresnel = pow(1.0 - abs(dot(vNorm, vView)), 1.35);
        float vertical = pow(1.0 - vUv.y, 1.85);
        float alpha = (0.35 + 0.65 * fresnel) * vertical * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const extBeaconCyl = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 5.4, 32, 1, true), extBeaconMat);
  extBeaconCyl.position.y = 2.7;
  extractionZoneGroup.add(extBeaconCyl);
  chunkPier.add(extractionZoneGroup);

  // ── 9k. Proximity World Partition Chunk Streamer (loads adjacent sectors seamlessly as you move closer!) ──
  const worldChunks = [
    { id: 0, code: "S1", name: "OUTER RAILYARD", minX: -44.0, maxX: -26.0, group: chunkRailyard, loaded: true, everLoaded: true },
    { id: 1, code: "S2", name: "WEST ANNEX", minX: -26.0, maxX: -11.0, group: chunkAnnex, loaded: true, everLoaded: true },
    { id: 2, code: "S3", name: "MAIN WAREHOUSE", minX: -11.0, maxX: 11.0, group: chunkWarehouse, loaded: true, everLoaded: false },
    { id: 3, code: "S4", name: "CONTAINER DOCKS", minX: 11.0, maxX: 28.0, group: chunkDocks, loaded: false, everLoaded: false },
    { id: 4, code: "S5", name: "HARBOR PIER", minX: 28.0, maxX: 40.5, group: chunkPier, loaded: false, everLoaded: false },
  ];

  function applyChunkActiveState(chunk, active) {
    chunk.loaded = active;
    if (active) chunk.everLoaded = true;
    chunk.group.visible = active;

    // Special GPU optimization for Sector 3 (Main Warehouse):
    // Disable expensive 1024px planar Reflector pass, puddles & warehouse lights while far away!
    if (chunk.id === 2) {
      warehouseChunkActive = active;
      syncPuddleVisibility();
      wetnessGroup.visible = active && wetnessEnabled;
      dripGroup.visible = active && ripplesActive;
      mistGroup.visible = active && fogActive;
      for (const l of overheadLights) l.visible = active && overheadActive;
      emergencyLight.visible = active && emergencyActive;
      exitSignLight.visible = active && emergencyActive;
    }
  }

  const STREAM_LOAD_DIST = 26.0;   // Stream chunk IN smoothly well before it enters camera view!
  const STREAM_UNLOAD_DIST = 34.0; // Unload chunk cleanly once 34m away (2D Euclidean distance!)

  function updateStreaming(playerX, playerZ = 0) {
    let newlyStreamed = null;
    for (const chunk of worldChunks) {
      const dx = playerX < chunk.minX ? chunk.minX - playerX : playerX > chunk.maxX ? playerX - chunk.maxX : 0;
      const dz = playerZ < -10.0 ? -10.0 - playerZ : playerZ > 10.0 ? playerZ - 10.0 : 0;
      const dist = Math.hypot(dx, dz);
      if (!chunk.loaded && dist <= STREAM_LOAD_DIST) {
        const wasNeverLoaded = !chunk.everLoaded;
        applyChunkActiveState(chunk, true);
        if (wasNeverLoaded) newlyStreamed = chunk;
      } else if (chunk.loaded && dist >= STREAM_UNLOAD_DIST) {
        applyChunkActiveState(chunk, false);
      }
    }
    return newlyStreamed;
  }

  // Initial streaming pass at Sector 1 insertion point (-40.5, 1.2)
  updateStreaming(-40.5, 1.2);

  function resetStreaming() {
    for (const chunk of worldChunks) {
      chunk.everLoaded = chunk.id <= 1;
    }
    updateStreaming(-40.5, 1.2);
  }

  let extractionReady = false;
  function setExtractionReady(ready) {
    extractionReady = ready;
    extOuterRingMat.color.setHex(ready ? 0x22f09a : 0xf59e0b);
    extInnerDiscMat.color.setHex(ready ? 0x22f09a : 0xf59e0b);
    extBeaconMat.uniforms.uColor.value.setHex(ready ? 0x22f09a : 0xf59e0b);
  }

  // ── 9. Per-Frame Water, Drip, Ripple, Dust & Flicker Update ─────────────────
  let ripplesActive = true;
  let emergencyActive = true;
  let overheadActive = true;
  let fogActive = true;

  function update(dt, elapsed) {
    for (const vm of volMaterials) {
      vm.uniforms.uTime.value = elapsed;
    }

    planarReflector.material.uniforms.uTime.value = elapsed;
    planarReflector.material.uniforms.uRipplesOn.value = ripplesActive ? 1.0 : 0.0;
    seaMat.uniforms.uTime.value = elapsed;

    // Gently bob & pitch the moored harbor workboat on the rolling sea swells!
    if (dockBarge) {
      dockBarge.position.y = -0.62 + Math.sin(elapsed * 1.15) * 0.11;
      dockBarge.rotation.z = Math.sin(elapsed * 0.92 + 0.6) * 0.045;
      dockBarge.rotation.x = Math.cos(elapsed * 0.78) * 0.025;
    }

    if (ripplesActive) {
      waterNormal.offset.x = (elapsed * 0.042) % 1;
      waterNormal.offset.y = (elapsed * 0.028) % 1;
    }

    // Gently drift atmospheric dust motes & low-lying puddle mist wisps
    if (dustPoints.visible) {
      const pAttr = dustGeom.attributes.position;
      for (let i = 0; i < dustCount; i++) {
        let y = pAttr.getY(i) - dt * 0.045;
        let x = pAttr.getX(i) + Math.sin(elapsed * 0.4 + i) * dt * 0.03;
        if (y < 0.25) y = 4.4;
        pAttr.setXYZ(i, x, y, pAttr.getZ(i));
      }
      pAttr.needsUpdate = true;
    }

    if (mistGroup.visible) {
      for (const w of mistWisps) {
        w.mesh.position.x = w.baseX + Math.sin(elapsed * w.speed + w.phase) * 0.85;
        w.mesh.position.z = w.baseZ + Math.cos(elapsed * w.speed * 0.8 + w.phase) * 0.65;
      }
    }

    // Periodic electrical spark showers from wall breaker box near leaking pipe (only while Sector 3 is streamed in!)
    if (warehouseChunkActive) {
      nextSparkTimer -= dt;
      if (nextSparkTimer <= 0) {
        triggerElectricalSparks();
        nextSparkTimer = 3.2 + Math.random() * 3.8;
      }
    }
    if (sparkLightTimer > 0) {
      sparkLightTimer -= dt;
      sparkLight.intensity = sparkLightTimer > 0 ? 16 * (sparkLightTimer / 0.14) : 0;
    }
    for (let i = 0; i < elecSparks.length; i++) {
      const sp = elecSparks[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        sp.vel.y -= 9.8 * dt;
        sp.mesh.position.addScaledVector(sp.vel, dt);
        if (sp.mesh.position.y < 0.02) {
          sp.mesh.position.y = 0.02;
          sp.vel.y = Math.abs(sp.vel.y) * 0.4;
        }
        sp.mesh.scale.setScalar(Math.max(0.05, 1.0 - sp.age / sp.life));
      }
    }

    // Fade out pooled wet bootprints smoothly over 5.5s
    for (let i = 0; i < footprints.length; i++) {
      const fp = footprints[i];
      if (!fp.active) continue;
      fp.age += dt;
      if (fp.age >= fp.life) {
        fp.active = false;
        fp.mesh.visible = false;
      } else {
        fp.mesh.material.opacity = (1.0 - fp.age / fp.life) * 0.58;
      }
    }

    // Falling pipe droplets
    if (dripGroup.visible) {
      for (const d of droplets) {
        d.vy -= 9.8 * dt;
        d.mesh.position.y += d.vy * dt;
        if (d.mesh.position.y <= 0.02) {
          spawnRipple(d.mesh.position.x, d.mesh.position.z, 6.2);
          d.mesh.position.set(
            d.originX + (Math.random() - 0.5) * 0.10,
            pipeY - 0.20,
            d.originZ + (Math.random() - 0.5) * 0.10
          );
          d.vy = -0.6 - Math.random() * 1.4;
        }
      }
    }

    // Pooled ripples
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i];
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / r.life;
      if (t >= 1.0) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        const s = 1.0 + t * r.maxScale;
        r.mesh.scale.set(s, 1, s);
        r.mesh.material.opacity = (1.0 - t) * 0.28;
      }
    }

    // Subtle emergency bulkhead pulse
    if (emergencyActive) {
      const pulse = 0.78 + 0.22 * Math.sin(elapsed * 3.4);
      emergencyLight.intensity = 18 * pulse;
      if (emergencyLensMat) emergencyLensMat.emissiveIntensity = 2.2 + 1.1 * pulse;
    }

    // Subtle warm sodium ballast micro-flicker on second lamp
    if (overheadActive && overheadLights[1]) {
      const flick = Math.sin(elapsed * 47.0) > 0.965 ? 0.80 : 1.0;
      overheadLights[1].intensity = 46 * flick;
    }

    // Pulse distant maritime red lighthouse beacon & subtle explosive barrel hazard rings
    const beaconPulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 3.4), 3.0);
    beaconLampMat.color.setRGB(1.8 * beaconPulse, 0.12 * beaconPulse, 0.1 * beaconPulse);
    hazardRingMat.emissiveIntensity = 1.35 + 0.65 * Math.sin(elapsed * 4.5);

    // Animate raising/lowering Security Gates smoothly
    for (const g of securityGates) {
      const target = g.open ? 1.0 : 0.0;
      if (Math.abs(g.openProgress - target) > 0.002) {
        g.openProgress += (target - g.openProgress) * Math.min(1, dt * 3.8);
        g.doorMesh.position.y = g.height / 2 + g.openProgress * (g.height + 0.35);
        g.doorMesh.visible = g.openProgress < 0.96;
      }
    }

    // Pulse Pier Extraction Zone Beacon
    const extPulse = 0.5 + 0.5 * Math.sin(elapsed * (extractionReady ? 5.2 : 2.2));
    extOuterRing.scale.setScalar(0.96 + extPulse * 0.07);
    extOuterRingMat.opacity = extractionReady ? 0.65 + extPulse * 0.32 : 0.35 + extPulse * 0.2;
    extBeaconMat.uniforms.uOpacity.value = extractionReady ? 0.36 + extPulse * 0.22 : 0.10;
    extInnerDiscMat.opacity = extractionReady ? 0.16 + extPulse * 0.12 : 0.05;

    // Animate falling diagonal harbor rain streaks over the docks & sea
    if (rainLines.visible) {
      const rArr = rainGeom.attributes.position.array;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const idx = i * 6;
        const dy = rainSpeeds[i] * dt;
        const dx = -dy * 0.14;
        const dz = dy * 0.08;
        rArr[idx + 0] += dx;
        rArr[idx + 1] -= dy;
        rArr[idx + 2] += dz;
        rArr[idx + 3] += dx;
        rArr[idx + 4] -= dy;
        rArr[idx + 5] += dz;
        if (rArr[idx + 4] < -0.6) {
          const rx = pickRainX(i);
          const ry = 10.5 + Math.random() * 2.0;
          const rz = (Math.random() - 0.5) * 32.0;
          const len = 0.52 + Math.random() * 0.34;
          rArr[idx + 0] = rx;
          rArr[idx + 1] = ry;
          rArr[idx + 2] = rz;
          rArr[idx + 3] = rx - 0.08;
          rArr[idx + 4] = ry - len;
          rArr[idx + 5] = rz + 0.05;
        }
      }
      rainGeom.attributes.position.needsUpdate = true;
    }
  }

  function triggerBarrelExplosion(barrel) {
    if (!barrel || barrel.exploded) return;
    barrel.exploded = true;
    barrel.hp = 0;
    barrel.fuseTimer = 0;
    barrel.mesh.visible = false;
    barrel.scorch.visible = true;
    // Collapse collider cleanly out of playable space so characters can walk over the scorched crater!
    barrel.collider.minX = 9999;
    barrel.collider.maxX = 9999;
    barrel.collider.minZ = 9999;
    barrel.collider.maxZ = 9999;
  }

  function respawnExplosiveBarrels() {
    for (const b of explosiveBarrels) {
      b.exploded = false;
      b.hp = b.maxHp;
      b.fuseTimer = 0;
      b.mesh.visible = true;
      b.scorch.visible = false;
      b.collider.minX = b.origCollider.minX;
      b.collider.maxX = b.origCollider.maxX;
      b.collider.minZ = b.origCollider.minZ;
      b.collider.maxZ = b.origCollider.maxZ;
    }
  }

  /**
   * Continuous Open-World Multi-Biome Playable Clamping:
   * - South Harbor/Warehouse Strip (z > -9.2): S1 Railyard -> S2 Annex -> S3 Warehouse -> S4 Docks -> S5 Pier
   * - Open North Road Gateways: West Harbor Road (x: -37.2..-30.8) & East Dock Road (x: 16.5..21.5)
   * - North Open-World Biomes (z <= -9.2): Harborview Town, Blackwood Pine Forest & Frostpeak Snowlands (x: -74..+54, z: -95..-9.2)!
   */
  function clampPlayablePosition(pos, radius = 0.42) {
    const inWestGate = pos.x >= -37.3 + radius && pos.x <= -30.7 - radius;
    const inEastGate = pos.x >= 16.5 + radius && pos.x <= 21.5 - radius;

    if (pos.z <= -9.35) {
      // Open-World Town, Forest & Snowlands roaming bounds!
      pos.x = THREE.MathUtils.clamp(pos.x, -74.0 + radius, 54.0 - radius);
      pos.z = THREE.MathUtils.clamp(pos.z, -95.0 + radius, -9.35);
      // Prevent walking South from Town directly through the solid back walls of the Warehouse/Annex/Seawall
      if (pos.z > -9.6 - radius && !inWestGate && !inEastGate) {
        pos.z = -9.6 - radius;
      }
      return;
    }

    // Harbor & Warehouse 5-sector strip
    pos.x = THREE.MathUtils.clamp(pos.x, -44.0 + 0.75, 39.85 - radius);
    const pierMaxZ = 7.05 - radius;
    const apronMaxX = 28.0 - radius;
    if (pos.x <= W / 2 - 0.1) {
      // S1 Railyard, S2 Annex & S3 Warehouse (North wall opens cleanly at West Harbor Road!)
      const minZ = inWestGate ? -95.0 : -D / 2 + 0.65;
      pos.z = THREE.MathUtils.clamp(pos.z, minZ, D / 2 - 0.65);
    } else {
      // S4 Container Docks Apron (North edge opens cleanly at East Dock Road!) + S5 Narrower Timber Pier
      const minZ = inEastGate ? -95.0 : -9.3 + radius;
      pos.z = THREE.MathUtils.clamp(pos.z, minZ, 9.3 - radius);
      if (pos.x > apronMaxX && Math.abs(pos.z) > pierMaxZ) {
        const penX = pos.x - apronMaxX;
        const penZ = Math.abs(pos.z) - pierMaxZ;
        if (penX < penZ) {
          pos.x = apronMaxX;
        } else {
          pos.z = Math.sign(pos.z) * pierMaxZ;
        }
      }
    }
  }

  return {
    bounds: { halfW: W / 2 - 0.7, halfD: D / 2 - 0.7, minX: -74.0, maxX: 54.0 },
    clampPlayablePosition,
    colliders,
    puddles,
    explosiveBarrels,
    addExternalExplosiveBarrel(x, z, parentGroup) {
      if (loadedProps.phBarrel) addBarrelProp({ x, z, ry: (x * 0.37) % 6.28 }, parentGroup, true);
    },
    hemiLight,
    moonLight,
    rainLines,
    securityGates,
    unlockGate,
    resetGates,
    worldChunks,
    updateStreaming,
    resetStreaming,
    extractionPos: EXTRACTION_POS,
    setExtractionReady,
    triggerBarrelExplosion,
    respawnExplosiveBarrels,
    // Transparent FX & flat water layers excluded from GTAOPass depth pre-pass (zero black AO quad artifacts!)
    noAOMeshes: [
      planarReflector,
      puddleGroup,
      wetnessGroup,
      dripGroup,
      mistGroup,
      decorGroup,
      footprintsGroup,
      elecSparkGroup,
      dustPoints,
      rainLines,
      doorMoonShaft,
      extractionZoneGroup,
      ...overheadShafts,
    ],
    spawnRipple,
    spawnFootprint,
    setAlbedoDecorVisible(v) {
      decorGroup.visible = v;
      footprintsAlbedoOn = v;
      for (const fp of footprints) fp.mesh.visible = v && fp.active;
      for (const b of explosiveBarrels) b.ring.visible = v;
      exitSignMat.map = v ? exitTex : null;
      exitSignMat.color.setHex(v ? 0xffffff : 0x8c9298);
      exitSignMat.emissiveIntensity = v && emergencyActive ? 2.6 : 0.0;
      exitSignMat.needsUpdate = true;
    },
    setOverheadVisible(v) {
      overheadActive = v;
      for (const l of overheadLights) l.visible = v && warehouseChunkActive;
      for (const l of dockLampSpots) l.visible = v;
      yardLampSpot.visible = v;
      yardCoolFill.visible = v;
      annexLampLight.visible = v;
      annexAccentLight.visible = v;
      doorMoonBounce.visible = v;
      for (const entry of overheadTubeMats) entry.mat.emissiveIntensity = v ? entry.baseIntensity : 0.0;
      for (const s of overheadShafts) s.visible = v && fogActive;
    },
    setEmergencyVisible(v) {
      emergencyActive = v;
      emergencyLight.visible = v && warehouseChunkActive;
      exitSignLight.visible = v && warehouseChunkActive;
      if (emergencyLensMat) emergencyLensMat.emissiveIntensity = v ? 3.0 : 0.0;
      exitSignMat.emissiveIntensity = v && exitSignMat.map !== null ? 2.6 : 0.0;
    },
    setFogVisible(v) {
      fogActive = v;
      dustPoints.visible = v;
      mistGroup.visible = v && warehouseChunkActive;
      doorMoonShaft.visible = v;
      seaMat.uniforms.uFogDensity.value = v ? 0.017 : 0.0;
      for (const s of overheadShafts) s.visible = v && overheadActive;
    },
    setPuddlesVisible(v) {
      puddlesEnabled = v;
      syncPuddleVisibility();
    },
    setPlanarReflections(v) {
      planarEnabled = v;
      syncPuddleVisibility();
    },
    setDripsVisible(v) {
      ripplesActive = v;
      dripGroup.visible = v && warehouseChunkActive;
      rainLines.visible = v;
    },
    setWetnessVisible(v) {
      wetnessEnabled = v;
      wetnessGroup.visible = v && warehouseChunkActive;
    },
    setShadowsEnabled(v) {
      for (const l of overheadLights) l.castShadow = v && !isMobile;
    },
    setTopDownCutaway(isTopDown) {
      mainPipe2.visible = !isTopDown;
      crossPipe.visible = !isTopDown;
      doorHeaderGroup.visible = !isTopDown;
    },
    update,
  };
}
