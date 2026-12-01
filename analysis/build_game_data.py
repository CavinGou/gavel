"""Build project-ready game data from analysis/extracted.

Writes:
  instant-auction/src/data/realGameData.ts   (frontend, typed TS)
  gavel-server/real-game-data.mjs            (backend ESM copy for loot generation)
  analysis/data-summary.md                   (human-readable summary)
"""
import gzip
import json
import os

ROOT = r"D:\workspace\gavel"
OUT = os.path.join(ROOT, "analysis", "extracted")
items = json.load(open(os.path.join(OUT, "items.json"), encoding="utf-8"))
instruments = json.load(open(os.path.join(OUT, "instruments.json"), encoding="utf-8"))
characters = json.load(open(os.path.join(OUT, "characters.json"), encoding="utf-8"))
venues = json.load(open(os.path.join(OUT, "venues.json"), encoding="utf-8"))

QUALITY_META = [
    {"key": "white", "label": "白色", "color": "#A5A5A5", "order": 0, "valueTier": 1},
    {"key": "green", "label": "绿色", "color": "#42D7AE", "order": 1, "valueTier": 2},
    {"key": "blue", "label": "蓝色", "color": "#3F99FF", "order": 2, "valueTier": 3},
    {"key": "purple", "label": "紫色", "color": "#9041FE", "order": 3, "valueTier": 4},
    {"key": "gold", "label": "金色", "color": "#FE6F37", "order": 4, "valueTier": 5},
    {"key": "red", "label": "红色", "color": "#FF3433", "order": 5, "valueTier": 6},
    {"key": "red_special", "label": "特殊红色", "color": "#FF3433", "order": 6, "valueTier": 7},
]
CATEGORIES = ["古董", "宝石", "科技", "日用", "食品", "异象"]

RULES = {
    "box": {"width": 10, "height": 25, "cells": 250},
    "rounds": 5,
    "overtimeRound": 6,
    "buyoutMultipliers": {"1": 2.0, "2": 1.6, "3": 1.3, "4": 1.1},
    "dividendRate": 0.1,
    "clueRounds": [1, 3],
    "specialRules": {
        "天黑了": "特殊场地规则（记录中出现）：具体效果未在数据中说明，UI 需按官方表现还原。",
        "闪耀之心": "本局所有 1x1 物品转化为珠宝类（本身是珠宝的不变，非珠宝按其颜色变成同色珠宝）。",
        "翻倍标记": "紫翻倍=有 → 全部紫色物品实际价值×2；金翻倍=有 → 全部金色物品实际价值×2。",
        "特殊红色": "6 件特殊红色物品（记录中以名字后加 ! 标记），单价 500 万~2267 万，按普通红色参与规则但不计入普通红色统计。",
    },
}


def compact_items():
    return [
        {
            "id": i["id"], "name": i["name"], "quality": i["quality"], "category": i["category"],
            "price": i["price"], "shape": i["shape"], "w": i["w"], "h": i["h"], "cells": i["cells"],
        }
        for i in items
    ]


def compact_venues():
    out = {}
    for key, v in venues.items():
        out[key] = {
            "venue": key,
            "name": v["name"],
            "tier": v["tier"],
            "games": v["validGames"],
            "avgItems": v["avgItems"],
            "avgCells": v["avgCells"],
            "avgValue": v["avgValue"],
            "itemsRange": v["itemsRange"],
            "itemsPercentiles": v["itemsPercentiles"],
            "cellsRange": v["cellsRange"],
            "cellsPercentiles": v["cellsPercentiles"],
            "qualityRatios": v["qualityRatios"],
            "boxTypeDistribution": v["boxTypeDistribution"],
            "boxTypes": v["boxTypes"],
            "specialRules": v["specialRules"],
            "doublingGames": v["doublingGames"],
            "shiningGames": v["shiningGames"],
            "clueKinds": v["clueKinds"],
            "clueCounts": v["clueCounts"],
        }
    return out


def emit_ts():
    payload = {
        "QUALITY_META": QUALITY_META,
        "CATEGORIES": CATEGORIES,
        "RULES": RULES,
        "ITEMS": compact_items(),
        "VENUES": compact_venues(),
        "INSTRUMENT_GROUPS": instruments["groups"],
        "INSTRUMENTS": instruments["instruments"],
        "CHARACTERS": characters,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=1)
    ts = """/**
 * 真实游戏数据（自动生成，勿手改）
 * 来源：数据记录/items.xlsx、仪器清单.xlsx、角色清单.xlsx、三个会场的完整对局记录
 * 生成脚本：analysis/build_game_data.py（中间产物 analysis/extracted/）
 *
 * 说明：
 * - ITEMS：{len(items)} 件真实藏品（6 品质 + 特殊红色 / 6 品类 / 20 种尺寸 / 真实价格）
 * - VENUES：海贝场（低级）、珊瑚场（中级）、真珠场（高级）的箱型、颜色比例、物品数/格数分布、
 *   特殊规则与翻倍出现率（来自 360/364/1501 局真实对局统计）
 * - INSTRUMENTS / INSTRUMENT_GROUPS：42 件仪器、17 个仪器组（含效果原文）
 * - CHARACTERS：{len(characters)} 个角色及其技能结构化数据
 */
import type { RealGameData } from '../types-real'

export const realGameData: RealGameData = %s

export default realGameData
""" % body
    path = os.path.join(ROOT, "instant-auction", "src", "data", "realGameData.ts")
    open(path, "w", encoding="utf-8").write(ts)
    return path


def emit_types():
    ts = """// 真实游戏数据的类型定义（与 realGameData.ts 配套）
export type RealQuality = 'white' | 'green' | 'blue' | 'purple' | 'gold' | 'red' | 'red_special'

export interface RealItem {
  id: string
  name: string
  quality: RealQuality
  category: '古董' | '宝石' | '科技' | '日用' | '食品' | '异象'
  price: number
  shape: string
  w: number
  h: number
  cells: number
  image?: string | null
  enabled?: boolean
}

export interface RealBoxType {
  games: number
  weight: number
  avgItems: number
  avgCells: number
  avgValue: number
  colorRatios: Record<string, number>
  specialRules: Record<string, number>
  doublingGames: number
  shiningGames: number
}

export interface RealVenue {
  venue: string
  name: string
  tier: string
  games: number
  avgItems: number
  avgCells: number
  avgValue: number
  itemsRange: [number, number]
  itemsPercentiles: Record<string, number>
  cellsRange: [number, number]
  cellsPercentiles: Record<string, number>
  qualityRatios: Record<string, number>
  boxTypeDistribution: Record<string, number>
  boxTypes: Record<string, RealBoxType>
  specialRules: Record<string, number>
  doublingGames: { purple: number; gold: number; none: number; unknown: number }
  shiningGames: { yes: number; no: number; unknown: number }
  clueKinds: Record<string, number>
  clueCounts: Record<string, number>
}

export interface RealInstrumentGroup {
  name: string
  tier: string
  type: string
  price: number
  priceNote: string
  count: number
  instruments: string[]
  enabled?: boolean
}

export interface RealInstrument {
  name: string
  category: string
  display: string
  count: string
  target: string
  stat: string
  effect: string
  groups: string[]
  icon?: string | null
  enabled?: boolean
}

export interface RealCharacterSkill {
  skill: string
  timing: string
  rounds: string
  display: string
  target: string
  count: string
  note: string
}

export interface RealCharacter {
  index: number
  name: string
  desc: string
  line: string
  skill: string
  effect: string
  skills: RealCharacterSkill[]
  portrait?: string | null
  enabled?: boolean
}

export interface RealGameData {
  QUALITY_META: Array<{ key: RealQuality; label: string; color: string; order: number; valueTier: number }>
  CATEGORIES: Array<RealItem['category']>
  RULES: Record<string, unknown>
  ITEMS: RealItem[]
  VENUES: Record<string, RealVenue>
  INSTRUMENT_GROUPS: RealInstrumentGroup[]
  INSTRUMENTS: RealInstrument[]
  CHARACTERS: RealCharacter[]
}
"""
    path = os.path.join(ROOT, "instant-auction", "src", "types-real.ts")
    open(path, "w", encoding="utf-8").write(ts)
    return path


def emit_mjs():
    payload = {
        "QUALITY_META": QUALITY_META,
        "CATEGORIES": CATEGORIES,
        "RULES": RULES,
        "ITEMS": compact_items(),
        "VENUES": compact_venues(),
        "INSTRUMENT_GROUPS": instruments["groups"],
        "INSTRUMENTS": instruments["instruments"],
        "CHARACTERS": characters,
    }
    js = """// 真实游戏数据（后端副本，自动生成，勿手改）
// 来源：数据记录/ 与 analysis/build_game_data.py
export const REAL_GAME_DATA = %s

export default REAL_GAME_DATA
""" % json.dumps(payload, ensure_ascii=False)
    path = os.path.join(ROOT, "gavel-server", "real-game-data.mjs")
    open(path, "w", encoding="utf-8").write(js)
    return path


def emit_summary():
    lines = []
    q_meta = {q["key"]: q for q in QUALITY_META}
    lines.append("# 数据记录解析摘要（自动生成）\n")
    lines.append("## 一、藏品（items.xlsx）\n")
    lines.append(f"- 共 **{len(items)} 件**，6 品质 + 特殊红色：")
    for q in QUALITY_META:
        sub = [i for i in items if i["quality"] == q["key"]]
        if not sub:
            continue
        prices = [i["price"] for i in sub]
        lines.append(f"  - {q['label']}：{len(sub)} 件，价格 {min(prices):,} ~ {max(prices):,}，均价 {round(sum(prices)/len(prices)):,}")
    lines.append(f"- 品类：{dict((c, sum(1 for i in items if i['category'] == c)) for c in CATEGORIES)}")
    shapes = sorted({(i['w'], i['h']) for i in items})
    lines.append(f"- 尺寸共 {len(shapes)} 种：{', '.join(f'{w}x{h}' for w, h in shapes)}")
    lines.append(f"- 平均占地：{round(sum(i['cells'] for i in items)/len(items), 2)} 格\n")

    lines.append("## 二、会场统计（来自完整对局记录）\n")
    for key, v in venues.items():
        lines.append(f"### {v['name']}（{v['tier']}，{v['validGames']} 局有效数据）")
        lines.append(f"- 平均每箱 {v['avgItems']} 件 / {v['avgCells']} 格，实际价值均值 **{v['avgValue']:,}**")
        lines.append(f"- 物品数范围 {v['itemsRange'][0]}~{v['itemsRange'][1]}；格数范围 {v['cellsRange'][0]}~{v['cellsRange'][1]}")
        lines.append(f"- 六色比例：" + "，".join(f"{q['label']} {v['qualityRatios'].get(q['key'], 0)*100:.1f}%" for q in QUALITY_META if q['key'] in v['qualityRatios']))
        lines.append(f"- 箱型（{len(v['boxTypes'])} 种）：" + "，".join(f"{b}({s['games']}局)" for b, s in v['boxTypes'].items()))
        lines.append(f"- 特殊规则：{v['specialRules'] or '无'}；紫翻倍 {v['doublingGames']['purple']} 局、金翻倍 {v['doublingGames']['gold']} 局；闪耀之心 {v['shiningGames']['yes']} 局")
        kinds = v["clueKinds"]
        lines.append("- 拍卖师情报类型：" + "，".join(f"{k} {c}" for k, c in sorted(kinds.items(), key=lambda kv: -kv[1])))
        lines.append("")
    lines.append("## 三、仪器（仪器清单.xlsx）\n")
    lines.append(f"- {len(instruments['groups'])} 个仪器组、{len(instruments['instruments'])} 件仪器。")
    lines.append("- 仪器类别：" + "，".join(f"{k} {c}" for k, c in sorted(
        __import__("collections").Counter(i["category"] for i in instruments["instruments"]).items())))
    lines.append("\n## 四、角色（角色清单.xlsx）\n")
    for c in characters:
        lines.append(f"- {c['name']}｜{c['skill']}：{c['effect']}")
    lines.append("\n## 五、校验\n")
    for key in ["shell", "coral", "pearl"]:
        games = json.load(gzip.open(os.path.join(OUT, f"games-{key}.json.gz"), "rt", encoding="utf-8"))
        layout = sum(1 for g in games if g["hasLayout"])
        lines.append(f"- {venues[key]['name']}：{len(games)} 局，{layout} 局有完整格子布局；物品/价格/格数/颜色数与目录交叉校验见 analysis/extracted/validation.txt")
    lines.append("\n## 六、可直接使用的数据文件\n")
    lines.append("- 前端：`instant-auction/src/data/realGameData.ts`（+ `src/types-real.ts`）")
    lines.append("- 后端：`gavel-server/real-game-data.mjs`")
    lines.append("- 原始解析：`analysis/extracted/*.json`、`games-*.json.gz`（完整对局，含每局布局/结算）")
    path = os.path.join(ROOT, "analysis", "data-summary.md")
    open(path, "w", encoding="utf-8").write("\n".join(lines))
    return path


if __name__ == "__main__":
    print(emit_types())
    print(emit_ts())
    print(emit_mjs())
    print(emit_summary())
