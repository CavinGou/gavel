"""Extract all 数据记录 into structured JSON + validation report.

Outputs (analysis/extracted/):
  items.json          - 227 items: quality/category/name/price/shape/cells
  instruments.json    - 17 groups + 42 instruments + mapping
  characters.json     - 9 characters + structured skill rows
  venues.json         - per-venue stats: box types, color ratios, avg value/cells,
                        special rules, doubling, shining, clue type counts
  games-<venue>.json.gz - all parsed games (layout items with positions/shapes/prices)
  validation.txt      - cross-check results
"""
import gzip
import json
import os
import re
from collections import Counter, defaultdict

from openpyxl import load_workbook

BASE = r"D:\workspace\gavel\数据记录"
OUT = r"D:\workspace\gavel\analysis\extracted"
os.makedirs(OUT, exist_ok=True)
report = []


def log(*a):
    s = " ".join(str(x) for x in a)
    report.append(s)


QUALITY_MAP = {"白色": "white", "绿色": "green", "蓝色": "blue", "紫色": "purple",
               "金色": "gold", "红色": "red", "特殊红色": "red_special"}
QUALITY_ORDER = ["white", "green", "blue", "purple", "gold", "red", "red_special"]
CATEGORY_SET = {"古董", "宝石", "科技", "日用", "食品", "异象"}


# ---------------------------------------------------------------- items
def parse_items():
    wb = load_workbook(os.path.join(BASE, "items.xlsx"), data_only=True)
    ws = wb["物品清单"]
    items = []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[2]:
            continue
        color, category, name, price, size = row[:5]
        quality = QUALITY_MAP.get(str(color).strip())
        if not quality or not CATEGORY_SET.intersection({str(category).strip()}):
            continue
        m = re.match(r"^(\d+)x(\d+)$", str(size).strip())
        if not m:
            continue
        w, h = int(m.group(1)), int(m.group(2))
        items.append({
            "id": f"item-{len(items) + 1:03d}",
            "name": str(name).strip(),
            "quality": quality,
            "category": str(category).strip(),
            "price": int(price),
            "shape": f"{w}x{h}",
            "w": w,
            "h": h,
            "cells": w * h,
        })
    return items


# ---------------------------------------------------------- instruments
def parse_instruments():
    wb = load_workbook(os.path.join(BASE, "仪器清单.xlsx"), data_only=True)

    instruments = []
    ws = wb["仪器清单"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[0]:
            continue
        name, _icon, category, display, count, target, stat, effect, groups = row[:9]
        instruments.append({
            "name": str(name).strip(),
            "category": str(category).strip(),
            "display": str(display).strip(),
            "count": str(count).strip(),
            "target": str(target).strip(),
            "stat": str(stat).strip(),
            "effect": str(effect).strip(),
            "groups": [g.strip() for g in str(groups or "").split("、") if g.strip()],
        })

    groups = []
    ws = wb["仪器组"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[0]:
            continue
        name, tier, gtype, price, price_note, count, i1, i2, i3, i4, i5, i6, _shot = row[:13]
        members = [x.strip() for x in [i1, i2, i3, i4, i5, i6] if x]
        groups.append({
            "name": str(name).strip(),
            "tier": str(tier).strip(),
            "type": str(gtype).strip(),
            "price": int(price or 0),
            "priceNote": str(price_note or ""),
            "count": int(count or len(members)),
            "instruments": members,
        })

    # group -> instruments mapping from 组-仪器明细 (authoritative order)
    ws = wb["组-仪器明细"]
    mapping = defaultdict(list)
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[0]:
            continue
        mapping[str(row[0]).strip()].append((int(row[1]), str(row[2]).strip()))
    for g in groups:
        pairs = sorted(mapping.get(g["name"], []))
        if pairs:
            g["instruments"] = [name for _, name in pairs]
            g["count"] = len(pairs)
    return {"groups": groups, "instruments": instruments}


# ----------------------------------------------------------- characters
def parse_characters():
    wb = load_workbook(os.path.join(BASE, "角色清单.xlsx"), data_only=True)
    chars = []
    ws = wb["角色清单"]
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[1]:
            continue
        idx, name, _avatar, desc, line, skill, effect = row[:7]
        chars.append({
            "index": int(idx),
            "name": str(name).strip(),
            "desc": str(desc or "").strip(),
            "line": str(line or "").strip(),
            "skill": str(skill or "").strip(),
            "effect": str(effect or "").strip(),
            "skills": [],
        })
    ws = wb["技能结构化"]
    by_name = {c["name"]: c for c in chars}
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[1]:
            continue
        idx, name, skill, timing, rounds, display, target, count, note = row[:9]
        ch = by_name.get(str(name).strip())
        if not ch:
            continue
        ch["skills"].append({
            "skill": str(skill or "").strip(),
            "timing": str(timing or "").strip(),
            "rounds": str(rounds or "").strip(),
            "display": str(display or "").strip(),
            "target": str(target or "").strip(),
            "count": str(count or "").strip(),
            "note": str(note or "").strip(),
        })
    return chars


# --------------------------------------------------------------- records
GAME_SPLIT = re.compile(r"^----- 第 (\d+) 局 -----（(.+?)）\s*$")
COLOR_CN = {"白": "white", "绿": "green", "蓝": "blue", "紫": "purple", "金": "gold", "红": "red"}
VENUE_FILES = {
    "shell": ("达芙蒂尔海贝场完整记录_20261028_160305.txt", "海贝场", "低级场"),
    "coral": ("达芙蒂尔珊瑚场完整记录_20261028_160305.txt", "珊瑚场", "中级场"),
    "pearl": ("达芙蒂尔真珠场完整记录_20261028_160305.txt", "真珠场", "高级场"),
}


def parse_color_stats_line(line):
    # 记录统计均价（...）：白色 均价 198、中位价 110（948件）　绿色 均价 1,024、中位价 610（1021件）...
    out = {}
    for m in re.finditer(r"([白绿蓝紫金红])色 均价 ([\d,]+)、中位价 ([\d,]+)（([\d,]+)件）", line):
        q = COLOR_CN[m.group(1)]
        out[q] = {"avg": int(m.group(2).replace(",", "")),
                  "median": int(m.group(3).replace(",", "")),
                  "count": int(m.group(4).replace(",", ""))}
    return out


def parse_ratio_line(line):
    # 整体六色比例：白 11.74%（948）　绿 12.64%（1021）...
    out = {}
    for m in re.finditer(r"([白绿蓝紫金红]) ([\d.]+)%（([\d,]+)）", line):
        out[COLOR_CN[m.group(1)]] = {"pct": float(m.group(2)), "count": int(m.group(3).replace(",", ""))}
    return out


def parse_box_ratio_line(line):
    # 浸水的包裹：白 11.29%（232）　绿 ...　红 2.68%（55）（93局）
    m = re.match(r"^(.+?)：白 [\d.]+%", line)
    if not m:
        return None
    box = m.group(1).strip()
    colors = {}
    for cm in re.finditer(r"([白绿蓝紫金红]) ([\d.]+)%（([\d,]+)）", line):
        colors[COLOR_CN[cm.group(1)]] = float(cm.group(2))
    games_m = re.search(r"（(\d+)局）", line)
    return {"box": box, "colors": colors, "games": int(games_m.group(1)) if games_m else None}


def parse_red_line(line):
    # 整体：普通红色 100.00%（222）　特殊红色 0.00%（0）　红色合计 222（360局）
    m = re.match(r"^(.+?)：普通红色 ([\d.]+)%（([\d,]+)）　特殊红色 ([\d.]+)%（([\d,]+)）　红色合计 ([\d,]+)（(\d+)局）", line)
    if not m:
        return None
    return {
        "box": m.group(1).strip(),
        "normalPct": float(m.group(2)),
        "normalCount": int(m.group(3).replace(",", "")),
        "specialPct": float(m.group(4)),
        "specialCount": int(m.group(5).replace(",", "")),
        "total": int(m.group(6).replace(",", "")),
        "games": int(m.group(7)),
    }


def parse_layout(text):
    items = []
    for piece in text.split("；"):
        piece = piece.strip()
        if not piece:
            continue
        m = re.match(r"^(\d+),(\d+),(\d+)x(\d+),(白色|绿色|蓝色|紫色|金色|红色|特殊红色)/(.+)$", piece)
        if not m:
            continue
        x, y, w, h = (int(m.group(i)) for i in range(1, 5))
        quality = QUALITY_MAP[m.group(5)]
        items.append({"x": x, "y": y, "w": w, "h": h, "cells": w * h, "quality": quality, "name": m.group(6).strip()})
    return items


CLUE_PATTERNS = [
    (re.compile(r"^([白绿蓝紫金红])色 总数量 ([\d,]+)"), "color_count"),
    (re.compile(r"^([白绿蓝紫金红])色 所占格数 ([\d,]+)"), "color_cells"),
    (re.compile(r"^([白绿蓝紫金红])色 平均价值 ([\d,]+)"), "color_avg_value"),
    (re.compile(r"^紫金红 总件数 ([\d,]+)"), "purple_gold_red_count"),
    (re.compile(r"^随机展示([\d,]+)件藏品的品质"), "random_quality"),
    (re.compile(r"^随机展示([\d,]+)件藏品的轮廓"), "random_outline"),
    (re.compile(r"^随机展示([\d,]+)件藏品。?$"), "random_full"),
]


def parse_clue(text):
    out = []
    for piece in re.split(r"[；;]", text):
        piece = re.sub(r"^\s*\d+[.、]\s*", "", piece.strip())
        piece = piece.split("（")[0].strip()
        if not piece:
            continue
        hit = None
        for pat, kind in CLUE_PATTERNS:
            m = pat.match(piece)
            if m:
                hit = {"kind": kind, "raw": piece}
                if kind.startswith("color_"):
                    hit["quality"] = COLOR_CN[m.group(1)]
                    hit["value"] = int(m.group(2).replace(",", ""))
                elif kind == "purple_gold_red_count":
                    hit["value"] = int(m.group(1).replace(",", ""))
                else:
                    hit["count"] = int(m.group(1).replace(",", ""))
                break
        if hit is None:
            hit = {"kind": "other", "raw": piece}
        out.append(hit)
    return out


def parse_players(block_lines):
    """Player lines may wrap across lines; join them, then parse slot entries."""
    joined = []
    buf = None
    for ln in block_lines:
        s = ln.strip()
        m = re.match(r"^(玩家[1-4])：(.*)$", s)
        if m:
            if buf:
                joined.append(buf)
            buf = {"slot": m.group(1), "text": m.group(2)}
        elif buf is not None and not re.match(r"^(玩家[1-4]|拍卖师公开情报|成交|技能信息|特殊规则|闪耀之心|翻倍标记|仓库|物品布局|总格数|实际价值|场次|箱子类型)", s):
            if s.startswith("）") or "出价" in s or "回合" in s:
                buf["text"] += " " + s
            # otherwise stop extension
    if buf:
        joined.append(buf)
    players = []
    for p in joined:
        text = re.sub(r"\s+", " ", p["text"]).strip()
        name_m = re.match(r"^(.*?)（角色([^）]*)(?:，本机)?）", text) or re.match(r"^(.*?)（", text)
        name = name_m.group(1).strip() if name_m else text.split("第1回合")[0].strip()
        char = ""
        skill = ""
        m = re.search(r"角色([^，）]+?)(?:·技能([^，）]+?))?(?:，本机)?）", text)
        if m:
            char = m.group(1).strip()
            skill = (m.group(2) or "").strip()
        else:
            m2 = re.search(r"角色([^，）]+?)，本机", text)
            if m2:
                char = m2.group(1).strip()
        uses = re.findall(r"第(\d)回合 使用([^；;]+)", text)
        bids = re.findall(r"第(\d)回合 出价\s*([\d,]+)", text)
        players.append({
            "slot": p["slot"],
            "name": name,
            "character": char,
            "skill": skill,
            "uses": [{"round": int(r), "instrument": i.strip()} for r, i in uses],
            "bids": [{"round": int(r), "amount": int(a.replace(",", ""))} for r, a in bids],
        })
    return players


def parse_game(venue_key, index, date, block_lines):
    fields = {}
    for ln in block_lines:
        s = ln.strip()
        m = re.match(r"^([^：]{2,10})：(.*)$", s)
        if m:
            key, val = m.group(1), m.group(2)
            if key in fields:
                fields[key] += "\n" + val
            else:
                fields[key] = val
    layout = parse_layout(fields.get("物品布局", ""))
    color_counts = {}
    m = re.search(r"白色(\d+) 绿色(\d+) 蓝色(\d+) 紫色(\d+) 金色(\d+) 红色(\d+) 特殊红色(\d+)", fields.get("仓库六色件数", ""))
    if m:
        for i, q in enumerate(QUALITY_ORDER):
            color_counts[q] = int(m.group(i + 1))
    m = re.search(r"紫翻倍=(\S+) 金翻倍=(\S+)", fields.get("翻倍标记", ""))
    doubling = {"purple": m.group(1) == "有", "gold": m.group(2) == "有"} if m else None
    shining_raw = fields.get("闪耀之心", "").strip()
    shining = True if shining_raw == "有" else False if shining_raw == "无" else None
    players = parse_players(block_lines)
    winner = None
    m = re.match(r"^玩家(\d+) (.+?)，成交价 ([\d,]+)，实际价值 ([\d,]+)，收益 (-?[\d,]+)$", fields.get("成交", "").strip())
    if m:
        winner = {
            "slot": f"玩家{m.group(1)}",
            "name": m.group(2).strip(),
            "price": int(m.group(3).replace(",", "")),
            "realValue": int(m.group(4).replace(",", "")),
            "profit": int(m.group(5).replace(",", "")),
        }
    try:
        cells = int(fields.get("总格数", "").replace(",", ""))
    except ValueError:
        cells = None
    try:
        real_value = int(fields.get("实际价值", "").replace(",", ""))
    except ValueError:
        real_value = None
    clues = parse_clue(fields.get("拍卖师公开情报", "")) if "拍卖师公开情报" in fields else []
    return {
        "venue": venue_key,
        "index": index,
        "date": date.strip(),
        "boxType": fields.get("箱子类型", "").strip(),
        "shining": shining,
        "doubling": doubling,
        "layout": layout,
        "cells": cells,
        "colorCounts": color_counts,
        "realValue": real_value,
        "specialRule": fields.get("特殊规则", "").strip() or None,
        "clues": clues,
        "players": players,
        "winner": winner,
        "skillInfo": fields.get("技能信息", "").strip() or None,
        "rawPlayerLines": [ln.strip() for ln in block_lines if ln.strip().startswith(("玩家1：", "玩家2：", "玩家3：", "玩家4："))],
    }


def parse_venue(venue_key, filename, venue_cn, tier, item_lookup):
    text = open(os.path.join(BASE, filename), encoding="utf-8").read()
    lines = text.splitlines()

    # split: aggregate header vs games vs trailing stats
    game_start = next(i for i, ln in enumerate(lines) if ln.strip().startswith("----- 第 1 局 -----"))
    games = []
    cur = None
    for ln in lines[game_start:]:
        m = GAME_SPLIT.match(ln.strip())
        if m:
            if cur:
                games.append(parse_game(venue_key, cur[0], cur[1], cur[2]))
            cur = [int(m.group(1)), m.group(2), []]
        elif cur is not None:
            if ln.strip().startswith("====="):
                break
            cur[2].append(ln)
    if cur:
        games.append(parse_game(venue_key, cur[0], cur[1], cur[2]))

    header = "\n".join(lines[:game_start])
    meta = {
        "venue": venue_key,
        "name": venue_cn,
        "tier": tier,
        "games": len(games),
        "avgRealValue": None,
        "avgCells": None,
        "perColor": {},
        "overallRatio": {},
        "boxTypes": {},
        "specialRules": {},
        "doubling": {},
        "shining": {},
        "clueKinds": {},
        "redDetail": {},
    }
    m = re.search(r"每局平均实际价值：([\d,]+)（基于(\d+)局）", header)
    if m:
        meta["avgRealValue"] = int(m.group(1).replace(",", ""))
    m = re.search(r"平均总格数：([\d.]+)格", header)
    if m:
        meta["avgCells"] = float(m.group(1))
    for ln in header.splitlines():
        if "记录统计均价" in ln:
            meta["perColor"] = parse_color_stats_line(ln)
        if ln.strip().startswith("整体六色比例"):
            meta["overallRatio"] = parse_ratio_line(ln)

    # trailing statistics sections
    tail_start = next((i for i, ln in enumerate(lines) if ln.strip().startswith("===== ") and "统计" in ln), len(lines))
    tail = lines[tail_start:]
    red_section = False
    for ln in tail:
        s = ln.strip()
        if s.startswith("====="):
            red_section = "红色物品：普通红色" in s
            continue
        box = parse_box_ratio_line(s)
        if box:
            if red_section:
                meta["redDetail"][box["box"]] = box
            else:
                meta["boxTypes"][box["box"]] = box
            continue
        rd = parse_red_line(s)
        if rd:
            meta["redDetail"][rd["box"]] = rd

    # per-game derived stats
    special = Counter()
    doubling = Counter()
    shining = Counter()
    clues = Counter()
    for g in games:
        if g["specialRule"]:
            special[g["specialRule"]] += 1
        if g["doubling"] is None:
            doubling["未记录"] += 1
        else:
            doubling[("紫" if g["doubling"]["purple"] else "无") + "紫/" + ("金" if g["doubling"]["gold"] else "无") + "金"] += 1
        shining["有" if g["shining"] else "无" if g["shining"] is False else "未记录"] += 1
        for c in g["clues"]:
            clues[c["kind"]] += 1
    meta["specialRules"] = dict(special)
    meta["doubling"] = dict(doubling)
    meta["shining"] = dict(shining)
    meta["clueKinds"] = dict(clues)

    # validation
    name_miss = 0
    quality_mismatch = 0
    price_sum_mismatch = 0
    cells_mismatch = 0
    count_mismatch = 0
    checked = 0
    for g in games:
        if g["realValue"] is None or not g["layout"]:
            continue
        checked += 1
        total = 0
        q_counter = Counter()
        for it in g["layout"]:
            q_counter[it["quality"]] += 1
            catalog = item_lookup.get(it["name"])
            if catalog is None:
                name_miss += 1
            else:
                if catalog["quality"] != it["quality"]:
                    quality_mismatch += 1
                total += catalog["price"]
        if total != g["realValue"]:
            price_sum_mismatch += 1
        if g["cells"] is not None and sum(it["cells"] for it in g["layout"]) != g["cells"]:
            cells_mismatch += 1
        for q in QUALITY_ORDER:
            if g["colorCounts"] and g["colorCounts"].get(q, 0) != q_counter.get(q, 0):
                count_mismatch += 1
                break
    log(f"[{venue_cn}] games={len(games)} checked={checked} nameMissing={name_miss} "
        f"qualityMismatch={quality_mismatch} priceSumMismatch={price_sum_mismatch} "
        f"cellsMismatch={cells_mismatch} colorCountMismatchGames={count_mismatch}")
    return meta, games


def main():
    items = parse_items()
    instruments = parse_instruments()
    characters = parse_characters()
    log(f"items: {len(items)}; qualities={dict(Counter(i['quality'] for i in items))}; "
        f"categories={dict(Counter(i['category'] for i in items))}; shapes={sorted(set(i['shape'] for i in items))}")
    log(f"instruments: groups={len(instruments['groups'])}, instruments={len(instruments['instruments'])}")
    log(f"characters: {len(characters)}")

    item_lookup = {i["name"]: i for i in items}
    dup = [name for name, cnt in Counter(i["name"] for i in items).items() if cnt > 1]
    log("duplicate item names:", dup or "none")

    venues = {}
    for key, (filename, cn, tier) in VENUE_FILES.items():
        meta, games = parse_venue(key, filename, cn, tier, item_lookup)
        venues[key] = meta
        with gzip.open(os.path.join(OUT, f"games-{key}.json.gz"), "wt", encoding="utf-8") as f:
            json.dump(games, f, ensure_ascii=False)
        log(f"[{cn}] avgValue={meta['avgRealValue']} avgCells={meta['avgCells']} "
            f"boxes={list(meta['boxTypes'])} special={meta['specialRules']} "
            f"doubling={meta['doubling']} shining={meta['shining']}")

    json.dump(items, open(os.path.join(OUT, "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(instruments, open(os.path.join(OUT, "instruments.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(characters, open(os.path.join(OUT, "characters.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(venues, open(os.path.join(OUT, "venues.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(OUT, "validation.txt"), "w", encoding="utf-8").write("\n".join(report))
    print("extraction done")
    for line in report:
        print(line)


if __name__ == "__main__":
    main()
