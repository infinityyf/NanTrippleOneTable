"""Decode one bounded JPEG from stdin and emit fresh RGB pixels as a metadata-free JPEG."""
from io import BytesIO
import sys
from PIL import Image

MAX = 256 * 1024
Image.MAX_IMAGE_PIXELS = 1280 * 1280


def clean(raw):
    if not 0 < len(raw) <= MAX:
        return
    with Image.open(BytesIO(raw), formats=["JPEG"]) as image:
        if max(image.size) > 1280:
            return
        pixels = image.convert("RGB")
    pixels.info.clear()
    for quality in [87, 78, 66, 52]:
        result = BytesIO()
        pixels.save(result, "JPEG", quality=quality)
        if result.tell() <= MAX:
            return result.getvalue()
        pixels.thumbnail(tuple(max(1, x * 4 // 5) for x in pixels.size))


if __name__ == "__main__":
    try:
        output = clean(sys.stdin.buffer.read(MAX + 1))
    except (OSError, ValueError, Image.DecompressionBombError):
        output = None
    if not output:
        sys.exit(2)
    sys.stdout.buffer.write(output)
