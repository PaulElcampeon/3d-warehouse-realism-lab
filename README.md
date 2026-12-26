# Operation Harbor Extraction — 1 Continuous Streamed 3D World

Interactive **Three.js PBR Realism Lab** and playable **5-Sector Continuous Linear Extraction World** (~85m on foot, **zero teleportation**, live **Proximity Chunk Streaming**) built with **Three.js (WebGL2)**, **Blender 5.3**, **Rust**, and **Poly Haven CC0 2K Photogrammetry**.

## What Was Built
- **1 Continuous 5-Sector Streamed World (~85m, Zero Teleportation)**: Walk seamlessly on foot from **S1 Outer Railyard** (rail tracks, shipping container roadblock, night rain) → **S2 West Cargo Annex** → **S3 Main Leaking Warehouse** → **S4 Container Docks** (3 shipping containers, rainy apron) → **S5 Timber Harbor Pier & Extraction Boat**. **Proximity Chunk Streaming** (`load <= 20m`, `unload >= 26m`) dynamically streams sectors, lights, and Sector 3's 1024px planar water reflector IN ahead of you and unloads far-behind sectors cleanly!
- **Live Chunk-Streaming Mini-Map & 3D Navigation System**: Top HUD 2D radar shows all 5 sectors (bright = loaded, dimmed dashed = dormant), live `CHUNKS X/5` telemetry, red/green animated security gates, explosive barrels, hostiles, pulsing objective beacon, and player sight-cone; paired with a rotating compass (`14m E`), a diegetic 3D ground chevron orbiting the operator, and pulsing open-gate waypoint rings.
- **Live Realism Controls & Vocabulary Inspector**: Toggle 2K Poly Haven scanned PBR maps vs. Rust procedural maps, Albedo, Normal, Roughness, Metallic, Baked AO (`uv2`), Real-Time Screen-Space AO (`GTAOPass` with transparent-FX depth pre-pass exclusion), 2048px `PCFSoftShadowMap`, 1K Warehouse HDRI IBL (`PMREMGenerator`), Real-Time Planar Water Reflections (`Reflector` + GLSL Fresnel/ripples), Volumetric GLSL Fresnel Light Shafts, ACES Filmic Tone Mapping, Selective HDR Bloom (`>1.35`), and Cinematic Film Grade/Grain.
- **4-Stage Deterministic Asset Pipeline (20 GLBs · 35 Textures/HDRI)**:
  1. **Rust Procedural PBR Baker** (`tools/pbr-baker/src/main.rs`) — Zero-dependency pure-Rust compiler synthesizing 22 seamlessly tileable 1024px maps (4D toroidal noise + Sobel tangent normals).
  2. **Poly Haven CC0 Photogrammetry + `asset-forge`** (`assets.json`) — 2K scanned concrete/corrugated/rust surfaces, 1K equirectangular `warehouse.hdr`, and 4 Blender-optimized scanned props (`ph_barrel`, `ph_crate`, `ph_wet_sign`, `ph_ammo_box`).
  3. **Blender 5.3 Headless `bpy` Modeling Pipeline** (`tools/blender/build_assets.py`) — Procedurally builds & exports 13 warehouse and harbor props (`.glb`) plus editable `.blend` scenes in `tools/blender/scenes/`.
  4. **Online Rigged Skeletal Characters** — `soldier_online.glb` (Mixamo rig), `gun_online.glb`, and **3 MIT-licensed high-detail sculpted zombie GLBs** (*Valle Morta*): `zombie_shambler.glb` (23.5K tris), `zombie_runner.glb` (23.5K tris), and `zombie_brute.glb` (33K tris, 2.03m butcher tank), each with 9 full animation clips (`Idle`, `Walk`, `Run`, `Sprint`, `Attack`, `HitBody`, `HitHead`, `DeathBack`, `DeathFront`) pooled via `SkeletonUtils.clone`.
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
