"""
Blender 5.3 procedural dark-noir 3D asset generator for 《骗子酒馆》 (projects/liars-bar).
Strictly follows the 8 orthographic 4-view reference sheets in modeling_4view_table.md.
Run with:
  "D:\Game\steamapps\common\Blender\blender.exe" --background --python scripts/blender-build.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_DIR, "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, hex_rgb, roughness=0.75, metallic=0.0, emissive=0.0, tex_tag=0):
    """Create Principled BSDF material. Encode custom tex_tag in name suffix __T<n> for baker."""
    full_name = f"{name}__T{tex_tag}__E{int(round(emissive * 100))}"
    if full_name in bpy.data.materials:
        return bpy.data.materials[full_name]
    mat = bpy.data.materials.new(name=full_name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    r = ((hex_rgb >> 16) & 255) / 255.0
    g = ((hex_rgb >> 8) & 255) / 255.0
    b = (hex_rgb & 255) / 255.0
    lr, lg, lb = srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b)
    bsdf.inputs["Base Color"].default_value = (lr, lg, lb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (lr, lg, lb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emissive
    return mat


def create_mesh_obj(name, bm, mat, smooth=True, sharp_angle_deg=42.0):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = smooth
    if smooth and sharp_angle_deg < 179.0:
        mod = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        mod.split_angle = math.radians(sharp_angle_deg)
        mod.use_edge_angle = True
    return obj


def add_box(bm, size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    if bevel > 0.0:
        verts = ret["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    return ret["verts"]


def add_ellipsoid(bm, radii, pos=(0, 0, 0), rot=(0, 0, 0), segs=12, rings=8):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    ret = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=m)
    return ret["verts"]


def add_cone(bm, r1, r2, depth, segs=10, pos=(0, 0, 0), rot=(0, 0, 0), cap=True):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=m
    )
    return ret["verts"]


def add_torus(bm, major_r, minor_r, maj_seg=14, min_seg=7, pos=(0, 0, 0), rot=(0, 0, 0)):
    rot_m = Euler(rot, 'XYZ').to_matrix().to_4x4()
    trans_m = Matrix.Translation(pos)
    mat = trans_m @ rot_m
    rings = []
    for i in range(maj_seg):
        a = 2.0 * math.pi * i / maj_seg
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(min_seg):
            b = 2.0 * math.pi * j / min_seg
            cb, sb = math.cos(b), math.sin(b)
            r = major_r + minor_r * cb
            p = mat @ Vector((r * ca, r * sa, minor_r * sb))
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for i in range(maj_seg):
        r0 = rings[i]
        r1 = rings[(i + 1) % maj_seg]
        for j in range(min_seg):
            jn = (j + 1) % min_seg
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))


def add_tube(bm, points, radii, segs=8, cap_start=True, cap_end=True):
    """Swept sculpted limb/horn/pipe along 3D polyline."""
    rings = []
    for idx, pt in enumerate(points):
        p = Vector(pt)
        if idx == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif idx == len(points) - 1:
            tangent = (p - Vector(points[-2])).normalized()
        else:
            tangent = (Vector(points[idx + 1]) - Vector(points[idx - 1])).normalized()
        up = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        side = tangent.cross(up).normalized()
        normal = side.cross(tangent).normalized()
        rad = radii[idx]
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            offset = (side * math.cos(ang) + normal * math.sin(ang)) * rad
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    if cap_start:
        bm.faces.new(list(reversed(rings[0])))
    if cap_end:
        bm.faces.new(rings[-1])


def box_uv_project(obj, scale=1.0):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                u, w = v.x * scale, v.y * scale
            elif ax >= ay:
                u, w = v.y * scale, v.z * scale
            else:
                u, w = v.x * scale, v.z * scale
            uv_layer[li].uv = (u, w)


def export_glb(filename, objs):
    # Apply modifiers & export clean GLB (+Y up automatic via glTF exporter)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_yup=True,
    )
    print(f"[Blender] Exported {filename} ({os.path.getsize(path)} bytes)")


# ---------------------------------------------------------------------------
# SHARED EYE HELPER (Expressive dark eye socket + glossy eyeball + catchlight)
# Blender coordinate convention before glTF Y-up export:
#   +X = character left, -X = character right, -Y = forward (facing camera), +Z = up
# ---------------------------------------------------------------------------
def add_eyes(objs, x_off, y_fwd, z_h, radius=0.022, iris_hex=0xd99b38, brow_hex=0x261d17, brow_tilt=0.18):
    mat_sclera = make_mat("EyeSclera", 0xd8d0c0, roughness=0.15)
    mat_iris = make_mat("EyeIris", iris_hex, roughness=0.12, emissive=0.18)
    mat_pupil = make_mat("EyePupil", 0x0b0a0a, roughness=0.08)
    mat_brow = make_mat("EyeBrow", brow_hex, roughness=0.82)
    for side in (-1, 1):
        bm_e = bmesh.new()
        add_ellipsoid(bm_e, (radius, radius * 0.9, radius * 0.82), pos=(side * x_off, y_fwd, z_h), segs=10, rings=7)
        objs.append(create_mesh_obj(f"Eye_{side}", bm_e, mat_sclera, smooth=True, sharp_angle_deg=180))

        bm_i = bmesh.new()
        add_ellipsoid(bm_i, (radius * 0.62, radius * 0.45, radius * 0.62), pos=(side * x_off, y_fwd - radius * 0.72, z_h), segs=8, rings=6)
        objs.append(create_mesh_obj(f"Iris_{side}", bm_i, mat_iris, smooth=True, sharp_angle_deg=180))

        bm_p = bmesh.new()
        add_ellipsoid(bm_p, (radius * 0.32, radius * 0.3, radius * 0.35), pos=(side * x_off, y_fwd - radius * 0.94, z_h), segs=8, rings=5)
        objs.append(create_mesh_obj(f"Pupil_{side}", bm_p, mat_pupil, smooth=True, sharp_angle_deg=180))

        bm_b = bmesh.new()
        add_box(bm_b, (radius * 2.5, radius * 1.1, radius * 0.65),
                pos=(side * x_off, y_fwd - radius * 0.55, z_h + radius * 0.95),
                rot=(0.12, -side * brow_tilt, side * 0.14), bevel=0.004)
        objs.append(create_mesh_obj(f"Brow_{side}", bm_b, mat_brow, smooth=False))


# ===========================================================================
# 1. SCOUNDREL FOX (char_fox_head.glb & char_fox_torso.glb)
# ===========================================================================
def build_fox():
    # --- HEAD ---
    clear_scene()
    objs = []
    m_fur = make_mat("FoxFur", 0xb85a2a, roughness=0.78)
    m_cream = make_mat("FoxCream", 0xdccbb2, roughness=0.82)
    m_dark = make_mat("FoxDark", 0x261d19, roughness=0.65)
    m_nose = make_mat("FoxNose", 0x161312, roughness=0.28)
    m_ear_in = make_mat("FoxEarIn", 0xc8ad90, roughness=0.85)

    # Neck & cranium
    bm = bmesh.new()
    add_cone(bm, 0.072, 0.064, 0.11, segs=10, pos=(0, 0.01, 0.04))
    add_ellipsoid(bm, (0.122, 0.132, 0.122), pos=(0, 0.0, 0.155), segs=12, rings=8)
    # Tapered cunning snout upper bridge
    add_cone(bm, 0.068, 0.024, 0.155, segs=8, pos=(0, -0.155, 0.118), rot=(math.radians(95), 0, 0))
    # Cheek fur tufts
    for s in (-1, 1):
        add_cone(bm, 0.062, 0.012, 0.11, segs=6, pos=(s * 0.118, -0.02, 0.125), rot=(0.12, s * 1.25, -s * 0.25))
    # Pointed outer ears
    for s in (-1, 1):
        add_cone(bm, 0.056, 0.008, 0.165, segs=6, pos=(s * 0.088, 0.015, 0.30), rot=(0.15, s * 0.22, -s * 0.25))
    objs.append(create_mesh_obj("FoxSkull", bm, m_fur, smooth=True, sharp_angle_deg=38))

    # Cream cheeks, chin & throat
    bm_c = bmesh.new()
    add_ellipsoid(bm_c, (0.115, 0.095, 0.062), pos=(0, -0.045, 0.098), segs=10, rings=7)
    add_cone(bm_c, 0.054, 0.018, 0.135, segs=8, pos=(0, -0.148, 0.094), rot=(math.radians(88), 0, 0))
    add_ellipsoid(bm_c, (0.055, 0.055, 0.055), pos=(0, -0.02, 0.045), segs=8, rings=6)
    objs.append(create_mesh_obj("FoxCheeks", bm_c, m_cream, smooth=True, sharp_angle_deg=42))

    # Ear inner + black ear tips
    bm_ei = bmesh.new()
    bm_et = bmesh.new()
    for s in (-1, 1):
        add_cone(bm_ei, 0.036, 0.005, 0.125, segs=5, pos=(s * 0.086, -0.006, 0.295), rot=(0.16, s * 0.22, -s * 0.25))
        add_cone(bm_et, 0.028, 0.006, 0.065, segs=6, pos=(s * 0.098, 0.022, 0.365), rot=(0.15, s * 0.22, -s * 0.25))
    objs.append(create_mesh_obj("FoxEarInner", bm_ei, m_ear_in, smooth=False))
    objs.append(create_mesh_obj("FoxEarTips", bm_et, m_dark, smooth=False))

    # Nose tip
    bm_n = bmesh.new()
    add_ellipsoid(bm_n, (0.024, 0.020, 0.017), pos=(0, -0.236, 0.112), segs=8, rings=6)
    objs.append(create_mesh_obj("FoxNose", bm_n, m_nose, smooth=True, sharp_angle_deg=180))

    add_eyes(objs, x_off=0.054, y_fwd=-0.105, z_h=0.162, radius=0.021, iris_hex=0xe0962e, brow_hex=0x4a2414, brow_tilt=0.24)
    export_glb("char_fox_head.glb", objs)

    # --- TORSO ---
    clear_scene()
    objs = []
    m_jkt = make_mat("FoxJacket", 0x6b2022, roughness=0.52, metallic=0.06)
    m_shirt = make_mat("FoxShirt", 0x252427, roughness=0.86)
    m_brass = make_mat("FoxBrass", 0xb89146, roughness=0.30, metallic=0.86)

    bm_t = bmesh.new()
    # Jacket main chest & shoulders
    add_cone(bm_t, 0.175, 0.235, 0.44, segs=10, pos=(0, 0.01, 0.22))
    # Shoulder pads / sleeves caps
    for s in (-1, 1):
        add_ellipsoid(bm_t, (0.088, 0.095, 0.085), pos=(s * 0.225, 0.01, 0.385), segs=8, rings=6)
        # Wide leather jacket lapels
        add_box(bm_t, (0.085, 0.032, 0.19), pos=(s * 0.095, -0.145, 0.35), rot=(-0.22, s * 0.28, -s * 0.18), bevel=0.008)
    # Upturned jacket back collar
    add_cone(bm_t, 0.115, 0.125, 0.095, segs=10, pos=(0, 0.03, 0.445))
    objs.append(create_mesh_obj("FoxJacket", bm_t, m_jkt, smooth=True, sharp_angle_deg=38))

    bm_s = bmesh.new()
    add_box(bm_s, (0.14, 0.06, 0.34), pos=(0, -0.125, 0.26), bevel=0.01)
    objs.append(create_mesh_obj("FoxShirt", bm_s, m_shirt, smooth=True))

    bm_b = bmesh.new()
    for s in (-1, 1):
        add_ellipsoid(bm_b, (0.011, 0.011, 0.011), pos=(s * 0.12, -0.165, 0.39), segs=6, rings=5)
        add_box(bm_b, (0.008, 0.008, 0.24), pos=(s * 0.068, -0.162, 0.22))
    objs.append(create_mesh_obj("FoxStuds", bm_b, m_brass, smooth=False))
    export_glb("char_fox_torso.glb", objs)


# ===========================================================================
# 2. BUTCHER BULL (char_bull_head.glb & char_bull_torso.glb)
# ===========================================================================
def build_bull():
    # --- HEAD ---
    clear_scene()
    objs = []
    m_hide = make_mat("BullHide", 0x2b2d30, roughness=0.80)
    m_snout = make_mat("BullSnout", 0x4b4340, roughness=0.68)
    m_horn = make_mat("BullHorn", 0xc8baa0, roughness=0.45)
    m_ring = make_mat("BullRing", 0xb89648, roughness=0.28, metallic=0.90)

    bm = bmesh.new()
    # Thick neck + massive heavy blocky brow/skull
    add_cone(bm, 0.118, 0.102, 0.12, segs=10, pos=(0, 0.02, 0.04))
    add_box(bm, (0.24, 0.23, 0.21), pos=(0, -0.01, 0.175), bevel=0.042)
    # Heavy furrowed forehead ridge
    add_box(bm, (0.25, 0.12, 0.075), pos=(0, -0.085, 0.235), rot=(0.15, 0, 0), bevel=0.02)
    # Side bovine ears
    for s in (-1, 1):
        add_cone(bm, 0.045, 0.012, 0.115, segs=6, pos=(s * 0.165, 0.01, 0.215), rot=(0.0, s * 1.42, 0.22 * s))
    objs.append(create_mesh_obj("BullSkull", bm, m_hide, smooth=True, sharp_angle_deg=35))

    # Broad square muzzle
    bm_sn = bmesh.new()
    add_box(bm_sn, (0.145, 0.135, 0.105), pos=(0, -0.155, 0.112), rot=(0.10, 0, 0), bevel=0.026)
    objs.append(create_mesh_obj("BullSnout", bm_sn, m_snout, smooth=True, sharp_angle_deg=42))

    # Thick curved ivory horns
    bm_h = bmesh.new()
    for s in (-1, 1):
        pts = [
            (s * 0.095, 0.0, 0.245),
            (s * 0.175, -0.025, 0.255),
            (s * 0.235, -0.065, 0.295),
            (s * 0.255, -0.085, 0.370),
            (s * 0.235, -0.080, 0.435),
        ]
        rads = [0.042, 0.036, 0.028, 0.018, 0.005]
        add_tube(bm_h, pts, rads, segs=8)
    objs.append(create_mesh_obj("BullHorns", bm_h, m_horn, smooth=True, sharp_angle_deg=45))

    # Heavy brass nose ring
    bm_r = bmesh.new()
    add_torus(bm_r, 0.038, 0.009, maj_seg=14, min_seg=7, pos=(0, -0.222, 0.082), rot=(math.radians(78), 0, 0))
    objs.append(create_mesh_obj("BullNoseRing", bm_r, m_ring, smooth=True, sharp_angle_deg=180))

    add_eyes(objs, x_off=0.068, y_fwd=-0.122, z_h=0.190, radius=0.020, iris_hex=0xd88830, brow_hex=0x1b1c1e, brow_tilt=0.28)
    export_glb("char_bull_head.glb", objs)

    # --- TORSO ---
    clear_scene()
    objs = []
    m_coat = make_mat("BullCoat", 0x3b332c, roughness=0.88)
    m_inner = make_mat("BullInner", 0x1e1d1d, roughness=0.90)

    bm_t = bmesh.new()
    # Massive hunched trench-coat torso
    add_cone(bm_t, 0.225, 0.305, 0.48, segs=10, pos=(0, 0.015, 0.24))
    for s in (-1, 1):
        add_ellipsoid(bm_t, (0.115, 0.12, 0.105), pos=(s * 0.285, 0.015, 0.415), segs=8, rings=6)
        # Wide heavy trench lapels
        add_box(bm_t, (0.11, 0.042, 0.24), pos=(s * 0.125, -0.185, 0.365), rot=(-0.18, s * 0.22, -s * 0.16), bevel=0.01)
    # High upturned collar
    add_cone(bm_t, 0.165, 0.185, 0.12, segs=10, pos=(0, 0.04, 0.48))
    objs.append(create_mesh_obj("BullCoat", bm_t, m_coat, smooth=True, sharp_angle_deg=36))

    bm_i = bmesh.new()
    add_box(bm_i, (0.19, 0.08, 0.38), pos=(0, -0.155, 0.27), bevel=0.015)
    objs.append(create_mesh_obj("BullInner", bm_i, m_inner, smooth=True))
    export_glb("char_bull_torso.glb", objs)


# ===========================================================================
# 3. UNDERTAKER HOUND (char_hound_head.glb & char_hound_torso.glb)
# ===========================================================================
def build_hound():
    # --- HEAD ---
    clear_scene()
    objs = []
    m_tan = make_mat("HoundTan", 0x8f6746, roughness=0.76)
    m_cream = make_mat("HoundCream", 0xc8b296, roughness=0.80)
    m_ear = make_mat("HoundEar", 0x69452c, roughness=0.82)
    m_nose = make_mat("HoundNose", 0x1a1716, roughness=0.30)
    m_pipe = make_mat("HoundPipe", 0x452615, roughness=0.42)
    m_stem = make_mat("HoundStem", 0x161414, roughness=0.35)

    bm = bmesh.new()
    # Slender gaunt neck & elongated skull
    add_cone(bm, 0.072, 0.062, 0.125, segs=10, pos=(0, 0.01, 0.045))
    add_ellipsoid(bm, (0.105, 0.138, 0.132), pos=(0, 0.0, 0.185), segs=12, rings=8)
    objs.append(create_mesh_obj("HoundSkull", bm, m_tan, smooth=True, sharp_angle_deg=38))

    # Elongated angular muzzle + jowls
    bm_m = bmesh.new()
    add_box(bm_m, (0.095, 0.165, 0.098), pos=(0, -0.145, 0.135), rot=(0.08, 0, 0), bevel=0.022)
    for s in (-1, 1):
        add_ellipsoid(bm_m, (0.036, 0.062, 0.048), pos=(s * 0.038, -0.155, 0.098), segs=8, rings=6)
    objs.append(create_mesh_obj("HoundMuzzle", bm_m, m_cream, smooth=True, sharp_angle_deg=42))

    # Long drooping bloodhound ears
    bm_e = bmesh.new()
    for s in (-1, 1):
        add_box(bm_e, (0.032, 0.092, 0.225), pos=(s * 0.118, 0.005, 0.115), rot=(0.06, -s * 0.18, s * 0.12), bevel=0.011)
    objs.append(create_mesh_obj("HoundEars", bm_e, m_ear, smooth=True, sharp_angle_deg=40))

    # Square dog nose
    bm_n = bmesh.new()
    add_box(bm_n, (0.052, 0.036, 0.036), pos=(0, -0.228, 0.155), bevel=0.010)
    objs.append(create_mesh_obj("HoundNose", bm_n, m_nose, smooth=True))

    # Wooden tobacco pipe in right corner of mouth
    bm_ps = bmesh.new()
    add_tube(bm_ps, [(-0.032, -0.175, 0.098), (-0.068, -0.225, 0.082), (-0.085, -0.255, 0.072)], [0.008, 0.009, 0.011], segs=6)
    objs.append(create_mesh_obj("HoundPipeStem", bm_ps, m_stem, smooth=True))

    bm_pb = bmesh.new()
    add_cone(bm_pb, 0.018, 0.026, 0.052, segs=8, pos=(-0.092, -0.268, 0.088), rot=(0.15, 0.15, 0))
    objs.append(create_mesh_obj("HoundPipeBowl", bm_pb, m_pipe, smooth=True))

    add_eyes(objs, x_off=0.048, y_fwd=-0.105, z_h=0.205, radius=0.020, iris_hex=0x9c8b68, brow_hex=0x5c3e26, brow_tilt=-0.12)
    export_glb("char_hound_head.glb", objs)

    # --- TORSO ---
    clear_scene()
    objs = []
    m_suit = make_mat("HoundSuit", 0x354434, roughness=0.82)
    m_vest = make_mat("HoundVest", 0x2b382a, roughness=0.84)
    m_shirt = make_mat("HoundShirt", 0xd2c7b2, roughness=0.86)
    m_tie = make_mat("HoundTie", 0x1d1f1e, roughness=0.72)

    bm_t = bmesh.new()
    add_cone(bm_t, 0.175, 0.242, 0.45, segs=10, pos=(0, 0.01, 0.225))
    for s in (-1, 1):
        add_ellipsoid(bm_t, (0.088, 0.095, 0.082), pos=(s * 0.232, 0.01, 0.395), segs=8, rings=6)
        add_box(bm_t, (0.078, 0.028, 0.22), pos=(s * 0.085, -0.152, 0.35), rot=(-0.20, s * 0.20, -s * 0.12), bevel=0.006)
    add_cone(bm_t, 0.11, 0.118, 0.075, segs=10, pos=(0, 0.025, 0.445))
    objs.append(create_mesh_obj("HoundSuit", bm_t, m_suit, smooth=True, sharp_angle_deg=38))

    bm_v = bmesh.new()
    add_box(bm_v, (0.145, 0.055, 0.28), pos=(0, -0.135, 0.21), bevel=0.008)
    objs.append(create_mesh_obj("HoundVest", bm_v, m_vest, smooth=True))

    bm_sh = bmesh.new()
    add_box(bm_sh, (0.115, 0.055, 0.14), pos=(0, -0.128, 0.39), bevel=0.008)
    objs.append(create_mesh_obj("HoundShirt", bm_sh, m_shirt, smooth=True))

    bm_ti = bmesh.new()
    add_box(bm_ti, (0.036, 0.022, 0.19), pos=(0, -0.162, 0.305), rot=(0, 0, 0.06), bevel=0.005)
    objs.append(create_mesh_obj("HoundTie", bm_ti, m_tie, smooth=True))
    export_glb("char_hound_torso.glb", objs)


# ===========================================================================
# 4. BARFLY BOAR (char_boar_head.glb & char_boar_torso.glb)
# ===========================================================================
def build_boar():
    # --- HEAD ---
    clear_scene()
    objs = []
    m_skin = make_mat("BoarSkin", 0x6e5344, roughness=0.82)
    m_snout = make_mat("BoarSnout", 0x9b6b64, roughness=0.58)
    m_hair = make_mat("BoarBristle", 0x2c2019, roughness=0.90)
    m_tusk = make_mat("BoarTusk", 0xddd0b4, roughness=0.38)

    bm = bmesh.new()
    add_cone(bm, 0.105, 0.095, 0.11, segs=10, pos=(0, 0.02, 0.04))
    add_ellipsoid(bm, (0.138, 0.142, 0.135), pos=(0, 0.0, 0.165), segs=12, rings=8)
    # Tapered rugged pig snout
    add_cone(bm, 0.088, 0.056, 0.14, segs=8, pos=(0, -0.155, 0.128), rot=(math.radians(92), 0, 0))
    # Pointed notched ears
    for s in (-1, 1):
        add_cone(bm, 0.044, 0.008, 0.125, segs=6, pos=(s * 0.105, 0.015, 0.285), rot=(0.15, s * 0.42, -s * 0.18))
    objs.append(create_mesh_obj("BoarSkull", bm, m_skin, smooth=True, sharp_angle_deg=35))

    # Flat snout disc
    bm_sn = bmesh.new()
    add_cone(bm_sn, 0.056, 0.054, 0.026, segs=10, pos=(0, -0.228, 0.126), rot=(math.radians(92), 0, 0))
    objs.append(create_mesh_obj("BoarSnoutDisc", bm_sn, m_snout, smooth=True))

    # Bristle mohawk crest ridge
    bm_h = bmesh.new()
    for i in range(4):
        add_cone(bm_h, 0.034, 0.008, 0.085 - i * 0.008, segs=5,
                 pos=(0, -0.02 + i * 0.042, 0.305 - i * 0.012), rot=(-0.38 - i * 0.1, 0, 0))
    objs.append(create_mesh_obj("BoarCrest", bm_h, m_hair, smooth=False))

    # Curved ivory lower tusks
    bm_tk = bmesh.new()
    for s in (-1, 1):
        pts = [
            (s * 0.058, -0.145, 0.095),
            (s * 0.095, -0.175, 0.105),
            (s * 0.108, -0.188, 0.155),
        ]
        add_tube(bm_tk, pts, [0.018, 0.013, 0.004], segs=6)
    objs.append(create_mesh_obj("BoarTusks", bm_tk, m_tusk, smooth=True, sharp_angle_deg=180))

    add_eyes(objs, x_off=0.058, y_fwd=-0.112, z_h=0.185, radius=0.019, iris_hex=0xd99e46, brow_hex=0x38251c, brow_tilt=0.30)
    export_glb("char_boar_head.glb", objs)

    # --- TORSO ---
    clear_scene()
    objs = []
    m_vest = make_mat("BoarVest", 0x622428, roughness=0.80)
    m_shirt = make_mat("BoarShirt", 0xcfc4b0, roughness=0.88)
    m_strap = make_mat("BoarStrap", 0x3b281e, roughness=0.52)
    m_brass = make_mat("BoarBrass", 0xb89348, roughness=0.30, metallic=0.85)

    bm_v = bmesh.new()
    add_cone(bm_v, 0.215, 0.255, 0.42, segs=10, pos=(0, 0.01, 0.21))
    objs.append(create_mesh_obj("BoarWaistcoat", bm_v, m_vest, smooth=True, sharp_angle_deg=38))

    bm_sh = bmesh.new()
    # Rolled white shirt shoulders & open collar
    for s in (-1, 1):
        add_ellipsoid(bm_sh, (0.095, 0.095, 0.088), pos=(s * 0.245, 0.01, 0.37), segs=8, rings=6)
    add_box(bm_sh, (0.135, 0.065, 0.14), pos=(0, -0.145, 0.375), bevel=0.01)
    add_cone(bm_sh, 0.125, 0.132, 0.065, segs=10, pos=(0, 0.015, 0.435))
    objs.append(create_mesh_obj("BoarShirt", bm_sh, m_shirt, smooth=True))

    bm_st = bmesh.new()
    for s in (-1, 1):
        add_box(bm_st, (0.032, 0.018, 0.39), pos=(s * 0.115, -0.165, 0.22), rot=(-0.10, 0, 0), bevel=0.004)
        add_box(bm_st, (0.032, 0.018, 0.24), pos=(s * 0.075, 0.168, 0.30), rot=(0.12, s * 0.32, 0), bevel=0.004)
    add_box(bm_st, (0.038, 0.018, 0.18), pos=(0, 0.172, 0.12), bevel=0.004)
    objs.append(create_mesh_obj("BoarSuspenders", bm_st, m_strap, smooth=False))

    bm_b = bmesh.new()
    for z in (0.14, 0.22, 0.30):
        add_ellipsoid(bm_b, (0.012, 0.008, 0.012), pos=(0, -0.185, z), segs=6, rings=5)
    objs.append(create_mesh_obj("BoarButtons", bm_b, m_brass, smooth=False))
    export_glb("char_boar_torso.glb", objs)


# ===========================================================================
# 5. ARTICULATED ARMS + HERO 6-SHOT REVOLVER (body + rotatable cylinder)
# ===========================================================================
def build_arms_and_revolver():
    # --- CARD ARM (Left forearm + gloved hand, pivot at elbow/shoulder origin) ---
    clear_scene()
    objs = []
    m_sleeve = make_mat("ArmSleeve", 0x2a2725, roughness=0.84)
    m_cuff = make_mat("ArmCuff", 0xc8beaa, roughness=0.86)
    m_glove = make_mat("ArmGlove", 0x35261e, roughness=0.54, metallic=0.04)

    bm_s = bmesh.new()
    add_cone(bm_s, 0.062, 0.048, 0.34, segs=8, pos=(0, -0.17, 0), rot=(math.radians(90), 0, 0))
    objs.append(create_mesh_obj("CardArmSleeve", bm_s, m_sleeve, smooth=True))
    bm_c = bmesh.new()
    add_cone(bm_c, 0.047, 0.045, 0.032, segs=8, pos=(0, -0.35, 0), rot=(math.radians(90), 0, 0))
    objs.append(create_mesh_obj("CardArmCuff", bm_c, m_cuff, smooth=True))
    bm_g = bmesh.new()
    add_box(bm_g, (0.088, 0.105, 0.036), pos=(0, -0.415, 0), bevel=0.010)
    # 4 curved fingers + thumb
    for i in range(4):
        add_box(bm_g, (0.017, 0.065, 0.018), pos=(-0.030 + i * 0.020, -0.485, -0.004), rot=(-0.16, 0, 0), bevel=0.004)
    add_box(bm_g, (0.020, 0.055, 0.020), pos=(0.052, -0.425, 0.008), rot=(0, 0, -0.45), bevel=0.005)
    objs.append(create_mesh_obj("CardArmGlove", bm_g, m_glove, smooth=True))
    export_glb("char_arm_card.glb", objs)

    # --- GUN ARM (Right forearm + gripping gloved hand) ---
    clear_scene()
    objs = []
    m_sleeve = make_mat("ArmSleeve", 0x2a2725, roughness=0.84)
    m_cuff = make_mat("ArmCuff", 0xc8beaa, roughness=0.86)
    m_glove = make_mat("ArmGlove", 0x35261e, roughness=0.54, metallic=0.04)

    bm_s = bmesh.new()
    add_cone(bm_s, 0.062, 0.048, 0.34, segs=8, pos=(0, -0.17, 0), rot=(math.radians(90), 0, 0))
    objs.append(create_mesh_obj("GunArmSleeve", bm_s, m_sleeve, smooth=True))
    bm_c = bmesh.new()
    add_cone(bm_c, 0.047, 0.045, 0.032, segs=8, pos=(0, -0.35, 0), rot=(math.radians(90), 0, 0))
    objs.append(create_mesh_obj("GunArmCuff", bm_c, m_cuff, smooth=True))
    bm_g = bmesh.new()
    add_box(bm_g, (0.072, 0.095, 0.068), pos=(0, -0.415, -0.01), bevel=0.014)
    objs.append(create_mesh_obj("GunArmGlove", bm_g, m_glove, smooth=True))
    export_glb("char_arm_gun.glb", objs)

    # --- REVOLVER BODY (Pivot at grip center; barrel points along -Y, up is +Z) ---
    clear_scene()
    objs = []
    m_steel = make_mat("GunSteel", 0x394048, roughness=0.28, metallic=0.90)
    m_dark_steel = make_mat("GunDarkSteel", 0x22262b, roughness=0.36, metallic=0.86)
    m_walnut = make_mat("GunWalnut", 0x5c361e, roughness=0.50)
    m_brass = make_mat("GunBrass", 0xb89348, roughness=0.30, metallic=0.88)

    bm_st = bmesh.new()
    # Top strap + rear sight + frame back & bottom (leaving open window for cylinder at y=-0.065, z=0.072)
    add_box(bm_st, (0.026, 0.115, 0.016), pos=(0, -0.068, 0.112), bevel=0.003)  # top strap
    add_box(bm_st, (0.028, 0.038, 0.088), pos=(0, -0.015, 0.068), bevel=0.004)  # recoil shield/rear frame
    add_box(bm_st, (0.024, 0.092, 0.022), pos=(0, -0.068, 0.032), bevel=0.003)  # bottom frame
    add_box(bm_st, (0.026, 0.024, 0.082), pos=(0, -0.118, 0.072), bevel=0.003)  # front frame pillar
    # Long octagonal barrel pointing -Y
    add_cone(bm_st, 0.014, 0.012, 0.195, segs=8, pos=(0, -0.222, 0.092), rot=(math.radians(90), 0, 0))
    # Under-barrel ejector rod housing
    add_cone(bm_st, 0.007, 0.006, 0.125, segs=6, pos=(0, -0.185, 0.068), rot=(math.radians(90), 0, 0))
    # Front blade sight
    add_box(bm_st, (0.006, 0.022, 0.018), pos=(0, -0.305, 0.106), bevel=0.001)
    # Trigger guard & curved hammer
    add_torus(bm_st, 0.024, 0.0045, maj_seg=12, min_seg=6, pos=(0, -0.062, 0.014), rot=(0, math.radians(90), 0))
    add_box(bm_st, (0.010, 0.034, 0.022), pos=(0, 0.008, 0.112), rot=(0.45, 0, 0), bevel=0.003)
    objs.append(create_mesh_obj("RevolverFrame", bm_st, m_steel, smooth=True, sharp_angle_deg=34))

    # Bore hole & trigger
    bm_ds = bmesh.new()
    add_box(bm_ds, (0.007, 0.012, 0.026), pos=(0, -0.056, 0.016), rot=(-0.25, 0, 0))
    objs.append(create_mesh_obj("RevolverTrigger", bm_ds, m_dark_steel, smooth=False))

    # Ergonomic walnut grip
    bm_w = bmesh.new()
    add_box(bm_w, (0.034, 0.056, 0.125), pos=(0, 0.028, -0.018), rot=(-0.34, 0, 0), bevel=0.010)
    objs.append(create_mesh_obj("RevolverGrip", bm_w, m_walnut, smooth=True, sharp_angle_deg=45))

    bm_br = bmesh.new()
    for s in (-1, 1):
        add_ellipsoid(bm_br, (0.006, 0.006, 0.006), pos=(s * 0.017, 0.026, -0.022), segs=6, rings=4)
    objs.append(create_mesh_obj("RevolverScrew", bm_br, m_brass, smooth=False))
    export_glb("revolver_body.glb", objs)

    # --- REVOLVER CYLINDER (Independent rotatable fluted 6-chamber cylinder, axis along Y -> glTF Z) ---
    clear_scene()
    objs = []
    m_cyl = make_mat("GunCyl", 0x454e58, roughness=0.22, metallic=0.94)
    m_hole = make_mat("GunChamber", 0x151618, roughness=0.65, metallic=0.50)

    bm_c = bmesh.new()
    add_cone(bm_c, 0.027, 0.027, 0.068, segs=12, pos=(0, 0, 0), rot=(math.radians(90), 0, 0))
    # 6 flute ribs around cylinder
    for i in range(6):
        a = i * math.pi / 3.0
        add_box(bm_c, (0.007, 0.066, 0.007), pos=(math.cos(a) * 0.026, 0, math.sin(a) * 0.026), rot=(0, a, 0), bevel=0.001)
    objs.append(create_mesh_obj("RevolverCylinder", bm_c, m_cyl, smooth=True, sharp_angle_deg=35))

    bm_ch = bmesh.new()
    for i in range(6):
        a = (i + 0.5) * math.pi / 3.0
        add_cone(bm_ch, 0.0072, 0.0072, 0.070, segs=6, pos=(math.cos(a) * 0.016, 0, math.sin(a) * 0.016), rot=(math.radians(90), 0, 0))
    objs.append(create_mesh_obj("RevolverChambers", bm_ch, m_hole, smooth=False))
    export_glb("revolver_cyl.glb", objs)


# ===========================================================================
# 6. OCTAGONAL POKER TABLE & VINTAGE HIGH-BACK CHAIR
# ===========================================================================
def build_table_and_chair():
    # --- OCTAGONAL TABLE (Height = 0.78m, Outer radius = 0.96m) ---
    clear_scene()
    objs = []
    # tex_tag=1 -> felt_albedo.webp, tex_tag=2 -> wood_albedo.webp
    m_felt = make_mat("TableFelt", 0x2d543c, roughness=0.92, tex_tag=1)
    m_wood = make_mat("TableWood", 0x543622, roughness=0.56, tex_tag=2)
    m_brass = make_mat("TableBrass", 0xb89044, roughness=0.28, metallic=0.88)

    # Felt octagonal center (slight recess at z = 0.772)
    bm_f = bmesh.new()
    add_cone(bm_f, 0.81, 0.81, 0.04, segs=8, pos=(0, 0, 0.752), rot=(0, 0, math.pi / 8.0))
    obj_f = create_mesh_obj("TableFelt", bm_f, m_felt, smooth=False)
    box_uv_project(obj_f, scale=0.62)
    objs.append(obj_f)

    # Thick octagonal wooden rim + turned pedestal + 4 splayed feet
    bm_w = bmesh.new()
    for i in range(8):
        a = i * math.pi / 4.0
        cx, cy = math.cos(a) * 0.875, math.sin(a) * 0.875
        add_box(bm_w, (0.165, 0.755, 0.092), pos=(cx, cy, 0.758), rot=(0, 0, a), bevel=0.014)
    # Under-apron + central carved pedestal
    add_cone(bm_w, 0.76, 0.84, 0.08, segs=8, pos=(0, 0, 0.69), rot=(0, 0, math.pi / 8.0))
    add_cone(bm_w, 0.16, 0.22, 0.22, segs=10, pos=(0, 0, 0.56))
    add_cone(bm_w, 0.22, 0.15, 0.24, segs=10, pos=(0, 0, 0.34))
    add_cone(bm_w, 0.24, 0.19, 0.16, segs=10, pos=(0, 0, 0.16))
    for i in range(4):
        a = i * math.pi / 2.0 + math.pi / 4.0
        add_box(bm_w, (0.48, 0.11, 0.11), pos=(math.cos(a) * 0.32, math.sin(a) * 0.32, 0.06), rot=(0, 0.14, a), bevel=0.015)
    obj_w = create_mesh_obj("TableWood", bm_w, m_wood, smooth=True, sharp_angle_deg=35)
    box_uv_project(obj_w, scale=0.8)
    objs.append(obj_w)

    # 8 brass corner rivets on top rail + 8 side apron rivets
    bm_br = bmesh.new()
    for i in range(8):
        a = i * math.pi / 4.0 + math.pi / 8.0
        add_ellipsoid(bm_br, (0.018, 0.018, 0.012), pos=(math.cos(a) * 0.905, math.sin(a) * 0.905, 0.806), segs=7, rings=5)
        add_ellipsoid(bm_br, (0.016, 0.016, 0.016), pos=(math.cos(a) * 0.955, math.sin(a) * 0.955, 0.758), segs=7, rings=5)
    objs.append(create_mesh_obj("TableRivets", bm_br, m_brass, smooth=True, sharp_angle_deg=180))
    export_glb("table.glb", objs)

    # --- VINTAGE TAVERN CHAIR ---
    clear_scene()
    objs = []
    m_wood = make_mat("ChairWood", 0x4b2f1d, roughness=0.58, tex_tag=2)
    m_leather = make_mat("ChairLeather", 0x522a1e, roughness=0.48)
    m_brass = make_mat("ChairBrass", 0xb89044, roughness=0.30, metallic=0.86)

    bm_w = bmesh.new()
    # 4 legs
    for sx in (-1, 1):
        for sy in (-1, 1):
            h = 1.08 if sy > 0 else 0.45
            add_box(bm_w, (0.048, 0.048, h), pos=(sx * 0.215, sy * 0.215, h * 0.5), bevel=0.006)
    # Seat frame & stretchers & arched top rail
    add_box(bm_w, (0.48, 0.48, 0.055), pos=(0, 0, 0.44), bevel=0.008)
    add_box(bm_w, (0.46, 0.055, 0.075), pos=(0, 0.215, 1.06), bevel=0.010)
    add_box(bm_w, (0.42, 0.04, 0.04), pos=(0, 0.215, 0.56), bevel=0.005)
    for sx in (-1, 1):
        add_box(bm_w, (0.032, 0.42, 0.034), pos=(sx * 0.215, 0, 0.18), bevel=0.004)
    obj_cw = create_mesh_obj("ChairWood", bm_w, m_wood, smooth=True, sharp_angle_deg=36)
    box_uv_project(obj_cw, scale=1.2)
    objs.append(obj_cw)

    bm_l = bmesh.new()
    add_box(bm_l, (0.44, 0.44, 0.055), pos=(0, 0, 0.485), bevel=0.016)
    add_box(bm_l, (0.37, 0.055, 0.44), pos=(0, 0.195, 0.80), bevel=0.016)
    objs.append(create_mesh_obj("ChairLeather", bm_l, m_leather, smooth=True, sharp_angle_deg=45))

    bm_br = bmesh.new()
    for i in range(5):
        add_ellipsoid(bm_br, (0.009, 0.009, 0.009), pos=(-0.16 + i * 0.08, -0.222, 0.478), segs=6, rings=4)
    objs.append(create_mesh_obj("ChairStuds", bm_br, m_brass, smooth=False))
    export_glb("chair.glb", objs)


# ===========================================================================
# 7. INDUSTRIAL ENAMEL LAMP & TABLETOP PROPS (glass, ashtray, card)
# ===========================================================================
def build_lamp_and_props():
    # --- PENDANT LAMP (Pivot at ceiling mount z = 0, hangs down to z = -1.05m) ---
    clear_scene()
    objs = []
    m_enamel = make_mat("LampEnamel", 0x264833, roughness=0.40, metallic=0.25)
    m_inner = make_mat("LampInner", 0xdccaa4, roughness=0.45, emissive=0.35)
    m_brass = make_mat("LampBrass", 0xa88642, roughness=0.30, metallic=0.86)
    m_chain = make_mat("LampChain", 0x2a2c2e, roughness=0.45, metallic=0.80)
    m_bulb = make_mat("LampBulb", 0xffd28a, roughness=0.10, emissive=1.0)

    bm_ch = bmesh.new()
    add_cone(bm_ch, 0.012, 0.012, 0.68, segs=6, pos=(0, 0, -0.34))
    objs.append(create_mesh_obj("LampChain", bm_ch, m_chain, smooth=False))

    bm_br = bmesh.new()
    add_cone(bm_br, 0.048, 0.036, 0.11, segs=10, pos=(0, 0, -0.71))
    add_box(bm_br, (0.055, 0.014, 0.014), pos=(0.045, 0, -0.71))  # rotary switch key
    objs.append(create_mesh_obj("LampSocket", bm_br, m_brass, smooth=True))

    bm_en = bmesh.new()
    add_cone(bm_en, 0.295, 0.055, 0.215, segs=16, pos=(0, 0, -0.87), cap=False)
    # Rolled rim torus
    add_torus(bm_en, 0.295, 0.009, maj_seg=16, min_seg=6, pos=(0, 0, -0.978))
    objs.append(create_mesh_obj("LampShadeOuter", bm_en, m_enamel, smooth=True, sharp_angle_deg=42))

    bm_in = bmesh.new()
    add_cone(bm_in, 0.282, 0.048, 0.205, segs=16, pos=(0, 0, -0.875), cap=False)
    # Invert normals for inside reflection
    bmesh.ops.reverse_faces(bm_in, faces=bm_in.faces)
    objs.append(create_mesh_obj("LampShadeInner", bm_in, m_inner, smooth=True, sharp_angle_deg=45))

    bm_bu = bmesh.new()
    add_ellipsoid(bm_bu, (0.046, 0.046, 0.062), pos=(0, 0, -0.965), segs=10, rings=7)
    objs.append(create_mesh_obj("LampBulb", bm_bu, m_bulb, smooth=True, sharp_angle_deg=180))
    export_glb("lamp.glb", objs)

    # --- WHISKY GLASS ---
    clear_scene()
    objs = []
    m_glass = make_mat("GlassCrystal", 0x9aa4a8, roughness=0.12, metallic=0.15)
    m_whisky = make_mat("GlassWhisky", 0xb86214, roughness=0.14, emissive=0.08)
    m_ice = make_mat("GlassIce", 0xdbe6ea, roughness=0.18)

    bm_g = bmesh.new()
    add_cone(bm_g, 0.042, 0.048, 0.095, segs=10, pos=(0, 0, 0.0475))
    objs.append(create_mesh_obj("WhiskyGlass", bm_g, m_glass, smooth=False))
    bm_w = bmesh.new()
    add_cone(bm_w, 0.039, 0.042, 0.042, segs=10, pos=(0, 0, 0.032))
    objs.append(create_mesh_obj("WhiskyLiquid", bm_w, m_whisky, smooth=True))
    bm_ic = bmesh.new()
    add_box(bm_ic, (0.026, 0.026, 0.026), pos=(0.005, 0.004, 0.048), rot=(0.25, 0.35, 0.4), bevel=0.004)
    objs.append(create_mesh_obj("WhiskyIce", bm_ic, m_ice, smooth=True))
    export_glb("glass.glb", objs)

    # --- HAMMERED BRASS ASHTRAY + CIGARETTE ---
    clear_scene()
    objs = []
    m_brass = make_mat("AshtrayBrass", 0x9e7d3a, roughness=0.34, metallic=0.86)
    m_ash = make_mat("AshtrayAsh", 0x3b3835, roughness=0.95)
    m_cig = make_mat("CigPaper", 0xdad2c4, roughness=0.85)
    m_filter = make_mat("CigFilter", 0xb87434, roughness=0.82)
    m_ember = make_mat("CigEmber", 0xff4c18, roughness=0.30, emissive=0.95)

    bm_a = bmesh.new()
    add_cone(bm_a, 0.068, 0.072, 0.026, segs=14, pos=(0, 0, 0.013))
    add_torus(bm_a, 0.066, 0.011, maj_seg=14, min_seg=6, pos=(0, 0, 0.026))
    objs.append(create_mesh_obj("AshtrayBowl", bm_a, m_brass, smooth=True, sharp_angle_deg=40))

    bm_as = bmesh.new()
    add_cone(bm_as, 0.056, 0.056, 0.006, segs=12, pos=(0, 0, 0.022))
    objs.append(create_mesh_obj("AshtrayBed", bm_as, m_ash, smooth=False))

    bm_cg = bmesh.new()
    add_cone(bm_cg, 0.0045, 0.0045, 0.056, segs=6, pos=(0.018, 0, 0.036), rot=(0, math.radians(78), 0))
    objs.append(create_mesh_obj("CigPaper", bm_cg, m_cig, smooth=True))
    bm_fl = bmesh.new()
    add_cone(bm_fl, 0.0046, 0.0046, 0.024, segs=6, pos=(0.057, 0, 0.044), rot=(0, math.radians(78), 0))
    objs.append(create_mesh_obj("CigFilter", bm_fl, m_filter, smooth=True))
    bm_em = bmesh.new()
    add_ellipsoid(bm_em, (0.0055, 0.0055, 0.0055), pos=(-0.012, 0, 0.030), segs=6, rings=4)
    objs.append(create_mesh_obj("CigEmber", bm_em, m_ember, smooth=True))
    export_glb("ashtray.glb", objs)

    # --- SUBTLY ARCHED PLAYING CARD (tex_tag=3 -> cards_atlas front, tex_tag=4 -> cards_atlas back) ---
    clear_scene()
    objs = []
    m_front = make_mat("CardFront", 0xffffff, roughness=0.72, tex_tag=3)
    m_back = make_mat("CardBack", 0xffffff, roughness=0.74, tex_tag=4)

    w, h, arch = 0.094, 0.136, 0.0045
    segs_y = 4

    def build_card_side(name, mat, z_off, flip):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        rows = []
        for iy in range(segs_y + 1):
            v = iy / segs_y
            y = (v - 0.5) * h
            dz = math.sin(v * math.pi) * arch
            v0 = bm.verts.new((-w * 0.5, y, z_off + dz))
            v1 = bm.verts.new((w * 0.5, y, z_off + dz))
            rows.append((v0, v1, v))
        for iy in range(segs_y):
            a0, a1, va = rows[iy]
            b0, b1, vb = rows[iy + 1]
            if not flip:
                f = bm.faces.new((a0, a1, b1, b0))
                uvs = [(0, va), (1, va), (1, vb), (0, vb)]
            else:
                f = bm.faces.new((a1, a0, b0, b1))
                uvs = [(0, va), (1, va), (1, vb), (0, vb)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
        return create_mesh_obj(name, bm, mat, smooth=True, sharp_angle_deg=180)

    objs.append(build_card_side("CardFront", m_front, 0.0012, False))
    objs.append(build_card_side("CardBack", m_back, -0.0012, True))
    export_glb("card.glb", objs)


# ===========================================================================
# 8. 360-DEGREE DARK NOIR TAVERN ROOM SHELL (tavern_room.glb)
# ===========================================================================
def build_tavern_room():
    clear_scene()
    objs = []
    m_floor = make_mat("RoomFloor", 0x2c1f16, roughness=0.76, tex_tag=2)
    m_wall = make_mat("RoomWall", 0x26221e, roughness=0.92)
    m_wainscot = make_mat("RoomWainscot", 0x352418, roughness=0.72, tex_tag=2)
    m_beam = make_mat("RoomBeam", 0x251810, roughness=0.78, tex_tag=2)
    m_booth = make_mat("RoomBooth", 0x422019, roughness=0.58)
    m_barrel = make_mat("RoomBarrel", 0x4c301c, roughness=0.72)
    m_hoop = make_mat("RoomHoop", 0x1c1e20, roughness=0.42, metallic=0.80)
    m_win = make_mat("RoomWindow", 0x1b3348, roughness=0.18, emissive=0.45)
    m_neon = make_mat("RoomNeon", 0xd82824, roughness=0.20, emissive=0.95)
    m_bottle = make_mat("RoomBottle", 0x2a452c, roughness=0.18, metallic=0.10)

    W, D, H = 6.8, 6.2, 3.25

    # Floor + Ceiling
    bm_fl = bmesh.new()
    add_box(bm_fl, (W, D, 0.12), pos=(0, 0, -0.06))
    obj_fl = create_mesh_obj("TavernFloor", bm_fl, m_floor, smooth=False)
    box_uv_project(obj_fl, scale=0.45)
    objs.append(obj_fl)

    # Outer walls (4 sides + ceiling slab)
    bm_wl = bmesh.new()
    add_box(bm_wl, (W, 0.16, H), pos=(0, -D / 2, H / 2))   # Back wall (-Y in Blender -> +Z/rear)
    add_box(bm_wl, (W, 0.16, H), pos=(0, D / 2, H / 2))    # Front wall
    add_box(bm_wl, (0.16, D, H), pos=(-W / 2, 0, H / 2))   # Left wall (-X: window side)
    add_box(bm_wl, (0.16, D, H), pos=(W / 2, 0, H / 2))    # Right wall (+X: bar side)
    add_box(bm_wl, (W, D, 0.14), pos=(0, 0, H + 0.05))     # Ceiling
    objs.append(create_mesh_obj("TavernWalls", bm_wl, m_wall, smooth=False))

    # Lower wood wainscoting around all 4 walls
    bm_ws = bmesh.new()
    wh = 1.15
    add_box(bm_ws, (W - 0.18, 0.08, wh), pos=(0, -D / 2 + 0.10, wh / 2))
    add_box(bm_ws, (W - 0.18, 0.08, wh), pos=(0, D / 2 - 0.10, wh / 2))
    add_box(bm_ws, (0.08, D - 0.18, wh), pos=(-W / 2 + 0.10, 0, wh / 2))
    add_box(bm_ws, (0.08, D - 0.18, wh), pos=(W / 2 - 0.10, 0, wh / 2))
    obj_ws = create_mesh_obj("TavernWainscot", bm_ws, m_wainscot, smooth=False)
    box_uv_project(obj_ws, scale=0.6)
    objs.append(obj_ws)

    # Heavy timber columns & ceiling beams + right bar counter
    bm_bm = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 0, 1):
            add_box(bm_bm, (0.24, 0.24, H), pos=(sx * (W / 2 - 0.22), sy * (D / 2 - 0.24), H / 2))
    for sy in (-1.9, 0.0, 1.9):
        add_box(bm_bm, (W - 0.2, 0.24, 0.24), pos=(0, sy, H - 0.14))
    for sx in (-1.8, 1.8):
        add_box(bm_bm, (0.22, D - 0.2, 0.22), pos=(sx, 0, H - 0.16))
    # Right side bar counter & bottle shelves
    add_box(bm_bm, (0.62, 3.4, 1.06), pos=(W / 2 - 1.18, 0.0, 0.53), bevel=0.02)
    add_box(bm_bm, (0.76, 3.55, 0.08), pos=(W / 2 - 1.18, 0.0, 1.08), bevel=0.015)
    for sz in (1.35, 1.80, 2.25):
        add_box(bm_bm, (0.26, 2.8, 0.06), pos=(W / 2 - 0.24, 0.0, sz))
    # 3 bar stools
    for sy in (-0.95, 0.0, 0.95):
        add_cone(bm_bm, 0.16, 0.17, 0.06, segs=8, pos=(W / 2 - 1.72, sy, 0.72))
        add_cone(bm_bm, 0.05, 0.04, 0.70, segs=6, pos=(W / 2 - 1.72, sy, 0.35))
    obj_bm = create_mesh_obj("TavernTimber", bm_bm, m_beam, smooth=False)
    box_uv_project(obj_bm, scale=0.5)
    objs.append(obj_bm)

    # Rear tufted leather booth (-Y wall)
    bm_bt = bmesh.new()
    add_box(bm_bt, (2.1, 0.65, 0.45), pos=(-0.4, -D / 2 + 0.48, 0.24), bevel=0.04)
    add_box(bm_bt, (2.1, 0.24, 0.92), pos=(-0.4, -D / 2 + 0.26, 0.72), bevel=0.05)
    objs.append(create_mesh_obj("TavernBooth", bm_bt, m_booth, smooth=True, sharp_angle_deg=45))

    # 3 stacked oak barrels in rear-right corner
    bm_ba = bmesh.new()
    bm_hp = bmesh.new()
    barrels = [(1.55, -D / 2 + 0.58, 0.42, (0, 0, 0)),
               (2.22, -D / 2 + 0.62, 0.42, (0, 0, 0)),
               (1.88, -D / 2 + 0.60, 1.08, (0, math.radians(90), 0.15))]
    for bx, by, bz, brot in barrels:
        add_cone(bm_ba, 0.28, 0.31, 0.42, segs=10, pos=(bx, by, bz - 0.21), rot=brot)
        add_cone(bm_ba, 0.31, 0.28, 0.42, segs=10, pos=(bx, by, bz + 0.21), rot=brot)
        add_torus(bm_hp, 0.305, 0.014, maj_seg=10, min_seg=5, pos=(bx, by, bz), rot=brot)
    objs.append(create_mesh_obj("TavernBarrels", bm_ba, m_barrel, smooth=True, sharp_angle_deg=40))
    objs.append(create_mesh_obj("TavernBarrelHoops", bm_hp, m_hoop, smooth=False))

    # Left rain-night glowing window (-X wall)
    bm_wn = bmesh.new()
    add_box(bm_wn, (0.06, 1.55, 1.25), pos=(-W / 2 + 0.14, -0.2, 1.92))
    objs.append(create_mesh_obj("TavernWindow", bm_wn, m_win, smooth=False))

    # Right bar crimson neon bar accent + bottle silhouettes
    bm_ne = bmesh.new()
    add_box(bm_ne, (0.05, 1.35, 0.05), pos=(W / 2 - 0.18, 0.0, 1.56))
    objs.append(create_mesh_obj("TavernNeon", bm_ne, m_neon, smooth=False))

    bm_bo = bmesh.new()
    for sz in (1.40, 1.85):
        for i in range(7):
            by = -1.05 + i * 0.35
            add_cone(bm_bo, 0.042, 0.036, 0.22, segs=6, pos=(W / 2 - 0.24, by, sz + 0.11))
            add_cone(bm_bo, 0.016, 0.014, 0.10, segs=6, pos=(W / 2 - 0.24, by, sz + 0.26))
    objs.append(create_mesh_obj("TavernBottles", bm_bo, m_bottle, smooth=True))

    export_glb("tavern_room.glb", objs)


if __name__ == "__main__":
    build_fox()
    build_bull()
    build_hound()
    build_boar()
    build_arms_and_revolver()
    build_table_and_chair()
    build_lamp_and_props()
    build_tavern_room()
    print("[Blender] All 17 dark-noir assets built successfully.")
