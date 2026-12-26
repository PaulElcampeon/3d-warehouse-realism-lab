# Warehouse 3D Realism Lab & Zombie Swarm

Interactive **Three.js PBR Realism Lab** and playable **Top-Down 3D Tactical Shooter** built with **Three.js**, **Blender 5.3**, **Rust**, and **Poly Haven CC0 2K Photogrammetry**.

## Features
- **Live Realism Controls & Vocabulary Inspector**: Toggle 2K Poly Haven scanned PBR maps vs. Rust procedural maps, Albedo, Normal, Roughness, Metallic, Baked AO, Real-Time Screen-Space AO (`GTAOPass`), 2048px PCF Soft Shadows, Real 1K Warehouse HDRI IBL, Real-Time Planar Water Reflections (`Reflector` + GLSL Fresnel/ripples), Volumetric GLSL Fresnel Light Shafts, ACES Filmic Tone Mapping, and Selective HDR Bloom.
- **3-Way Camera System**: `Top-Down 3D` (default wide `21.5m` zoom, scroll / `-` `+` range `8.5m–32m`, overhead pipe cutaway), `Isometric 3/4`, and obstacle-aware `Orbit Inspect`.
- **Warehouse + Outdoor Harbor Docks**: Open `5.6m` East Loading Bay outlet with dual-sided illuminated `EXIT` signage leading to a concrete dock apron, weathered timber pier on pilings, shipping container, mooring bollards, sodium harbor lamps, bobbing workboat, and a custom GLSL 3D rolling sea with shoreline foam.
- **Tactile Combat, Smart Auto-Shot & Procedural IK**: Toggleable `Auto-Shot` (`Q` / HUD pill, ON by default with strict line-of-sight checks), analytical 2-Bone Arm IK locking both hands onto the rifle, procedural soldier damage flinch & downed animation, `Space` tactical dodge, brass shell casings, radial starburst muzzle flash, wet concrete blood decals, kill hitstop, and zero-dependency procedural Web Audio SFX.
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
