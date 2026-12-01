"""生成官方 UI 素材（主页背景/会场图/角色头像/仪器图标）与前端映射。"""
import json
import os
from PIL import Image

BASE = r"D:\workspace\gavel"
SRC = os.path.join(BASE, "analysis", "nte", "ui")
PUB = os.path.join(BASE, "instant-auction", "public", "images")
TS = os.path.join(BASE, "instant-auction", "src", "data", "officialArt.ts")
os.makedirs(os.path.join(PUB, "characters"), exist_ok=True)
os.makedirs(os.path.join(PUB, "instruments"), exist_ok=True)
os.makedirs(os.path.join(PUB, "venues"), exist_ok=True)


def save_webp(src, out, size=None, quality=84):
    im = Image.open(src).convert("RGBA")
    if size:
        im.thumbnail(size, Image.LANCZOS)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, "WEBP", quality=quality, method=6)
    return os.path.getsize(out)


sizes = {}
sizes["bg-main"] = save_webp(os.path.join(SRC, "main", "bg-main.png"), os.path.join(PUB, "bg-main.webp"), (1600, 1600), 80)
# s1=真珠(红厅), s2=海贝(仓库), s3=珊瑚(绿厅)
venue_files = {"pearl": "venue-s1.png", "shell": "venue-s2.png", "coral": "venue-s3.png"}
for key, f in venue_files.items():
    sizes[f"venue-{key}"] = save_webp(os.path.join(SRC, "main", f), os.path.join(PUB, "venues", f"{key}.webp"), (608, 376), 84)

chars = json.load(open(os.path.join(BASE, "analysis", "nte", "DT_BidKingCharacter.json"), encoding="utf-8"))[0]["Rows"]
char_map = {}
for key, row in chars.items():
    name = row["Name"]["SourceString"].strip()
    asset = row["MapMiniImage"]["AssetPathName"].split("/")[-1].split(".")[0]
    src = os.path.join(SRC, "avatars", asset + ".png")
    if not os.path.exists(src):
        print("missing avatar", asset)
        continue
    out = os.path.join(PUB, "characters", asset + ".webp")
    sizes[f"char-{name}"] = save_webp(src, out, (200, 200), 86)
    char_map[name] = f"images/characters/{asset}.webp"

instruments = json.load(open(os.path.join(BASE, "analysis", "nte", "instruments-map.json"), encoding="utf-8"))
inst_map = {}
for entry in instruments:
    src = os.path.join(SRC, "instruments", entry["iconFile"])
    if not os.path.exists(src):
        continue
    out = os.path.join(PUB, "instruments", entry["iconFile"].replace(".png", ".webp"))
    sizes[f"inst-{entry['name']}"] = save_webp(src, out, (100, 100), 86)
    inst_map[entry["name"]] = f"images/instruments/{entry['iconFile'].replace('.png', '.webp')}"


def js_dict(mapping):
    return "\n".join(f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}," for k, v in sorted(mapping.items()))


content = f"""// 官方 UI 素材映射（自动生成，勿手改）
// 来源：NTE 官方资源（UI/Bid/MainBGImage、UI_Icon/AvatarImage、UI/Bid/ItemIcon），已转 1600/608/200/100 WebP。
// 生成脚本：analysis/build_official_art.py
export const HOME_BG_FILE = 'images/bg-main.webp'

export const VENUE_ART: Record<string, string> = {{
  shell: 'images/venues/shell.webp',
  coral: 'images/venues/coral.webp',
  pearl: 'images/venues/pearl.webp',
}}

export const CHARACTER_AVATAR_BY_NAME: Record<string, string> = {{
{js_dict(char_map)}
}}

export const INSTRUMENT_ICON_BY_NAME: Record<string, string> = {{
{js_dict(inst_map)}
}}

const ART_BASE = `${{import.meta.env.BASE_URL}}`

export function artUrl(file: string | null | undefined): string | null {{
  return file ? `${{ART_BASE}}${{file}}` : null
}}

export function homeBgUrl(): string {{
  return `${{ART_BASE}}${{HOME_BG_FILE}}`
}}

export function venueArtUrl(venueId: string | null | undefined): string | null {{
  if (!venueId) return null
  return artUrl(VENUE_ART[venueId] ?? null)
}}

export function characterAvatarUrl(name: string | null | undefined): string | null {{
  if (!name) return null
  return artUrl(CHARACTER_AVATAR_BY_NAME[name] ?? CHARACTER_AVATAR_BY_NAME[name.trim()] ?? null)
}}

export function instrumentIconUrlByName(name: string | null | undefined): string | null {{
  if (!name) return null
  return artUrl(INSTRUMENT_ICON_BY_NAME[name] ?? INSTRUMENT_ICON_BY_NAME[name.trim()] ?? null)
}}
"""
open(TS, "w", encoding="utf-8").write(content)

print(json.dumps({
    "assets": len(sizes),
    "totalKB": round(sum(sizes.values()) / 1024, 1),
    "characters": len(char_map),
    "instruments": len(inst_map),
    "ts": TS,
}, ensure_ascii=False, indent=1))
