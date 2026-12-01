"""Compare official CollectionIcon grid art against the 256px fallback icons."""
import json
import math
import os

import numpy as np
from PIL import Image, ImageChops, UnidentifiedImageError

BASE = r"D:\workspace\gavel\analysis\nte"
MAP_FILE = os.path.join(BASE, "item-icon-map.json")
SOURCE_DIR = os.path.join(BASE, "icons", "256")
GRID_DIR = os.path.join(BASE, "icons", "Grids")


def mask(path):
    image = Image.open(path).convert("RGBA")
    bbox = image.getbbox()
    if bbox:
        image = image.crop(bbox)
    side = max(image.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(image, ((side - image.width) // 2, (side - image.height) // 2))
    return square.resize((192, 192), Image.Resampling.LANCZOS)


def normalized_alpha(image):
    alpha = image.getchannel("A")
    if alpha.getbbox() is None:
        return image
    return image.crop(alpha.getbbox())


def iou(left, right):
    left_mask = left.getchannel("A").point(lambda value: 255 if value >= 40 else 0)
    right_mask = right.getchannel("A").point(lambda value: 255 if value >= 40 else 0)
    intersection = ImageChops.multiply(left_mask, right_mask).histogram()[255]
    union = ImageChops.lighter(left_mask, right_mask).histogram()[255]
    if not union:
        return 0.0
    return intersection / union


def compare(path_a, path_b):
    left = mask(path_a)
    right = mask(path_b)
    scores = {}
    for angle in range(-75, 76):
        rotated = normalized_alpha(right.rotate(angle, Image.Resampling.BICUBIC, expand=True))
        rotated = rotated.resize(left.size, Image.Resampling.LANCZOS)
        scores[angle] = iou(left, rotated)
    best_angle = max(scores, key=scores.get)
    return scores[0], best_angle, scores[best_angle]


def alpha_orientation(path):
    image = Image.open(path).convert("RGBA")
    pixels = np.asarray(image)
    ys, xs = np.nonzero(pixels[:, :, 3] >= 40)
    if len(xs) < 20:
        return 0.0, 1.0
    coords = np.column_stack((xs - xs.mean(), ys - ys.mean()))
    values, vectors = np.linalg.eigh(np.cov(coords, rowvar=False))
    major = max(values[-1], 1e-6)
    minor = max(values[0], 1e-6)
    vector = vectors[:, -1]
    angle = math.degrees(math.atan2(vector[1], vector[0])) % 180
    return angle, math.sqrt(major / minor)


mapping = json.load(open(MAP_FILE, encoding="utf-8"))["matches"]
results = []
orientation_results = []
for entry in mapping:
    row_id = entry["rowId"]
    source = os.path.join(SOURCE_DIR, row_id + ".png")
    grid = os.path.join(GRID_DIR, row_id + "_Grid.png")
    if not os.path.exists(source) or not os.path.exists(grid):
        continue
    try:
        base_score, angle, angle_score = compare(source, grid)
        source_angle, source_elongation = alpha_orientation(source)
        grid_angle, grid_elongation = alpha_orientation(grid)
        difference = (grid_angle - source_angle + 90) % 180 - 90
        if min(source_elongation, grid_elongation) >= 1.7 and abs(difference) >= 5:
            orientation_results.append({
                "rowId": row_id,
                "sourceAngle": round(source_angle, 1),
                "gridAngle": round(grid_angle, 1),
                "difference": round(difference, 1),
                "sourceElongation": round(source_elongation, 2),
                "gridElongation": round(grid_elongation, 2),
            })
    except UnidentifiedImageError:
        continue
    results.append({
        "rowId": row_id,
        "name": entry["name"],
        "zero": round(base_score, 4),
        "angle": angle,
        "best": round(angle_score, 4),
        "gain": round(angle_score - base_score, 4),
    })

rotated = sorted(
    (entry for entry in results if entry["angle"] != 0 and entry["gain"] > 0.04),
    key=lambda entry: entry["gain"],
    reverse=True,
)
print(json.dumps(rotated, ensure_ascii=False, indent=2))
print(f"compared={len(results)} rotation_candidates={len(rotated)}")
print("PCA ORIENTATION CANDIDATES")
print(json.dumps(sorted(orientation_results, key=lambda entry: abs(entry["difference"]), reverse=True), ensure_ascii=False, indent=2))
