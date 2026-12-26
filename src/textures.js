import * as THREE from "three";

const loader = new THREE.TextureLoader();

function loadTex(url, { srgb = false, repeatX = 1, repeatY = 1, maxAniso = 8 } = {}) {
  const tex = loader.load(url);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/**
 * Registry of all PBR materials in the scene.
 * Supports live toggling of Albedo, Normal, Roughness, Metallic, AO, Normal Strength,
 * AND live switching between 2K Poly Haven Photogrammetry Scans vs Rust Procedural maps!
 */
export class PBRMaterialRegistry {
  constructor(maxAniso = 8) {
    this.maxAniso = maxAniso;
    this.entries = [];
    this.lastSettings = { albedo: true, normal: true, roughness: true, metallic: true, ao: true, normalScale: 1.2, useScanned: true };
  }

  createSet(
    name,
    {
      scannedName = null,
      scannedRepeatX = null,
      scannedRepeatY = null,
      scannedMetalness = null,
      repeatX = 1,
      repeatY = 1,
      color = 0xffffff,
      normalScale = 1.2,
      roughness = 1.0,
      metalness = 1.0,
      aoIntensity = 1.0,
    } = {}
  ) {
    const base = `/textures/${name}`;
    const loadProceduralMaps = () => ({
      albedo: loadTex(`${base}/albedo.png`, { srgb: true, repeatX, repeatY, maxAniso: this.maxAniso }),
      normal: loadTex(`${base}/normal.png`, { srgb: false, repeatX, repeatY, maxAniso: this.maxAniso }),
      roughness: loadTex(`${base}/roughness.png`, { srgb: false, repeatX, repeatY, maxAniso: this.maxAniso }),
      metallic: loadTex(`${base}/metallic.png`, { srgb: false, repeatX, repeatY, maxAniso: this.maxAniso }),
      ao: loadTex(`${base}/ao.png`, { srgb: false, repeatX, repeatY, maxAniso: this.maxAniso }),
    });

    let scannedMaps = null;
    if (scannedName) {
      const sBase = `/textures/${scannedName}`;
      const rx = scannedRepeatX ?? repeatX;
      const ry = scannedRepeatY ?? repeatY;
      scannedMaps = {
        albedo: loadTex(`${sBase}/albedo.jpg`, { srgb: true, repeatX: rx, repeatY: ry, maxAniso: this.maxAniso }),
        normal: loadTex(`${sBase}/normal.jpg`, { srgb: false, repeatX: rx, repeatY: ry, maxAniso: this.maxAniso }),
        roughness: loadTex(`${sBase}/roughness.jpg`, { srgb: false, repeatX: rx, repeatY: ry, maxAniso: this.maxAniso }),
        metallic: null,
        ao: loadTex(`${sBase}/ao.jpg`, { srgb: false, repeatX: rx, repeatY: ry, maxAniso: this.maxAniso }),
      };
    }

    // Lazy-load procedural PNG maps only when no scanned set exists or when the user switches off 2K Scanned Textures!
    // Saves ~60 MB of network transfer & ~120 MB of mobile GPU VRAM on startup!
    const proceduralMaps = scannedMaps ? null : loadProceduralMaps();
    const active = scannedMaps || proceduralMaps;
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: active.albedo,
      normalMap: active.normal,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: active.roughness,
      roughness,
      metalnessMap: active.metallic,
      metalness: scannedMaps && scannedMetalness !== null ? scannedMetalness : metalness,
      aoMap: active.ao,
      aoMapIntensity: aoIntensity,
    });

    this.entries.push({
      mat,
      proceduralMaps,
      loadProceduralMaps: scannedMaps ? loadProceduralMaps : null,
      scannedMaps,
      defaults: {
        color: new THREE.Color(color),
        roughness,
        metalness,
        scannedMetalness: scannedMetalness !== null ? scannedMetalness : metalness,
        aoIntensity,
        normalScale,
      },
    });

    return mat;
  }

  registerModelMaterial(mat) {
    if (!mat || !mat.isMeshStandardMaterial) return;
    if (this.entries.some((e) => e.mat === mat)) return;
    const maps = {
      albedo: mat.map || null,
      normal: mat.normalMap || null,
      roughness: mat.roughnessMap || null,
      metallic: mat.metalnessMap || null,
      ao: mat.aoMap || null,
    };
    this.entries.push({
      mat,
      proceduralMaps: maps,
      scannedMaps: null,
      defaults: {
        color: mat.color.clone(),
        roughness: mat.roughness,
        metalness: mat.metalness,
        scannedMetalness: mat.metalness,
        aoIntensity: mat.aoMapIntensity ?? 1.0,
        normalScale: mat.normalScale ? mat.normalScale.x : 1.0,
      },
    });
  }

  applySettings({ albedo, normal, roughness, metallic, ao, normalScale, useScanned = true }) {
    this.lastSettings = { albedo, normal, roughness, metallic, ao, normalScale, useScanned };
    for (const entry of this.entries) {
      const { mat, scannedMaps, defaults } = entry;
      const usingScan = Boolean(useScanned && scannedMaps);
      if (!usingScan && !entry.proceduralMaps && entry.loadProceduralMaps) {
        entry.proceduralMaps = entry.loadProceduralMaps();
      }
      const maps = usingScan ? scannedMaps : entry.proceduralMaps;

      // Albedo toggle -> neutral clay grey when disabled
      if (albedo) {
        mat.map = maps.albedo;
        mat.color.copy(defaults.color);
      } else {
        mat.map = null;
        mat.color.setHex(0x8c9298);
      }

      // Normal map toggle
      mat.normalMap = normal ? maps.normal : null;
      if (mat.normalScale) {
        const ns = normal ? normalScale : 0;
        mat.normalScale.set(ns, ns);
      }

      // Roughness map toggle
      if (roughness) {
        mat.roughnessMap = maps.roughness;
        mat.roughness = defaults.roughness;
      } else {
        mat.roughnessMap = null;
        mat.roughness = 0.68;
      }

      // Metallic toggle
      if (metallic) {
        mat.metalnessMap = maps.metallic;
        mat.metalness = usingScan ? defaults.scannedMetalness : defaults.metalness;
      } else {
        mat.metalnessMap = null;
        mat.metalness = 0.0;
      }

      // Ambient Occlusion toggle
      mat.aoMap = ao ? maps.ao : null;
      mat.aoMapIntensity = ao ? defaults.aoIntensity : 0.0;

      mat.needsUpdate = true;
    }
  }
}

export function loadWaterAssets(maxAniso = 8) {
  const waterNormal = loadTex("/textures/water/normal.png", {
    srgb: false,
    repeatX: 2.8,
    repeatY: 2.8,
    maxAniso,
  });
  const puddleMask = loader.load("/textures/water/puddle_mask.png");
  puddleMask.colorSpace = THREE.NoColorSpace;
  puddleMask.anisotropy = maxAniso;
  return { waterNormal, puddleMask };
}
