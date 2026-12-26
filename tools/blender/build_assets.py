"""
Headless Blender 5.3+ asset & rig pipeline for the Warehouse Realism Lab.
Generates:
  - public/models/operator.glb         (rigged tactical operator, straight-aimed MK18 rifle, packed fabric PBR)
  - public/models/zombie.glb           (rigged hunched zombie, tattered bloody clothes, shambling cycle)
  - public/models/crate.glb            (wood shipping crate with corner brackets & diagonal braces)
  - public/models/barrel.glb           (55-gal industrial drum with recessed lid & rolling ribs)
  - public/models/pallet.glb           (chamfered wooden shipping pallet)
  - public/models/lamp_fixture.glb     (industrial caged dual-tube fluorescent warehouse light)
  - public/models/pipe_valve.glb       (flanged pipe junction + spoked red handwheel gate valve)
  - public/models/emergency_sconce.glb (caged industrial wall bulkhead emergency light)
  - public/models/debris.glb           (warehouse floor rubble: concrete chunks, scrap metal, boards)
Also saves editable .blend files into tools/blender/scenes/ so you can open them in Blender GUI!
"""

import math
import os
import bpy
from mathutils import Euler, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "models")
TEX_DIR = os.path.join(ROOT, "public", "textures")
BLEND_DIR = os.path.join(os.path.dirname(__file__), "scenes")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(BLEND_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_image(path, colorspace="sRGB"):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_mat(
    name,
    base_color,
    roughness=0.6,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    pbr_tex_set=None,
    tex_scale=3.0,
    normal_strength=0.65,
):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    # Wire real Rust-baked normal + roughness micro-detail maps directly in Blender's shader graph!
    if pbr_tex_set is not None:
        tdir = os.path.join(TEX_DIR, pbr_tex_set)
        norm_path = os.path.join(tdir, "normal.png")
        rough_path = os.path.join(tdir, "roughness.png")

        tex_coord = nodes.new("ShaderNodeTexCoord")
        mapping = nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (tex_scale, tex_scale, tex_scale)
        links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

        if os.path.exists(norm_path):
            n_tex = nodes.new("ShaderNodeTexImage")
            n_tex.image = load_image(norm_path, "Non-Color")
            n_map = nodes.new("ShaderNodeNormalMap")
            n_map.inputs["Strength"].default_value = normal_strength
            links.new(mapping.outputs["Vector"], n_tex.inputs["Vector"])
            links.new(n_tex.outputs["Color"], n_map.inputs["Color"])
            links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

        if os.path.exists(rough_path):
            r_tex = nodes.new("ShaderNodeTexImage")
            r_tex.image = load_image(rough_path, "Non-Color")
            # Remap roughness subtly around requested roughness target
            mr = nodes.new("ShaderNodeMapRange")
            mr.inputs["To Min"].default_value = max(0.05, roughness - 0.16)
            mr.inputs["To Max"].default_value = min(0.98, roughness + 0.16)
            links.new(mapping.outputs["Vector"], r_tex.inputs["Vector"])
            links.new(r_tex.outputs["Color"], mr.inputs["Value"])
            links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    return mat


def auto_uv(obj):
    """Apply clean box UV projection so normal & roughness maps wrap without stretching."""
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=1.0)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_box(name, loc, scale, mat, rot=(0, 0, 0), bevel=0.0, uv=True):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier="Bevel")
    obj.data.materials.append(mat)
    if uv:
        auto_uv(obj)
    return obj


def add_cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=20, uv=True):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    if uv:
        auto_uv(obj)
    return obj


def add_sphere(name, loc, radius, mat, scale=(1, 1, 1), segs=20, uv=True):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segs, ring_count=segs // 2, radius=radius, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    if uv:
        auto_uv(obj)
    return obj


def add_torus(name, loc, major_r, minor_r, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=28,
        minor_segments=12,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def parent_to_bone(obj, arm, bone_name):
    world_mat = obj.matrix_world.copy()
    obj.parent = arm
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    bone = arm.data.bones[bone_name]
    tail_mat = bone.matrix_local.copy()
    tail_mat.translation = bone.tail_local
    obj.matrix_parent_inverse = (arm.matrix_world @ tail_mat).inverted()
    obj.matrix_world = world_mat


def build_rig(name="Rig", hunched=False, has_weapon=False):
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm = bpy.context.active_object
    arm.name = name
    eb = arm.data.edit_bones
    eb.remove(eb[0])

    def mk_bone(bname, head, tail, parent=None):
        b = eb.new(bname)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent is not None:
            b.parent = eb[parent]
        return b

    lean_y = -0.11 if hunched else 0.0
    head_y = -0.21 if hunched else 0.0

    mk_bone("Hips", (0, 0, 0.92), (0, 0, 1.05))
    mk_bone("Spine", (0, 0, 1.05), (0, lean_y, 1.48), "Hips")
    mk_bone("Head", (0, lean_y, 1.48), (0, head_y, 1.76), "Spine")

    if has_weapon:
        # Dedicated weapon mount bone aligned straight forward (-Y in Blender -> +Z in Three.js)
        mk_bone("Weapon", (0.14, -0.22, 1.28), (0.14, -0.70, 1.28), "Spine")

    for side, sx in (("L", -1.0), ("R", 1.0)):
        mk_bone(f"UpperArm.{side}", (sx * 0.24, lean_y, 1.43), (sx * 0.26, lean_y - 0.02, 1.15), "Spine")
        mk_bone(f"Forearm.{side}", (sx * 0.26, lean_y - 0.02, 1.15), (sx * 0.26, lean_y - 0.14, 0.90), f"UpperArm.{side}")
        mk_bone(f"Thigh.{side}", (sx * 0.11, 0, 0.92), (sx * 0.11, -0.02, 0.48), "Hips")
        mk_bone(f"Shin.{side}", (sx * 0.11, -0.02, 0.48), (sx * 0.11, 0.0, 0.08), f"Thigh.{side}")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def save_and_export(name):
    blend_path = os.path.join(BLEND_DIR, f"{name}.blend")
    glb_path = os.path.join(OUT_DIR, f"{name}.glb")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_materials="EXPORT",
        export_animations=True,
        export_yup=True,
        export_apply=False,
    )
    print(f"  ✓ Exported {name}.glb + scenes/{name}.blend")


# ─────────────────────────────────────────────────────────────────────────────
# 1. TACTICAL OPERATOR (facing -Y in Blender -> +Z in Three.js)
# ─────────────────────────────────────────────────────────────────────────────

def build_operator():
    clear_scene()
    arm = build_rig("OperatorRig", hunched=False, has_weapon=True)

    # Rich PBR materials wired with Rust-baked tactical ripstop normal + roughness
    m_uniform = make_mat("TacUniform", (0.12, 0.14, 0.16), roughness=0.82, metallic=0.02, pbr_tex_set="tactical_fabric", tex_scale=4.0, normal_strength=0.75)
    m_vest    = make_mat("TacVest",    (0.08, 0.10, 0.09), roughness=0.72, metallic=0.06, pbr_tex_set="tactical_fabric", tex_scale=5.0, normal_strength=0.90)
    m_helmet  = make_mat("TacHelmet",  (0.11, 0.13, 0.11), roughness=0.44, metallic=0.14, pbr_tex_set="tactical_fabric", tex_scale=6.0, normal_strength=0.35)
    m_tan     = make_mat("TacCoyote",  (0.24, 0.20, 0.14), roughness=0.78, metallic=0.04, pbr_tex_set="tactical_fabric", tex_scale=4.0, normal_strength=0.70)
    m_metal   = make_mat("GunMetal",   (0.11, 0.12, 0.13), roughness=0.30, metallic=0.90)
    m_steel   = make_mat("DarkSteel",  (0.20, 0.21, 0.23), roughness=0.26, metallic=0.92)
    m_skin    = make_mat("Skin",       (0.45, 0.31, 0.24), roughness=0.65, metallic=0.0)
    m_goggle  = make_mat("GoggleLens", (0.03, 0.06, 0.08), roughness=0.08, metallic=0.45)
    m_nvg     = make_mat("NVGOptic",   (0.05, 0.30, 0.14), roughness=0.12, metallic=0.4, emission=(0.06, 0.9, 0.4), emission_strength=1.8)
    m_light   = make_mat("TorchLens",  (0.95, 0.98, 1.0),  roughness=0.10, metallic=0.1, emission=(0.9, 0.96, 1.0), emission_strength=4.5)
    m_boot    = make_mat("TacBoot",    (0.05, 0.05, 0.055), roughness=0.55, metallic=0.06)
    m_chem    = make_mat("ChemLight",  (0.1, 0.9, 0.45), roughness=0.25, metallic=0.0, emission=(0.1, 1.0, 0.5), emission_strength=2.4)

    def attach(obj, bone):
        parent_to_bone(obj, arm, bone)

    # Hips, Tactical Duty Belt, Drop-Leg Holster
    attach(add_box("Pelvis", (0, 0, 0.94), (0.33, 0.21, 0.17), m_uniform, bevel=0.025), "Hips")
    attach(add_box("TacBelt", (0, 0, 0.99), (0.36, 0.24, 0.055), m_vest, bevel=0.012), "Hips")
    attach(add_box("BeltBuckle", (0, -0.125, 0.99), (0.07, 0.02, 0.05), m_steel, bevel=0.004), "Hips")
    attach(add_box("Holster", (0.19, -0.01, 0.85), (0.065, 0.10, 0.18), m_vest, bevel=0.012), "Hips")
    attach(add_box("DumpPouch", (-0.18, 0.06, 0.88), (0.07, 0.11, 0.14), m_tan, bevel=0.015), "Hips")

    # Torso, Detailed MOLLE Plate Carrier, Mag Pouches, Radio, Chem-light, Backpack
    attach(add_box("Torso", (0, 0, 1.26), (0.37, 0.23, 0.44), m_uniform, bevel=0.035), "Spine")
    attach(add_box("PlateCarrier", (0, 0, 1.27), (0.34, 0.28, 0.38), m_vest, bevel=0.028), "Spine")
    attach(add_box("AdminPanel", (0, -0.15, 1.38), (0.18, 0.035, 0.09), m_tan, bevel=0.008), "Spine")
    for px in (-0.095, 0.0, 0.095):
        attach(add_box(f"MagPouch_{px:.2f}", (px, -0.16, 1.18), (0.078, 0.065, 0.14), m_vest, bevel=0.012), "Spine")
        attach(add_box(f"MagTop_{px:.2f}", (px, -0.16, 1.26), (0.055, 0.032, 0.04), m_metal, bevel=0.004), "Spine")
    attach(add_cyl("ChemLight", (-0.12, -0.165, 1.37), 0.008, 0.09, m_chem, rot=(0, math.radians(15), 0)), "Spine")
    attach(add_box("RadioPouch", (-0.15, -0.13, 1.35), (0.062, 0.052, 0.11), m_vest, bevel=0.01), "Spine")
    attach(add_cyl("Antenna", (-0.16, -0.13, 1.50), 0.004, 0.22, m_metal), "Spine")

    # Multi-compartment Assault Pack
    attach(add_box("BackpackMain", (0, 0.19, 1.27), (0.29, 0.14, 0.37), m_helmet, bevel=0.035), "Spine")
    attach(add_box("BackpackPocket", (0, 0.26, 1.20), (0.23, 0.07, 0.20), m_tan, bevel=0.022), "Spine")
    attach(add_cyl("Bedroll", (0, 0.21, 1.48), 0.055, 0.28, m_vest, rot=(0, math.radians(90), 0)), "Spine")

    # Head, Balaclava, OPS-CORE Helmet, ARC Rails, Headset, Goggles & Dual-Tube NVG
    attach(add_cyl("Neck", (0, 0, 1.50), 0.066, 0.09, m_vest), "Head")
    attach(add_sphere("HeadMesh", (0, 0, 1.62), 0.104, m_skin, scale=(0.94, 1.05, 1.12)), "Head")
    attach(add_box("Balaclava", (0, -0.02, 1.575), (0.195, 0.185, 0.115), m_vest, bevel=0.035), "Head")
    attach(add_sphere("HelmetShell", (0, 0.01, 1.665), 0.134, m_helmet, scale=(1.03, 1.12, 0.96)), "Head")
    attach(add_box("HelmetCounterweight", (0, 0.145, 1.64), (0.09, 0.04, 0.055), m_tan, bevel=0.01), "Head")
    for sx in (-1.0, 1.0):
        attach(add_box(f"ARCRail_{sx}", (sx * 0.132, -0.01, 1.65), (0.022, 0.12, 0.038), m_vest, bevel=0.005), "Head")
        attach(add_cyl(f"EarPro_{sx}", (sx * 0.128, 0.0, 1.595), 0.042, 0.036, m_tan, rot=(0, math.radians(90), 0)), "Head")
    attach(add_box("Goggles", (0, -0.108, 1.64), (0.165, 0.052, 0.056), m_goggle, bevel=0.014), "Head")
    attach(add_box("NVGShroud", (0, -0.132, 1.725), (0.055, 0.045, 0.052), m_steel, bevel=0.008), "Head")
    attach(add_box("NVGBridge", (0, -0.165, 1.735), (0.085, 0.03, 0.022), m_metal, bevel=0.005), "Head")
    for nx in (-0.028, 0.028):
        attach(add_cyl(f"NVGTube_{nx}", (nx, -0.185, 1.732), 0.017, 0.072, m_metal, rot=(math.radians(90), 0, 0)), "Head")
        attach(add_cyl(f"NVGLens_{nx}", (nx, -0.222, 1.732), 0.013, 0.006, m_nvg, rot=(math.radians(90), 0, 0)), "Head")

    # Arms + Tactical Shoulder Armor (posed cleanly onto rifle in aiming stance)
    # Right arm (firing hand gripping pistol grip)
    attach(add_box("ShoulderPad.R", (0.24, -0.01, 1.40), (0.13, 0.16, 0.13), m_vest, bevel=0.022), "UpperArm.R")
    attach(add_cyl("UpperArmMesh.R", (0.24, -0.07, 1.32), 0.058, 0.25, m_uniform, rot=(math.radians(52), 0, math.radians(-14))), "UpperArm.R")
    attach(add_cyl("ForearmMesh.R", (0.19, -0.20, 1.24), 0.048, 0.24, m_uniform, rot=(math.radians(82), 0, math.radians(24))), "UpperArm.R")
    attach(add_box("Glove.R", (0.14, -0.31, 1.23), (0.062, 0.085, 0.062), m_boot, bevel=0.015), "UpperArm.R")

    # Left arm (support hand gripping rifle foregrip forward)
    attach(add_box("ShoulderPad.L", (-0.24, -0.01, 1.40), (0.13, 0.16, 0.13), m_vest, bevel=0.022), "UpperArm.L")
    attach(add_cyl("UpperArmMesh.L", (-0.21, -0.11, 1.32), 0.058, 0.27, m_uniform, rot=(math.radians(66), 0, math.radians(22))), "UpperArm.L")
    attach(add_cyl("ForearmMesh.L", (-0.06, -0.32, 1.25), 0.048, 0.28, m_uniform, rot=(math.radians(86), 0, math.radians(-42))), "UpperArm.L")
    attach(add_box("Glove.L", (0.12, -0.49, 1.25), (0.062, 0.085, 0.062), m_boot, bevel=0.015), "UpperArm.L")

    # Detailed MK18 Tactical Carbine parented directly to Weapon bone (aligned DEAD-STRAIGHT along -Y!)
    rx, ry, rz = 0.14, -0.34, 1.29
    attach(add_box("RifleUpper", (rx, ry, rz + 0.018), (0.052, 0.24, 0.062), m_metal, bevel=0.008), "Weapon")
    attach(add_box("RifleLower", (rx, ry - 0.01, rz - 0.024), (0.048, 0.20, 0.048), m_steel, bevel=0.006), "Weapon")
    attach(add_box("RifleGrip", (rx, ry + 0.07, rz - 0.085), (0.036, 0.052, 0.11), m_vest, rot=(math.radians(18), 0, 0), bevel=0.006), "Weapon")
    attach(add_cyl("BufferTube", (rx, ry + 0.18, rz + 0.012), 0.020, 0.16, m_steel, rot=(math.radians(90), 0, 0)), "Weapon")
    attach(add_box("RifleStock", (rx, ry + 0.24, rz - 0.01), (0.046, 0.15, 0.115), m_tan, bevel=0.010), "Weapon")
    attach(add_box("QuadRail", (rx, ry - 0.22, rz + 0.015), (0.054, 0.25, 0.064), m_metal, bevel=0.007), "Weapon")
    attach(add_box("AngledForegrip", (rx, ry - 0.21, rz - 0.032), (0.038, 0.09, 0.04), m_tan, bevel=0.006), "Weapon")
    attach(add_cyl("RifleBarrel", (rx, ry - 0.39, rz + 0.015), 0.014, 0.14, m_steel, rot=(math.radians(90), 0, 0)), "Weapon")
    attach(add_cyl("Suppressor", (rx, ry - 0.50, rz + 0.015), 0.024, 0.16, m_metal, rot=(math.radians(90), 0, 0)), "Weapon")
    attach(add_box("CurvedMag", (rx, ry - 0.06, rz - 0.11), (0.034, 0.072, 0.16), m_tan, rot=(math.radians(-14), 0, 0), bevel=0.006), "Weapon")
    attach(add_box("HoloOptic", (rx, ry + 0.01, rz + 0.075), (0.044, 0.095, 0.052), m_metal, bevel=0.007), "Weapon")
    attach(add_box("PEQ15Laser", (rx, ry - 0.27, rz + 0.060), (0.048, 0.075, 0.026), m_tan, bevel=0.005), "Weapon")
    attach(add_cyl("WeaponLight", (rx + 0.038, ry - 0.29, rz + 0.01), 0.017, 0.11, m_steel, rot=(math.radians(90), 0, 0)), "Weapon")
    attach(add_cyl("WeaponLightLens", (rx + 0.038, ry - 0.348, rz + 0.01), 0.014, 0.006, m_light, rot=(math.radians(90), 0, 0)), "Weapon")

    # Legs, Cargo Pockets, Knee Pads, Combat Boots
    for side, sx in (("L", -1.0), ("R", 1.0)):
        attach(add_cyl(f"ThighMesh.{side}", (sx * 0.11, -0.01, 0.70), 0.084, 0.44, m_uniform), f"Thigh.{side}")
        attach(add_box(f"CargoPocket.{side}", (sx * 0.17, -0.01, 0.68), (0.045, 0.11, 0.14), m_uniform, bevel=0.012), f"Thigh.{side}")
        attach(add_box(f"KneePad.{side}", (sx * 0.11, -0.082, 0.50), (0.10, 0.058, 0.115), m_vest, bevel=0.018), f"Shin.{side}")
        attach(add_cyl(f"ShinMesh.{side}", (sx * 0.11, -0.01, 0.28), 0.068, 0.40, m_uniform), f"Shin.{side}")
        attach(add_box(f"BootUpper.{side}", (sx * 0.11, -0.03, 0.07), (0.112, 0.24, 0.11), m_boot, bevel=0.022), f"Shin.{side}")
        attach(add_box(f"BootSole.{side}", (sx * 0.11, -0.035, 0.016), (0.118, 0.255, 0.032), m_vest, bevel=0.006), f"Shin.{side}")

    # Animate Tactical Combat Stride (keeping Weapon dead-straight forward!)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    pb = arm.pose.bones
    for b in pb:
        b.rotation_mode = "XYZ"

    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = 24
    num_frames = 24
    for f in range(num_frames + 1):
        phase = (f / num_frames) * math.tau
        s = math.sin(phase)
        c = math.cos(phase)

        pb["Hips"].location = Vector((0, 0, abs(c) * 0.032 - 0.018))
        pb["Hips"].keyframe_insert("location", frame=f)

        pb["Spine"].rotation_euler = Euler((math.radians(4), 0, s * math.radians(3)), "XYZ")
        pb["Spine"].keyframe_insert("rotation_euler", frame=f)

        # Counter-stabilize weapon so flashlight beam stays steady like a trained operator
        pb["Weapon"].rotation_euler = Euler((c * math.radians(1.5), 0, -s * math.radians(3)), "XYZ")
        pb["Weapon"].keyframe_insert("rotation_euler", frame=f)

        pb["Thigh.L"].rotation_euler = Euler((s * 0.52, 0, 0), "XYZ")
        pb["Thigh.R"].rotation_euler = Euler((-s * 0.52, 0, 0), "XYZ")
        pb["Shin.L"].rotation_euler  = Euler((max(0.0, -c) * 0.62, 0, 0), "XYZ")
        pb["Shin.R"].rotation_euler  = Euler((max(0.0, c) * 0.62, 0, 0), "XYZ")
        for bname in ("Thigh.L", "Thigh.R", "Shin.L", "Shin.R"):
            pb[bname].keyframe_insert("rotation_euler", frame=f)

    bpy.ops.object.mode_set(mode="OBJECT")
    save_and_export("operator")


# ─────────────────────────────────────────────────────────────────────────────
# 2. GRITTY WAREHOUSE ZOMBIE (organic silhouette, stained workwear, bloody claws)
# ─────────────────────────────────────────────────────────────────────────────

def build_zombie():
    clear_scene()
    arm = build_rig("ZombieRig", hunched=True, has_weapon=False)

    # Gritty, low-albedo realistic colors so flashlight never washes it out white!
    m_skin   = make_mat("ZombieSkin",   (0.24, 0.27, 0.21), roughness=0.72, metallic=0.0, pbr_tex_set="tactical_fabric", tex_scale=3.0, normal_strength=0.45)
    m_shirt  = make_mat("GrimyShirt",   (0.20, 0.19, 0.16), roughness=0.92, metallic=0.0, pbr_tex_set="tactical_fabric", tex_scale=4.0, normal_strength=0.85)
    m_blood  = make_mat("WetBlood",     (0.16, 0.015, 0.015), roughness=0.22, metallic=0.04)
    m_pants  = make_mat("TornJeans",    (0.09, 0.11, 0.13), roughness=0.90, metallic=0.0, pbr_tex_set="tactical_fabric", tex_scale=3.5, normal_strength=0.75)
    m_bone   = make_mat("SocketDark",   (0.04, 0.03, 0.03), roughness=0.85, metallic=0.0)
    m_eye    = make_mat("ZombieEye",    (0.85, 0.28, 0.10), roughness=0.12, metallic=0.0, emission=(0.95, 0.30, 0.10), emission_strength=1.8)

    def attach(obj, bone):
        parent_to_bone(obj, arm, bone)

    # Hips & Ragged Belt
    attach(add_box("ZPelvis", (0, 0, 0.93), (0.29, 0.19, 0.16), m_pants, bevel=0.025), "Hips")

    # Hunched Asymmetric Ribcage, Torn Grimy Shirt, Hanging Rags & Wet Bloodstains
    attach(add_box("ZTorso", (0, -0.06, 1.26), (0.31, 0.20, 0.42), m_shirt, rot=(math.radians(16), 0, math.radians(-4)), bevel=0.035), "Spine")
    attach(add_sphere("ZHunchBack", (0, 0.04, 1.38), 0.12, m_shirt, scale=(1.15, 0.85, 0.95)), "Spine")
    attach(add_box("ZBloodChest", (0.03, -0.165, 1.24), (0.16, 0.03, 0.22), m_blood, rot=(math.radians(16), 0, 0), bevel=0.012), "Spine")
    attach(add_box("ZBloodNeck", (-0.04, -0.145, 1.40), (0.11, 0.05, 0.10), m_blood, bevel=0.012), "Spine")
    # Jagged hanging torn shirt strips
    for tx, tz, tilt in ((-0.12, 1.02, 8), (0.04, 1.01, -6), (0.13, 1.03, 12)):
        attach(add_box(f"ZClothTear_{tx}", (tx, -0.11, tz), (0.075, 0.025, 0.14), m_shirt, rot=(math.radians(tilt), 0, 0), bevel=0.006), "Spine")

    # Gaunt Skull-like Head, Sunken Eye Sockets, Open Bloody Jaw
    attach(add_cyl("ZNeck", (0, -0.13, 1.50), 0.050, 0.11, m_skin, rot=(math.radians(24), 0, 0)), "Head")
    attach(add_sphere("ZCranium", (0, -0.19, 1.63), 0.100, m_skin, scale=(0.88, 1.06, 1.12)), "Head")
    attach(add_box("ZCheekL", (-0.068, -0.23, 1.59), (0.035, 0.05, 0.055), m_skin, bevel=0.012), "Head")
    attach(add_box("ZCheekR", (0.068, -0.23, 1.59), (0.035, 0.05, 0.055), m_skin, bevel=0.012), "Head")
    attach(add_box("ZJaw", (0, -0.235, 1.535), (0.076, 0.075, 0.062), m_blood, rot=(math.radians(18), 0, 0), bevel=0.015), "Head")
    for ex in (-0.034, 0.034):
        attach(add_sphere(f"ZSocket_{ex}", (ex, -0.268, 1.635), 0.022, m_bone), "Head")
        attach(add_sphere(f"ZEye_{ex}", (ex, -0.282, 1.635), 0.011, m_eye), "Head")

    # Gaunt Outstretched Arms, Torn Sleeves, Bony Forearms & Clawed Bloody Hands
    for side, sx in (("L", -1.0), ("R", 1.0)):
        attach(add_cyl(f"ZUpperArm.{side}", (sx * 0.235, -0.11, 1.29), 0.048, 0.26, m_shirt), f"UpperArm.{side}")
        attach(add_cyl(f"ZForearm.{side}", (sx * 0.255, -0.16, 1.03), 0.036, 0.27, m_skin), f"Forearm.{side}")
        attach(add_box(f"ZPalm.{side}", (sx * 0.255, -0.21, 0.89), (0.052, 0.075, 0.035), m_blood, bevel=0.01), f"Forearm.{side}")
        for fidx in (-1, 0, 1):
            attach(
                add_cyl(f"ZClaw.{side}.{fidx}", (sx * 0.255 + fidx * 0.018, -0.255, 0.86), 0.008, 0.07, m_blood, rot=(math.radians(48), 0, 0), verts=8),
                f"Forearm.{side}",
            )

    # Asymmetric Limping Legs with Exposed Bloody Knee
    for side, sx in (("L", -1.0), ("R", 1.0)):
        attach(add_cyl(f"ZThigh.{side}", (sx * 0.105, -0.01, 0.70), 0.072, 0.44, m_pants), f"Thigh.{side}")
        shin_mat = m_skin if side == "L" else m_pants
        attach(add_cyl(f"ZShin.{side}", (sx * 0.105, -0.01, 0.28), 0.052, 0.40, shin_mat), f"Shin.{side}")
        if side == "L":
            attach(add_sphere("ZBloodKnee", (-0.105, -0.055, 0.48), 0.045, m_blood), "Shin.L")
        attach(add_box(f"ZFoot.{side}", (sx * 0.105, -0.04, 0.048), (0.095, 0.22, 0.09), m_skin, bevel=0.016), f"Shin.{side}")

    # Animate Creepy Asymmetric Zombie Shamble
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    pb = arm.pose.bones
    for b in pb:
        b.rotation_mode = "XYZ"

    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = 36
    num_frames = 36
    for f in range(num_frames + 1):
        phase = (f / num_frames) * math.tau
        s = math.sin(phase)
        c = math.cos(phase)

        pb["Hips"].location = Vector((s * 0.04, 0, abs(c) * 0.045 - 0.03))
        pb["Hips"].keyframe_insert("location", frame=f)

        pb["Spine"].rotation_euler = Euler((math.radians(18) + c * 0.07, s * 0.16, s * 0.10), "XYZ")
        pb["Head"].rotation_euler  = Euler((math.radians(-10) + s * 0.12, c * 0.22, s * 0.14), "XYZ")

        pb["UpperArm.L"].rotation_euler = Euler((math.radians(82) + s * 0.18, 0, math.radians(10)), "XYZ")
        pb["UpperArm.R"].rotation_euler = Euler((math.radians(64) - s * 0.22, 0, math.radians(-12)), "XYZ")
        pb["Forearm.L"].rotation_euler  = Euler((math.radians(18) + c * 0.14, 0, 0), "XYZ")
        pb["Forearm.R"].rotation_euler  = Euler((math.radians(26) - c * 0.14, 0, 0), "XYZ")

        pb["Thigh.L"].rotation_euler = Euler((s * 0.44, 0, 0), "XYZ")
        pb["Thigh.R"].rotation_euler = Euler((-s * 0.26 + 0.10, 0, 0), "XYZ")
        pb["Shin.L"].rotation_euler  = Euler((max(0.0, -c) * 0.48, 0, 0), "XYZ")
        pb["Shin.R"].rotation_euler  = Euler((max(0.0, c) * 0.18 + 0.14, 0, 0), "XYZ")

        for b in pb:
            b.keyframe_insert("rotation_euler", frame=f)

    bpy.ops.object.mode_set(mode="OBJECT")
    save_and_export("zombie")


# ─────────────────────────────────────────────────────────────────────────────
# 3. WAREHOUSE PROPS: Crate, Barrel, Pallet, Lamp, Pipe Valve, Sconce, Debris
# ─────────────────────────────────────────────────────────────────────────────

def build_crate():
    clear_scene()
    m_wood  = make_mat("CrateWood",  (0.55, 0.42, 0.28), roughness=0.82, metallic=0.0)
    m_iron  = make_mat("CrateMetal", (0.16, 0.17, 0.18), roughness=0.45, metallic=0.85)

    add_box("CrateCore", (0, 0, 0.5), (0.92, 0.92, 0.92), m_wood)
    t = 0.08
    for x in (-0.46, 0.46):
        for y in (-0.46, 0.46):
            add_box(f"Post_{x}_{y}", (x, y, 0.5), (t, t, 1.0), m_wood, bevel=0.008)
            # Corner metal reinforcement brackets
            for bz in (0.06, 0.94):
                add_box(f"Bracket_{x}_{y}_{bz}", (x * 1.03, y * 1.03, bz), (0.095, 0.095, 0.09), m_iron, bevel=0.005)
    for z in (0.045, 0.955):
        for s in (-0.46, 0.46):
            add_box(f"RailX_{z}_{s}", (0, s, z), (1.0, t, t), m_wood, bevel=0.008)
            add_box(f"RailY_{z}_{s}", (s, 0, z), (t, 1.0, t), m_wood, bevel=0.008)
    for side_y in (-0.475, 0.475):
        add_box(f"DiagY_{side_y}", (0, side_y, 0.5), (1.14, 0.045, 0.08), m_wood, rot=(0, math.radians(45), 0), bevel=0.005)
    for side_x in (-0.475, 0.475):
        add_box(f"DiagX_{side_x}", (side_x, 0, 0.5), (0.045, 1.14, 0.08), m_wood, rot=(math.radians(45), 0, 0), bevel=0.005)
    save_and_export("crate")


def build_barrel():
    clear_scene()
    m_metal = make_mat("BarrelMetal", (0.34, 0.22, 0.16), roughness=0.55, metallic=0.65)
    add_cyl("BarrelBody", (0, 0, 0.46), 0.295, 0.89, m_metal, verts=28)
    for z in (0.025, 0.31, 0.61, 0.895):
        add_cyl(f"BarrelRib_{z}", (0, 0, z), 0.314, 0.036, m_metal, verts=28)
    # Recessed top lip + dual bung caps
    add_torus("TopRim", (0, 0, 0.912), 0.295, 0.018, m_metal)
    add_cyl("BungLarge", (0.12, 0.06, 0.915), 0.032, 0.025, m_metal, verts=14)
    add_cyl("BungSmall", (-0.13, -0.05, 0.915), 0.018, 0.022, m_metal, verts=12)
    save_and_export("barrel")


def build_pallet():
    clear_scene()
    m_wood = make_mat("PalletWood", (0.48, 0.37, 0.25), roughness=0.86, metallic=0.0)
    for y in (-0.44, 0.0, 0.44):
        add_box(f"Stringer_{y}", (0, y, 0.055), (1.20, 0.09, 0.11), m_wood, bevel=0.006)
    for i in range(6):
        x = -0.52 + i * 0.208
        add_box(f"Slat_{i}", (x, 0, 0.125), (0.145, 1.00, 0.028), m_wood, bevel=0.005)
    save_and_export("pallet")


def build_lamp_fixture():
    clear_scene()
    m_steel = make_mat("LampHousing", (0.14, 0.16, 0.18), roughness=0.45, metallic=0.82)
    m_inner = make_mat("LampReflector", (0.62, 0.66, 0.70), roughness=0.22, metallic=0.85)
    m_tube  = make_mat("LampTube", (0.85, 0.95, 1.0), roughness=0.15, metallic=0.0, emission=(0.78, 0.93, 1.0), emission_strength=4.2)

    # Top ballast housing + angled industrial reflector hood
    add_box("BallastBox", (0, 0, 0.08), (2.05, 0.22, 0.08), m_steel, bevel=0.01)
    add_box("HoodTop", (0, 0, 0.03), (2.15, 0.38, 0.03), m_steel, bevel=0.005)
    add_box("HoodSideF", (0, -0.22, -0.02), (2.15, 0.14, 0.025), m_steel, rot=(math.radians(32), 0, 0))
    add_box("HoodSideB", (0, 0.22, -0.02), (2.15, 0.14, 0.025), m_steel, rot=(math.radians(-32), 0, 0))
    add_box("ReflectorPlate", (0, 0, 0.008), (2.05, 0.30, 0.01), m_inner)
    for ex in (-1.04, 1.04):
        add_box(f"EndCap_{ex}", (ex, 0, -0.01), (0.04, 0.36, 0.11), m_steel, bevel=0.005)
    # Dual fluorescent tubes + protective wire guards
    for ty in (-0.075, 0.075):
        add_cyl(f"FluoroTube_{ty}", (0, ty, -0.042), 0.026, 1.98, m_tube, rot=(0, math.radians(90), 0), verts=14)
    for gx in (-0.75, -0.25, 0.25, 0.75):
        add_box(f"CageRib_{gx}", (gx, 0, -0.082), (0.015, 0.34, 0.012), m_steel)
    # Hanging conduit rods up to ceiling
    for hx in (-0.75, 0.75):
        add_cyl(f"HangRod_{hx}", (hx, 0, 0.56), 0.014, 0.92, m_steel, verts=10)
    save_and_export("lamp_fixture")


def build_pipe_valve():
    clear_scene()
    m_iron = make_mat("ValveIron", (0.20, 0.18, 0.17), roughness=0.58, metallic=0.75)
    m_red  = make_mat("ValveRed",  (0.55, 0.09, 0.07), roughness=0.42, metallic=0.35)

    # Bolted flanged pipe collar + valve stem + spoked red handwheel
    add_cyl("PipeCollar", (0, 0, 0), 0.13, 0.42, m_iron, rot=(0, math.radians(90), 0), verts=20)
    for fx in (-0.19, 0.19):
        add_cyl(f"Flange_{fx}", (fx, 0, 0), 0.18, 0.045, m_iron, rot=(0, math.radians(90), 0), verts=20)
        for a in range(6):
            ang = a * math.tau / 6
            add_cyl(f"Bolt_{fx}_{a}", (fx, math.cos(ang) * 0.15, math.sin(ang) * 0.15), 0.014, 0.07, m_iron, rot=(0, math.radians(90), 0), verts=8)
    add_cyl("ValveBonnet", (0, -0.14, 0), 0.065, 0.16, m_iron, rot=(math.radians(90), 0, 0))
    add_cyl("ValveStem", (0, -0.24, 0), 0.022, 0.12, m_iron, rot=(math.radians(90), 0, 0))
    # Red spoked wheel facing camera (-Y)
    add_torus("WheelRim", (0, -0.29, 0), 0.15, 0.020, m_red, rot=(math.radians(90), 0, 0))
    for i in range(4):
        ang = i * math.pi / 4
        add_cyl(f"Spoke_{i}", (0, -0.29, 0), 0.012, 0.29, m_red, rot=(0, ang, 0), verts=8)
    save_and_export("pipe_valve")


def build_emergency_sconce():
    clear_scene()
    m_iron = make_mat("SconceIron", (0.12, 0.13, 0.15), roughness=0.50, metallic=0.85)
    m_red  = make_mat("SconceLens", (0.95, 0.12, 0.08), roughness=0.14, metallic=0.05, emission=(1.0, 0.14, 0.06), emission_strength=3.2)

    add_box("Backplate", (0, 0, 0), (0.38, 0.06, 0.22), m_iron, bevel=0.012)
    add_sphere("RedGlass", (0, -0.05, 0), 0.095, m_red, scale=(1.45, 0.85, 0.80))
    # Protective metal cage bars over glass
    for bx in (-0.11, -0.04, 0.04, 0.11):
        add_box(f"CageBar_{bx}", (bx, -0.115, 0), (0.014, 0.08, 0.18), m_iron)
    add_box("CageRim", (0, -0.11, 0), (0.32, 0.02, 0.02), m_iron)
    save_and_export("emergency_sconce")


def build_debris():
    clear_scene()
    m_conc  = make_mat("RubbleConcrete", (0.28, 0.28, 0.26), roughness=0.88, metallic=0.0)
    m_metal = make_mat("ScrapMetal", (0.24, 0.15, 0.11), roughness=0.68, metallic=0.55)
    m_wood  = make_mat("BrokenWood", (0.34, 0.24, 0.15), roughness=0.86, metallic=0.0)

    # Cluster of realistic floor rubble grounded at Z=0
    add_box("Chunk1", (0.0, 0.0, 0.045), (0.24, 0.17, 0.09), m_conc, rot=(0.08, -0.06, 0.4), bevel=0.025)
    add_box("Chunk2", (0.24, 0.12, 0.03), (0.14, 0.11, 0.06), m_conc, rot=(-0.05, 0.10, 1.1), bevel=0.02)
    add_box("Chunk3", (-0.18, 0.16, 0.025), (0.11, 0.09, 0.05), m_conc, rot=(0.04, 0.05, 2.2), bevel=0.018)
    add_box("ScrapPlate", (-0.28, -0.16, 0.012), (0.42, 0.28, 0.015), m_metal, rot=(0.02, -0.03, -0.45), bevel=0.004)
    add_box("WoodBoard", (0.18, -0.24, 0.018), (0.58, 0.11, 0.026), m_wood, rot=(0.0, 0.04, 0.65), bevel=0.004)
    save_and_export("debris")


def build_rack_shelf():
    clear_scene()
    m_steel = make_mat("RackSteel", (0.16, 0.19, 0.22), roughness=0.52, metallic=0.78)
    m_wood  = make_mat("RackWood",  (0.38, 0.28, 0.18), roughness=0.84, metallic=0.0)
    m_box1  = make_mat("CardboardA", (0.42, 0.32, 0.20), roughness=0.90, metallic=0.0)
    m_box2  = make_mat("CardboardB", (0.31, 0.25, 0.18), roughness=0.88, metallic=0.0)
    m_tote  = make_mat("PlasticTote", (0.11, 0.17, 0.24), roughness=0.42, metallic=0.05)

    # 2.8m wide x 3.2m tall x 0.85m deep industrial pallet rack grounded at Z=0
    for x in (-1.35, 0.0, 1.35):
        for y in (-0.38, 0.38):
            add_box(f"Upright_{x}_{y}", (x, y, 1.60), (0.075, 0.075, 3.20), m_steel, bevel=0.006)
    # Side cross braces
    for x in (-1.35, 1.35):
        for bz in (0.75, 1.85, 2.75):
            add_box(f"SideBrace_{x}_{bz}", (x, 0, bz), (0.04, 0.76, 0.045), m_steel, rot=(math.radians(24), 0, 0))
    # 3 shelf deck levels + stocked cargo boxes/totes
    for sz in (0.95, 2.00, 3.00):
        for sy in (-0.38, 0.38):
            add_box(f"Beam_{sz}_{sy}", (0, sy, sz), (2.78, 0.06, 0.09), m_steel, bevel=0.006)
        add_box(f"Deck_{sz}", (0, 0, sz + 0.045), (2.68, 0.74, 0.04), m_wood)

    # Stocked warehouse boxes & blue industrial totes on shelves
    add_box("Cargo_1", (-0.82, 0.02, 1.30), (0.68, 0.56, 0.58), m_box1, rot=(0, 0, 0.08), bevel=0.01)
    add_box("Cargo_2", (-0.08, -0.04, 1.24), (0.58, 0.52, 0.46), m_tote, rot=(0, 0, -0.05), bevel=0.015)
    add_box("Cargo_3", (0.74, 0.03, 1.33), (0.72, 0.58, 0.64), m_box2, rot=(0, 0, -0.10), bevel=0.01)
    add_box("Cargo_4", (-0.75, -0.02, 2.34), (0.74, 0.54, 0.56), m_box2, rot=(0, 0, -0.06), bevel=0.01)
    add_box("Cargo_5", (0.18, 0.04, 2.28), (0.62, 0.50, 0.44), m_box1, rot=(0, 0, 0.14), bevel=0.01)
    add_box("Cargo_6", (0.92, -0.02, 2.30), (0.54, 0.52, 0.48), m_tote, rot=(0, 0, 0.04), bevel=0.015)
    save_and_export("rack_shelf")


def build_breaker_box():
    clear_scene()
    m_steel = make_mat("BreakerSteel", (0.20, 0.23, 0.25), roughness=0.48, metallic=0.76)
    m_dark  = make_mat("BreakerDark",  (0.08, 0.09, 0.10), roughness=0.55, metallic=0.65)
    m_warn  = make_mat("HazardYellow", (0.85, 0.65, 0.08), roughness=0.45, metallic=0.05)
    m_led   = make_mat("BreakerLED",   (0.20, 0.75, 1.0),  roughness=0.15, metallic=0.0, emission=(0.25, 0.85, 1.0), emission_strength=3.8)

    # Wall-mounted steel electrical cabinet (back at Y=0, front facing -Y -> +Z in Three.js)
    add_box("CabinetBody", (0, -0.14, 0), (0.68, 0.26, 0.92), m_steel, bevel=0.015)
    add_box("CabinetDoor", (0, -0.28, 0), (0.62, 0.03, 0.84), m_steel, bevel=0.008)
    add_box("DoorHandle",  (0.24, -0.315, 0.0), (0.04, 0.05, 0.16), m_dark, bevel=0.005)
    add_box("HazardPlate", (0, -0.30, 0.18), (0.22, 0.012, 0.16), m_warn)
    add_sphere("StatusLED", (-0.20, -0.305, 0.30), 0.018, m_led)
    # Top & bottom steel conduit pipes
    for cx in (-0.18, 0.16):
        add_cyl(f"ConduitTop_{cx}", (cx, -0.12, 0.88), 0.024, 0.95, m_dark, verts=12)
    add_cyl("ConduitBot", (0.0, -0.12, -0.80), 0.028, 0.75, m_dark, verts=12)
    save_and_export("breaker_box")


def build_hardhat():
    clear_scene()
    m_hat = make_mat("HardHatYellow", (0.76, 0.56, 0.07), roughness=0.38, metallic=0.06)
    m_band = make_mat("HatBand", (0.10, 0.10, 0.10), roughness=0.75, metallic=0.0)
    # Grounded at head-crown pivot (0, 0, 0)
    add_sphere("HatDome", (0, 0, 0.03), 0.135, m_hat, scale=(1.02, 1.12, 0.88), segs=20)
    add_box("HatCrownRib", (0, 0.0, 0.125), (0.042, 0.24, 0.042), m_hat, bevel=0.012)
    add_box("HatBrim", (0, -0.125, -0.015), (0.22, 0.12, 0.018), m_hat, rot=(math.radians(8), 0, 0), bevel=0.008)
    add_cyl("HatRim", (0, 0, -0.018), 0.142, 0.022, m_band, verts=20)
    save_and_export("hardhat")


def build_shipping_container():
    clear_scene()
    m_body  = make_mat("ContainerPaint", (0.12, 0.24, 0.30), roughness=0.58, metallic=0.52)
    m_frame = make_mat("ContainerFrame", (0.09, 0.16, 0.21), roughness=0.50, metallic=0.72)
    m_steel = make_mat("LockSteel",      (0.32, 0.34, 0.36), roughness=0.38, metallic=0.88)

    # 20ft ISO shipping container scaled cleanly for tactical warehouse dockyard: 4.8m x 2.2m x 2.35m (grounded Z=0)
    add_box("ContainerCore", (0, 0, 1.18), (4.68, 2.10, 2.26), m_body)
    # Heavy outer steel rail frames & corner castings
    for x in (-2.36, 2.36):
        for y in (-1.06, 1.06):
            add_box(f"CornerPost_{x}_{y}", (x, y, 1.18), (0.14, 0.14, 2.36), m_frame, bevel=0.01)
    for z in (0.06, 2.30):
        for y in (-1.06, 1.06):
            add_box(f"LongRail_{z}_{y}", (0, y, z), (4.84, 0.12, 0.12), m_frame, bevel=0.008)
        for x in (-2.36, 2.36):
            add_box(f"EndRail_{z}_{x}", (x, 0, z), (0.12, 2.24, 0.12), m_frame, bevel=0.008)
    # Corrugated vertical ribs along both long sides
    for i in range(13):
        rx = -2.04 + i * 0.34
        add_box(f"RibF_{i}", (rx, -1.07, 1.18), (0.14, 0.05, 2.12), m_body)
        add_box(f"RibB_{i}", (rx,  1.07, 1.18), (0.14, 0.05, 2.12), m_body)
    # End cargo doors + vertical steel locking bars
    for dy in (-0.42, -0.14, 0.14, 0.42):
        add_cyl(f"LockBar_{dy}", (2.40, dy, 1.18), 0.018, 2.08, m_steel, verts=10)
    save_and_export("shipping_container")


def build_dock_bollard():
    clear_scene()
    m_iron = make_mat("BollardIron", (0.13, 0.14, 0.15), roughness=0.62, metallic=0.82)
    m_rope = make_mat("MooringRope", (0.45, 0.37, 0.25), roughness=0.92, metallic=0.0)

    # Heavy cast-iron harbor mooring bollard grounded at Z=0
    add_box("BasePlate", (0, 0, 0.04), (0.58, 0.58, 0.08), m_iron, bevel=0.012)
    add_cyl("BollardPost", (0, 0, 0.32), 0.14, 0.52, m_iron, verts=20)
    add_cyl("BollardCap", (0, 0, 0.58), 0.19, 0.11, m_iron, verts=20)
    add_cyl("CrossHorn", (0, 0, 0.48), 0.055, 0.52, m_iron, rot=(0, math.radians(90), 0), verts=14)
    # Coiled mooring rope wrapped around the neck
    for rz in (0.13, 0.19, 0.25):
        add_torus(f"RopeCoil_{rz}", (0, 0, rz), 0.175, 0.032, m_rope)
    save_and_export("dock_bollard")


def build_dock_lamp():
    clear_scene()
    m_pole = make_mat("DockPoleSteel", (0.14, 0.16, 0.18), roughness=0.52, metallic=0.80)
    m_bulb = make_mat("SodiumBulb", (1.0, 0.78, 0.42), roughness=0.15, metallic=0.0, emission=(1.0, 0.72, 0.32), emission_strength=5.2)

    # 5.4m tall industrial harbor floodlight pole grounded at Z=0
    add_cyl("PoleBase", (0, 0, 0.25), 0.18, 0.50, m_pole, verts=16)
    add_cyl("PoleShaft", (0, 0, 2.75), 0.085, 5.20, m_pole, verts=16)
    add_box("ArmBracket", (0.55, 0, 5.20), (1.15, 0.08, 0.08), m_pole, rot=(0, math.radians(-10), 0), bevel=0.008)
    add_box("LampHood", (1.05, 0, 5.28), (0.58, 0.34, 0.14), m_pole, bevel=0.012)
    add_box("LampLens", (1.05, 0, 5.19), (0.48, 0.26, 0.04), m_bulb)
    save_and_export("dock_lamp")


def build_dock_barge():
    clear_scene()
    m_hull  = make_mat("BargeHull",  (0.16, 0.14, 0.14), roughness=0.72, metallic=0.55)
    m_trim  = make_mat("BargeRed",   (0.38, 0.10, 0.09), roughness=0.68, metallic=0.35)
    m_deck  = make_mat("BargeDeck",  (0.24, 0.22, 0.20), roughness=0.82, metallic=0.25)
    m_cabin = make_mat("CabinSteel", (0.46, 0.48, 0.50), roughness=0.60, metallic=0.35)
    m_glass = make_mat("CabinGlass", (0.10, 0.18, 0.22), roughness=0.12, metallic=0.40, emission=(0.95, 0.68, 0.32), emission_strength=1.2)
    m_nav_r = make_mat("NavRed",     (1.0, 0.15, 0.10), roughness=0.1, metallic=0.0, emission=(1.0, 0.18, 0.10), emission_strength=4.8)
    m_nav_g = make_mat("NavGreen",   (0.12, 1.0, 0.42), roughness=0.1, metallic=0.0, emission=(0.15, 1.0, 0.45), emission_strength=4.8)

    # Industrial harbor utility tug/workboat (~8.5m long, waterline at Z=0)
    add_box("HullLower", (0, 0, -0.15), (2.75, 7.6, 1.10), m_trim, bevel=0.18)
    add_box("HullUpper", (0, 0, 0.55),  (2.90, 8.2, 0.72), m_hull, bevel=0.12)
    add_box("DeckPlate", (0, 0, 0.92),  (2.55, 7.6, 0.08), m_deck)
    # Rubber tire fenders along port side facing pier (-X)
    for fy in (-2.4, -0.8, 0.8, 2.4):
        add_torus(f"Fender_{fy}", (-1.48, fy, 0.48), 0.22, 0.08, m_hull, rot=(0, math.radians(90), 0))
    # Wheelhouse cabin + warm illuminated bridge windows + mast with red/green nav beacons
    add_box("Wheelhouse", (0, -1.5, 1.85), (1.85, 2.20, 1.80), m_cabin, bevel=0.06)
    add_box("CabinRoof",  (0, -1.5, 2.80), (2.05, 2.45, 0.12), m_hull, bevel=0.03)
    add_box("BridgeGlass", (0, -1.5, 2.15), (1.90, 1.75, 0.52), m_glass)
    add_cyl("Mast", (0, -1.8, 3.65), 0.055, 1.70, m_hull, verts=12)
    add_sphere("PortNavLight", (-0.98, -1.5, 2.95), 0.08, m_nav_r)
    add_sphere("StbdNavLight", ( 0.98, -1.5, 2.95), 0.08, m_nav_g)
    save_and_export("dock_barge")


if __name__ == "__main__":
    print(f"Blender 5.3+ Upgraded Asset Pipeline -> {OUT_DIR}")
    build_crate()
    build_pallet()
    build_lamp_fixture()
    build_pipe_valve()
    build_emergency_sconce()
    build_debris()
    build_rack_shelf()
    build_breaker_box()
    build_hardhat()
    build_shipping_container()
    build_dock_bollard()
    build_dock_lamp()
    build_dock_barge()
    print("All warehouse & harbor dock GLB assets exported successfully!")
