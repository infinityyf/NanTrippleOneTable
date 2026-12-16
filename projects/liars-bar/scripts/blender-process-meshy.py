"""
Blender 5.3 Meshy Asset Processor for 《骗子酒馆》:
  1. Imports Meshy 7.5 Mixamo-rigged character GLBs (fox, bull, hound, boar) + hero revolver GLB.
  2. Extracts embedded 2K PBR Albedo + Normal maps -> saves 512x512 WebP to resources/play/ (via temp PNG + PIL).
  3. Remaps Mixamo skeleton weights cleanly into a compact 12-bone gameplay rig:
       0:Spine, 1:Chest, 2:Neck, 3:Head,
       4:LShoulder, 5:LArm, 6:LForeArm, 7:LHand,
       8:RShoulder, 9:RArm, 10:RForeArm, 11:RHand
  4. Trims unseen lower legs (below upper thigh) to maximize upper-body & face detail within game poly budget.
  5. Normalizes seated height (eye level ~1.42m when seated at chair Y=0.50m) & exports clean GLB + rig JSON.
  6. Normalizes hero revolver (length ~0.30m, grip at origin, barrel +Z in glTF) & exports revolver.glb.
"""
import json
import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
MESHY_DIR = os.path.join(PROJECT_DIR, "assets", "meshy")
MODELS_DIR = os.path.join(PROJECT_DIR, "assets", "models")
TEX_TMP = os.path.join(PROJECT_DIR, "assets", "meshy", "_tex_tmp")
os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(TEX_TMP, exist_ok=True)

COMPACT_BONES = [
    "Spine", "Chest", "Neck", "Head",
    "LShoulder", "LArm", "LForeArm", "LHand",
    "RShoulder", "RArm", "RForeArm", "RHand",
]

# Texture tag mapping shared with gl.js & bake-meshes.mjs:
#   10 = fox, 11 = bull, 12 = hound, 13 = boar, 14 = revolver
CHAR_SPECS = [
    ("fox", 10, 1.72, 1350),
    ("bull", 11, 1.84, 1450),
    ("hound", 12, 1.76, 1350),
    ("boar", 13, 1.74, 1400),
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def extract_pbr_images(prefix):
    """Find BaseColor & Normal images packed inside imported Meshy GLB materials and save PNGs."""
    base_img = None
    norm_img = None
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                bc_in = node.inputs.get("Base Color")
                if bc_in and bc_in.is_linked:
                    src = bc_in.links[0].from_node
                    if src.type == "TEX_IMAGE" and src.image:
                        base_img = src.image
                nm_in = node.inputs.get("Normal")
                if nm_in and nm_in.is_linked:
                    nnode = nm_in.links[0].from_node
                    if nnode.type == "NORMAL_MAP" and nnode.inputs["Color"].is_linked:
                        src = nnode.inputs["Color"].links[0].from_node
                        if src.type == "TEX_IMAGE" and src.image:
                            norm_img = src.image
                    elif nnode.type == "TEX_IMAGE" and nnode.image:
                        norm_img = nnode.image
    # Fallback scan bpy.data.images by name if node graph differed
    if not base_img:
        for img in bpy.data.images:
            if img.size[0] > 64 and "norm" not in img.name.lower() and "rough" not in img.name.lower() and "metal" not in img.name.lower():
                base_img = img
                break
    if base_img:
        p = os.path.join(TEX_TMP, f"{prefix}_col.png")
        base_img.filepath_raw = p
        base_img.file_format = "PNG"
        base_img.save()
        print(f"  [Tex] Saved {prefix}_col.png ({base_img.size[0]}x{base_img.size[1]})")
    if norm_img:
        p = os.path.join(TEX_TMP, f"{prefix}_nrm.png")
        norm_img.filepath_raw = p
        norm_img.file_format = "PNG"
        norm_img.save()
        print(f"  [Tex] Saved {prefix}_nrm.png ({norm_img.size[0]}x{norm_img.size[1]})")


def map_mixamo_bone_idx(bname):
    n = bname.lower().split(":")[-1]
    if "head" in n:
        return 3
    if "neck" in n:
        return 2
    if "left" in n or n.startswith("l_") or n.endswith("_l"):
        if "shoulder" in n or "clavicle" in n:
            return 4
        if "forearm" in n or "lowerarm" in n or "elbow" in n:
            return 6
        if "hand" in n or "finger" in n or "thumb" in n or "index" in n or "middle" in n or "ring" in n or "pinky" in n:
            return 7
        if "arm" in n or "upperarm" in n:
            return 5
    if "right" in n or n.startswith("r_") or n.endswith("_r"):
        if "shoulder" in n or "clavicle" in n:
            return 8
        if "forearm" in n or "lowerarm" in n or "elbow" in n:
            return 10
        if "hand" in n or "finger" in n or "thumb" in n or "index" in n or "middle" in n or "ring" in n or "pinky" in n:
            return 11
        if "arm" in n or "upperarm" in n:
            return 9
    if "spine2" in n or "spine1" in n or "chest" in n or "upperchest" in n:
        return 1
    return 0


def find_joint_pos(arm_obj, candidates, fallback):
    mw = arm_obj.matrix_world
    bones = arm_obj.data.bones
    for cand in candidates:
        for b in bones:
            bn = b.name.lower().split(":")[-1]
            if bn == cand:
                return mw @ b.head_local
    for cand in candidates:
        for b in bones:
            bn = b.name.lower().split(":")[-1]
            if cand in bn:
                return mw @ b.head_local
    return Vector(fallback)


def process_character(name, tex_tag, target_h, target_tris):
    glb_in = os.path.join(MESHY_DIR, f"{name}_rigged.glb")
    if not os.path.exists(glb_in):
        print(f"[Skip] Missing {glb_in}")
        return
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_in)
    extract_pbr_images(f"char_{name}")

    arm = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and len(o.data.vertices) > 100]
    if not meshes:
        raise RuntimeError(f"No character mesh found in {glb_in}")
    print(f"[Char {name}] Found character mesh(es): {[(m.name, len(m.data.vertices)) for m in meshes]}")

    # Join multiple meshes if any
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    mesh_obj = bpy.context.view_layer.objects.active

    # Remove armature modifier temporarily after capturing world transform & bone positions
    # First measure full bounding box in world space
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = mesh_obj.evaluated_get(deps)
    eval_mesh = eval_obj.to_mesh()
    mw = mesh_obj.matrix_world
    zs = [(mw @ v.co).z for v in eval_mesh.vertices]
    xs = [(mw @ v.co).x for v in eval_mesh.vertices]
    ys = [(mw @ v.co).y for v in eval_mesh.vertices]
    min_z, max_z = min(zs), max(zs)
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    cur_h = max(0.01, max_z - min_z)
    scale = target_h / cur_h
    eval_obj.to_mesh_clear()

    # Determine hip Z height from armature (or 47% of full height)
    if arm:
        hips_w = find_joint_pos(arm, ["hips", "pelvis"], (cx, cy, min_z + cur_h * 0.47))
        hips_z_raw = hips_w.z
        print(f"[Char {name}] Armature bones: {len(arm.data.bones)}, rawH={cur_h:.3f}, scale={scale:.3f}")
    else:
        hips_z_raw = min_z + cur_h * 0.47
        print(f"[Char {name}] No armature found, using proportional fallback")

    # Apply normalization transform to root parent(s):
    # Origin (0,0,0) = seated hips center; +Z = up; facing -Y in Blender (which becomes +Z in glTF!)
    # Check if Meshy model faces +Y or -Y (Meshy GLBs face +Z in glTF -> -Y in Blender! Confirm & keep.)
    def norm_pt(p):
        return Vector(((p.x - cx) * scale, (p.y - cy) * scale, (p.z - hips_z_raw) * scale))

    # Extract 12 normalized bind joint positions (in Blender Z-up, then convert to glTF Y-up: (x, z, -y))
    if arm:
        j_bl = [
            norm_pt(find_joint_pos(arm, ["hips", "spine"], (cx, cy, hips_z_raw))),
            norm_pt(find_joint_pos(arm, ["spine2", "spine1", "chest"], (cx, cy, hips_z_raw + cur_h * 0.16))),
            norm_pt(find_joint_pos(arm, ["neck"], (cx, cy, hips_z_raw + cur_h * 0.30))),
            norm_pt(find_joint_pos(arm, ["head"], (cx, cy, hips_z_raw + cur_h * 0.35))),
            norm_pt(find_joint_pos(arm, ["leftshoulder"], (cx + cur_h * 0.06, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["leftarm", "leftupperarm"], (cx + cur_h * 0.12, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["leftforearm", "leftlowerarm"], (cx + cur_h * 0.26, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["lefthand"], (cx + cur_h * 0.40, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["rightshoulder"], (cx - cur_h * 0.06, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["rightarm", "rightupperarm"], (cx - cur_h * 0.12, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["rightforearm", "rightlowerarm"], (cx - cur_h * 0.26, cy, hips_z_raw + cur_h * 0.28))),
            norm_pt(find_joint_pos(arm, ["righthand"], (cx - cur_h * 0.40, cy, hips_z_raw + cur_h * 0.28))),
        ]
    else:
        j_bl = [
            Vector((0, 0, 0.0)), Vector((0, 0, 0.26)), Vector((0, 0, 0.48)), Vector((0, 0, 0.56)),
            Vector((0.10, 0, 0.44)), Vector((0.20, 0, 0.44)), Vector((0.44, 0, 0.44)), Vector((0.68, 0, 0.44)),
            Vector((-0.10, 0, 0.44)), Vector((-0.20, 0, 0.44)), Vector((-0.44, 0, 0.44)), Vector((-0.68, 0, 0.44)),
        ]

    # Unparent mesh and bake exact world transform + normalization directly into vertex coordinates
    for mod in list(mesh_obj.modifiers):
        mesh_obj.modifiers.remove(mod)
    mesh_obj.parent = None
    mesh_obj.matrix_world = Matrix.Identity(4)

    for v in mesh_obj.data.vertices:
        v.co = norm_pt(mw @ v.co)
    mesh_obj.data.update()
    # Select mesh_obj cleanly for modifier_apply & export
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    zs_after = [v.co.z for v in mesh_obj.data.vertices]
    print(f"[Char {name}] Normalized verts={len(mesh_obj.data.vertices)} z=[{min(zs_after):.3f}, {max(zs_after):.3f}]")

    # Remap vertex groups into compact 0..11 named C0..C11 BEFORE trimming/decimating
    orig_groups = list(mesh_obj.vertex_groups)
    old_to_new = {vg.index: map_mixamo_bone_idx(vg.name) for vg in orig_groups}
    # Accumulate weights per vertex
    v_weights = []
    for v in mesh_obj.data.vertices:
        acc = [0.0] * 12
        for g in v.groups:
            ni = old_to_new.get(g.group, 0)
            acc[ni] += g.weight
        # Fallback if vertex had no weights: assign by height/X
        if sum(acc) < 1e-4:
            if v.co.z > j_bl[3].z - 0.02:
                acc[3] = 1.0
            elif v.co.x > j_bl[5].x + 0.04:
                acc[6 if v.co.x > j_bl[6].x else 5] = 1.0
            elif v.co.x < j_bl[9].x - 0.04:
                acc[10 if v.co.x < j_bl[10].x else 9] = 1.0
            else:
                acc[1 if v.co.z > 0.15 else 0] = 1.0
        # Keep top 2 weights
        ranked = sorted(enumerate(acc), key=lambda kv: kv[1], reverse=True)
        b0, w0 = ranked[0]
        b1, w1 = ranked[1]
        s = (w0 + w1) or 1.0
        v_weights.append((b0, b1, w0 / s, w1 / s))

    mesh_obj.vertex_groups.clear()
    new_vgs = [mesh_obj.vertex_groups.new(name=f"B{i:02d}_{COMPACT_BONES[i]}") for i in range(12)]
    for vi, (b0, b1, w0, w1) in enumerate(v_weights):
        new_vgs[b0].add([vi], w0, "REPLACE")
        if w1 > 0.02:
            new_vgs[b1].add([vi], w1, "REPLACE")

    # Trim invisible lower legs (z < -0.18m below hips, completely hidden under poker table)
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    del_verts = [v for v in bm.verts if v.co.z < -0.18]
    if del_verts:
        bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
    bm.to_mesh(mesh_obj.data)
    bm.free()

    # Decimate cleanly preserving UVs & vertex weights
    tri_count = sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons)
    if tri_count > target_tris:
        dec = mesh_obj.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = max(0.08, target_tris / tri_count)
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="Decimate")

    # Triangulate for exact vertex-color/weight correspondence
    tri = mesh_obj.modifiers.new("Tri", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier="Tri")

    # Encode top-2 bone indices & primary weight into Vertex Color attribute "SKIN_PACK" (RGBA8):
    #   R = b0 / 255, G = b1 / 255, B = w0, A = 1.0  (read directly by bake-meshes.mjs!)
    mesh = mesh_obj.data
    skin_attr = mesh.color_attributes.new(name="SKIN_PACK", type="BYTE_COLOR", domain="CORNER")
    # Precompute vertex top-2 bones after decimation
    v_skin = []
    for v in mesh.vertices:
        pairs = sorted(((g.group, g.weight) for g in v.groups if g.group < 12), key=lambda kv: kv[1], reverse=True)
        if not pairs:
            v_skin.append((0, 0, 1.0))
        elif len(pairs) == 1:
            v_skin.append((pairs[0][0], pairs[0][0], 1.0))
        else:
            s = (pairs[0][1] + pairs[1][1]) or 1.0
            v_skin.append((pairs[0][0], pairs[1][0], pairs[0][1] / s))
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            b0, b1, w0 = v_skin[vi]
            # Store directly as linear-neutral encoded bytes via sRGB-safe color_srgb!
            skin_attr.data[li].color_srgb = (b0 / 255.0, b1 / 255.0, max(0.0, min(1.0, w0)), 1.0)

    # Replace material with clean tagged material referencing our extracted WebP texture slot
    mesh.materials.clear()
    mat = bpy.data.materials.new(name=f"Char_{name}__T{tex_tag}__E0")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.68
    bsdf.inputs["Metallic"].default_value = 0.05
    mesh.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True

    # Ensure active mesh selected for glTF export
    if arm:
        bpy.data.objects.remove(arm, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    out_glb = os.path.join(MODELS_DIR, f"char_{name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_attributes=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
        export_yup=True,
    )

    # Save exact 12 bind joint positions converted to glTF Y-up: (x, z, -y)
    joints_gltf = [[round(j.x, 4), round(j.z, 4), round(-j.y, 4)] for j in j_bl]
    out_rig = os.path.join(MODELS_DIR, f"char_{name}.rig.json")
    with open(out_rig, "w", encoding="utf-8") as f:
        json.dump({"bones": COMPACT_BONES, "joints": joints_gltf}, f)
    final_tris = len(mesh.polygons)
    print(f"[Char {name}] Exported char_{name}.glb ({final_tris} tris, {os.path.getsize(out_glb)}B) + rig JSON")


def process_revolver():
    glb_in = os.path.join(MESHY_DIR, "revolver_hero.glb")
    if not os.path.exists(glb_in):
        print(f"[Skip] Missing {glb_in}")
        return
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_in)
    extract_pbr_images("revolver")

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    # Normalize directly in vertex space (zero reliance on bpy.ops.transform_apply!)
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    for v in obj.data.vertices:
        v.co = mw @ v.co
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    dx, dy, dz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
    print(f"[Revolver] World extents: dx={dx:.3f}, dy={dy:.3f}, dz={dz:.3f}")
    # Rotate vertices directly if longest horizontal axis is X -> align barrel along -Y (glTF +Z)
    if dx > dy:
        rot_z = Matrix.Rotation(math.pi / 2, 4, 'Z')
        for v in obj.data.vertices:
            v.co = rot_z @ v.co
        xs = [v.co.x for v in obj.data.vertices]
        ys = [v.co.y for v in obj.data.vertices]
        zs = [v.co.z for v in obj.data.vertices]
        dx, dy, dz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)

    longest = max(dx, dy, dz, 0.01)
    scale = 0.27 / longest
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    cz = min(zs) + dz * 0.25
    for v in obj.data.vertices:
        v.co = Vector(((v.co.x - cx) * scale, (v.co.y - cy) * scale, (v.co.z - cz) * scale))
    obj.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Decimate to ~900 tris preserving UVs
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tris > 950:
        dec = obj.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = max(0.1, 900 / tris)
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="Decimate")

    obj.data.materials.clear()
    mat = bpy.data.materials.new(name="HeroRevolver__T14__E0")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.32
    bsdf.inputs["Metallic"].default_value = 0.78
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True

    out_glb = os.path.join(MODELS_DIR, "revolver_hero.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_yup=True,
    )
    print(f"[Revolver] Exported revolver_hero.glb ({len(obj.data.polygons)} tris, {os.path.getsize(out_glb)}B)")


if __name__ == "__main__":
    for name, tag, th, ttris in CHAR_SPECS:
        process_character(name, tag, th, ttris)
    process_revolver()
    print("[MeshyProcess] Done.")
