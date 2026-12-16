"""Strict image-only comparison of two Git trees. Never check out a candidate."""
import hashlib
import io
import re
import subprocess
import sys
import warnings
import zlib

from PIL import Image

MAX_PIXELS = 16_777_216
MAX_FILE = 24 * 1024 * 1024
MAX_TOTAL = 256 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
warnings.simplefilter("error")
PATH = re.compile(
    rb"projects/[a-z][a-z0-9-]{1,39}/"
    rb"(?:resources/(?:boot|play|detail|original)|media|art-sources|evidence|review|docs)/"
    rb"(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(png|jpg|jpeg)"
)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def png_metadata(data):
    # Pixel comparison covers palettes and tRNS. Compare display metadata separately.
    require(data[:8] == b"\x89PNG\r\n\x1a\n", "invalid PNG")
    require(len(data) >= 45, "short PNG")
    pos = 8
    meta = []
    idat_ended = False
    stream = bytearray()
    while pos + 12 <= len(data):
        length = int.from_bytes(data[pos:pos+4], "big")
        kind = data[pos+4:pos+8]
        end = pos + length + 12
        require(end <= len(data), "truncated PNG")
        require(zlib.crc32(data[pos+4:end-4]) == int.from_bytes(data[end-4:end], "big"), "PNG CRC")
        require(kind not in (b"acTL", b"fcTL", b"fdAT"), "animated PNG")
        if kind == b"IDAT":
            require(not idat_ended, "non-contiguous PNG data")
            stream.extend(data[pos+8:end-4])
        else:
            idat_ended = idat_ended or bool(stream)
            if kind in (b"cICP", b"mDCV", b"cLLI"):
                meta.append(data[pos:end])
        pos = end
        if kind == b"IEND":
            require(length == 0 and pos == len(data), "PNG trailing bytes")
            break
    require(pos == len(data) and kind == b"IEND" and stream, "incomplete PNG")
    require(data[12:16] == b"IHDR" and data[24] <= 8 and data[28] == 0, "unsupported PNG depth or interlace")
    w, h = int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(data[25])
    require(channels and 0 < w*h <= MAX_PIXELS, "PNG dimensions or color type")
    size = h * (1 + (w * channels * data[24] + 7) // 8)
    decoder = zlib.decompressobj()
    length = len(decoder.decompress(stream, size + 1))
    require(length == size and decoder.eof and not decoder.unused_data, "PNG stream length")
    return meta


def jpeg_metadata(data):
    # Parse every scan, not just the metadata visible before the first SOS.
    require(data[:2] == b"\xff\xd8", "invalid JPEG")
    pos = 2
    meta = []
    frames = scans = 0
    while pos + 2 <= len(data):
        require(data[pos] == 255, "invalid JPEG marker")
        tag = data[pos+1]
        if tag == 0xD9:
            require(frames == 1 and scans and pos + 2 == len(data), "incomplete or concatenated JPEG")
            return meta
        length = int.from_bytes(data[pos+2:pos+4], "big")
        end = pos + 2 + length
        require(2 <= length and end <= len(data), "truncated JPEG")
        if tag in (0xC0, 0xC2):
            frames += 1
            require(length >= 8 and data[pos+4] == 8, "unsupported JPEG precision")
            meta.append(data[pos+4:end])
        elif 0xE0 <= tag <= 0xEF or tag == 0xFE:
            require(not data.startswith(b"MPF\0", pos+4), "multi-picture JPEG")
            if tag == 0xEE:
                meta.append(data[pos:end])
        else:
            require(tag in (0xC4, 0xDB, 0xDD, 0xDA), "unsupported JPEG segment")
        pos = end
        if tag == 0xDA:
            scans += 1
            require(scans <= 128, "too many scans")
            marker = re.search(rb"\xff[^\x00\xd0-\xd7]", memoryview(data)[pos:])
            require(marker, "truncated JPEG scan")
            pos += marker.start()
    raise ValueError("missing JPEG end marker")


def inspect(data, fmt):
    meta = png_metadata(data) if fmt == "PNG" else jpeg_metadata(data)
    with Image.open(io.BytesIO(data), formats=[fmt]) as image:
        require(image.format == fmt and getattr(image, "n_frames", 1) == 1, "not a static image")
        require(image.width * image.height <= MAX_PIXELS, "pixel limit")
        if fmt == "JPEG":
            require(image.mode in ("L", "RGB"), "unsupported JPEG mode")
            meta.append(image.quantization)
        image.load()
        # Common lossless optimizers explicitly tag default sRGB, introduce
        # JFIF and change palette encoding. Ignore comments and timestamps.
        srgb = (0.3127, 0.329, 0.64, 0.33, 0.3, 0.6, 0.15, 0.06)
        info = image.info
        meta.extend((image.getexif().get(274, 1), info.get("icc_profile"),
                     info.get("gamma", 0.45455), info.get("chromaticity", srgb),
                     info.get("srgb", 0)))
        pixels = hashlib.sha256(image.convert("RGBA").tobytes()).digest()
        return image.size, meta, pixels


def compare(before, after, fmt):
    require(0 < len(after) < len(before) <= MAX_FILE, "not smaller or over size limit")
    old, new = inspect(before, fmt), inspect(after, fmt)
    require(old[:2] == new[:2], "dimensions, orientation or color changed")
    require(old[2] == new[2], "pixel or alpha mismatch")


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], timeout=60)


def check(base, head):
    for ref in (base, head):
        require(re.fullmatch("[a-f0-9]{40}", ref), "invalid ref")
    diff = git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-abbrev",
               "--raw", "-z", base, head, "--").split(b"\0")
    require(diff[-1] == b"" and 3 <= len(diff) <= 601 and len(diff) % 2 == 1, "file count")
    total = saved = 0
    for header, path in zip(diff[::2], diff[1::2]):
        match = PATH.fullmatch(path)
        entry = re.fullmatch(rb":100644 100644 ([0-9a-f]{40}) ([0-9a-f]{40}) M", header)
        require(match and entry, "only modifications of regular approved raster images are eligible")
        old, new = (oid.decode("ascii") for oid in entry.groups())
        a, b = (int(git("cat-file", "-s", oid)) for oid in (old, new))
        total += a
        require(0 < b < a <= MAX_FILE and total <= MAX_TOTAL, "size or savings constraint")
        saved += a - b
        print("Checking", path.decode("ascii"), flush=True)
        compare(git("cat-file", "blob", old), git("cat-file", "blob", new),
                "PNG" if match[1] == b"png" else "JPEG")
    print(f"Verified {len(diff)//2} images, saved {saved} bytes")
    return saved


if __name__ == "__main__":
    check(*sys.argv[1:])
