"""
Render 4 cohesive high-craft dark-noir tavern mugshot portraits (240x240 WebP)
directly from the high-poly Meshy 3D character GLBs (with fallback to game GLBs)
into resources/boot/port_*.webp.
"""
import math
import os
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
MESHY_DIR = os.path.join(PROJECT_DIR, "assets", "meshy")
MODELS_DIR = os.path.join(PROJECT_DIR, "assets", "models")
PLAY_DIR = os.path.join(PROJECT_DIR, "resources", "play")
OUT_DIR = os.path.join(PROJECT_DIR, "resources", "boot")
os.makedirs(OUT_DIR, exist_ok=True)

# (key, focus_frac_from_top, dist_mult, yaw_deg)
CHARS = [
    ("fox",   0.095, 0.36, 16.0),
    ("bull",  0.105, 0.42, -16.0),
    ("hound", 0.090, 0.36, 14.0),
    ("boar",  0.095, 0.37, -15.0),
]


def setup_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES"):
        try:
            sc.render.engine = eng
            break
        except Exception:
            pass
    if sc.render.engine == "CYCLES":
        sc.cycles.samples = 24
    elif hasattr(sc, "eevee") and hasattr(sc.eevee, "taa_render_samples"):
        sc.eevee.taa_render_samples = 32
    sc.render.resolution_x = 240
    sc.render.resolution_y = 240
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "WEBP"
    sc.render.image_settings.quality = 84
    sc.view_settings.view_transform = "Filmic"
    try:
        sc.view_settings.look = "Medium High Contrast"
    except Exception:
        pass
    sc.view_settings.exposure = 0.05

    world = bpy.data.worlds.new("NoirPortraitWorld")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.008, 0.009, 0.011, 1.0)
        bg.inputs["Strength"].default_value = 0.25


def add_light(name, kind, pos, color, energy, size=0.45):
    ld = bpy.data.lights.new(name, type=kind)
    ld.color = color
    ld.energy = energy
    if kind == "AREA":
        ld.size = size
    obj = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(obj)
    obj.location = pos
    return obj


def point_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def render_one(key, top_frac, dist_mult, yaw_deg):
    setup_scene()
    hi_path = os.path.join(MESHY_DIR, f"{key}_rigged.glb")
    lo_path = os.path.join(MODELS_DIR, f"char_{key}.glb")
    glb_path = hi_path if os.path.exists(hi_path) else lo_path
    bpy.ops.import_scene.gltf(filepath=glb_path)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for obj in meshes:
        for poly in obj.data.polygons:
            poly.use_smooth = True

    # Drop T-pose arms down naturally via armature pose bones & rotate character 3/4
    yaw = math.radians(yaw_deg)
    for o in bpy.context.scene.objects:
        if o.type == "ARMATURE":
            for pb in o.pose.bones:
                nl = pb.name.lower()
                if "leftarm" in nl or "upperarm_l" in nl or (nl.endswith("leftarm")):
                    pb.rotation_mode = "XYZ"
                    pb.rotation_euler.z = math.radians(-68)
                elif "rightarm" in nl or "upperarm_r" in nl or (nl.endswith("rightarm")):
                    pb.rotation_mode = "XYZ"
                    pb.rotation_euler.z = math.radians(68)
        if o.parent is None:
            o.rotation_euler.z += yaw
    bpy.context.view_layer.update()

    # Measure full world bounding box
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for v in obj.data.vertices:
            wp = obj.matrix_world @ v.co
            min_v.x = min(min_v.x, wp.x); max_v.x = max(max_v.x, wp.x)
            min_v.y = min(min_v.y, wp.y); max_v.y = max(max_v.y, wp.y)
            min_v.z = min(min_v.z, wp.z); max_v.z = max(max_v.z, wp.z)

    h = max(0.5, max_v.z - min_v.z)
    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5
    focus_z = max_v.z - h * top_frac
    focus = Vector((cx, cy, focus_z))
    dist = h * dist_mult

    # Dark moody tavern wall backdrop catching warm halo behind head
    bpy.ops.mesh.primitive_plane_add(size=h * 3.0, location=(cx, cy + h * 0.45, focus_z))
    bg_plane = bpy.context.active_object
    bg_plane.rotation_euler = (math.radians(90), 0, 0)
    bg_mat = bpy.data.materials.new("PortraitBackdrop")
    bg_mat.use_nodes = True
    bg_bsdf = bg_mat.node_tree.nodes.get("Principled BSDF")
    bg_bsdf.inputs["Base Color"].default_value = (0.025, 0.018, 0.013, 1.0)
    bg_bsdf.inputs["Roughness"].default_value = 0.96
    bg_plane.data.materials.append(bg_mat)

    cam_data = bpy.data.cameras.new("PortraitCam")
    cam_data.lens = 64.0
    cam = bpy.data.objects.new("PortraitCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector((cx + math.sin(yaw) * dist * 0.25, cy - dist, focus_z + h * 0.01))
    point_at(cam, focus)
    bpy.context.scene.camera = cam

    # Dark-Noir 3-Point Rig: dirty-amber overhead key + cool steel-blue left rim + subtle back halo
    scale2 = (h / 1.7) ** 2
    k_light = add_light("Key", "AREA", (cx + h * 0.24, cy - h * 0.42, focus_z + h * 0.36), (1.0, 0.76, 0.44), 32.0 * scale2, h * 0.28)
    point_at(k_light, focus)
    r_light = add_light("Rim", "AREA", (cx - h * 0.42, cy + h * 0.14, focus_z + h * 0.20), (0.34, 0.66, 1.0), 22.0 * scale2, h * 0.26)
    point_at(r_light, focus)
    add_light("BackHalo", "POINT", (cx, cy + h * 0.28, focus_z + h * 0.06), (0.95, 0.48, 0.16), 9.0 * scale2)
    f_light = add_light("Fill", "AREA", (cx - h * 0.22, cy - h * 0.40, focus_z - h * 0.08), (0.85, 0.64, 0.42), 3.2 * scale2, h * 0.35)
    point_at(f_light, focus)

    out_path = os.path.join(OUT_DIR, f"port_{key}.webp")
    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print(f"[Portrait] {key} <- {os.path.basename(glb_path)} -> {os.path.getsize(out_path)}B (h={h:.3f}, focusZ={focus_z:.3f}, dist={dist:.3f})")


for key, top_frac, dist_mult, yaw_deg in CHARS:
    render_one(key, top_frac, dist_mult, yaw_deg)
