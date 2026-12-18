"""Decode one bounded JPEG. Only clean RGB pixels can reach either encoder."""
from io import BytesIO
import os
import subprocess
import sys
from PIL import Image

MAX = 256 * 1024
Image.MAX_IMAGE_PIXELS = 1280 * 1280


def decode(raw):
    if not 0 < len(raw) <= MAX:
        return
    with Image.open(BytesIO(raw), formats=["JPEG"]) as image:
        if max(image.size) > 1280:
            return
        pixels = image.convert("RGB")
    pixels.info.clear()
    return pixels


def still(pixels):
    for quality in [87, 78, 66, 52]:
        result = BytesIO()
        pixels.save(result, "JPEG", quality=quality)
        if result.tell() <= MAX:
            return result.getvalue()
        pixels.thumbnail(tuple(max(1, x * 4 // 5) for x in pixels.size))


def movie(pixels, duration):
    if not 250 <= duration <= 5000 or pixels.width % 8 or pixels.height % 8:
        return
    w, h = pixels.width // 4, pixels.height // 4
    frames = b"".join(
        pixels.crop((x, y, x + w, y + h)).tobytes()
        for y in range(0, pixels.height, h)
        for x in range(0, pixels.width, w)
    )
    # The input is always exactly 16 raw RGB frames. No player media, paths,
    # audio tracks or metadata are passed through to the external encoder.
    for crf in (23, 32, 42):
        result = subprocess.run([
            os.environ.get("NAN_FEEDBACK_FFMPEG", "/usr/bin/ffmpeg"),
            "-nostdin", "-loglevel", "error", "-filter_threads", "1",
            "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{w}x{h}",
            "-framerate", f"16000/{duration}", "-threads", "1", "-i", "pipe:0",
            "-an", "-c:v", "libx264", "-preset", "veryfast", "-threads", "1",
            "-crf", str(crf), "-pix_fmt", "yuv420p", "-bf", "0", "-map_metadata", "-1",
            "-movflags", "+empty_moov+default_base_moof+frag_keyframe", "-f", "mp4", "pipe:1",
        ], input=frames, stdout=subprocess.PIPE, check=True, timeout=6)
        if 0 < len(result.stdout) <= MAX:
            return result.stdout
    raise RuntimeError("encoder output limit")


if __name__ == "__main__":
    try:
        pixels = decode(sys.stdin.buffer.read(MAX + 1))
    except (OSError, ValueError, Image.DecompressionBombError):
        pixels = None
    if not pixels:
        sys.exit(2)
    duration = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    output = movie(pixels, duration) if duration else still(pixels)
    if not output:
        sys.exit(2)
    sys.stdout.buffer.write(output)
