from pathlib import Path

from PIL import Image


BASE = Path(__file__).resolve().parents[1]
SOURCE = BASE / "analysis" / "pwa-icon-source.png"
OUTPUT = BASE / "instant-auction" / "public" / "icons"

outputs = {
    "pwa-192.png": 192,
    "pwa-512.png": 512,
    "apple-touch-icon.png": 180,
}

image = Image.open(SOURCE).convert("RGBA")
if image.width != image.height:
    side = min(image.width, image.height)
    left = (image.width - side) // 2
    top = (image.height - side) // 2
    image = image.crop((left, top, left + side, top + side))

OUTPUT.mkdir(parents=True, exist_ok=True)
for filename, size in outputs.items():
    resized = image.resize((size, size), Image.Resampling.LANCZOS)
    resized.save(OUTPUT / filename, "PNG", optimize=True)

print(f"PWA icons written to {OUTPUT}")
