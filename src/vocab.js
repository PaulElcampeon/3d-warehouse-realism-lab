export const VOCABULARY = {
  scanned: {
    term: "2K Photogrammetry Scans vs. Procedural Maps",
    casual: "Compare real-world laser-scanned concrete & rusted corrugated steel (Poly Haven 2K) against our math-generated Rust textures.",
    gamedev: "Photogrammetry captures real-world micro-imperfections, stains, and weathering into 2048px Albedo/Normal/Roughness/AO maps.",
    blender: "Swap procedural Noise/Voronoi node trees for real 2K–4K Image Texture sets (Poly Haven / Quixel Megascans)."
  },
  planarReflect: {
    term: "Real-Time Planar Water Reflections",
    casual: "What you mean when you say 'the puddles should mirror the actual moving soldier, zombie, crates, and red beacon in real time'.",
    gamedev: "Renders the scene from a mirrored virtual camera (Reflector) into an HDR render target, distorted by animated water normals + Fresnel.",
    blender: "Cycles raytraced reflections, or EEVEE Light Probe -> Reflection Plane placed flush with the puddle surface."
  },
  albedo: {
    term: "Albedo / Base Color Map",
    casual: "What you mean when you say 'the raw color and paint of the surface' without any baked-in lighting or shadows.",
    gamedev: "RGB sRGB texture defining diffuse reflectance (material.map). Real PBR albedo removes harsh shadows so dynamic lights look natural.",
    blender: "Image Texture (Color Space: sRGB) -> Principled BSDF [Base Color]."
  },
  normal: {
    term: "Normal Map (Tangent Space)",
    casual: "What you mean when you say 'make the concrete cracks, wood grain, and corrugated metal look 3D and bumpy without millions of polygons'.",
    gamedev: "RGB linear texture encoding per-pixel surface tilt (XYZ) so light catches tiny cracks and rivets at 60fps (material.normalMap).",
    blender: "Image Texture (Non-Color) -> Normal Map node -> Principled BSDF [Normal]."
  },
  roughness: {
    term: "Roughness Map (Microsurface)",
    casual: "What you mean when you say 'rust should look chalky/matte while damp concrete and steel look shiny or glossy'.",
    gamedev: "Grayscale linear map (0 = mirror sharp specular, 1 = chalky diffuse). Roughness contrast is the #1 secret to photorealism.",
    blender: "Image Texture (Non-Color) -> Principled BSDF [Roughness]."
  },
  metallic: {
    term: "Metallic / Metalness Map",
    casual: "What you mean when you say 'bare steel reflects like real metal, while rust, paint, wood, and concrete do not'.",
    gamedev: "Binary-like mask (0 = dielectric/non-metal, 1 = conductor/metal). Metals tint their specular reflections using their albedo color.",
    blender: "Image Texture (Non-Color) -> Principled BSDF [Metallic]."
  },
  ao: {
    term: "Ambient Occlusion (AO) Map",
    casual: "What you mean when you say 'make the cracks, seams, and corners feel grounded with soft crevice shading'.",
    gamedev: "Grayscale cavity map (material.aoMap on uv2) that darkens ambient/IBL light inside cracks, plank gaps, and concrete joints.",
    blender: "Bake 'Ambient Occlusion' pass, or MixRGB (Multiply) into Base Color / Shader AO node."
  },
  shadows: {
    term: "Dynamic Shadow Maps (PCF Soft)",
    casual: "What you mean when you say 'characters and crates should cast grounded shadows that move when the flashlight moves'.",
    gamedev: "Renders depth from each light's view into a shadow map texture; Percentage-Closer Filtering (PCF) softens jagged shadow edges.",
    blender: "Cycles raytraced shadows (Light Radius controls softness) or EEVEE Shadow Map / Raytracing."
  },
  ibl: {
    term: "IBL (Image-Based Lighting / HDRI)",
    casual: "What you mean when you say 'dark shadows shouldn't look pitch-black plastic—metal and puddles should reflect the room around them'.",
    gamedev: "A prefiltered 360° environment cubemap (PMREMGenerator -> scene.environment) giving realistic ambient bounce and specular reflections.",
    blender: "World Shader -> Environment Texture (.hdr / .exr) -> Background -> World Output."
  },
  overhead: {
    term: "Key & Practical Area/Spot Lights",
    casual: "What you mean when you say 'the warehouse ceiling lamps actually light up the room below them'.",
    gamedev: "Physical-falloff lights paired with emissive bulb meshes ('practical lights') create believable pools of light and darkness.",
    blender: "Area Light (Rectangle shape) positioned just below an emissive tube mesh."
  },
  flashlight: {
    term: "SpotLight + Volumetric Beam",
    casual: "What you mean when you say 'a realistic flashlight beam cutting through dusty warehouse air'.",
    gamedev: "A shadow-casting SpotLight with penumbra falloff paired with a custom additive Fresnel cone mesh simulating Tyndall dust scattering.",
    blender: "Spot Light (Spot Size + Blend) + World/Domain Volume Scatter shader for god rays."
  },
  emergency: {
    term: "Accent / Color Contrast Lighting",
    casual: "What you mean when you say 'cinematic mood lighting'—warm red danger light contrasting with cool cyan-white industrial lamps.",
    gamedev: "Complementary color temperatures (cool 5500K overhead vs warm/red 1800K accent) separate foreground, midground, and reflections.",
    blender: "Point Light with warm/red tint + high-emission housing mesh."
  },
  fog: {
    term: "Atmospheric Depth Fog (FogExp2)",
    casual: "What you mean when you say 'the warehouse feels humid, dusty, and deep instead of razor-sharp CGI'.",
    gamedev: "Exponential distance fog blends distant geometry into ambient haze, adding aerial perspective and hiding harsh far edges.",
    blender: "Principled Volume (low density 0.01–0.03) in World or bounding box."
  },
  puddles: {
    term: "Reflective Water Puddles (Fresnel + Clearcoat)",
    casual: "What you mean when you say 'water pooling on the floor that mirrors the ceiling lamps and red emergency light'.",
    gamedev: "Low-roughness (0.04) physical shader with Clearcoat & IBL Fresnel reflections so grazing camera angles turn water into a mirror.",
    blender: "Principled BSDF (Roughness 0.02, IOR 1.333, Coat 1.0) mixed via a puddle mask."
  },
  drips: {
    term: "Animated Ripples & Particle Leaks",
    casual: "What you mean when you say 'the scene feels alive—water is actively leaking and making ripples'.",
    gamedev: "Falling droplet meshes trigger expanding ring waves while dual-scrolling normal maps animate subtle surface tension.",
    blender: "Dynamic Paint (Waves) or Geometry Nodes droplet emitter + animated Noise texture on Bump."
  },
  wetness: {
    term: "Porosity / Wet Surface Darkening",
    casual: "What you mean when you say 'wet concrete around a puddle looks darker and glossier than dry concrete'.",
    gamedev: "In real physics, water fills concrete pores, absorbing more diffuse light (darker albedo) and flattening micro-facets (lower roughness).",
    blender: "Multiply Base Color by ~0.45 and drop Roughness to ~0.12 inside a puddle edge mask."
  },
  gtao: {
    term: "Real-Time Screen-Space AO (GTAO / SSAO)",
    casual: "What you mean when you say 'crates, barrels, walls, and boots feel heavy and physically grounded where they touch the floor'.",
    gamedev: "Ground-Truth Ambient Occlusion (GTAOPass) samples the depth buffer per frame to darken contact crevices between separate 3D objects.",
    blender: "EEVEE -> Raytracing / Fast GI Approximation (Ambient Occlusion), or Cycles true raytraced indirect bounce."
  },
  tonemapping: {
    term: "ACES Filmic Tone Mapping",
    casual: "What you mean when you say 'looks like a movie camera instead of blown-out neon video game graphics'.",
    gamedev: "Compresses High Dynamic Range (HDR) light values into screen sRGB with filmic highlight roll-off and rich shadow contrast.",
    blender: "Render Properties -> Color Management -> View Transform: AgX or Filmic."
  },
  bloom: {
    term: "HDR Bloom (Post-Processing)",
    casual: "What you mean when you say 'bright fluorescent tubes, muzzle flashes, and red beacons softly glow'.",
    gamedev: "UnrealBloomPass extracts pixels brighter than 1.0 (HDR emissives), blurs them across mip levels, and adds them back.",
    blender: "Compositor -> Glare Node (Fog Glow) on HDR render output."
  },
  filmGrade: {
    term: "Cinematic Color Grading, Grain & Vignette",
    casual: "What you mean when you say 'give it that dark movie look instead of clean sterile CGI'.",
    gamedev: "Final ShaderPass adding cool-teal shadow / warm-amber highlight split-toning, lens vignette, fine animated film grain, and hit-reactive chromatic aberration.",
    blender: "Compositor -> Color Balance (Lift/Gamma/Gain) + Lens Distortion + Film Grain."
  },
  streaming: {
    term: "World Partition & Proximity Chunk Streaming",
    casual: "Instead of loading the whole 85-meter coastal world onto your GPU at once, sectors stream IN seamlessly as you approach and unload far behind you—keeping 1 continuous world smooth at 60 FPS with zero teleportation.",
    gamedev: "Spatial cell partitioning with load/unload hysteresis (load <= 20m, unload >= 26m) toggling THREE.Group trees, PointLights, SpotLights, and Sector 3's 1024px planar Reflector pass dynamically.",
    blender: "Scene Collections / Unreal World Partition Cells streamed by distance around the active player camera."
  },
  autoShot: {
    term: "Auto-Shot (On-Screen Line-of-Sight Auto-Fire)",
    casual: "Automatically aims and fires only when a zombie is visibly on screen with clear line-of-sight (never off-camera or through walls). Press Q or click Auto-Shot to toggle.",
    gamedev: "Combines NDC camera frustum on-screen checks (Vector3.project) with ray-vs-AABB obstacle occlusion so Auto-Shot only engages visible in-frame threats.",
    blender: "Gameplay logic layer running inside Three.js above the Blender-rigged skeletal animation & 2-Bone Arm IK pipeline."
  },
  zombieAI: {
    term: "Skeletal Animation & AI Steering",
    casual: "Toggle whether the Blender-rigged zombie actively shambles toward you or freezes so you can inspect lighting & shaders.",
    gamedev: "THREE.AnimationMixer plays the GLB armature keyframes exported from Blender while steering around crate colliders.",
    blender: "Armature + Pose Mode keyframes exported via glTF 2.0 (.glb) with Animations enabled."
  },
  normalScale: {
    term: "Normal Map Intensity (normalScale)",
    casual: "Controls how deep and dramatic the cracks, rust, and wood grain appear under grazing light.",
    gamedev: "Scales X/Y perturbation of the tangent-space normal vector (0 = flat, 1.0–1.5 = crisp realism, >2 = exaggerated).",
    blender: "Normal Map node -> Strength slider."
  },
  exposure: {
    term: "Camera Exposure (EV)",
    casual: "Like adjusting a real camera's shutter/ISO to brighten or darken the entire warehouse after lighting.",
    gamedev: "renderer.toneMappingExposure scales linear HDR radiance right before ACES Filmic tone mapping.",
    blender: "Color Management -> Exposure slider."
  }
};
