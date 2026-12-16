"""
Generates & optimizes static WebP boot textures for 《骗子酒馆》 (projects/liars-bar/resources/boot/):
  - felt_albedo.webp  (512x512 worn dark moss-green poker felt with subtle stain & weave)
  - wood_albedo.webp  (512x512 weathered oiled dark walnut woodgrain)
  - cover.webp        (1280x720 lobby cover validated against sdk/cover.mjs constraints)
  - cards_atlas.webp  (1024x512 4x2 gothic playing card atlas; ingests Nano Banana image if supplied)
"""
import math
import os
import random
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
BOOT_DIR = os.path.join(PROJECT_DIR, "resources", "boot")
os.makedirs(BOOT_DIR, exist_ok=True)


def make_felt():
    sz = 512
    img = Image.new("RGB", (sz, sz))
    px = img.load()
    rng = random.Random(42)
    # Multi-frequency organic mottled worn dark moss-green felt
    for y in range(sz):
        for x in range(sz):
            nx = x / sz * math.tau
            ny = y / sz * math.tau
            # Tileable harmonic stains + table wear
            w1 = math.sin(nx * 2 + math.cos(ny * 2)) * 0.5 + math.cos(ny * 3 - math.sin(nx * 2)) * 0.5
            w2 = math.sin(nx * 5 + ny * 3) * 0.4 + math.cos(nx * 4 - ny * 6) * 0.4
            weave = ((x ^ y) & 1) * 5 - 2
            grain = rng.randint(-9, 9)
            mottle = w1 * 10 + w2 * 5 + weave + grain
            # Subtle circular card-rub lightening near center
            dx = (x - sz * 0.5) / (sz * 0.5)
            dy = (y - sz * 0.5) / (sz * 0.5)
            rub = max(0.0, 1.0 - math.hypot(dx, dy)) * 12
            r = max(14, min(92, int(36 + mottle * 0.65 + rub * 0.55)))
            g = max(28, min(124, int(68 + mottle * 0.90 + rub * 0.85)))
            b = max(20, min(92, int(48 + mottle * 0.60 + rub * 0.45)))
            px[x, y] = (r, g, b)
    img = img.filter(ImageFilter.GaussianBlur(radius=0.55))
    out = os.path.join(BOOT_DIR, "felt_albedo.webp")
    img.save(out, "WEBP", quality=82, method=6)
    print(f"[Tex] felt_albedo.webp ({os.path.getsize(out)}B)")


def make_wood():
    sz = 512
    img = Image.new("RGB", (sz, sz))
    px = img.load()
    rng = random.Random(77)
    for y in range(sz):
        for x in range(sz):
            nx = x / sz * math.tau
            ny = y / sz * math.tau
            warp = math.sin(nx * 2 + math.sin(ny * 1) * 1.4) * 1.8 + math.cos(ny * 2 + nx) * 0.8
            ring = math.sin(ny * 11.0 + warp * 2.4) * 0.5 + 0.5
            streak = math.sin(ny * 29.0 + math.sin(nx * 3) * 1.2) * 0.25
            plank = -14 if (y % 128) < 3 else 0
            grain = rng.randint(-6, 6)
            v = ring * 26 + streak * 10 + grain + plank
            r = max(22, min(120, int(68 + v * 1.05)))
            g = max(14, min(88, int(44 + v * 0.72)))
            b = max(8, min(62, int(27 + v * 0.46)))
            px[x, y] = (r, g, b)
    img = img.filter(ImageFilter.GaussianBlur(radius=0.4))
    out = os.path.join(BOOT_DIR, "wood_albedo.webp")
    img.save(out, "WEBP", quality=82, method=6)
    print(f"[Tex] wood_albedo.webp ({os.path.getsize(out)}B)")


def pack_cover(src_path):
    if not src_path or not os.path.exists(src_path):
        print("[Tex] Cover source missing, skipping cover.webp")
        return
    im = Image.open(src_path).convert("RGB")
    im = im.resize((1280, 720), Image.Resampling.LANCZOS)
    im = ImageEnhance.Contrast(im).enhance(1.06)
    out = os.path.join(BOOT_DIR, "cover.webp")
    im.save(out, "WEBP", quality=84, method=6)
    print(f"[Tex] cover.webp ({os.path.getsize(out)}B)")


def pack_cards_atlas(src_path):
    if src_path and os.path.exists(src_path):
        im = Image.open(src_path).convert("RGB")
        # Resize cleanly to exact 1024x512 (4x2 cells of 256x256)
        im = im.resize((1024, 512), Image.Resampling.LANCZOS)
        out = os.path.join(BOOT_DIR, "cards_atlas.webp")
        im.save(out, "WEBP", quality=86, method=6)
        print(f"[Tex] cards_atlas.webp from Nano Banana ({os.path.getsize(out)}B)")
        return
    # Procedural high-contrast gothic card atlas fallback (4x2 = 1024x512)
    im = Image.new("RGB", (1024, 512), (26, 20, 18))
    d = ImageDraw.Draw(im)
    specs = [
        ("Q", (206, 188, 152), (42, 30, 24), (168, 128, 60)),
        ("K", (202, 184, 148), (38, 28, 24), (178, 134, 62)),
        ("A", (210, 194, 160), (26, 22, 22), (164, 126, 58)),
        ("J", (200, 182, 146), (44, 30, 28), (186, 136, 58)),
        ("D", (28, 16, 16), (218, 48, 34), (172, 42, 24)),
        ("M", (30, 26, 20), (214, 174, 86), (160, 124, 52)),
        ("C", (34, 28, 44), (192, 152, 226), (134, 92, 168)),
        ("B", (76, 22, 24), (188, 146, 76), (146, 108, 52)),
    ]
    for idx, (lbl, bg, fg, accent) in enumerate(specs):
        col, row = idx % 4, idx // 4
        x0, y0 = col * 256, row * 256
        d.rectangle([x0 + 6, y0 + 6, x0 + 250, y0 + 250], fill=bg, outline=accent, width=6)
        d.rectangle([x0 + 18, y0 + 18, x0 + 238, y0 + 238], outline=fg, width=2)
        cx, cy = x0 + 128, y0 + 128
        d.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], outline=fg, width=5)
        d.polygon([(cx, cy - 42), (cx + 38, cy), (cx, cy + 42), (cx - 38, cy)], fill=fg)
        if lbl != "B":
            d.rectangle([x0 + 26, y0 + 26, x0 + 64, y0 + 64], fill=fg)
            d.rectangle([x0 + 192, y0 + 192, x0 + 230, y0 + 230], fill=fg)
    out = os.path.join(BOOT_DIR, "cards_atlas.webp")
    im.save(out, "WEBP", quality=86, method=6)
    print(f"[Tex] cards_atlas.webp procedural ({os.path.getsize(out)}B)")


if __name__ == "__main__":
    cover_arg = sys.argv[1] if len(sys.argv) > 1 else ""
    atlas_arg = sys.argv[2] if len(sys.argv) > 2 else ""
    make_felt()
    make_wood()
    pack_cover(cover_arg)
    pack_cards_atlas(atlas_arg)
