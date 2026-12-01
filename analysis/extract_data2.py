"""Definitive extraction of 数据记录 -> JSON datasets used by the web game.

Outputs (analysis/extracted/):
  items.json, instruments.json, characters.json, venues.json
  games-<venue>.json.gz
  validation.txt, summary.md
"""
import gzip
import json
import os
import re
from collections import Counter, defaultdict

from openpyxl import load_workbook

BASE = r"D:\workspace\gavel\数据记录"
OUT = r"D:\workspace\gavel\analysis\extracted"
OFFICIAL_NTE = r"D:\workspace\gavel\analysis\nte"
os.makedirs(OUT, exist_ok=True)
report = []


def log(*a):
    report.append(" ".join(str(x) for x in a))


def official_character_effects():
    path = os.path.join(OFFICIAL_NTE, "DT_BidKingCharacter.json")
    if not os.path.exists(path):
        return {}
    payload = json.loads(open(path, encoding="utf-8").read())
    rows = payload[0].get("Rows", {}) if payload else {}
    result = {}
    for row in rows.values():
        name = ((row.get("Name") or {}).get("SourceString") or "").strip()
        effect = ((row.get("SkillDesc") or {}).get("SourceString") or "").strip()
        if name and effect:
            result[name] = effect
    return result


def official_instrument_effects():
    path = os.path.join(OFFICIAL_NTE, "DT_BidKingItem.json")
    if not os.path.exists(path):
        return {}
    payload = json.loads(open(path, encoding="utf-8").read())
    rows = payload[0].get("Rows", {}) if payload else {}
    result = {}
    for row in rows.values():
        name_field = row.get("ItemName")
        effect_field = row.get("ItemDesc")
        name = str(
            name_field.get("SourceString") if isinstance(name_field, dict) else (name_field or "")
        ).strip()
        effect = str(
            effect_field.get("SourceString") if isinstance(effect_field, dict) else (effect_field or "")
        ).strip()
        if name and effect:
            result[name] = effect
    return result


QUALITY_MAP = {"白色": "white", "绿色": "green", "蓝色": "blue", "紫色": "purple",
               "金色": "gold", "红色": "red", "特殊红色": "red_special"}
QUALITY_ORDER = ["white", "green", "blue", "purple", "gold", "red", "red_special"]
QUALITY_CN = {"white": "白色", "green": "绿色", "blue": "蓝色", "purple": "紫色",
              "gold": "金色", "red": "红色", "red_special": "特殊红色"}
QUALITY_COLOR = {"white": "#e8e6e1", "green": "#58d68d", "blue": "#46b6ff", "purple": "#b58aff",
                 "gold": "#ffb84d", "red": "#ff5f6d", "red_special": "#ff2d55"}
CATEGORY_SET = {"古董", "宝石", "科技", "日用", "食品", "异象"}
VENUE_FILES = {
    "shell": ("达芙蒂尔海贝场完整记录_20261028_160305.txt", "海贝场", "低级场"),
    "coral": ("达芙蒂尔珊瑚场完整记录_20261028_160305.txt", "珊瑚场", "中级场"),
    "pearl": ("达芙蒂尔真珠场完整记录_20261028_160305.txt", "真珠场", "高级场"),
}
GAME_SPLIT = re.compile(r"^----- 第 (\d+) 局 -----（(.+?)）\s*$")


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
        if not quality or str(category).strip() not in CATEGORY_SET:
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
            "special": quality == "red_special",
        })
    return items


# ---------------------------------------------------------- instruments
def parse_instruments():
    wb = load_workbook(os.path.join(BASE, "仪器清单.xlsx"), data_only=True)
    official_effects = official_instrument_effects()
    instruments = []
    for row in wb["仪器清单"].iter_rows(min_row=2, values_only=True):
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
    for row in wb["仪器组"].iter_rows(min_row=2, values_only=True):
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
    mapping = defaultdict(list)
    for row in wb["组-仪器明细"].iter_rows(min_row=2, values_only=True):
        if not row or not row[0]:
            continue
        mapping[str(row[0]).strip()].append((int(row[1]), str(row[2]).strip()))
    for g in groups:
        pairs = sorted(mapping.get(g["name"], []))
        if pairs:
            g["instruments"] = [name for _, name in pairs]
            g["count"] = len(pairs)
    for instrument in instruments:
        official = official_effects.get(instrument["name"])
        if official:
            instrument["effect"] = official
    return {"groups": groups, "instruments": instruments}


# ----------------------------------------------------------- characters
def parse_characters():
    wb = load_workbook(os.path.join(BASE, "角色清单.xlsx"), data_only=True)
    official_effects = official_character_effects()
    chars = []
    for row in wb["角色清单"].iter_rows(min_row=2, values_only=True):
        if not row or not row[1]:
            continue
        idx, name, _avatar, desc, line, skill, effect = row[:7]
        chars.append({
            "index": int(idx), "name": str(name).strip(), "desc": str(desc or "").strip(),
            "line": str(line or "").strip(), "skill": str(skill or "").strip(),
            "effect": official_effects.get(str(name).strip(), str(effect or "").strip()), "skills": [],
        })
    by_name = {c["name"]: c for c in chars}
    for row in wb["技能结构化"].iter_rows(min_row=2, values_only=True):
        if not row or not row[1]:
            continue
        idx, name, skill, timing, rounds, display, target, count, note = row[:9]
        ch = by_name.get(str(name).strip())
        if not ch:
            continue
        ch["skills"].append({
            "skill": str(skill or "").strip(), "timing": str(timing or "").strip(),
            "rounds": str(rounds or "").strip(), "display": str(display or "").strip(),
            "target": str(target or "").strip(), "count": str(count or "").strip(),
            "note": str(note or "").strip(),
        })
    return chars


# --------------------------------------------------------------- records
def parse_layout(text):
    items = []
    if not text or text.strip() in ("未记录", ""):
        return items
    for piece in text.replace("\n", "；").split("；"):
        piece = piece.strip()
        if not piece:
            continue
        m = re.match(r"^(\d+),(\d+),(\d+)x(\d+),(白色|绿色|蓝色|紫色|金色|红色|特殊红色)/(.+)$", piece)
        if not m:
            continue
        x, y, w, h = (int(m.group(i)) for i in range(1, 5))
        raw_name = m.group(6).strip()
        quality = QUALITY_MAP[m.group(5)]
        if raw_name.endswith("!"):
            raw_name = raw_name[:-1]
            quality = "red_special"
        items.append({"x": x, "y": y, "w": w, "h": h, "cells": w * h,
                      "quality": quality, "name": raw_name, "special": quality == "red_special"})
    return items


def parse_warehouse(text):
    items = []
    if not text or text.strip() in ("未记录", ""):
        return items
    for piece in text.replace("\n", "、").split("、"):
        piece = piece.strip()
        if not piece:
            continue
        m = re.match(r"^(白色|绿色|蓝色|紫色|金色|红色|特殊红色)/(.+?)(?:×(\d+))?$", piece)
        if not m:
            continue
        raw_name = m.group(2).strip()
        quality = QUALITY_MAP[m.group(1)]
        if raw_name.endswith("!"):
            raw_name = raw_name[:-1]
            quality = "red_special"
        count = int(m.group(3) or 1)
        for _ in range(count):
            items.append({"x": None, "y": None, "w": None, "h": None, "cells": None,
                          "quality": quality, "name": raw_name, "special": quality == "red_special"})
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
    for piece in re.split(r"[；;]", text or ""):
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
                    hit["quality"] = QUALITY_MAP[m.group(1) + "色"]
                    hit["value"] = int(m.group(2).replace(",", ""))
                elif kind == "purple_gold_red_count":
                    hit["value"] = int(m.group(1).replace(",", ""))
                else:
                    hit["count"] = int(m.group(1).replace(",", ""))
                break
        out.append(hit or {"kind": "other", "raw": piece})
    return out


def parse_players(block_lines):
    joined = []
    buf = None
    for ln in block_lines:
        s = ln.strip()
        m = re.match(r"^(玩家[1-4])：(.*)$", s)
        if m:
            if buf:
                joined.append(buf)
            buf = {"slot": m.group(1), "text": m.group(2)}
        elif buf is not None and s and not re.match(
                r"^(玩家[1-4]|拍卖师公开情报|成交|技能信息|特殊规则|闪耀之心|翻倍标记|仓库|物品布局|总格数|实际价值|场次|箱子类型)", s):
            if "出价" in s or "使用" in s or s.startswith("）"):
                buf["text"] += " " + s
    if buf:
        joined.append(buf)
    players = []
    for p in joined:
        text = re.sub(r"\s+", " ", p["text"]).strip()
        name = ""
        char = ""
        skill = ""
        m = re.search(r"角色([^，）]+?)(?:·技能([^，）]+?))?(?:，本机)?）", text)
        if m:
            char = m.group(1).strip()
            skill = (m.group(2) or "").strip()
        name = re.split(r"（角色| 第\d回合| 使用", text)[0].strip()
        uses = re.findall(r"第(\d)回合 使用([^；;]+?)(?=；|$| 第\d回合)", text)
        bids = re.findall(r"第(\d)回合 出价\s*([\d,]+)", text)
        players.append({
            "slot": p["slot"], "name": name, "character": char, "skill": skill,
            "uses": [{"round": int(r), "instrument": i.strip()} for r, i in uses],
            "bids": [{"round": int(r), "amount": int(a.replace(",", ""))} for r, a in bids],
        })
    return players


def parse_game(venue_key, index, date, block_lines, item_lookup):
    fields = {}
    for ln in block_lines:
        s = ln.strip()
        m = re.match(r"^([^：]{2,10})：(.*)$", s)
        if m:
            key, val = m.group(1), m.group(2)
            fields[key] = (fields[key] + "\n" + val) if key in fields else val

    layout = parse_layout(fields.get("物品布局", ""))
    warehouse = parse_warehouse(fields.get("仓库物品", ""))
    items = layout if layout else warehouse
    has_layout = bool(layout)

    color_counts = {}
    m = re.search(r"白色(\d+) 绿色(\d+) 蓝色(\d+) 紫色(\d+) 金色(\d+) 红色(\d+) 特殊红色(\d+)", fields.get("仓库六色件数", ""))
    if m:
        for i, q in enumerate(QUALITY_ORDER):
            color_counts[q] = int(m.group(i + 1))
    m = re.search(r"紫翻倍=(\S+) 金翻倍=(\S+)", fields.get("翻倍标记", ""))
    doubling = {"purple": m.group(1) == "有", "gold": m.group(2) == "有"} if m else None
    shining_raw = fields.get("闪耀之心", "").strip()
    shining = True if shining_raw == "有" else None if shining_raw in ("", "未记录") else False

    winner = None
    m = re.match(r"^玩家(\d+) (.+?)，成交价 ([\d,]+)，实际价值 ([\d,]+)，收益 (-?[\d,]+)$", fields.get("成交", "").strip())
    if m:
        winner = {"slot": f"玩家{m.group(1)}", "name": m.group(2).strip(),
                  "price": int(m.group(3).replace(",", "")),
                  "realValue": int(m.group(4).replace(",", "")),
                  "profit": int(m.group(5).replace(",", ""))}

    def to_int(key):
        try:
            return int(fields.get(key, "").replace(",", ""))
        except ValueError:
            return None

    return {
        "venue": venue_key, "index": index, "date": date.strip(),
        "boxType": fields.get("箱子类型", "").strip(),
        "shining": shining,
        "doubling": doubling,
        "hasLayout": has_layout,
        "items": items,
        "cells": to_int("总格数"),
        "colorCounts": color_counts,
        "realValue": to_int("实际价值"),
        "specialRule": fields.get("特殊规则", "").strip() or None,
        "clues": parse_clue(fields.get("拍卖师公开情报", "")) if "拍卖师公开情报" in fields else [],
        "players": parse_players(block_lines),
        "winner": winner,
        "skillInfo": fields.get("技能信息", "").strip() or None,
    }


def percentile(values, p):
    if not values:
        return None
    s = sorted(values)
    k = max(0, min(len(s) - 1, int(round((p / 100.0) * (len(s) - 1)))))
    return s[k]


def parse_venue(venue_key, filename, venue_cn, tier, item_lookup):
    text = open(os.path.join(BASE, filename), encoding="utf-8").read()
    lines = text.splitlines()
    game_start = next(i for i, ln in enumerate(lines) if ln.strip().startswith("----- 第 1 局 -----"))
    games = []
    cur = None
    for ln in lines[game_start:]:
        m = GAME_SPLIT.match(ln.strip())
        if m:
            if cur:
                games.append(parse_game(venue_key, cur[0], cur[1], cur[2], item_lookup))
            cur = [int(m.group(1)), m.group(2), []]
        elif cur is not None:
            if ln.strip().startswith("====="):
                break
            cur[2].append(ln)
    if cur:
        games.append(parse_game(venue_key, cur[0], cur[1], cur[2], item_lookup))

    header = "\n".join(lines[:game_start])
    meta = {
        "venue": venue_key, "name": venue_cn, "tier": tier, "games": len(games),
        "recordAvgValue": None, "recordAvgCells": None, "recordPerColor": {}, "recordOverallRatio": {},
    }
    m = re.search(r"每局平均实际价值：([\d,]+)（基于(\d+)局）", header)
    if m:
        meta["recordAvgValue"] = int(m.group(1).replace(",", ""))
    m = re.search(r"平均总格数：([\d.]+)格", header)
    if m:
        meta["recordAvgCells"] = float(m.group(1))
    for ln in header.splitlines():
        if "记录统计均价" in ln:
            for cm in re.finditer(r"([白绿蓝紫金红])色 均价 ([\d,]+)、中位价 ([\d,]+)（([\d,]+)件）", ln):
                meta["recordPerColor"][QUALITY_MAP[cm.group(1) + "色"]] = {
                    "avg": int(cm.group(2).replace(",", "")),
                    "median": int(cm.group(3).replace(",", "")),
                    "count": int(cm.group(4).replace(",", "")),
                }
        if ln.strip().startswith("整体六色比例"):
            for cm in re.finditer(r"([白绿蓝紫金红]) ([\d.]+)%（([\d,]+)）", ln):
                meta["recordOverallRatio"][QUALITY_MAP[cm.group(1) + "色"]] = {
                    "pct": float(cm.group(2)), "count": int(cm.group(3).replace(",", ""))}

    # ---- computed stats from parsed games
    box_types = Counter(g["boxType"] for g in games if g["boxType"])
    valid_games = [g for g in games if g["items"] and g["realValue"] is not None]
    box_stats = {}
    for box in box_types:
        gl = [g for g in valid_games if g["boxType"] == box]
        if not gl:
            continue
        color_items = Counter()
        for g in gl:
            for it in g["items"]:
                color_items[it["quality"]] += 1
        total_items = sum(color_items.values())
        box_stats[box] = {
            "games": len(gl),
            "weight": round(len(gl) / len(valid_games), 4) if valid_games else 0,
            "avgItems": round(sum(len(g["items"]) for g in gl) / len(gl), 2),
            "avgCells": round(sum(g["cells"] for g in gl if g["cells"]) / max(1, len([g for g in gl if g["cells"]])), 2),
            "avgValue": round(sum(g["realValue"] for g in gl) / len(gl)),
            "colorRatios": {q: round(color_items[q] / total_items, 4) for q in QUALITY_ORDER if color_items[q]},
            "specialRules": dict(Counter(g["specialRule"] for g in gl if g["specialRule"])),
            "doublingGames": sum(1 for g in gl if g["doubling"] and (g["doubling"]["purple"] or g["doubling"]["gold"])),
            "shiningGames": sum(1 for g in gl if g["shining"]),
        }

    all_items = [it for g in valid_games for it in g["items"]]
    color_items = Counter(it["quality"] for it in all_items)
    total_items = sum(color_items.values())
    items_per_game = [len(g["items"]) for g in valid_games]
    cells_list = [g["cells"] for g in valid_games if g["cells"]]
    values = [g["realValue"] for g in valid_games]
    meta.update({
        "validGames": len(valid_games),
        "avgItems": round(sum(items_per_game) / len(items_per_game), 2),
        "avgCells": round(sum(cells_list) / len(cells_list), 2),
        "avgValue": round(sum(values) / len(values)),
        "itemsRange": [min(items_per_game), max(items_per_game)],
        "itemsPercentiles": {p: percentile(items_per_game, p) for p in (5, 10, 25, 50, 75, 90, 95)},
        "cellsRange": [min(cells_list), max(cells_list)],
        "cellsPercentiles": {p: percentile(cells_list, p) for p in (5, 10, 25, 50, 75, 90, 95)},
        "qualityRatios": {q: round(color_items[q] / total_items, 4) for q in QUALITY_ORDER},
        "boxTypes": box_stats,
        "boxTypeDistribution": {box: round(cnt / sum(box_types.values()), 4) for box, cnt in box_types.items()},
        "specialRules": dict(Counter(g["specialRule"] for g in valid_games if g["specialRule"])),
        "doublingGames": {
            "purple": sum(1 for g in valid_games if g["doubling"] and g["doubling"]["purple"]),
            "gold": sum(1 for g in valid_games if g["doubling"] and g["doubling"]["gold"]),
            "none": sum(1 for g in valid_games if g["doubling"] and not g["doubling"]["purple"] and not g["doubling"]["gold"]),
            "unknown": sum(1 for g in valid_games if g["doubling"] is None),
        },
        "shiningGames": {"yes": sum(1 for g in valid_games if g["shining"]),
                          "no": sum(1 for g in valid_games if g["shining"] is False),
                          "unknown": sum(1 for g in valid_games if g["shining"] is None)},
        "clueKinds": dict(Counter(c["kind"] for g in games for c in g["clues"])),
        "clueCounts": dict(Counter(len(g["clues"]) for g in games)),
        "itemCountDistribution": dict(sorted(Counter(items_per_game).items())),
    })

    # per-clue parameter distributions
    clue_params = defaultdict(Counter)
    for g in games:
        for c in g["clues"]:
            if "count" in c:
                clue_params[c["kind"]][c["count"]] += 1
            elif "quality" in c and "value" in c:
                clue_params[c["kind"]][c["value"]] += 1
            elif "value" in c:
                clue_params[c["kind"]][c["value"]] += 1
    meta["clueParamSamples"] = {k: dict(v.most_common(20)) for k, v in clue_params.items()}

    # validation
    checks = {"checked": 0, "nameMissing": Counter(), "qualityMismatch": 0,
              "valueMismatch": 0, "valueFixed": 0, "cellsMismatch": 0, "colorMismatch": 0}
    for g in valid_games:
        checks["checked"] += 1
        total = 0
        qc = Counter()
        for it in g["items"]:
            qc[it["quality"]] += 1
            catalog = item_lookup.get(it["name"])
            if catalog is None:
                checks["nameMissing"][it["name"]] += 1
                continue
            if catalog["quality"] != it["quality"]:
                checks["qualityMismatch"] += 1
            price = catalog["price"]
            if g["doubling"]:
                if g["doubling"]["purple"] and it["quality"] == "purple":
                    price *= 2
                if g["doubling"]["gold"] and it["quality"] == "gold":
                    price *= 2
            total += price
        if total != g["realValue"]:
            checks["valueMismatch"] += 1
        if g["cells"] and g["hasLayout"] and sum(it["cells"] for it in g["items"]) != g["cells"]:
            checks["cellsMismatch"] += 1
        if g["colorCounts"] and any(g["colorCounts"].get(q, 0) != qc.get(q, 0) for q in QUALITY_ORDER):
            checks["colorMismatch"] += 1
    log(f"[{venue_cn}] games={len(games)} valid={len(valid_games)} layoutGames={sum(1 for g in valid_games if g['hasLayout'])} "
        f"checked={checks['checked']} nameMissing={dict(checks['nameMissing'])} "
        f"qualityMismatch={checks['qualityMismatch']} valueMismatch={checks['valueMismatch']} "
        f"cellsMismatch={checks['cellsMismatch']} colorMismatch={checks['colorMismatch']}")
    return meta, games, checks


def main():
    items = parse_items()
    instruments = parse_instruments()
    characters = parse_characters()
    item_lookup = {i["name"]: i for i in items}
    log(f"items={len(items)} qualities={dict(Counter(i['quality'] for i in items))} categories={dict(Counter(i['category'] for i in items))}")
    log(f"item price by quality: " + json.dumps({
        q: {"count": c, "min": min(i['price'] for i in items if i['quality'] == q),
            "max": max(i['price'] for i in items if i['quality'] == q),
            "avg": round(sum(i['price'] for i in items if i['quality'] == q) / c)}
        for q, c in Counter(i["quality"] for i in items).items()}, ensure_ascii=False))
    log(f"special red items: {[{'name': i['name'], 'price': i['price']} for i in items if i['quality'] == 'red_special']}")
    log(f"instruments groups={len(instruments['groups'])} instruments={len(instruments['instruments'])}; characters={len(characters)}")

    venues = {}
    all_checks = {}
    for key, (filename, cn, tier) in VENUE_FILES.items():
        meta, games, checks = parse_venue(key, filename, cn, tier, item_lookup)
        venues[key] = meta
        all_checks[key] = checks
        with gzip.open(os.path.join(OUT, f"games-{key}.json.gz"), "wt", encoding="utf-8") as f:
            json.dump(games, f, ensure_ascii=False)
        log(f"[{cn}] valid={meta['validGames']} avgItems={meta['avgItems']} avgCells={meta['avgCells']} "
            f"avgValue={meta['avgValue']} qualityRatios={meta['qualityRatios']} "
            f"boxes={list(meta['boxTypes'])} special={meta['specialRules']} shining={meta['shiningGames']}")

    json.dump(items, open(os.path.join(OUT, "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(instruments, open(os.path.join(OUT, "instruments.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(characters, open(os.path.join(OUT, "characters.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(venues, open(os.path.join(OUT, "venues.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(OUT, "validation.txt"), "w", encoding="utf-8").write("\n".join(report))
    print("done")
    for line in report:
        print(line)


if __name__ == "__main__":
    main()
