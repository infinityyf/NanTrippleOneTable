"""
Blender 5.3 High-Craft Dark-Noir Tavern Scene & Hero Furniture Rebuilder (v2)
Benchmarked directly against:
  - concept_scene_lighting_1797341149739.jpg
  - ref_4view_table_chair_1797346866058.jpg
  - ref_4view_lamp_props_1797346960493.jpg
  - ref_4view_tavern_room_1797346899464.jpg
Outputs clean UV-mapped GLBs to assets/models/ (scene & furniture; characters + revolver come from Meshy!).
Texture tags (__T<n>) map to WebGL2 bound Albedo + Normal texture pairs:
  T0 = solid PBR color
  T1 = boot/felt_albedo.webp + play/felt_nrm.webp
  T2 = boot/wood_albedo.webp + play/wood_nrm.webp
  T3 = boot/cards_atlas.webp (front)
  T4 = boot/cards_atlas.webp (back)
  T5 = play/wall_col.webp + play/wall_nrm.webp (soot-stained plaster/brick)
  T6 = play/leather_col.webp + play/leather_nrm.webp (tufted dark oxblood leather)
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
    full_name = f"{name}__T{tex_tag}__E{int(round(emissive * 100))}"
    if full_name in bpy.data.materials:
        return bpy.data.materials[full_name]
    mat = bpy.data.materials.new(name=full_name)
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


def create_obj(name, bm, mat, smooth=True, sharp_deg=40.0):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = smooth
    if smooth and sharp_deg < 179.0:
        mod = obj.modifiers.new("EdgeSplit", "EDGE_SPLIT")
        mod.split_angle = math.radians(sharp_deg)
        mod.use_edge_angle = True
    return obj


def add_box(bm, size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    if bevel > 0.0:
        edges = list({e for v in ret["verts"] for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    return ret["verts"]


def add_ellipsoid(bm, radii, pos=(0, 0, 0), rot=(0, 0, 0), segs=10, rings=7):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    return bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=m)["verts"]


def add_cone(bm, r1, r2, depth, segs=10, pos=(0, 0, 0), rot=(0, 0, 0), cap=True):
    m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    return bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=m)["verts"]


def add_torus(bm, maj_r, min_r, maj_seg=16, min_seg=6, pos=(0, 0, 0), rot=(0, 0, 0)):
    mat = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    rings = []
    for i in range(maj_seg):
        a = math.tau * i / maj_seg
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(min_seg):
            b = math.tau * j / min_seg
            r = maj_r + min_r * math.cos(b)
            ring.append(bm.verts.new(mat @ Vector((r * ca, r * sa, min_r * math.sin(b)))))
        rings.append(ring)
    for i in range(maj_seg):
        r0, r1 = rings[i], rings[(i + 1) % maj_seg]
        for j in range(min_seg):
            jn = (j + 1) % min_seg
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))


def box_uv(obj, scale=1.0):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv = mesh.uv_layers.active.data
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
            uv[li].uv = (u, w)


def export_glb(filename, objs):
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
    print(f"[SceneV2] Exported {filename} ({os.path.getsize(path)}B)")


# ===========================================================================
# 1. OCTAGONAL DEEP-MOSS FELT POKER TABLE (rich dark oiled walnut + brass rivets)
# ===========================================================================
def build_table():
    clear_scene()
    objs = []
    m_felt = make_mat("TableFelt", 0xffffff, roughness=0.92, tex_tag=1)
    m_wood = make_mat("TableWood", 0xffffff, roughness=0.46, tex_tag=2)
    m_dark_trim = make_mat("TableTrim", 0x24140b, roughness=0.55)
    m_brass = make_mat("TableBrass", 0xb88c3e, roughness=0.26, metallic=0.90)

    # Felt playing field (sits at z = 0.774, recessed cleanly inside outer wooden rail)
    bm_f = bmesh.new()
    add_cone(bm_f, 0.805, 0.805, 0.036, segs=8, pos=(0, 0, 0.756), rot=(0, 0, math.pi / 8.0))
    obj_f = create_obj("TableFelt", bm_f, m_felt, smooth=False)
    box_uv(obj_f, scale=0.62)
    objs.append(obj_f)

    # Main armrest rail & lower apron (clean crisp edges, zero wasted micro-bevel verts)
    bm_w = bmesh.new()
    for i in range(8):
        a = i * math.pi / 4.0
        cx, cy = math.cos(a) * 0.872, math.sin(a) * 0.872
        add_box(bm_w, (0.172, 0.768, 0.076), pos=(cx, cy, 0.768), rot=(0, 0, a), bevel=0.0)
        ax, ay = math.cos(a) * 0.855, math.sin(a) * 0.855
        add_box(bm_w, (0.11, 0.725, 0.068), pos=(ax, ay, 0.702), rot=(0, 0, a), bevel=0.0)
    add_cone(bm_w, 0.24, 0.28, 0.14, segs=6, pos=(0, 0, 0.56))
    add_cone(bm_w, 0.22, 0.16, 0.42, segs=6, pos=(0, 0, 0.28))
    for i in range(4):
        a = i * math.pi / 2.0 + math.pi / 4.0
        add_box(bm_w, (0.46, 0.105, 0.105), pos=(math.cos(a) * 0.31, math.sin(a) * 0.31, 0.062), rot=(0, 0.16, a), bevel=0.0)
    obj_w = create_obj("TableWood", bm_w, m_wood, smooth=True, sharp_deg=34)
    box_uv(obj_w, scale=0.85)
    objs.append(obj_w)

    # Dark inner shadow groove trim separating felt and wood rail
    bm_tr = bmesh.new()
    for i in range(8):
        a = i * math.pi / 4.0
        add_box(bm_tr, (0.022, 0.66, 0.024), pos=(math.cos(a) * 0.778, math.sin(a) * 0.778, 0.782), rot=(0, 0, a))
    objs.append(create_obj("TableGroove", bm_tr, m_dark_trim, smooth=False))

    # 8 domed top corner rivets + 8 fascia brass studs (crisp faceted brass, compact vert budget)
    bm_br = bmesh.new()
    for i in range(8):
        a = i * math.pi / 4.0 + math.pi / 8.0
        add_cone(bm_br, 0.017, 0.010, 0.010, segs=6, pos=(math.cos(a) * 0.905, math.sin(a) * 0.905, 0.808))
        add_box(bm_br, (0.018, 0.018, 0.018), pos=(math.cos(a) * 0.915, math.sin(a) * 0.915, 0.706), rot=(0, 0, a))
    objs.append(create_obj("TableRivets", bm_br, m_brass, smooth=True, sharp_deg=180))
    export_glb("table.glb", objs)


# ===========================================================================
# 2. VINTAGE STUDDED LEATHER HIGH-BACK TAVERN CHAIR
# ===========================================================================
def build_chair():
    clear_scene()
    objs = []
    m_wood = make_mat("ChairWood", 0xffffff, roughness=0.52, tex_tag=2)
    m_leather = make_mat("ChairLeather", 0xffffff, roughness=0.46, tex_tag=6)
    m_brass = make_mat("ChairBrass", 0xb88c3e, roughness=0.28, metallic=0.88)

    bm_w = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            h = 1.12 if sy > 0 else 0.45
            tilt = -0.05 if sy > 0 else 0.0
            add_box(bm_w, (0.048, 0.048, h), pos=(sx * 0.22, sy * 0.22, h * 0.5), rot=(tilt, 0, 0), bevel=0.0)
    add_box(bm_w, (0.49, 0.48, 0.058), pos=(0, 0, 0.44), bevel=0.0)
    add_box(bm_w, (0.46, 0.052, 0.072), pos=(0, 0.245, 1.095), bevel=0.0)
    add_box(bm_w, (0.24, 0.052, 0.042), pos=(0, 0.245, 1.132), bevel=0.0)
    add_box(bm_w, (0.42, 0.04, 0.04), pos=(0, 0.225, 0.57), bevel=0.0)
    for sx in (-1, 1):
        add_box(bm_w, (0.032, 0.42, 0.034), pos=(sx * 0.22, 0, 0.18), bevel=0.0)
    obj_w = create_obj("ChairWood", bm_w, m_wood, smooth=False)
    box_uv(obj_w, scale=1.2)
    objs.append(obj_w)

    bm_l = bmesh.new()
    add_box(bm_l, (0.45, 0.45, 0.058), pos=(0, 0, 0.488), bevel=0.0)
    add_box(bm_l, (0.37, 0.056, 0.47), pos=(0, 0.222, 0.83), rot=(-0.05, 0, 0), bevel=0.0)
    obj_l = create_obj("ChairLeather", bm_l, m_leather, smooth=False)
    box_uv(obj_l, scale=1.8)
    objs.append(obj_l)

    bm_br = bmesh.new()
    for i in range(3):
        add_box(bm_br, (0.014, 0.014, 0.014), pos=(-0.14 + i * 0.14, -0.228, 0.482))
    objs.append(create_obj("ChairStuds", bm_br, m_brass, smooth=False))
    export_glb("chair.glb", objs)


# ===========================================================================
# 3. INDUSTRIAL CHIPPED-ENAMEL PENDANT LAMP & TABLETOP PROPS (SPLIT GLASS!)
# ===========================================================================
def build_lamp_and_props():
    # --- PENDANT LAMP ---
    clear_scene()
    objs = []
    m_enamel = make_mat("LampEnamel", 0x162e20, roughness=0.34, metallic=0.28)
    m_rim_chip = make_mat("LampChip", 0x352e28, roughness=0.60, metallic=0.52)
    m_inner = make_mat("LampInner", 0x8e7954, roughness=0.52, emissive=0.05)
    m_brass = make_mat("LampBrass", 0x9c7838, roughness=0.24, metallic=0.92)
    m_chain = make_mat("LampChain", 0x1e2022, roughness=0.42, metallic=0.85)
    m_bulb = make_mat("LampBulb", 0xffd892, roughness=0.08, emissive=1.55)

    # Sleek hanging iron stem + collar
    bm_ch = bmesh.new()
    add_cone(bm_ch, 0.011, 0.011, 0.68, segs=6, pos=(0, 0, -0.34))
    objs.append(create_obj("LampChain", bm_ch, m_chain, smooth=False))

    bm_br = bmesh.new()
    add_cone(bm_br, 0.052, 0.038, 0.085, segs=10, pos=(0, 0, -0.71))
    add_cone(bm_br, 0.058, 0.058, 0.032, segs=10, pos=(0, 0, -0.76))
    add_box(bm_br, (0.058, 0.012, 0.012), pos=(0.048, 0, -0.73))
    objs.append(create_obj("LampSocket", bm_br, m_brass, smooth=True))

    bm_en = bmesh.new()
    add_cone(bm_en, 0.305, 0.056, 0.215, segs=16, pos=(0, 0, -0.875), cap=False)
    objs.append(create_obj("LampShadeOuter", bm_en, m_enamel, smooth=True, sharp_deg=45))

    bm_rc = bmesh.new()
    add_torus(bm_rc, 0.304, 0.009, maj_seg=16, min_seg=5, pos=(0, 0, -0.982))
    objs.append(create_obj("LampRim", bm_rc, m_rim_chip, smooth=True))

    bm_in = bmesh.new()
    add_cone(bm_in, 0.292, 0.048, 0.206, segs=16, pos=(0, 0, -0.878), cap=False)
    bmesh.ops.reverse_faces(bm_in, faces=bm_in.faces)
    objs.append(create_obj("LampShadeInner", bm_in, m_inner, smooth=True, sharp_deg=45))

    bm_bu = bmesh.new()
    add_ellipsoid(bm_bu, (0.046, 0.046, 0.064), pos=(0, 0, -0.968), segs=8, rings=6)
    objs.append(create_obj("LampBulb", bm_bu, m_bulb, smooth=True, sharp_deg=180))
    export_glb("lamp.glb", objs)

    # --- WHISKY LIQUID + ICE (Deep aged caramel-amber liquid, no neon glow!) ---
    clear_scene()
    objs = []
    m_whisky = make_mat("WhiskyLiquid", 0x763208, roughness=0.10, metallic=0.08, emissive=0.04)
    m_ice = make_mat("WhiskyIce", 0xd6e6ee, roughness=0.10, emissive=0.03)
    bm_w = bmesh.new()
    add_cone(bm_w, 0.036, 0.040, 0.038, segs=10, pos=(0, 0, 0.032))
    objs.append(create_obj("WhiskyLiquid", bm_w, m_whisky, smooth=True))
    bm_ic = bmesh.new()
    add_box(bm_ic, (0.028, 0.028, 0.026), pos=(0.004, 0.003, 0.046), rot=(0.24, 0.32, 0.48), bevel=0.005)
    objs.append(create_obj("WhiskyIce", bm_ic, m_ice, smooth=True))
    export_glb("glass_liquid.glb", objs)

    # --- WHISKY GLASS OUTER CRYSTAL (Rendered in Pass 3 Translucent Glass Shader!) ---
    clear_scene()
    objs = []
    m_glass = make_mat("CrystalGlass", 0xd8e4ea, roughness=0.08, metallic=0.15)
    bm_g = bmesh.new()
    # Thick crystal base + faceted 10-sided open-top crystal tumbler wall
    add_cone(bm_g, 0.042, 0.043, 0.014, segs=10, pos=(0, 0, 0.007))
    add_cone(bm_g, 0.043, 0.048, 0.084, segs=10, pos=(0, 0, 0.054), cap=False)
    add_torus(bm_g, 0.0475, 0.0028, maj_seg=12, min_seg=5, pos=(0, 0, 0.096))
    objs.append(create_obj("CrystalGlass", bm_g, m_glass, smooth=False))
    export_glb("glass_outer.glb", objs)

    # --- HAMMERED BRASS 4-NOTCH ASHTRAY + CIGARETTE ---
    clear_scene()
    objs = []
    m_brass = make_mat("AshtrayBrass", 0x9c7834, roughness=0.32, metallic=0.88)
    m_ash = make_mat("AshtrayAsh", 0x2b2826, roughness=0.95)
    m_cig = make_mat("CigPaper", 0xdad0be, roughness=0.85)
    m_filter = make_mat("CigFilter", 0xb8702e, roughness=0.80)
    m_ember = make_mat("CigEmber", 0xff4512, roughness=0.25, emissive=1.2)

    bm_a = bmesh.new()
    add_cone(bm_a, 0.068, 0.072, 0.028, segs=10, pos=(0, 0, 0.014))
    add_torus(bm_a, 0.065, 0.011, maj_seg=10, min_seg=4, pos=(0, 0, 0.028))
    objs.append(create_obj("AshtrayBowl", bm_a, m_brass, smooth=True, sharp_deg=38))
    bm_as = bmesh.new()
    add_cone(bm_as, 0.056, 0.056, 0.006, segs=8, pos=(0, 0, 0.024))
    objs.append(create_obj("AshtrayBed", bm_as, m_ash, smooth=False))
    bm_cg = bmesh.new()
    add_cone(bm_cg, 0.0044, 0.0044, 0.058, segs=5, pos=(0.016, 0, 0.038), rot=(0, math.radians(78), 0))
    objs.append(create_obj("CigPaper", bm_cg, m_cig, smooth=True))
    bm_fl = bmesh.new()
    add_cone(bm_fl, 0.0045, 0.0045, 0.024, segs=5, pos=(0.056, 0, 0.046), rot=(0, math.radians(78), 0))
    objs.append(create_obj("CigFilter", bm_fl, m_filter, smooth=True))
    bm_em = bmesh.new()
    add_box(bm_em, (0.009, 0.009, 0.009), pos=(-0.014, 0, 0.031))
    objs.append(create_obj("CigEmber", bm_em, m_ember, smooth=False))
    export_glb("ashtray.glb", objs)

    # --- SUBTLY ARCHED PLAYING CARD (keeps exact UV alignment to 4x2 cards_atlas.webp) ---
    clear_scene()
    objs = []
    m_front = make_mat("CardFront", 0xffffff, roughness=0.70, tex_tag=3)
    m_back = make_mat("CardBack", 0xffffff, roughness=0.74, tex_tag=4)
    w, h, arch, segs_y = 0.094, 0.136, 0.0045, 4

    def build_card_side(name, mat, z_off, flip):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        rows = []
        for iy in range(segs_y + 1):
            v = iy / segs_y
            y = (v - 0.5) * h
            dz = math.sin(v * math.pi) * arch
            rows.append((bm.verts.new((-w * 0.5, y, z_off + dz)), bm.verts.new((w * 0.5, y, z_off + dz)), v))
        for iy in range(segs_y):
            a0, a1, va = rows[iy]
            b0, b1, vb = rows[iy + 1]
            f = bm.faces.new((a1, a0, b0, b1) if flip else (a0, a1, b1, b0))
            for loop, uv in zip(f.loops, [(0, va), (1, va), (1, vb), (0, vb)]):
                loop[uv_layer].uv = uv
        return create_obj(name, bm, mat, smooth=True, sharp_deg=180)

    objs.append(build_card_side("CardFront", m_front, 0.0012, False))
    objs.append(build_card_side("CardBack", m_back, -0.0012, True))
    export_glb("card.glb", objs)


# ===========================================================================
# 4. ARCHITECTURAL DARK-NOIR TAVERN INTERIOR (Matches Concept & 4-View Sheet!)
# Note Blender -> glTF Y-up mapping:
#   Blender +Y becomes glTF -Z (directly behind opposite player in first-person view!)
#   Blender -Y becomes glTF +Z (behind our seat!)
#   Blender -X stays glTF -X (left window wall!)
#   Blender +X stays glTF +X (right bar counter & bottle shelves!)
# ===========================================================================
def build_tavern_room():
    clear_scene()
    objs = []
    m_wood = make_mat("RoomWood", 0xd8c8b8, roughness=0.68, tex_tag=2)
    m_beam = make_mat("RoomBeam", 0x988270, roughness=0.72, tex_tag=2)
    m_wall = make_mat("RoomWall", 0xe8dfd4, roughness=0.90, tex_tag=5)
    m_leather = make_mat("RoomLeather", 0xe0c8bc, roughness=0.52, tex_tag=6)
    m_barrel = make_mat("RoomBarrel", 0xc0a084, roughness=0.66, tex_tag=2)
    m_hoop = make_mat("RoomHoop", 0x1c1e20, roughness=0.38, metallic=0.85)
    m_win = make_mat("RoomWindow", 0x1c3d58, roughness=0.12, emissive=0.52)
    m_sconce = make_mat("RoomSconce", 0xb87630, roughness=0.25, emissive=0.22)
    m_neon = make_mat("RoomNeon", 0xe82a24, roughness=0.18, emissive=1.45)
    m_bottle_g = make_mat("BottleGreen", 0x224a2b, roughness=0.14, metallic=0.12)
    m_bottle_a = make_mat("BottleAmber", 0x8f4c16, roughness=0.14, metallic=0.12, emissive=0.16)

    # Compact intimate tavern room (W=5.6m, D=5.2m, H=3.05m) so booths, barrels, bar & window clearly frame POV!
    W, D, H = 5.6, 5.2, 3.05

    # Floor & Ceiling
    bm_fl = bmesh.new()
    add_box(bm_fl, (W, D, 0.12), pos=(0, 0, -0.06))
    add_box(bm_fl, (W, D, 0.14), pos=(0, 0, H + 0.05))
    obj_fl = create_obj("TavernFloor", bm_fl, m_wood, smooth=False)
    box_uv(obj_fl, scale=0.55)
    objs.append(obj_fl)

    # Plaster & exposed brick upper walls (all 4 sides)
    bm_wl = bmesh.new()
    add_box(bm_wl, (W, 0.16, H), pos=(0, D / 2, H / 2))     # Rear wall (+Y -> glTF -Z, directly in front of player!)
    add_box(bm_wl, (W, 0.16, H), pos=(0, -D / 2, H / 2))    # Wall behind player
    add_box(bm_wl, (0.16, D, H), pos=(-W / 2, 0, H / 2))    # Left window wall (-X)
    add_box(bm_wl, (0.16, D, H), pos=(W / 2, 0, H / 2))     # Right bar wall (+X)
    obj_wl = create_obj("TavernWalls", bm_wl, m_wall, smooth=False)
    box_uv(obj_wl, scale=0.55)
    objs.append(obj_wl)

    # Lower wood wainscoting + vertical panel pilasters + heavy ceiling beams & diagonal knee braces
    bm_tm = bmesh.new()
    wh = 1.12
    add_box(bm_tm, (W - 0.18, 0.08, wh), pos=(0, D / 2 - 0.10, wh / 2))
    add_box(bm_tm, (W - 0.18, 0.08, wh), pos=(0, -D / 2 + 0.10, wh / 2))
    add_box(bm_tm, (0.08, D - 0.18, wh), pos=(-W / 2 + 0.10, 0, wh / 2))
    add_box(bm_tm, (0.08, D - 0.18, wh), pos=(W / 2 - 0.10, 0, wh / 2))
    # Wainscot chair-rail molding lip
    add_box(bm_tm, (W - 0.16, 0.12, 0.05), pos=(0, D / 2 - 0.11, wh))
    add_box(bm_tm, (0.12, D - 0.16, 0.05), pos=(-W / 2 + 0.11, 0, wh))
    add_box(bm_tm, (0.12, D - 0.16, 0.05), pos=(W / 2 - 0.11, 0, wh))

    # Structural timber posts + diagonal knee braces (signature concept_scene_lighting silhouette!)
    for sx in (-1, 1):
        for sy in (-1, 0, 1):
            px, py = sx * (W / 2 - 0.22), sy * (D / 2 - 0.24)
            add_box(bm_tm, (0.22, 0.22, H), pos=(px, py, H / 2))
    # Rear wall middle timber pillars framing the leather booth & barrels
    for px in (-1.05, 1.05):
        add_box(bm_tm, (0.20, 0.20, H), pos=(px, D / 2 - 0.18, H / 2))
        add_box(bm_tm, (0.14, 0.52, 0.14), pos=(px, D / 2 - 0.42, H - 0.36), rot=(math.radians(42), 0, 0))
    # Exposed ceiling rafters
    for sy in (-1.5, 0.0, 1.5):
        add_box(bm_tm, (W - 0.2, 0.22, 0.24), pos=(0, sy, H - 0.14))
    for sx in (-1.4, 1.4):
        add_box(bm_tm, (0.20, D - 0.2, 0.22), pos=(sx, 0, H - 0.16))

    # Right wall (+X): Wooden Bar Counter + 3-tier back bottle shelves + 3 bar stools
    add_box(bm_tm, (0.58, 3.0, 1.04), pos=(W / 2 - 1.02, 0.25, 0.52))
    add_box(bm_tm, (0.72, 3.16, 0.08), pos=(W / 2 - 1.02, 0.25, 1.07))
    for sz in (1.32, 1.74, 2.16):
        add_box(bm_tm, (0.26, 2.55, 0.055), pos=(W / 2 - 0.22, 0.25, sz))
    for sy in (-0.65, 0.25, 1.15):
        add_cone(bm_tm, 0.15, 0.16, 0.055, segs=6, pos=(W / 2 - 1.52, sy, 0.72))
        add_cone(bm_tm, 0.045, 0.038, 0.70, segs=5, pos=(W / 2 - 1.52, sy, 0.35))

    # Left wall (-X): Recessed 4-pane window frame mullions
    wy, wz = 0.25, 1.88
    add_box(bm_tm, (0.14, 1.48, 0.10), pos=(-W / 2 + 0.14, wy, wz - 0.62))
    add_box(bm_tm, (0.14, 1.48, 0.10), pos=(-W / 2 + 0.14, wy, wz + 0.62))
    add_box(bm_tm, (0.14, 0.10, 1.28), pos=(-W / 2 + 0.14, wy - 0.72, wz))
    add_box(bm_tm, (0.14, 0.10, 1.28), pos=(-W / 2 + 0.14, wy + 0.72, wz))
    add_box(bm_tm, (0.10, 0.06, 1.22), pos=(-W / 2 + 0.15, wy, wz))
    add_box(bm_tm, (0.10, 1.42, 0.06), pos=(-W / 2 + 0.15, wy, wz))

    obj_tm = create_obj("TavernTimber", bm_tm, m_beam, smooth=False)
    box_uv(obj_tm, scale=0.65)
    objs.append(obj_tm)

    # Rear tufted dark leather booth (visible directly behind Bull/Hound across the table!)
    bm_bt = bmesh.new()
    add_box(bm_bt, (1.85, 0.58, 0.44), pos=(-0.05, D / 2 - 0.44, 0.24))
    add_box(bm_bt, (1.85, 0.22, 0.94), pos=(-0.05, D / 2 - 0.24, 0.72))
    add_box(bm_bt, (0.18, 0.64, 1.15), pos=(-1.02, D / 2 - 0.45, 0.58))
    obj_bt = create_obj("TavernBooth", bm_bt, m_leather, smooth=False)
    box_uv(obj_bt, scale=1.4)
    objs.append(obj_bt)

    # 3 stacked oak wine barrels in rear-right corner (matching concept_scene_lighting!)
    bm_ba = bmesh.new()
    bm_hp = bmesh.new()
    barrels = [
        (1.48, D / 2 - 0.56, 0.40, (0, 0, 0)),
        (2.12, D / 2 - 0.60, 0.40, (0, 0, 0)),
        (1.80, D / 2 - 0.58, 1.04, (0, math.radians(90), 0.18)),
    ]
    for bx, by, bz, brot in barrels:
        add_cone(bm_ba, 0.26, 0.30, 0.40, segs=7, pos=(bx, by, bz - 0.20), rot=brot)
        add_cone(bm_ba, 0.30, 0.26, 0.40, segs=7, pos=(bx, by, bz + 0.20), rot=brot)
        for dz in (-0.22, 0.22):
            add_cone(bm_hp, 0.288, 0.288, 0.042, segs=7, pos=(bx, by, bz + dz), rot=brot, cap=False)
    obj_ba = create_obj("TavernBarrels", bm_ba, m_barrel, smooth=True, sharp_deg=38)
    box_uv(obj_ba, scale=1.2)
    objs.append(obj_ba)
    objs.append(create_obj("TavernBarrelHoops", bm_hp, m_hoop, smooth=False))

    # Left glowing rain-night window panes
    bm_wn = bmesh.new()
    add_box(bm_wn, (0.04, 1.40, 1.20), pos=(-W / 2 + 0.11, wy, wz))
    objs.append(create_obj("TavernWindow", bm_wn, m_win, smooth=False))

    # Subtle cast-iron hooded wall sconces on rear wall & bar lamps (compact low-poly)
    bm_sc = bmesh.new()
    bm_sh = bmesh.new()
    for px in (-1.05, 1.05):
        add_cone(bm_sh, 0.085, 0.028, 0.075, segs=6, pos=(px, D / 2 - 0.32, 1.93))
        add_box(bm_sh, (0.045, 0.14, 0.045), pos=(px, D / 2 - 0.25, 1.94))
        add_box(bm_sc, (0.045, 0.045, 0.052), pos=(px, D / 2 - 0.32, 1.88))
    for sy in (-0.35, 0.85):
        add_cone(bm_sh, 0.095, 0.032, 0.080, segs=6, pos=(W / 2 - 0.98, sy, 2.27))
        add_box(bm_sc, (0.050, 0.050, 0.056), pos=(W / 2 - 0.98, sy, 2.21))
    objs.append(create_obj("TavernSconceHoods", bm_sh, m_hoop, smooth=False))
    objs.append(create_obj("TavernSconces", bm_sc, m_sconce, smooth=False))

    # Right bar crimson neon bar accent tube + assorted liquor bottles
    bm_ne = bmesh.new()
    add_box(bm_ne, (0.04, 1.38, 0.04), pos=(W / 2 - 0.16, 0.25, 1.54))
    objs.append(create_obj("TavernNeon", bm_ne, m_neon, smooth=False))

    bm_bg = bmesh.new()
    bm_ba2 = bmesh.new()
    for si, sz in enumerate((1.35, 1.77)):
        for i in range(4):
            by = -0.68 + i * 0.52
            tgt = bm_bg if ((i + si) % 2 == 0) else bm_ba2
            bh = 0.24 + (i % 2) * 0.03
            add_cone(tgt, 0.042, 0.022, bh, segs=4, pos=(W / 2 - 0.22, by, sz + bh * 0.5))
    objs.append(create_obj("TavernBottlesG", bm_bg, m_bottle_g, smooth=True))
    objs.append(create_obj("TavernBottlesA", bm_ba2, m_bottle_a, smooth=True))

    export_glb("tavern_room.glb", objs)


if __name__ == "__main__":
    build_table()
    build_chair()
    build_lamp_and_props()
    build_tavern_room()
    print("[SceneV2] Rebuilt dark-noir tavern & hero furniture GLBs successfully.")
