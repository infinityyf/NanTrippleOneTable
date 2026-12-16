import io
import os
import struct
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from PIL import Image, PngImagePlugin

import imgbot


def encode(image, fmt="PNG", **options):
    buffer = io.BytesIO()
    image.save(buffer, fmt, **options)
    return buffer.getvalue()


class ImageChecks(unittest.TestCase):
    def setUp(self):
        self.img = Image.new("RGBA", (48, 48), (25, 50, 100, 170))
        self.raw = encode(self.img, compress_level=0)
        self.small = encode(self.img, optimize=True)

    def test_palette_and_equivalent_markers(self):
        info = PngImagePlugin.PngInfo()
        info.add_text("Comment", "optimized")
        info.add(b"gAMA", struct.pack(">I", 45455))
        palette = self.img.quantize(colors=2)
        imgbot.compare(self.raw, encode(palette, pnginfo=info), "PNG")

    def test_reject_changed_pixel_or_alpha(self):
        for pixel in ((25, 50, 100, 169), (25, 50, 99, 170)):
            self.img.putpixel((1, 1), pixel)
            with self.assertRaisesRegex(ValueError, "pixel"):
                imgbot.compare(self.raw, encode(self.img), "PNG")

    def test_reject_color_and_orientation_changes(self):
        gamma = PngImagePlugin.PngInfo()
        gamma.add(b"gAMA", struct.pack(">I", 80000))
        exif = Image.Exif()
        exif[274] = 3
        for options in (dict(pnginfo=gamma), dict(exif=exif), dict(icc_profile=b"changed")):
            with self.assertRaisesRegex(ValueError, "orientation or color"):
                imgbot.compare(self.raw, encode(self.img, **options), "PNG")

    def test_reject_animation_wrong_type_growth_dimensions_and_trailing_bytes(self):
        frame = self.img.copy()
        frame.putpixel((1, 1), (0, 0, 0, 1))
        animated = encode(self.img, save_all=True, append_images=[frame], duration=400)
        for new in (self.raw, animated, self.small[:-3], self.small + b"other",
                    encode(self.img.resize((24, 24))), encode(self.img.convert("RGB"), "JPEG")):
            with self.assertRaises(ValueError):
                imgbot.compare(self.raw, new, "PNG")

    def test_jpeg_huffman_optimization(self):
        rgb = self.img.convert("RGB")
        old = encode(rgb, "JPEG")
        new = encode(rgb, "JPEG", optimize=True)
        imgbot.compare(old, new, "JPEG")
        for candidate in (new + b"tail", encode(rgb, "JPEG", optimize=True, quality=20)):
            with self.assertRaises(ValueError):
                imgbot.compare(old, candidate, "JPEG")

    def test_real_git_blobs_and_mixed_diff(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {"GIT_OBJECT_DIRECTORY": temp}):
            def git(cmd, data):
                return subprocess.check_output(["git", *cmd], input=data).strip().decode()

            def tree(img, mixed=False, mode="100644"):
                sha = git(["hash-object", "-w", "--stdin"], img)
                extra = f"100644 blob {sha}\trules.js\n" if mixed else ""
                oid = git(["mktree"], f"{mode} blob {sha}\tcard.png\n{extra}".encode())
                for directory in ("play", "resources", "alpha", "projects"):
                    oid = git(["mktree"], f"040000 tree {oid}\t{directory}\n".encode())
                return oid

            base = tree(self.raw)
            self.assertEqual(imgbot.check(base, tree(self.small)), len(self.raw) - len(self.small))
            for head in (base, tree(self.small, True), tree(self.small, mode="100755")):
                with self.assertRaises(ValueError):
                    imgbot.check(base, head)


if __name__ == "__main__":
    unittest.main()
