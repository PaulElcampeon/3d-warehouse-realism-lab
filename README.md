# Operation Harbor Extraction — 4-Zone 3D Realism Lab

Interactive **Three.js PBR Realism Lab** and playable **4-Zone Linear Tactical Extraction Mission** built with **Three.js (WebGL2)**, **Blender 5.3**, **Rust**, and **Poly Haven CC0 2K Photogrammetry**.

## What Was Built
- **4-Zone Gated Extraction Campaign (~51m Linear Level)**: Fight through **Zone 1 (West Cargo Annex)** → **Zone 2 (Main Leaking Warehouse)** → **Zone 3 (Harbor Docks Apron)** → **Zone 4 (Timber Harbor Pier & Extraction Boat)**. Clearing each zone's infected pack unlocks and raises its motorized steel **Security Gate** with hydraulic SFX until you activate and board the emerald Fresnel **Extraction Beam** beside the moored harbor workboat.
- **Tactical Mini-Map & 3D Navigation System**: Live 2D radar mini-map showing all 4 zones, red/green security gates, explosive barrels, active hostiles, pulsing objective beacon, and player sight-cone; paired with a rotating compass + distance indicator (`12m E`), a diegetic 3D ground chevron orbiting the operator, and pulsing open-gate waypoint rings.
- **Live Realism Controls & Vocabulary Inspector**: Toggle 2K Poly Haven scanned PBR maps vs. Rust procedural maps, Albedo, Normal, Roughness, Metallic, Baked AO (`uv2`), Real-Time Screen-Space AO (`GTAOPass` with transparent-FX depth pre-pass exclusion), 2048px `PCFSoftShadowMap`, 1K Warehouse HDRI IBL (`PMREMGenerator`), Real-Time Planar Water Reflections (`Reflector` + GLSL Fresnel/ripples), Volumetric GLSL Fresnel Light Shafts, ACES Filmic Tone Mapping, Selective HDR Bloom (`>1.35`), and Cinematic Film Grade/Grain.
- **4-Stage Deterministic Asset Pipeline (20 GLBs · 35 Textures/HDRI)**:
  1. **Rust Procedural PBR Baker** (`tools/pbr-baker/src/main.rs`) — Zero-dependency pure-Rust compiler synthesizing 22 seamlessly tileable 1024px maps (4D toroidal noise + Sobel tangent normals).
  2. **Poly Haven CC0 Photogrammetry + `asset-forge`** (`assets.json`) — 2K scanned concrete/corrugated/rust surfaces, 1K equirectangular `warehouse.hdr`, and 4 Blender-optimized scanned props (`ph_barrel`, `ph_crate`, `ph_wet_sign`, `ph_ammo_box`).
  3. **Blender 5.3 Headless `bpy` Modeling Pipeline** (`tools/blender/build_assets.py`) — Procedurally builds & exports 13 warehouse and harbor props (`.glb`) plus editable `.blend` scenes in `tools/blender/scenes/`.
  4. **Online Rigged Skeletal Characters** — `soldier_online.glb` (Mixamo rig), `zombie_online.glb` (5-clip rig cloned into a 16-slot `SkeletonUtils` pool), and `gun_online.glb`.
- **Warehouse + Outdoor Harbor Docks**: Open `5.6m` East Loading Bay outlet with dual-sided illuminated `EXIT` signage & cool moonlight shaft leading to a concrete dock apron, weathered timber pier on pilings, shipping container, mooring bollards, sodium harbor lamps, bobbing workboat, distant breakwater & blinking red lighthouse beacon, diagonal falling harbor night rain, and a custom GLSL 3D rolling ocean sea with true-SDF shoreline foam.
- **3-Way Camera System**: `Top-Down 3D` (default wide `21.5m` zoom, scroll / `-` `+` range `8.5m–32m`, overhead pipe cutaway), `Isometric 3/4`, and obstacle-aware `Orbit Inspect`.
- **Tactile Combat, Smart Auto-Shot, Explosive Barrels & Analytical 2-Bone IK**: Toggleable `Auto-Shot` (`Q` / HUD pill, ON by default with strict ray-vs-AABB line-of-sight checks), **Shot-Facing Retention**, **30-round tactical magazine** with `R` reload, close-range/precision **Critical Hits**, **Kill-Streak Combos**, pooled world-projected floating damage popups, **4 shootable Explosive Red Fuel Barrels** (AoE blast + chain detonation + scorch craters), analytical 2-Bone Arm IK, directional locomotion & `Space` dive-dodge, brass shell casings, radial starburst muzzle flash, 5-tap micro-sharpen film grading, and zero-dependency procedural Web Audio SFX.
- **60+ FPS 16-Zombie Pooled Swarm Engine**: Pre-allocated `SkeletonUtils.clone` pool, 3 archetypes (*Shambler*, *Runner*, *Brute*), Boids separation + 2-iteration positional relaxation, flank-ring encirclement, doorway funneling, anti-stuck tangent steering, and escalating Wave Director.
- **Full Technical Handbook & Asset Pipeline Docs**: Open [`/docs.html`](public/docs.html) (or click **Docs ↗** inside the live HUD) for the full Render Graph diagram, Asset Pipeline inventory, Deep-Dive Technical Lingo Glossary, and 16-Bug Hunt Log.

## Quick Start
```bash
npm install
npm run dev            # Live game at http://localhost:5173/ and docs at /docs.html
npm run build          # Production build (dist/)
npm run bake:textures  # Re-bake 1024px Rust procedural PBR maps
npm run bake:models    # Re-export all 13 Blender 5.3 industrial/harbor props & .blend scenes
```
