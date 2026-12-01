"""生成图鉴/格子两套藏品图标 + src/data/itemIcons.ts"""
import json
import os
from PIL import Image

BASE = r"D:\workspace\gavel"
NTE = os.path.join(BASE, "analysis", "nte")
SRC = os.path.join(NTE, "icons", "256")
GRID_SRC = os.path.join(NTE, "icons", "Grids")
OUT = os.path.join(BASE, "instant-auction", "public", "icons", "items")
TS = os.path.join(BASE, "instant-auction", "src", "data", "itemIcons.ts")
GRID_ASSET_VERSION = "v4"
os.makedirs(OUT, exist_ok=True)

# 少数藏品行的 CollectionIcon 不指向 CollectionsIcon/Grids，按 DataTable 指定路径取图。
SOURCE_OVERRIDES = {
    "bidding_item_white_18": os.path.join(NTE, "icons", "item-100", "food_0028.png"),
}
OUTPUT_OVERRIDES = {
    "bidding_item_white_18": "bidding_item_white_18_puka",
}

data = json.load(open(os.path.join(NTE, "item-icon-map.json"), encoding="utf-8"))
matches = data["matches"]

book_by_item = {}
book_by_name = {}
grid_by_item = {}
grid_by_name = {}
missing = []
fallbacks = []
total_bytes = 0


def write_book_icon(src, file_id):
    global total_bytes
    image = Image.open(src).convert("RGBA")
    side = 192
    image.thumbnail((side, side), Image.LANCZOS)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(image, ((side - image.width) // 2, (side - image.height) // 2), image)
    out = os.path.join(OUT, file_id + ".webp")
    canvas.save(out, "WEBP", quality=86, method=6)
    total_bytes += os.path.getsize(out)


def write_grid_icon(src, file_id):
    global total_bytes
    image = Image.open(src).convert("RGBA")
    bbox = image.getchannel("A").getbbox()
    if bbox:
        image = image.crop(bbox)

    scale = 256 / max(image.width, image.height)
    image = image.resize(
        (max(1, round(image.width * scale)), max(1, round(image.height * scale))),
        Image.LANCZOS,
    )
    out = os.path.join(OUT, file_id + ".webp")
    image.save(out, "WEBP", quality=86, method=6)
    total_bytes += os.path.getsize(out)


for entry in matches:
    row_id = entry["rowId"]
    grid_src = os.path.join(GRID_SRC, row_id + "_Grid.png")
    book_src = SOURCE_OVERRIDES.get(row_id, os.path.join(SRC, row_id + ".png"))
    official_grid_src = SOURCE_OVERRIDES.get(row_id)
    if not official_grid_src:
        try:
            with Image.open(grid_src) as candidate:
                candidate.verify()
            with Image.open(grid_src) as candidate:
                rgba = candidate.convert("RGBA")
                transparent_ratio = rgba.getchannel("A").histogram()[0] / (rgba.width * rgba.height)
                if transparent_ratio < 0.02:
                    raise OSError("Grid icon is opaque")
            official_grid_src = grid_src
        except (FileNotFoundError, OSError):
            official_grid_src = book_src
            fallbacks.append(row_id)
    if not os.path.exists(book_src) or not os.path.exists(official_grid_src):
        missing.append(row_id)
        continue
    output_base = OUTPUT_OVERRIDES.get(row_id, row_id)
    book_file = output_base + "_book"
    grid_file = f"{output_base}_grid_{GRID_ASSET_VERSION}"
    write_book_icon(book_src, book_file)
    write_grid_icon(official_grid_src, grid_file)
    book_by_item[entry["itemId"]] = book_file
    grid_by_item[entry["itemId"]] = grid_file
    for name in (entry["name"], entry["officialName"]):
        if not name:
            continue
        book_by_name[name] = book_file
        grid_by_name[name] = grid_file


def js_dict(mapping):
    lines = []
    for key in sorted(mapping):
        lines.append(f"  {json.dumps(key, ensure_ascii=False)}: {json.dumps(mapping[key], ensure_ascii=False)},")
    return "\n".join(lines)


content = f"""// 官方藏品图标映射（自动生成，勿手改）
// book：官方 SilhouetteIcon/256，供藏品图鉴使用。
// grid：官方 CollectionIcon/Grids，供箱子、结算、仓库等格子藏品使用。
// 生成脚本：analysis/build_item_icons.py
export const ITEM_BOOK_ICON_BY_ITEM_ID: Record<string, string> = {{
{js_dict(book_by_item)}
}}

export const ITEM_BOOK_ICON_BY_NAME: Record<string, string> = {{
{js_dict(book_by_name)}
}}

export const ITEM_GRID_ICON_BY_ITEM_ID: Record<string, string> = {{
{js_dict(grid_by_item)}
}}

export const ITEM_GRID_ICON_BY_NAME: Record<string, string> = {{
{js_dict(grid_by_name)}
}}

export const ITEM_ICON_FILES: string[] = [
  ...new Set([
    ...Object.values(ITEM_BOOK_ICON_BY_ITEM_ID),
    ...Object.values(ITEM_GRID_ICON_BY_ITEM_ID),
  ]),
]

const ICON_BASE = `${{import.meta.env.BASE_URL}}icons/items/`

/** 图鉴：按 item-### 取官方 256 图标 URL */
export function itemBookIconUrl(itemId: string | null | undefined): string | null {{
  if (!itemId) return null
  const file = ITEM_BOOK_ICON_BY_ITEM_ID[itemId]
  return file ? `${{ICON_BASE}}${{file}}.webp` : null
}}

/** 格子藏品：按 item-### 取官方 Grids 图标 URL */
export function itemGridIconUrl(itemId: string | null | undefined): string | null {{
  if (!itemId) return null
  const file = ITEM_GRID_ICON_BY_ITEM_ID[itemId]
  return file ? `${{ICON_BASE}}${{file}}.webp` : null
}}

/** 格子藏品：多人消息里只有名字时取官方 Grids 图标 URL */
export function itemGridIconUrlByName(name: string | null | undefined): string | null {{
  if (!name) return null
  const file = ITEM_GRID_ICON_BY_NAME[name] ?? ITEM_GRID_ICON_BY_NAME[name.trim()]
  return file ? `${{ICON_BASE}}${{file}}.webp` : null
}}

/** 兼容旧调用；新代码应明确区分图鉴与格子。 */
export const itemIconUrl = itemBookIconUrl
export const itemIconUrlByName = itemGridIconUrlByName
"""
open(TS, "w", encoding="utf-8").write(content)

print(f"icons written: book={len(book_by_item)} grid={len(grid_by_item)}, missing: {len(missing)}, total MB: {total_bytes/1024/1024:.2f}")
print("missing:", missing)
print("256 fallback:", fallbacks)
print("ts:", TS)
