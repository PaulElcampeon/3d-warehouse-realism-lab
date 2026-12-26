# Warehouse 3D Realism Lab & Zombie Swarm

Interactive **Three.js PBR Realism Lab** and playable **Top-Down 3D Tactical Shooter** built with **Three.js**, **Blender 5.3**, **Rust**, and **Poly Haven CC0 2K Photogrammetry**.

## Features
- **Live Realism Controls & Vocabulary Inspector**: Toggle 2K Poly Haven scanned PBR maps vs. Rust procedural maps, Albedo, Normal, Roughness, Metallic, Baked AO, Real-Time Screen-Space AO (`GTAOPass`), 2048px PCF Soft Shadows, Real 1K Warehouse HDRI IBL, Real-Time Planar Water Reflections (`Reflector` + GLSL Fresnel/ripples), Volumetric GLSL Fresnel Light Shafts, ACES Filmic Tone Mapping, and Selective HDR Bloom.
- **3-Way Camera System**: `Top-Down 3D` (with scroll / `-` `+` zoom up to `28m` & overhead pipe cutaway), `Isometric 3/4`, and obstacle-aware `Orbit Inspect`.
- **Tactile Combat & Procedural IK**: Analytical 2-Bone Arm IK locking both hands onto the rifle, procedural soldier damage flinch & downed animation, `Space` tactical dodge, brass shell casings, wet floor blood decals, hitstop, and zero-dependency procedural Web Audio SFX.
- **60+ FPS 16-Zombie Pooled Swarm Engine**: Pre-allocated `SkeletonUtils.clone` pool, 3 archetypes (*Shambler*, *Runner*, *Brute*), Boids separation + 2-iteration positional relaxation, flank-ring encirclement, anti-stuck tangent steering, chain-aggro, and escalating Wave Director.
- **Local HTML Documentation Portal**: Open [`/docs.html`](public/docs.html) (or click **Docs ↗** inside the live HUD).

## Quick Start
```bash
npm install
npm run dev        # Live game at http://localhost:5173/ and docs at /docs.html
npm run build      # Production build
npm run bake:textures  # Re-bake 1024px Rust procedural PBR maps
npm run bake:models    # Re-export Blender 5.3 industrial props & .blend scenes
```
