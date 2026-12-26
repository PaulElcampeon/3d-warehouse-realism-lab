import * as THREE from "three";

// ─── Deterministic Seeded PRNG & 2D Smooth Value/FBM Noise ───────────────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 3) {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    v += smoothNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return v / norm;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Organic winding border between Blackwood Forest (West) and Frostpeak Snowlands (East)
export function getSnowBorderX(z) {
  return -6.0 + (fbm2D(z * 0.055 + 3.1, 1.7, 3) - 0.5) * 14.0;
}

// Continuous biome classifier for HUD, atmosphere blending, weather, and encounters
export function getBiomeAt(x, z) {
  if (z > -10.2) {
    if (x >= 28.0) {
      return { id: "pier", name: "HARBOR PIER", weather: "Sea Rain", icon: "⚓", color: "#38bdf8" };
    }
    if (x >= 11.0) {
      return { id: "docks", name: "CONTAINER DOCKS", weather: "Harbor Rain", icon: "🚢", color: "#38bdf8" };
    }
    if (x >= -11.0) {
      return { id: "warehouse", name: "MAIN WAREHOUSE", weather: "Leaking Roof", icon: "🏭", color: "#60a5fa" };
    }
    return { id: "railyard", name: "HARBOR RAILYARD", weather: "Night Rain", icon: "🚂", color: "#38bdf8" };
  }
  if (z > -39.5) {
    return { id: "town", name: "HARBORVIEW TOWN", weather: "Misty Night", icon: "🏘", color: "#fbbf24" };
  }
  const snowX = getSnowBorderX(z);
  if (x >= snowX) {
    return { id: "snow", name: "FROSTPEAK SNOWLANDS", weather: "Snowfall", icon: "❄", color: "#bae6fd" };
  }
  return { id: "forest", name: "BLACKWOOD FOREST", weather: "Fireflies", icon: "🌲", color: "#4ade80" };
}

// Smoothly check if a point lies on any paved road, plaza, or dirt trail (keeps trees/rocks off roads!)
function getTrailMask(x, z) {
  // Harborview Main Street Boulevard (z = -24, width 6.8m)
  const inMainSt = x >= -64 && x <= 44 ? 1.0 - smoothstep(2.9, 3.9, Math.abs(z + 24.0)) : 0;

  // West Harbor Connector Road (x = -34, z: -39.5 -> -9.0)
  const westConn = z >= -39.5 && z <= -8.5 ? 1.0 - smoothstep(2.6, 3.6, Math.abs(x + 34.0)) : 0;

  // East Dock Connector Road (x = +19, z: -39.5 -> -9.0)
  const eastConn = z >= -39.5 && z <= -8.5 ? 1.0 - smoothstep(2.4, 3.4, Math.abs(x - 19.0)) : 0;

  // Town Square Cobblestone Plaza (center x = -7, z = -24)
  const plazaDist = Math.hypot((x + 7.0) * 0.72, z + 24.0);
  const plaza = 1.0 - smoothstep(6.2, 7.6, plazaDist);

  // Winding Forest Dirt Trail (from x=-34, z=-39 curving NW past Ranger Cabin (-44, -64) to Overlook (-54, -84))
  let forestTrail = 0;
  if (z <= -36 && z >= -88) {
    const t = (-39 - z) / 48;
    const centerX = -34.0 - Math.sin(t * Math.PI * 0.9) * 12.0 - t * 14.0;
    forestTrail = 1.0 - smoothstep(1.8, 3.1, Math.abs(x - centerX));
  }

  // East-West Scenic Crossing Trail linking Ranger Cabin (-44, -64) -> Frozen Pond (+12, -64) -> Alpine Lodge (+30, -76)
  let crossTrail = 0;
  if (x >= -46 && x <= 34) {
    const ct = (x + 46) / 80;
    const centerZ = -64.0 + Math.sin(ct * Math.PI * 1.6) * 3.8 - smoothstep(0.68, 1.0, ct) * 11.5;
    crossTrail = 1.0 - smoothstep(1.6, 2.9, Math.abs(z - centerZ));
  }

  // Alpine Snow Road from East Town (+19, -39) north to Frozen Pond (+12, -64) & Lodge (+30, -76)
  let snowRoad = 0;
  if (z <= -36 && z >= -78) {
    const st = (-39 - z) / 38;
    const centerX = 19.0 + Math.sin(st * Math.PI) * 5.0 + smoothstep(0.55, 1.0, st) * 9.0;
    snowRoad = 1.0 - smoothstep(1.8, 3.1, Math.abs(x - centerX));
  }

  return Math.max(inMainSt, westConn, eastConn, plaza, forestTrail, crossTrail, snowRoad);
}

// ─── Procedural Multi-Biome Blended Ground CanvasTexture (1 Draw Call for 148m × 96m!) ───
function createProceduralBiomeGroundTexture(isMobile) {
  const cw = isMobile ? 768 : 1024;
  const ch = isMobile ? 512 : 640;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(cw, ch);
  const data = img.data;

  // World bounds mapped onto ground plane: x in [-82, +66] (148m), z in [-105, -9] (96m)
  const minX = -82;
  const spanX = 148;
  const minZ = -105;
  const spanZ = 96;

  for (let py = 0; py < ch; py++) {
    const wz = minZ + (py / (ch - 1)) * spanZ;
    const snowEdgeX = getSnowBorderX(wz);
    const northWeight = smoothstep(-35.5, -42.5, wz); // 0 in Town, 1 in Forest/Snow

    for (let px = 0; px < cw; px++) {
      const wx = minX + (px / (cw - 1)) * spanX;
      const nFine = fbm2D(wx * 0.28 + 11.3, wz * 0.28 - 4.7, 3);
      const nMed = fbm2D(wx * 0.08 - 2.1, wz * 0.08 + 7.4, 3);

      // 1. Town Base (weathered urban slate-earth + sidewalk concrete + grass verges)
      let r = 46 + nFine * 18;
      let g = 50 + nFine * 18;
      let b = 55 + nFine * 18;

      // Subtle grass lawns behind/between town buildings
      const lawnPatch = smoothstep(0.45, 0.72, nMed) * (1.0 - northWeight);
      r = r * (1 - lawnPatch * 0.45) + (34 + nFine * 16) * (lawnPatch * 0.45);
      g = g * (1 - lawnPatch * 0.45) + (56 + nFine * 22) * (lawnPatch * 0.45);
      b = b * (1 - lawnPatch * 0.45) + (36 + nFine * 14) * (lawnPatch * 0.45);

      // 2. Forest Biome Base (deep mossy emerald, pine needles & rich woodland soil)
      const forestR = 26 + nMed * 22 + nFine * 14;
      const forestG = 48 + nMed * 28 + nFine * 16;
      const forestB = 28 + nMed * 12 + nFine * 10;

      // 3. Snowlands Biome Base (sparkling arctic snow with crisp cool-blue drift shadows)
      const snowMix = smoothstep(snowEdgeX - 6.5, snowEdgeX + 5.5, wx + (nMed - 0.5) * 6.0);
      const driftShade = 0.86 + nFine * 0.14;
      const snowR = (196 + nMed * 32) * driftShade;
      const snowG = (212 + nMed * 28) * driftShade;
      const snowB = (232 + nMed * 20) * driftShade;

      const wildR = forestR * (1 - snowMix) + snowR * snowMix;
      const wildG = forestG * (1 - snowMix) + snowG * snowMix;
      const wildB = forestB * (1 - snowMix) + snowB * snowMix;

      r = r * (1 - northWeight) + wildR * northWeight;
      g = g * (1 - northWeight) + wildG * northWeight;
      b = b * (1 - northWeight) + wildB * northWeight;

      // 4. Paved Asphalt Roads & Cobble Town Plaza
      const onMainSt = wx >= -64 && wx <= 44 && Math.abs(wz + 24.0) < 3.4;
      const onWestRd = wz >= -39.5 && wz <= -8.8 && Math.abs(wx + 34.0) < 3.1;
      const onEastRd = wz >= -39.5 && wz <= -8.8 && Math.abs(wx - 19.0) < 2.9;
      const onSidewalk =
        (wx >= -64 && wx <= 44 && Math.abs(wz + 24.0) >= 3.4 && Math.abs(wz + 24.0) < 5.0) ||
        (wz >= -39.5 && wz <= -9.2 && Math.abs(wx + 34.0) >= 3.1 && Math.abs(wx + 34.0) < 4.3) ||
        (wz >= -39.5 && wz <= -9.2 && Math.abs(wx - 19.0) >= 2.9 && Math.abs(wx - 19.0) < 4.1);
      const inPlaza = Math.hypot((wx + 7.0) * 0.72, wz + 24.0) < 6.8;

      if (inPlaza) {
        const rad = Math.hypot(wx + 7.0, wz + 24.0);
        const ang = Math.atan2(wz + 24.0, wx + 7.0);
        const ringSeam = Math.abs(Math.sin(rad * 3.4)) < 0.14 || Math.abs(Math.sin(ang * 14.0 + Math.floor(rad) * 1.1)) < 0.08 ? -14 : 0;
        r = 76 + ringSeam + nFine * 18;
        g = 80 + ringSeam + nFine * 18;
        b = 88 + ringSeam + nFine * 18;
      } else if (onMainSt || onWestRd || onEastRd) {
        const grain = (nFine - 0.5) * 14;
        r = 34 + grain;
        g = 37 + grain;
        b = 43 + grain;

        // Subtle dashed yellow road centerlines
        if (onMainSt && Math.abs(wz + 24.0) < 0.16 && Math.sin(wx * 1.1) > 0.15) {
          r = 212;
          g = 172;
          b = 58;
        } else if (onWestRd && wz > -21.0 && Math.abs(wx + 34.0) < 0.14 && Math.sin(wz * 1.1) > 0.15) {
          r = 212;
          g = 172;
          b = 58;
        } else if (onEastRd && wz > -21.0 && Math.abs(wx - 19.0) < 0.14 && Math.sin(wz * 1.1) > 0.15) {
          r = 212;
          g = 172;
          b = 58;
        }

        // Crisp white crosswalk bars at Main Street intersections
        const cwWest = Math.abs(wx + 34.0) < 2.4 && (Math.abs(wz + 20.6) < 0.75 || Math.abs(wz + 27.4) < 0.75);
        const cwEast = Math.abs(wx - 19.0) < 2.4 && (Math.abs(wz + 20.6) < 0.75 || Math.abs(wz + 27.4) < 0.75);
        if ((cwWest || cwEast) && Math.sin(wx * 5.2) > 0.0) {
          r = 186;
          g = 192;
          b = 198;
        }
      } else if (onSidewalk) {
        r = 84 + nFine * 16;
        g = 87 + nFine * 16;
        b = 92 + nFine * 16;
      } else if (northWeight > 0.15) {
        // Winding compacted dirt trail (forest) -> frosted packed snow trail (snowlands)
        const trail = getTrailMask(wx, wz);
        if (trail > 0.05) {
          const dirtR = (76 + nFine * 20) * (1 - snowMix) + (152 + nFine * 22) * snowMix;
          const dirtG = (60 + nFine * 16) * (1 - snowMix) + (170 + nFine * 22) * snowMix;
          const dirtB = (44 + nFine * 12) * (1 - snowMix) + (194 + nFine * 20) * snowMix;
          const blend = trail * 0.86;
          r = r * (1 - blend) + dirtR * blend;
          g = g * (1 - blend) + dirtG * blend;
          b = b * (1 - blend) + dirtB * blend;
        }
      }

      // 5. Frozen Alpine Pond shoreline blend (center +12, -64, rx=8.5, rz=5.5)
      const pondD = Math.hypot((wx - 12.0) / 8.5, (wz + 64.0) / 5.5);
      if (pondD < 1.15) {
        const iceMix = 1.0 - smoothstep(0.82, 1.12, pondD);
        r = r * (1 - iceMix) + (120 + nFine * 36) * iceMix;
        g = g * (1 - iceMix) + (176 + nFine * 32) * iceMix;
        b = b * (1 - iceMix) + (216 + nFine * 28) * iceMix;
      }

      const idx = (py * cw + px) * 4;
      data[idx] = Math.max(0, Math.min(255, r));
      data[idx + 1] = Math.max(0, Math.min(255, g));
      data[idx + 2] = Math.max(0, Math.min(255, b));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = isMobile ? 4 : 8;
  tex.needsUpdate = true;
  return tex;
}

// Soft circular bokeh texture for falling snow & glowing fireflies
function createSoftParticleTexture(r, g, b) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0.0, `rgba(${r},${g},${b},1.0)`);
  grad.addColorStop(0.45, `rgba(${r},${g},${b},0.65)`);
  grad.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Readable procedural wooden/steel directional road signpost texture
function createSignTexture(title, line2, bgHex = "#17202a", accentHex = "#38bdf8") {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 22px -apple-system, Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, 128, 42);
  ctx.fillStyle = accentHex;
  ctx.font = "700 17px -apple-system, Inter, sans-serif";
  ctx.fillText(line2, 128, 72);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Crisp procedural 256x256 tileable architectural textures (Brick, Timber Siding, Roof Shingles, Window Mullions)
function createArchitecturalTexture(kind) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (kind === "brick") {
    ctx.fillStyle = "#c8c2ba";
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      const off = (row % 2) * 24;
      for (let col = -1; col < 6; col++) {
        const x = col * 48 + off;
        const shade = 165 + ((row * 37 + col * 73) & 31);
        ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 10})`;
        ctx.fillRect(x + 2, y + 2, 44, 12);
      }
    }
  } else if (kind === "timber") {
    ctx.fillStyle = "#b8a898";
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 12; row++) {
      const y = row * 21.33;
      const shade = 168 + ((row * 41) & 31);
      ctx.fillStyle = `rgb(${shade},${shade - 8},${shade - 16})`;
      ctx.fillRect(0, y + 1, 256, 19);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, y, 256, 2);
    }
  } else if (kind === "shingle") {
    ctx.fillStyle = "#a8b2bd";
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      const off = (row % 2) * 16;
      for (let col = -1; col < 9; col++) {
        const shade = 152 + ((row * 29 + col * 53) & 31);
        ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
        ctx.fillRect(col * 32 + off + 1, y + 1, 30, 14);
      }
    }
  } else if (kind === "window") {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#fff2c6");
    grad.addColorStop(0.65, "#ffc86b");
    grad.addColorStop(1, "#e08c32");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#262d36";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 242);
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(128, 0); ctx.lineTo(128, 256);
    ctx.moveTo(0, 128); ctx.lineTo(256, 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ─── Main Procedural Multi-Biome Open World Builder ──────────────────────────
export function buildProceduralBiomes({
  scene,
  pbr,
  warehouse,
  isMobile = false,
  loadedProps = {},
}) {
  const rand = mulberry32(20260401);
  const noAOMeshes = [];

  // 6 Streamable Outer Open-World Chunks (loaded dynamically by 2D distance!)
  const chunkTownW = new THREE.Group();
  const chunkTownE = new THREE.Group();
  const chunkForestS = new THREE.Group();
  const chunkForestN = new THREE.Group();
  const chunkSnowW = new THREE.Group();
  const chunkSnowE = new THREE.Group();
  scene.add(chunkTownW, chunkTownE, chunkForestS, chunkForestN, chunkSnowW, chunkSnowE);

  const biomeChunks = [
    { id: 5, code: "TW", name: "TOWN WEST", minX: -76, maxX: -8, minZ: -40, maxZ: -9, group: chunkTownW, loaded: true, everLoaded: true },
    { id: 6, code: "TE", name: "TOWN EAST", minX: -8, maxX: 54, minZ: -40, maxZ: -9, group: chunkTownE, loaded: true, everLoaded: true },
    { id: 7, code: "FS", name: "BLACKWOOD SOUTH", minX: -78, maxX: -4, minZ: -68, maxZ: -38, group: chunkForestS, loaded: false, everLoaded: false },
    { id: 8, code: "FN", name: "BLACKWOOD NORTH", minX: -78, maxX: -4, minZ: -100, maxZ: -68, group: chunkForestN, loaded: false, everLoaded: false },
    { id: 9, code: "SW", name: "FROSTPEAK WEST", minX: -6, maxX: 25, minZ: -100, maxZ: -38, group: chunkSnowW, loaded: false, everLoaded: false },
    { id: 10, code: "SE", name: "FROSTPEAK EAST", minX: 25, maxX: 58, minZ: -100, maxZ: -38, group: chunkSnowE, loaded: false, everLoaded: false },
  ];

  // ── 1. Unified Procedural Multi-Biome Ground Surface (1 Draw Call!) ────────
  const groundTex = createProceduralBiomeGroundTexture(isMobile);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.86,
    metalness: 0.04,
  });
  pbr.registerModelMaterial(groundMat);

  const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(148, 96, 1, 1), groundMat);
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.set(-8.0, -0.008, -57.0); // Covers x: -82..+66, z: -105..-9
  groundPlane.receiveShadow = true;
  scene.add(groundPlane);

  // Helper to register clean AABB colliders directly into the shared collision solver
  const addCollider = (x, z, hw, hd) => {
    warehouse.colliders.push({
      minX: x - hw,
      maxX: x + hw,
      minZ: z - hd,
      maxZ: z + hd,
    });
  };

  // Shared reusable procedural textured PBR materials (registered with PBR Lab so Clay/Albedo toggles work!)
  const brickTex = createArchitecturalTexture("brick");
  brickTex.repeat.set(2.2, 1.5);
  const timberTex = createArchitecturalTexture("timber");
  timberTex.repeat.set(2.0, 1.5);
  const shingleTex = createArchitecturalTexture("shingle");
  shingleTex.repeat.set(2.5, 2.5);
  const windowTex = createArchitecturalTexture("window");

  const matConcrete = new THREE.MeshStandardMaterial({ color: 0x67707a, roughness: 0.88, metalness: 0.05 });
  const matRoofDark = new THREE.MeshStandardMaterial({ map: shingleTex, color: 0x3a4654, roughness: 0.78, metalness: 0.16 });
  const matRoofSnow = new THREE.MeshStandardMaterial({ map: shingleTex, color: 0xe6f2fc, roughness: 0.52, metalness: 0.04 });
  const matTimber = new THREE.MeshStandardMaterial({ map: timberTex, color: 0x8a6144, roughness: 0.84, metalness: 0.04 });
  const matBark = new THREE.MeshStandardMaterial({ color: 0x453123, roughness: 0.92, metalness: 0.02 });
  const matPineDark = new THREE.MeshStandardMaterial({ color: 0x244a32, roughness: 0.84, metalness: 0.02 });
  const matPineMid = new THREE.MeshStandardMaterial({ color: 0x2f6040, roughness: 0.82, metalness: 0.02 });
  const matSnowPineTop = new THREE.MeshStandardMaterial({ color: 0xe8f3ff, roughness: 0.48, metalness: 0.04 });
  const matBoulderMoss = new THREE.MeshStandardMaterial({ color: 0x56635b, roughness: 0.90, metalness: 0.05 });
  const matBoulderSnow = new THREE.MeshStandardMaterial({ color: 0xc8ddf0, roughness: 0.58, metalness: 0.08 });
  const matMetalPole = new THREE.MeshStandardMaterial({ color: 0x303842, roughness: 0.52, metalness: 0.72 });
  const matWindowWarm = new THREE.MeshStandardMaterial({
    map: windowTex,
    color: 0xffe2a8,
    emissive: new THREE.Color(0xffa947),
    emissiveMap: windowTex,
    emissiveIntensity: 1.55,
    roughness: 0.25,
    metalness: 0.1,
  });
  const matWindowCool = new THREE.MeshStandardMaterial({
    map: windowTex,
    color: 0xbfe2ff,
    emissive: new THREE.Color(0x52a6e8),
    emissiveMap: windowTex,
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0.1,
  });
  const matLampBulb = new THREE.MeshBasicMaterial({ color: 0xffd58f });

  for (const m of [
    matConcrete, matRoofDark, matRoofSnow, matTimber, matBark,
    matPineDark, matPineMid, matSnowPineTop, matBoulderMoss, matBoulderSnow, matMetalPole,
  ]) {
    pbr.registerModelMaterial(m);
  }

  // ── 2. HARBORVIEW TOWN: Procedural Buildings, Plaza, Streetlamps & Vehicles ─
  const townBuildingDefs = [
    // South row (single-story cozy storefronts so top-down camera keeps crystal-clear Main Street sightlines!)
    { x: -52, z: -15.5, w: 9.2, d: 6.2, h: 3.6, wall: 0x995d4e, tex: "brick", awning: 0x1e40af, grp: chunkTownW, name: "Harbor Supply" },
    { x: -20, z: -15.5, w: 8.4, d: 5.8, h: 3.8, wall: 0x6f8496, tex: "timber", awning: 0xb45309, grp: chunkTownW, name: "Dockside Inn" },
    { x: 6,   z: -15.5, w: 8.8, d: 5.8, h: 3.6, wall: 0x94836e, tex: "brick", awning: 0x0f766e, grp: chunkTownE, name: "Harbor Diner" },
    { x: 32,  z: -15.5, w: 9.2, d: 6.2, h: 3.9, wall: 0x7a625a, tex: "brick", awning: 0x991b1b, grp: chunkTownE, name: "Customs Office" },

    // North row (taller 2-story facades framing the North side of Main Street!)
    { x: -56, z: -33.2, w: 9.6, d: 6.8, h: 6.2, wall: 0x806f62, tex: "timber", awning: 0x166534, grp: chunkTownW, name: "Timber Mill Co." },
    { x: -44, z: -33.0, w: 7.4, d: 6.0, h: 4.8, wall: 0x996959, tex: "brick", awning: 0x1d4ed8, grp: chunkTownW, name: "General Store" },
    { x: -22, z: -33.2, w: 9.2, d: 6.6, h: 6.6, wall: 0x65788c, tex: "brick", awning: 0x9a3412, grp: chunkTownW, name: "Town Hall" },
    { x: 5,   z: -33.0, w: 8.8, d: 6.4, h: 5.6, wall: 0x877463, tex: "timber", awning: 0x065f46, grp: chunkTownE, name: "Alpine Outfitter" },
    { x: 31,  z: -33.2, w: 9.2, d: 6.6, h: 5.8, wall: 0x708294, tex: "brick", awning: 0x1e3a8a, grp: chunkTownE, name: "North Station" },
  ];

  const townBuildings = []; // Exposed for 2D mini-map rendering!

  function buildProceduralTownBuilding(def) {
    const g = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({
      map: def.tex === "timber" ? timberTex : brickTex,
      color: def.wall,
      roughness: 0.84,
      metalness: 0.05,
    });
    pbr.registerModelMaterial(wallMat);

    // Concrete foundation plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.35, 0.45, def.d + 0.35), matConcrete);
    plinth.position.y = 0.225;
    plinth.receiveShadow = true;
    g.add(plinth);

    // Main building volume
    const body = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d), wallMat);
    body.position.y = def.h / 2 + 0.35;
    body.castShadow = !isMobile;
    body.receiveShadow = true;
    g.add(body);

    // Parapet cornice & subtle pitched roof cap
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.4, 0.34, def.d + 0.4), matRoofDark);
    cornice.position.y = def.h + 0.45;
    g.add(cornice);

    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(def.w - 0.8, 0.95, def.d - 0.8), matRoofDark);
    roofCap.position.y = def.h + 0.95;
    g.add(roofCap);

    // Glowing warm windows along front & back facades (street-facing side gets storefront awning!)
    const facingZ = def.z > -24 ? -1 : 1; // South row faces North (-Z), North row faces South (+Z)
    const winGeom = new THREE.PlaneGeometry(1.15, 1.35);
    const floors = def.h >= 6.0 ? 2 : 1;
    const cols = Math.max(2, Math.floor(def.w / 2.6));
    for (let fl = 0; fl < floors; fl++) {
      const wy = 2.0 + fl * 2.35;
      for (let c = 0; c < cols; c++) {
        const wx = -def.w * 0.36 + (cols > 1 ? (c / (cols - 1)) * def.w * 0.72 : 0);
        const lit = rand() > 0.18;
        const wMat = lit ? (rand() > 0.2 ? matWindowWarm : matWindowCool) : matRoofDark;
        const win = new THREE.Mesh(winGeom, wMat);
        win.position.set(wx, wy, facingZ * (def.d / 2 + 0.03));
        if (facingZ < 0) win.rotation.y = Math.PI;
        g.add(win);
      }
    }

    // Storefront awning facing Main Street
    const awningMat = new THREE.MeshStandardMaterial({ color: def.awning, roughness: 0.72, metalness: 0.05 });
    pbr.registerModelMaterial(awningMat);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.74, 0.22, 1.35), awningMat);
    awning.position.set(0, 2.85, facingZ * (def.d / 2 + 0.62));
    awning.rotation.x = facingZ * 0.24;
    g.add(awning);

    // Warm street-level doorway glow
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 2.15), matTimber);
    door.position.set(0, 1.35, facingZ * (def.d / 2 + 0.04));
    if (facingZ < 0) door.rotation.y = Math.PI;
    g.add(door);

    g.position.set(def.x, 0, def.z);
    def.grp.add(g);
    addCollider(def.x, def.z, def.w / 2 + 0.2, def.d / 2 + 0.2);
    townBuildings.push({ x: def.x, z: def.z, w: def.w, d: def.d });
  }

  for (const bd of townBuildingDefs) buildProceduralTownBuilding(bd);

  // Refined Tiered Stone Town Square Fountain + Park Benches at (-7, -24)
  {
    const fGroup = new THREE.Group();
    const basinBase = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.72, 0.22, 24), matConcrete);
    basinBase.position.y = 0.11;
    const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.48, 0.56, 24), matConcrete);
    basinOuter.position.y = 0.42;
    basinOuter.receiveShadow = true;
    const waterDisc = new THREE.Mesh(
      new THREE.CircleGeometry(2.08, 24).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: new THREE.Color(0x0c4a6e),
        emissiveIntensity: 0.9,
        roughness: 0.10,
        metalness: 0.28,
      })
    );
    waterDisc.position.y = 0.62;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.52, 1.15, 16), matConcrete);
    pedestal.position.y = 1.02;
    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.46, 0.34, 18), matConcrete);
    upperBowl.position.y = 1.56;
    const upperWater = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 18).rotateX(-Math.PI / 2),
      waterDisc.material
    );
    upperWater.position.y = 1.74;
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.22, 0.55, 12), matConcrete);
    finial.position.y = 1.98;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), matLampBulb);
    cap.position.y = 2.32;
    fGroup.add(basinBase, basinOuter, waterDisc, pedestal, upperBowl, upperWater, finial, cap);
    fGroup.position.set(-7.0, 0, -24.0);
    chunkTownE.add(fGroup);
    addCollider(-7.0, -24.0, 2.65, 2.65);

    // 4 Wooden Park Benches framing the cobblestone Town Square Plaza
    for (const [bx, bz, ry] of [
      [-11.8, -24.0, Math.PI / 2],
      [-2.2, -24.0, -Math.PI / 2],
      [-7.0, -28.6, 0],
      [-7.0, -19.4, Math.PI],
    ]) {
      const bench = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.10, 0.55), matTimber);
      seat.position.y = 0.48;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.08), matTimber);
      back.position.set(0, 0.74, -0.24);
      for (const lx of [-0.75, 0.75]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.48, 0.48), matMetalPole);
        leg.position.set(lx, 0.24, 0);
        bench.add(leg);
      }
      bench.add(seat, back);
      bench.position.set(bx, 0, bz);
      bench.rotation.y = ry;
      chunkTownE.add(bench);
      addCollider(bx, bz, Math.abs(Math.sin(ry)) > 0.5 ? 0.35 : 0.98, Math.abs(Math.sin(ry)) > 0.5 ? 0.98 : 0.35);
    }

    const plazaLight = new THREE.PointLight(0x7dd3fc, 22, 22, 1.1);
    plazaLight.position.set(-7.0, 3.4, -24.0);
    chunkTownE.add(plazaLight);
  }

  // Clean Concrete-to-Asphalt Roadway Threshold Curbs at West Harbor Road (-34) & East Dock Road (+19)
  for (const [rx, rw, grp] of [
    [-34.0, 7.6, chunkTownW],
    [19.0, 5.2, chunkTownE],
  ]) {
    const threshold = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.03, 0.55), matConcrete);
    threshold.position.set(rx, 0.008, -9.45);
    threshold.receiveShadow = true;
    grp.add(threshold);
  }

  // Procedural Streetlamps lining Harborview Boulevard & Connectors
  const townLampLightPositions = [
    { x: -38.5, z: -19.8, light: true, grp: chunkTownW },
    { x: -29.5, z: -28.2, light: false, grp: chunkTownW },
    { x: -50.0, z: -28.2, light: true, grp: chunkTownW },
    { x: -16.5, z: -19.8, light: false, grp: chunkTownW },
    { x: 2.5,   z: -28.2, light: true, grp: chunkTownE },
    { x: 14.5,  z: -19.8, light: false, grp: chunkTownE },
    { x: 23.5,  z: -28.2, light: true, grp: chunkTownE },
    { x: 38.0,  z: -19.8, light: false, grp: chunkTownE },
    { x: -38.0, z: -11.8, light: false, grp: chunkTownW },
    { x: 23.2,  z: -11.8, light: false, grp: chunkTownE },
  ];
  const poleGeom = new THREE.CylinderGeometry(0.08, 0.12, 4.6, 8);
  const armGeom = new THREE.BoxGeometry(0.95, 0.09, 0.09);
  const bulbGeom = new THREE.SphereGeometry(0.18, 8, 8);
  for (const lp of townLampLightPositions) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleGeom, matMetalPole);
    pole.position.y = 2.3;
    const arm = new THREE.Mesh(armGeom, matMetalPole);
    arm.position.set(0.42, 4.5, 0);
    const bulb = new THREE.Mesh(bulbGeom, matLampBulb);
    bulb.position.set(0.84, 4.4, 0);
    g.add(pole, arm, bulb);
    g.position.set(lp.x, 0, lp.z);
    lp.grp.add(g);
    addCollider(lp.x, lp.z, 0.22, 0.22);

    if (lp.light) {
      const pt = new THREE.PointLight(0xffb866, 26, 22, 1.15);
      pt.position.set(lp.x + 0.6, 4.3, lp.z);
      lp.grp.add(pt);
    }
  }

  // Procedural Parked Town Delivery Trucks / Pickups
  const buildVehicle = (x, z, ry, bodyHex, grp) => {
    const g = new THREE.Group();
    const bMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.48, metalness: 0.42 });
    pbr.registerModelMaterial(bMat);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, 4.4), bMat);
    chassis.position.y = 0.65;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.82, 2.0), bMat);
    cab.position.set(0, 1.38, -0.35);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 2.06), matRoofDark);
    glass.position.set(0, 1.4, -0.35);
    const wheelGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 10);
    wheelGeom.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.3], [0.95, -1.3]]) {
      const wh = new THREE.Mesh(wheelGeom, matRoofDark);
      wh.position.set(wx, 0.35, wz);
      g.add(wh);
    }
    // Subtle glowing warm headlights
    for (const hx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), matLampBulb);
      hl.position.set(hx, 0.72, 2.21);
      g.add(hl);
    }
    g.add(chassis, cab, glass);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    grp.add(g);
    const isEW = Math.abs(Math.sin(ry)) > 0.7;
    addCollider(x, z, isEW ? 2.25 : 1.05, isEW ? 1.05 : 2.25);
  };
  buildVehicle(-43.5, -20.2, Math.PI * 0.5, 0x3b6e8c, chunkTownW);
  buildVehicle(11.5, -27.8, -Math.PI * 0.5, 0x924034, chunkTownE);
  buildVehicle(26.5, -20.0, Math.PI * 0.48, 0x4b5b6b, chunkTownE);

  const signBoardMats = [];
  // Readable Glowing Biome Signposts guiding the player naturally across the open world!
  const addSignpost = (x, z, ry, title, subtitle, accentHex, grp) => {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.6, 8), matMetalPole);
    post.position.y = 1.3;
    const signTex = createSignTexture(title, subtitle, "#111a24", accentHex);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    signBoardMats.push({ mat: signMat, tex: signTex });
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.86, 0.10), signMat);
    board.position.y = 2.45;
    g.add(post, board);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    grp.add(g);
    addCollider(x, z, 0.18, 0.18);
  };
  addSignpost(-30.0, -10.8, 0, "↑ HARBORVIEW TOWN", "FOREST NW · SNOW NE", "#38bdf8", chunkTownW);
  addSignpost(-30.2, -37.2, 0, "↑ BLACKWOOD FOREST", "RANGER CABIN 30m", "#4ade80", chunkTownW);
  addSignpost(15.2, -37.2, 0, "↑ FROSTPEAK SNOW", "ALPINE LODGE 40m", "#bae6fd", chunkTownE);
  addSignpost(22.6, -10.8, 0, "↓ CONTAINER DOCKS", "HARBOR PIER & BOAT", "#fbbf24", chunkTownE);

  // ── 3. BLACKWOOD PINE FOREST: Ranger Cabin, Crackling Campfire & Instanced Trees ──
  const campfirePos = new THREE.Vector3(-42.0, 0, -61.5);
  const campfireFlames = [];
  let campfireLight = null;
  {
    // Cozy Timber Ranger Cabin at (-48.5, -65.5)
    const cab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.6, 5.4), matTimber);
    body.position.y = 1.8;
    body.castShadow = !isMobile;
    body.receiveShadow = true;
    // Pitched triangular gable roof
    const roofGeom = new THREE.ConeGeometry(5.6, 2.6, 4);
    roofGeom.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeom, matRoofDark);
    roof.scale.set(1.15, 1.0, 0.92);
    roof.position.y = 4.85;
    // Porch deck, timber support posts & glowing windows
    const porch = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.28, 2.2), matTimber);
    porch.position.set(0, 0.14, 3.6);
    for (const px of [-3.3, -1.2, 1.2, 3.3]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), matBark);
      post.position.set(px, 1.54, 4.55);
      cab.add(post);
    }
    const porchAwning = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.18, 2.3), matRoofDark);
    porchAwning.position.set(0, 3.05, 3.7);
    porchAwning.rotation.x = 0.16;
    cab.add(porchAwning);
    for (const wx of [-2.0, 2.0]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.15), matWindowWarm);
      win.position.set(wx, 2.05, 2.73);
      cab.add(win);
    }
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.2), matBark);
    door.position.set(0, 1.1, 2.73);
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.95, 5.6, 0.95), matConcrete);
    chimney.position.set(-2.6, 2.8, -1.8);
    cab.add(body, roof, porch, door, chimney);
    cab.position.set(-48.5, 0, -65.5);
    chunkForestS.add(cab);
    addCollider(-48.5, -65.5, 3.85, 3.0);

    // Crackling 3D Campfire Ring right beside the cabin!
    const cf = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), matBoulderMoss);
      st.position.set(Math.cos(ang) * 0.72, 0.14, Math.sin(ang) * 0.72);
      cf.add(st);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.05, 6), matBark);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (i * Math.PI) / 3;
      log.position.y = 0.12;
      cf.add(log);
    }
    const flameColors = [0xff6a1a, 0xffb732, 0xffe97d];
    for (let i = 0; i < 3; i++) {
      const fm = new THREE.Mesh(
        new THREE.ConeGeometry(0.28 - i * 0.06, 0.85 - i * 0.14, 7),
        new THREE.MeshBasicMaterial({
          color: flameColors[i],
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      fm.position.set((i - 1) * 0.1, 0.48, (i % 2 - 0.5) * 0.08);
      cf.add(fm);
      campfireFlames.push(fm);
    }
    cf.position.copy(campfirePos);
    chunkForestS.add(cf);
    noAOMeshes.push(cf);
    addCollider(campfirePos.x, campfirePos.z, 0.82, 0.82);

    campfireLight = new THREE.PointLight(0xff842c, 34, 24, 1.1);
    campfireLight.position.set(campfirePos.x, 1.5, campfirePos.z);
    chunkForestS.add(campfireLight);
  }

  // ── 4. FROSTPEAK SNOWLANDS: Frozen Pond & Alpine Timber Lodge ──────────────
  const lodgePos = new THREE.Vector3(31.0, 0, -76.5);
  {
    // Frozen Glacial Pond at (+12, -64)
    const pondMat = new THREE.MeshStandardMaterial({
      color: 0x9cd6f5,
      roughness: 0.08,
      metalness: 0.22,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.86,
    });
    pbr.registerModelMaterial(pondMat);
    const pondMesh = new THREE.Mesh(new THREE.CircleGeometry(1.0, 28).rotateX(-Math.PI / 2), pondMat);
    pondMesh.scale.set(8.2, 1, 5.2);
    pondMesh.position.set(12.0, 0.015, -64.0);
    pondMesh.receiveShadow = true;
    chunkSnowW.add(pondMesh);
    noAOMeshes.push(pondMesh);

    // Organic frost-dusted shoreline stones framing the Frozen Glacial Pond edge
    const shoreRockGeo = new THREE.DodecahedronGeometry(0.75, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.18;
      const sx = 12.0 + Math.cos(a) * 8.15;
      const sz = -64.0 + Math.sin(a) * 5.15;
      const sr = new THREE.Mesh(shoreRockGeo, matBoulderSnow);
      const sc = 0.55 + (i % 3) * 0.28;
      sr.scale.set(sc * 1.35, sc * 0.48, sc);
      sr.position.set(sx, sc * 0.18, sz);
      sr.rotation.y = a;
      sr.receiveShadow = true;
      chunkSnowW.add(sr);
    }

    // Alpine Ski Lodge with Heavy Snow-Draped Roof & Glowing Warm Windows!
    const lg = new THREE.Group();
    const baseStone = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.2, 7.2), matConcrete);
    baseStone.position.y = 1.1;
    const upperTimber = new THREE.Mesh(new THREE.BoxGeometry(10.0, 2.8, 6.8), matTimber);
    upperTimber.position.y = 3.5;
    upperTimber.castShadow = !isMobile;
    const snowRoof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 3.4, 4), matRoofSnow);
    snowRoof.rotateY(Math.PI / 4);
    snowRoof.scale.set(1.18, 1.0, 0.86);
    snowRoof.position.y = 6.45;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7.6, 1.2), matConcrete);
    chimney.position.set(3.4, 3.8, -2.2);
    for (const wx of [-3.2, -1.1, 1.1, 3.2]) {
      const w1 = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), matWindowWarm);
      w1.position.set(wx, 3.4, 3.44);
      lg.add(w1);
    }
    const entrance = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.1), matWindowWarm);
    entrance.position.set(0, 1.15, 3.64);
    lg.add(baseStone, upperTimber, snowRoof, chimney, entrance);
    lg.position.copy(lodgePos);
    chunkSnowE.add(lg);
    addCollider(lodgePos.x, lodgePos.z, 5.4, 3.8);

    const lodgeLight = new THREE.PointLight(0xffaa4d, 38, 28, 1.05);
    lodgeLight.position.set(lodgePos.x, 3.6, lodgePos.z + 5.6);
    chunkSnowE.add(lodgeLight);

    // Warm Wooden Alpine Trail Lanterns along the Snow Road
    for (const [lx, lz, grp] of [
      [18.2, -46.0, chunkSnowW],
      [21.8, -56.0, chunkSnowW],
      [21.4, -67.5, chunkSnowW],
      [27.0, -70.0, chunkSnowE],
    ]) {
      const lp = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.7, 0.16), matTimber);
      post.position.y = 1.35;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.55), matRoofSnow);
      cap.position.y = 2.74;
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.26), matWindowWarm);
      lantern.position.y = 2.48;
      lp.add(post, cap, lantern);
      lp.position.set(lx, 0, lz);
      grp.add(lp);
      addCollider(lx, lz, 0.2, 0.2);
    }
  }

  // ── 5. HIGH-FPS PROCEDURAL INSTANCED FOREST & ALPINE SNOW TREES + BOULDERS ──
  const forestTrees = [];
  const snowTrees = [];
  const forestRocks = [];
  const snowRocks = [];

  const isClearForProp = (x, z, minClear = 2.6) => {
    if (getTrailMask(x, z) > 0.18) return false;
    // Keep clear of Ranger Cabin, Campfire, Frozen Pond, and Alpine Lodge
    if (Math.hypot(x + 48.5, z + 65.5) < 7.8) return false;
    if (Math.hypot(x - campfirePos.x, z - campfirePos.z) < 4.2) return false;
    if (Math.hypot((x - 12.0) / 9.8, (z + 64.0) / 6.8) < 1.0) return false;
    if (Math.hypot(x - lodgePos.x, z - lodgePos.z) < 9.5) return false;
    // Keep clear of town buildings
    for (const b of townBuildings) {
      if (Math.abs(x - b.x) < b.w / 2 + minClear && Math.abs(z - b.z) < b.d / 2 + minClear) {
        return false;
      }
    }
    return true;
  };

  // Sample procedural pine trees across Blackwood Forest & Frostpeak Snowlands + Town park trees!
  const treeTargetCount = isMobile ? 210 : 300;
  for (let attempt = 0; attempt < 1100 && forestTrees.length + snowTrees.length < treeTargetCount; attempt++) {
    const x = -74.0 + rand() * 128.0;
    const z = -96.0 + rand() * 57.5; // z in [-96, -38.5]
    if (!isClearForProp(x, z, 2.2)) continue;
    const isSnow = x >= getSnowBorderX(z) + (rand() - 0.5) * 3.0;
    const list = isSnow ? snowTrees : forestTrees;
    let tooClose = false;
    for (let i = Math.max(0, list.length - 36); i < list.length; i++) {
      if (Math.hypot(list[i].x - x, list[i].z - z) < 3.4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    const s = 0.78 + rand() * 0.68;
    const ry = rand() * Math.PI * 2;
    list.push({ x, z, s, ry });
    // Register trunk collider only for trees inside the walkable playfield
    if (x > -72 && x < 52 && z > -94) {
      addCollider(x, z, 0.36 * s, 0.36 * s);
    }
  }

  // Add a few scenic town park trees framing Harborview Town
  for (const [tx, tz] of [
    [-60, -24], [-40, -14], [-11, -14], [-11, -33], [14, -14], [42, -26], [42, -33], [-64, -32],
  ]) {
    forestTrees.push({ x: tx, z: tz, s: 0.92, ry: rand() * Math.PI * 2 });
    addCollider(tx, tz, 0.34, 0.34);
  }

  // Sample mossy & snow-dusted granite boulders
  const rockTargetCount = isMobile ? 55 : 85;
  for (let attempt = 0; attempt < 320 && forestRocks.length + snowRocks.length < rockTargetCount; attempt++) {
    const x = -73.0 + rand() * 126.0;
    const z = -95.0 + rand() * 55.0;
    if (!isClearForProp(x, z, 2.0)) continue;
    const isSnow = x >= getSnowBorderX(z);
    const s = 0.55 + rand() * 1.15;
    (isSnow ? snowRocks : forestRocks).push({ x, z, s, ry: rand() * Math.PI * 2 });
    if (s > 0.85) addCollider(x, z, s * 0.62, s * 0.62);
  }

  // Build 3-Tier Layered InstancedMesh Pine Trees (renders 150+ lush pines in 4 draw calls total!)
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const clayMat = new THREE.MeshStandardMaterial({ color: 0x8c9298, roughness: 0.72, metalness: 0.0 });
  const instancedPineMeshes = [];

  function buildInstancedPineGroup(trees, isSnow, targetGroup) {
    if (trees.length === 0) return;
    const trunkGeom = new THREE.CylinderGeometry(0.15, 0.27, 2.0, 7);
    const coneLowGeom = new THREE.ConeGeometry(1.68, 2.5, 8);
    const coneMidGeom = new THREE.ConeGeometry(1.30, 2.3, 8);
    const coneTopGeom = new THREE.ConeGeometry(0.86, 2.1, 8);

    const trunks = new THREE.InstancedMesh(trunkGeom, matBark, trees.length);
    const lowCones = new THREE.InstancedMesh(coneLowGeom, matPineDark, trees.length);
    const midCones = new THREE.InstancedMesh(coneMidGeom, isSnow ? matSnowPineTop : matPineMid, trees.length);
    const topCones = new THREE.InstancedMesh(coneTopGeom, isSnow ? matSnowPineTop : matPineMid, trees.length);
    instancedPineMeshes.push(
      { mesh: lowCones, mat: matPineDark },
      { mesh: midCones, mat: isSnow ? matSnowPineTop : matPineMid },
      { mesh: topCones, mat: isSnow ? matSnowPineTop : matPineMid }
    );

    trunks.castShadow = false;
    lowCones.castShadow = !isMobile;
    lowCones.receiveShadow = true;
    midCones.receiveShadow = true;
    topCones.receiveShadow = true;

    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      dummy.position.set(t.x, 1.0 * t.s, t.z);
      dummy.rotation.set(0, t.ry, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(t.x, 2.45 * t.s, t.z);
      dummy.updateMatrix();
      lowCones.setMatrixAt(i, dummy.matrix);
      cTmp.setHSL(isSnow ? 0.44 : 0.36 + (i % 5) * 0.012, isSnow ? 0.24 : 0.38, 0.18 + (i % 4) * 0.03);
      lowCones.setColorAt(i, cTmp);

      dummy.position.set(t.x, 3.65 * t.s, t.z);
      dummy.rotation.set(0, t.ry + 0.45, 0);
      dummy.updateMatrix();
      midCones.setMatrixAt(i, dummy.matrix);
      if (isSnow) {
        cTmp.setHSL(0.56, 0.22, 0.78 + (i % 3) * 0.04);
      } else {
        cTmp.setHSL(0.37 + (i % 4) * 0.014, 0.40, 0.23 + (i % 4) * 0.03);
      }
      midCones.setColorAt(i, cTmp);

      dummy.position.set(t.x, 4.85 * t.s, t.z);
      dummy.rotation.set(0, t.ry + 0.9, 0);
      dummy.updateMatrix();
      topCones.setMatrixAt(i, dummy.matrix);
      if (isSnow) {
        cTmp.setHSL(0.57, 0.20, 0.89 + (i % 3) * 0.03);
      } else {
        cTmp.setHSL(0.38 + (i % 4) * 0.014, 0.44, 0.28 + (i % 4) * 0.035);
      }
      topCones.setColorAt(i, cTmp);
    }

    trunks.instanceMatrix.needsUpdate = true;
    lowCones.instanceMatrix.needsUpdate = true;
    midCones.instanceMatrix.needsUpdate = true;
    topCones.instanceMatrix.needsUpdate = true;
    if (lowCones.instanceColor) lowCones.instanceColor.needsUpdate = true;
    if (midCones.instanceColor) midCones.instanceColor.needsUpdate = true;
    if (topCones.instanceColor) topCones.instanceColor.needsUpdate = true;

    targetGroup.add(trunks, lowCones, midCones, topCones);
  }

  // Partition instanced trees cleanly by chunk for proximity streaming!
  buildInstancedPineGroup(forestTrees.filter((t) => t.z >= -68), false, chunkForestS);
  buildInstancedPineGroup(forestTrees.filter((t) => t.z < -68), false, chunkForestN);
  buildInstancedPineGroup(snowTrees.filter((t) => t.x < 25), true, chunkSnowW);
  buildInstancedPineGroup(snowTrees.filter((t) => t.x >= 25), true, chunkSnowE);

  function buildInstancedRocks(rocks, mat, targetGroup) {
    if (rocks.length === 0) return;
    const rockGeom = new THREE.DodecahedronGeometry(0.85, 0);
    const mesh = new THREE.InstancedMesh(rockGeom, mat, rocks.length);
    mesh.receiveShadow = true;
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      dummy.position.set(r.x, r.s * 0.32, r.z);
      dummy.rotation.set(r.ry * 0.4, r.ry, r.ry * 0.2);
      dummy.scale.set(r.s * 1.15, r.s * 0.65, r.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    targetGroup.add(mesh);
  }
  buildInstancedRocks(forestRocks.filter((r) => r.z >= -68), matBoulderMoss, chunkForestS);
  buildInstancedRocks(forestRocks.filter((r) => r.z < -68), matBoulderMoss, chunkForestN);
  buildInstancedRocks(snowRocks.filter((r) => r.x < 25), matBoulderSnow, chunkSnowW);
  buildInstancedRocks(snowRocks.filter((r) => r.x >= 25), matBoulderSnow, chunkSnowE);

  // Add interactive Explosive Fuel Barrels in Town, Forest & Snowlands (reusing Poly Haven scanned barrel!)
  if (loadedProps.phBarrel && warehouse.addExternalExplosiveBarrel) {
    warehouse.addExternalExplosiveBarrel(-34.0, -20.0, chunkTownW);
    warehouse.addExternalExplosiveBarrel(14.5, -24.0, chunkTownE);
    warehouse.addExternalExplosiveBarrel(-38.0, -56.0, chunkForestS);
    warehouse.addExternalExplosiveBarrel(22.5, -64.0, chunkSnowW);
  }

  // ── 6. DYNAMIC BIOME WEATHER PARTICLES: 3D Falling Snowflakes & Forest Fireflies! ──
  const snowCount = isMobile ? 160 : 340;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSeeds = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = -12 + rand() * 72;
    snowPos[i * 3 + 1] = 0.3 + rand() * 11.5;
    snowPos[i * 3 + 2] = -98 + rand() * 64;
    snowSeeds[i] = rand() * Math.PI * 2;
  }
  const snowGeom = new THREE.BufferGeometry();
  snowGeom.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    color: 0xeff6ff,
    map: createSoftParticleTexture(240, 248, 255),
    size: 0.24,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const snowPoints = new THREE.Points(snowGeom, snowMat);
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);
  noAOMeshes.push(snowPoints);

  const fireflyCount = isMobile ? 35 : 70;
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffBase = new Float32Array(fireflyCount * 3);
  const ffPhase = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i++) {
    const fx = -72 + rand() * 64;
    const fy = 0.65 + rand() * 2.8;
    const fz = -94 + rand() * 54;
    ffPos[i * 3] = ffBase[i * 3] = fx;
    ffPos[i * 3 + 1] = ffBase[i * 3 + 1] = fy;
    ffPos[i * 3 + 2] = ffBase[i * 3 + 2] = fz;
    ffPhase[i] = rand() * Math.PI * 2;
  }
  const ffGeom = new THREE.BufferGeometry();
  ffGeom.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
  const ffMat = new THREE.PointsMaterial({
    color: 0xbef264,
    map: createSoftParticleTexture(190, 245, 110),
    size: 0.28,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fireflyPoints = new THREE.Points(ffGeom, ffMat);
  fireflyPoints.frustumCulled = false;
  scene.add(fireflyPoints);
  noAOMeshes.push(fireflyPoints);

  // ── 7. 2D Proximity Chunk Streaming for Outer Open-World Biomes ────────────
  const LOAD_DIST = 46.0;
  const UNLOAD_DIST = 58.0;

  function updateStreaming(px, pz) {
    let newlyStreamed = null;
    for (const chunk of biomeChunks) {
      const dx = px < chunk.minX ? chunk.minX - px : px > chunk.maxX ? px - chunk.maxX : 0;
      const dz = pz < chunk.minZ ? chunk.minZ - pz : pz > chunk.maxZ ? pz - chunk.maxZ : 0;
      const dist = Math.hypot(dx, dz);
      if (!chunk.loaded && dist <= LOAD_DIST) {
        const wasNever = !chunk.everLoaded;
        chunk.loaded = true;
        chunk.everLoaded = true;
        chunk.group.visible = true;
        if (wasNever) newlyStreamed = chunk;
      } else if (chunk.loaded && dist >= UNLOAD_DIST) {
        chunk.loaded = false;
        chunk.group.visible = false;
      }
    }
    return newlyStreamed;
  }

  for (const ch of biomeChunks) ch.group.visible = ch.loaded;
  updateStreaming(-40.5, 1.2);

  function resetStreaming() {
    for (const chunk of biomeChunks) {
      chunk.loaded = false;
      chunk.everLoaded = false;
      chunk.group.visible = false;
    }
    updateStreaming(-40.5, 1.2);
  }

  function setAlbedoEnabled(v) {
    matWindowWarm.map = v ? windowTex : null;
    matWindowWarm.emissiveMap = v ? windowTex : null;
    matWindowWarm.color.setHex(v ? 0xffe2a8 : 0x8c9298);
    matWindowWarm.emissiveIntensity = v ? 1.55 : 0.0;
    matWindowWarm.needsUpdate = true;

    matWindowCool.map = v ? windowTex : null;
    matWindowCool.emissiveMap = v ? windowTex : null;
    matWindowCool.color.setHex(v ? 0xbfe2ff : 0x8c9298);
    matWindowCool.emissiveIntensity = v ? 1.15 : 0.0;
    matWindowCool.needsUpdate = true;

    for (const s of signBoardMats) {
      s.mat.map = v ? s.tex : null;
      s.mat.color.setHex(v ? 0xffffff : 0x8c9298);
      s.mat.needsUpdate = true;
    }
    for (const ip of instancedPineMeshes) {
      ip.mesh.material = v ? ip.mat : clayMat;
    }
  }

  // ── 8. Dynamic Biome Atmosphere & Weather Update (Zero Per-Frame Allocations!) ──
  const targetBg = new THREE.Color();
  const targetFog = new THREE.Color();
  const targetHemiSky = new THREE.Color();
  const targetHemiGround = new THREE.Color();

  const BIOME_MOODS = {
    harbor: { bg: 0x080b0e, fog: 0x0a0e13, density: 0.016, sky: 0x455d73, ground: 0x13161b, hemiInt: 0.46, moonInt: 0.78 },
    town:   { bg: 0x0d121c, fog: 0x121926, density: 0.013, sky: 0x6c7f9c, ground: 0x222630, hemiInt: 0.64, moonInt: 0.90 },
    forest: { bg: 0x07110d, fog: 0x0b1813, density: 0.015, sky: 0x4a7a68, ground: 0x152219, hemiInt: 0.56, moonInt: 0.85 },
    snow:   { bg: 0x182b40, fog: 0x223952, density: 0.011, sky: 0xb5d9f7, ground: 0x4b627a, hemiInt: 0.96, moonInt: 1.28 },
  };

  function update(dt, elapsed, playerPos, { sceneFog, dripsEnabled = true }) {
    const biome = getBiomeAt(playerPos.x, playerPos.z);
    const moodKey =
      biome.id === "town" || biome.id === "forest" || biome.id === "snow" ? biome.id : "harbor";
    const mood = BIOME_MOODS[moodKey];
    const blend = 1.0 - Math.exp(-2.2 * dt);

    targetBg.setHex(mood.bg);
    targetFog.setHex(mood.fog);
    targetHemiSky.setHex(mood.sky);
    targetHemiGround.setHex(mood.ground);

    if (scene.background?.isColor) scene.background.lerp(targetBg, blend);
    if (sceneFog) {
      sceneFog.color.lerp(targetFog, blend);
      sceneFog.density += (mood.density - sceneFog.density) * blend;
    }
    if (warehouse.hemiLight) {
      warehouse.hemiLight.color.lerp(targetHemiSky, blend);
      warehouse.hemiLight.groundColor.lerp(targetHemiGround, blend);
      warehouse.hemiLight.intensity += (mood.hemiInt - warehouse.hemiLight.intensity) * blend;
    }
    if (warehouse.moonLight) {
      warehouse.moonLight.intensity += (mood.moonInt - warehouse.moonLight.intensity) * blend;
    }

    // Animate cozy crackling campfire in Blackwood Forest
    if (chunkForestS.visible && campfireLight) {
      const flick = 0.86 + 0.14 * Math.sin(elapsed * 14.0) + 0.08 * Math.cos(elapsed * 23.0);
      campfireLight.intensity = 34 * flick;
      for (let i = 0; i < campfireFlames.length; i++) {
        const fm = campfireFlames[i];
        fm.scale.y = 0.82 + 0.28 * Math.sin(elapsed * (11 + i * 4) + i * 2.1);
        fm.rotation.y = elapsed * (1.8 + i);
      }
    }

    // Dynamic 3D Snowfall (smoothly fades in as you approach/enter Frostpeak Snowlands!)
    const wantSnow = dripsEnabled && (biome.id === "snow" || (playerPos.z < -26 && playerPos.x > -18)) ? 0.88 : 0.0;
    snowMat.opacity += (wantSnow - snowMat.opacity) * Math.min(1, dt * 2.5);
    snowPoints.visible = snowMat.opacity > 0.02;
    if (snowPoints.visible) {
      const sArr = snowGeom.attributes.position.array;
      for (let i = 0; i < snowCount; i++) {
        const idx = i * 3;
        sArr[idx] += Math.sin(elapsed * 0.9 + snowSeeds[i]) * dt * 0.65;
        sArr[idx + 1] -= (1.35 + (i % 4) * 0.22) * dt;
        sArr[idx + 2] += Math.cos(elapsed * 0.7 + snowSeeds[i]) * dt * 0.45;
        if (sArr[idx + 1] < 0.1) {
          // Keep snow falling right around the player when inside Snowlands!
          sArr[idx] = Math.max(-10, playerPos.x + (rand() - 0.5) * 44);
          sArr[idx + 1] = 10.5 + rand() * 2.5;
          sArr[idx + 2] = Math.min(-34, playerPos.z + (rand() - 0.5) * 44);
        }
      }
      snowGeom.attributes.position.needsUpdate = true;
    }

    // Floating woodland fireflies in Blackwood Forest
    fireflyPoints.visible = dripsEnabled && (chunkForestS.visible || chunkForestN.visible);
    if (fireflyPoints.visible) {
      const fArr = ffGeom.attributes.position.array;
      for (let i = 0; i < fireflyCount; i++) {
        const idx = i * 3;
        const ph = ffPhase[i];
        fArr[idx] = ffBase[idx] + Math.sin(elapsed * 0.7 + ph) * 1.1;
        fArr[idx + 1] = ffBase[idx + 1] + Math.sin(elapsed * 1.4 + ph * 1.7) * 0.35;
        fArr[idx + 2] = ffBase[idx + 2] + Math.cos(elapsed * 0.65 + ph) * 1.1;
      }
      ffGeom.attributes.position.needsUpdate = true;
      ffMat.opacity = 0.6 + 0.32 * Math.sin(elapsed * 2.4);
    }

    // Keep Harbor rain off while deep inside Blackwood Forest or Frostpeak Snowlands so weather stays pure per biome!
    if (warehouse.rainLines) {
      warehouse.rainLines.visible = dripsEnabled && playerPos.z > -34.0;
    }

    return biome;
  }

  return {
    biomeChunks,
    noAOMeshes,
    townBuildings,
    campfirePos,
    lodgePos,
    pondPos: { x: 12.0, z: -64.0, rx: 8.2, rz: 5.2 },
    getBiomeAt,
    updateStreaming,
    resetStreaming,
    setAlbedoEnabled,
    update,
  };
}
