"""
Generates calibrated dark-noir Albedo + Normal Map WebP textures for 《骗子酒馆》 v2:
  - resources/boot/felt_albedo.webp   (deep moody moss-green worn poker felt, NOT pale mint!)
  - resources/boot/wood_albedo.webp   (rich oiled dark walnut planks)
  - resources/play/felt_nrm.webp      (subtle woven cloth micro-normal)
  - resources/play/wood_nrm.webp      (wood grain & groove normal map)
  - resources/play/wall_col.webp      (soot-stained distressed brick & dark plaster)
  - resources/play/wall_nrm.webp      (exposed brick & mortar relief normal map)
  - resources/play/leather_col.webp   (deep oxblood-brown tufted worn leather)
  - resources/play/leather_nrm.webp   (diamond tufted leather normal map)
"""
import math
import os
import random
from PIL import Image, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
BOOT_DIR = os.path.join(PROJECT_DIR, "resources", "boot")
PLAY_DIR = os.path.join(PROJECT_DIR, "resources", "play")
os.makedirs(BOOT_DIR, exist_ok=True)
os.makedirs(PLAY_DIR, exist_ok=True)


def height_to_normal(height_2d, sz, strength=2.2):
    nrm = Image.new("RGB", (sz, sz))
    px = nrm.load()
    for y in range(sz):
        ym = (y - 1) % sz
        yp = (y + 1) % sz
        for x in range(sz):
            xm = (x - 1) % sz
            xp = (x + 1) % sz
            dx = (height_2d[y][xp] - height_2d[y][xm]) * strength
            dy = (height_2d[yp][x] - height_2d[ym][x]) * strength
            nx, ny, nz = -dx, -dy, 1.0
            l = math.hypot(nx, ny, nz) or 1.0
            px[x, y] = (
                max(0, min(255, int((nx / l * 0.5 + 0.5) * 255))),
                max(0, min(255, int((ny / l * 0.5 + 0.5) * 255))),
                max(0, min(255, int((nz / l * 0.5 + 0.5) * 255))),
            )
    return nrm


def build_felt():
    sz = 512
    col = Image.new("RGB", (sz, sz))
    cpx = col.load()
    hmap = [[0.0] * sz for _ in range(sz)]
    rng = random.Random(42)
    for y in range(sz):
        for x in range(sz):
            nx, ny = x / sz * math.tau, y / sz * math.tau
            w1 = math.sin(nx * 2 + math.cos(ny * 2)) * 0.5 + math.cos(ny * 3 - math.sin(nx * 2)) * 0.5
            w2 = math.sin(nx * 6 + ny * 4) * 0.35 + math.cos(nx * 5 - ny * 7) * 0.35
            weave = ((x ^ y) & 1) * 0.25 + (((x // 2) ^ (y // 2)) & 1) * 0.15
            g = rng.uniform(-0.18, 0.18)
            h = 0.5 + w1 * 0.08 + w2 * 0.05 + weave * 0.16 + g * 0.18
            hmap[y][x] = h
            # Heavily desaturated smoky dark olive-sage felt matching original Liar's Bar (avoids vivid casino green!)
            # Subtle radial wear & aged drink-ring / grime variation across cloth
            cx, cy = (x / sz - 0.5) * 2.0, (y / sz - 0.5) * 2.0
            rad = math.hypot(cx, cy)
            wear = max(0.0, 1.0 - rad * 1.1) * 5.0
            stain = math.sin(nx * 1.5 + 0.8) * math.cos(ny * 1.5 - 0.4) * 4.0
            m = w1 * 6 + w2 * 3 + g * 10 + wear - max(0.0, stain)
            r = max(14, min(58, int(31 + m * 0.62)))
            gr = max(18, min(68, int(41 + m * 0.72)))
            b = max(14, min(54, int(32 + m * 0.56)))
            cpx[x, y] = (r, gr, b)
    col = col.filter(ImageFilter.GaussianBlur(0.45))
    nrm = height_to_normal(hmap, sz, strength=1.15)
    col.save(os.path.join(BOOT_DIR, "felt_albedo.webp"), "WEBP", quality=84, method=6)
    nrm.save(os.path.join(PLAY_DIR, "felt_nrm.webp"), "WEBP", quality=82, method=6)
    print("[TexV2] felt_albedo + felt_nrm OK")


def build_wood():
    sz = 512
    col = Image.new("RGB", (sz, sz))
    cpx = col.load()
    hmap = [[0.0] * sz for _ in range(sz)]
    rng = random.Random(77)
    for y in range(sz):
        for x in range(sz):
            nx, ny = x / sz * math.tau, y / sz * math.tau
            warp = math.sin(nx * 2 + math.sin(ny) * 1.5) * 1.9 + math.cos(ny * 2 + nx) * 0.8
            ring = math.sin(ny * 12.0 + warp * 2.5) * 0.5 + 0.5
            streak = math.sin(ny * 34.0 + math.sin(nx * 3) * 1.1) * 0.22
            groove = -0.55 if (y % 128) < 4 else 0.0
            noise = rng.uniform(-0.08, 0.08)
            hmap[y][x] = 0.5 + ring * 0.14 + streak * 0.06 + groove + noise
            # Deep muted cold-charred espresso walnut (avoids reddish-orange saturation)
            v = ring * 18 + streak * 7 + noise * 15 + groove * 24
            r = max(12, min(72, int(36 + v * 0.90)))
            g = max(9, min(52, int(25 + v * 0.65)))
            b = max(7, min(38, int(18 + v * 0.48)))
            cpx[x, y] = (r, g, b)
    col = col.filter(ImageFilter.GaussianBlur(0.35))
    nrm = height_to_normal(hmap, sz, strength=1.9)
    col.save(os.path.join(BOOT_DIR, "wood_albedo.webp"), "WEBP", quality=84, method=6)
    nrm.save(os.path.join(PLAY_DIR, "wood_nrm.webp"), "WEBP", quality=82, method=6)
    print("[TexV2] wood_albedo + wood_nrm OK")


def build_wall():
    sz = 512
    col = Image.new("RGB", (sz, sz))
    cpx = col.load()
    hmap = [[0.0] * sz for _ in range(sz)]
    rng = random.Random(99)
    bw, bh = 64, 32
    for y in range(sz):
        row = y // bh
        off = (bw // 2) if (row % 2) else 0
        ly = y % bh
        for x in range(sz):
            lx = (x + off) % bw
            nx, ny = x / sz * math.tau, y / sz * math.tau
            plaster_mask = math.sin(nx * 2 + math.cos(ny * 2)) * 0.5 + math.cos(nx - ny * 2) * 0.5
            is_mortar = (lx < 4 or ly < 4)
            grit = rng.uniform(-0.10, 0.10)
            if plaster_mask > 0.15:
                # Cool soot-stained damp tavern plaster
                hmap[y][x] = 0.68 + grit * 0.35 + math.sin(nx * 5 + ny * 3) * 0.04
                base = 40 + plaster_mask * 12 + grit * 18
                cpx[x, y] = (int(base * 0.96), int(base * 0.98), int(base * 1.02))
            else:
                # Weathered desaturated charcoal-brown brick
                hmap[y][x] = (0.20 if is_mortar else 0.52) + grit * 0.25
                if is_mortar:
                    cpx[x, y] = (24, 25, 27)
                else:
                    bvar = ((row * 17 + ((x + off) // bw) * 31) % 15) - 7
                    r = max(20, min(72, int(44 + bvar * 0.85 + grit * 16)))
                    g = max(18, min(58, int(34 + bvar * 0.65 + grit * 12)))
                    b = max(17, min(54, int(31 + bvar * 0.55 + grit * 11)))
                    cpx[x, y] = (r, g, b)
    nrm = height_to_normal(hmap, sz, strength=2.4)
    col.save(os.path.join(PLAY_DIR, "wall_col.webp"), "WEBP", quality=82, method=6)
    nrm.save(os.path.join(PLAY_DIR, "wall_nrm.webp"), "WEBP", quality=80, method=6)
    print("[TexV2] wall_col + wall_nrm OK")


def build_leather():
    sz = 256
    col = Image.new("RGB", (sz, sz))
    cpx = col.load()
    hmap = [[0.0] * sz for _ in range(sz)]
    rng = random.Random(123)
    for y in range(sz):
        for x in range(sz):
            # Classic diamond-tufted leather booth/chair cushion
            u = ((x % 64) / 64.0) * 2 - 1
            v = ((y % 64) / 64.0) * 2 - 1
            d = min(1.0, abs(u) + abs(v))
            tuft = math.sin(d * math.pi * 0.5)
            grain = rng.uniform(-0.05, 0.05)
            hmap[y][x] = tuft * 0.55 + grain
            shine = tuft * 18 + grain * 14
            r = max(14, min(74, int(38 + shine * 0.95)))
            g = max(9, min(46, int(20 + shine * 0.50)))
            b = max(9, min(42, int(19 + shine * 0.46)))
            cpx[x, y] = (r, g, b)
    nrm = height_to_normal(hmap, sz, strength=2.2)
    col.save(os.path.join(PLAY_DIR, "leather_col.webp"), "WEBP", quality=84, method=6)
    nrm.save(os.path.join(PLAY_DIR, "leather_nrm.webp"), "WEBP", quality=82, method=6)
    print("[TexV2] leather_col + leather_nrm OK")


if __name__ == "__main__":
    build_felt()
    build_wood()
    build_wall()
    build_leather()
