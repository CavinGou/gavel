/**
 * 真实游戏数据（自动生成，勿手改）
 * 来源：.local/records/items.xlsx、仪器清单.xlsx、角色清单.xlsx、三个会场的完整对局记录
 * 生成脚本：.local/analysis/build_game_data.py（中间产物 .local/analysis/extracted/）
 *
 * 说明：
 * - ITEMS：{len(items)} 件真实藏品（6 品质 + 特殊红色 / 6 品类 / 20 种尺寸 / 真实价格）
 * - VENUES：海贝场（低级）、珊瑚场（中级）、真珠场（高级）的箱型、颜色比例、物品数/格数分布、
 *   特殊规则与翻倍出现率（来自 360/364/1501 局真实对局统计）
 * - INSTRUMENTS / INSTRUMENT_GROUPS：42 件仪器、17 个仪器组（含效果原文）
 * - CHARACTERS：{len(characters)} 个角色及其技能结构化数据
 */
import type { RealGameData } from '../types-real'

export const realGameData: RealGameData = {
 "QUALITY_META": [
  {
   "key": "white",
   "label": "白色",
   "color": "#A5A5A5",
   "order": 0,
   "valueTier": 1
  },
  {
   "key": "green",
   "label": "绿色",
   "color": "#42D7AE",
   "order": 1,
   "valueTier": 2
  },
  {
   "key": "blue",
   "label": "蓝色",
   "color": "#3F99FF",
   "order": 2,
   "valueTier": 3
  },
  {
   "key": "purple",
   "label": "紫色",
   "color": "#9041FE",
   "order": 3,
   "valueTier": 4
  },
  {
   "key": "gold",
   "label": "金色",
   "color": "#FE6F37",
   "order": 4,
   "valueTier": 5
  },
  {
   "key": "red",
   "label": "红色",
   "color": "#FF3433",
   "order": 5,
   "valueTier": 6
  },
  {
   "key": "red_special",
   "label": "特殊红色",
   "color": "#FF3433",
   "order": 6,
   "valueTier": 7
  }
 ],
 "CATEGORIES": [
  "古董",
  "宝石",
  "科技",
  "日用",
  "食品",
  "异象"
 ],
 "RULES": {
  "box": {
   "width": 10,
   "height": 25,
   "cells": 250
  },
  "rounds": 5,
  "overtimeRound": 6,
  "buyoutMultipliers": {
   "1": 2.0,
   "2": 1.6,
   "3": 1.3,
   "4": 1.1
  },
  "dividendRate": 0.1,
  "clueRounds": [
   1,
   3
  ],
  "specialRules": {
   "天黑了": "特殊场地规则（记录中出现）：具体效果未在数据中说明，UI 需按官方表现还原。",
   "闪耀之心": "本局所有 1x1 物品转化为珠宝类（本身是珠宝的不变，非珠宝按其颜色变成同色珠宝）。",
   "翻倍标记": "紫翻倍=有 → 全部紫色物品实际价值×2；金翻倍=有 → 全部金色物品实际价值×2。",
   "特殊红色": "6 件特殊红色物品（记录中以名字后加 ! 标记），单价 500 万~2267 万，按普通红色参与规则但不计入普通红色统计。"
  }
 },
 "ITEMS": [
  {
   "id": "item-001",
   "name": "艺术画花原",
   "quality": "white",
   "category": "古董",
   "price": 241,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-002",
   "name": "艺术画解构",
   "quality": "white",
   "category": "古董",
   "price": 240,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-003",
   "name": "花雕碗",
   "quality": "white",
   "category": "古董",
   "price": 110,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-004",
   "name": "澄蓝之贝",
   "quality": "white",
   "category": "宝石",
   "price": 356,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-005",
   "name": "崭新的弹珠",
   "quality": "white",
   "category": "宝石",
   "price": 100,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-006",
   "name": "绿林",
   "quality": "white",
   "category": "宝石",
   "price": 99,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-007",
   "name": "起司",
   "quality": "white",
   "category": "科技",
   "price": 366,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-008",
   "name": "蟑螂蟑螂",
   "quality": "white",
   "category": "科技",
   "price": 278,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-009",
   "name": "锻刀石",
   "quality": "white",
   "category": "科技",
   "price": 167,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-010",
   "name": "极点",
   "quality": "white",
   "category": "食品",
   "price": 277,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-011",
   "name": "生鸡蛋",
   "quality": "white",
   "category": "食品",
   "price": 178,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-012",
   "name": "噗卡幸运星",
   "quality": "white",
   "category": "食品",
   "price": 100,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-013",
   "name": "劲爽冰川",
   "quality": "white",
   "category": "食品",
   "price": 99,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-014",
   "name": "咕比奇原味薯片",
   "quality": "white",
   "category": "食品",
   "price": 99,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-015",
   "name": "方盒随身听",
   "quality": "white",
   "category": "日用",
   "price": 611,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-016",
   "name": "床单",
   "quality": "white",
   "category": "日用",
   "price": 239,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-017",
   "name": "纸牌",
   "quality": "white",
   "category": "日用",
   "price": 183,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-018",
   "name": "扫晴微尘",
   "quality": "white",
   "category": "异象",
   "price": 110,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-019",
   "name": "绵绵云",
   "quality": "white",
   "category": "异象",
   "price": 101,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-020",
   "name": "布妮果实",
   "quality": "white",
   "category": "异象",
   "price": 99,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-021",
   "name": "黛绿花瓶",
   "quality": "green",
   "category": "古董",
   "price": 2993,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-022",
   "name": "莲C198唱片机",
   "quality": "green",
   "category": "古董",
   "price": 1624,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-023",
   "name": "一挥即碎的锈刀",
   "quality": "green",
   "category": "古董",
   "price": 1046,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-024",
   "name": "墨染瓶",
   "quality": "green",
   "category": "古董",
   "price": 909,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-025",
   "name": "鎏金盂",
   "quality": "green",
   "category": "古董",
   "price": 496,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-026",
   "name": "炫动三角铁",
   "quality": "green",
   "category": "宝石",
   "price": 1822,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-027",
   "name": "小小麻雀",
   "quality": "green",
   "category": "宝石",
   "price": 911,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-028",
   "name": "金月",
   "quality": "green",
   "category": "宝石",
   "price": 610,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-029",
   "name": "肥皂",
   "quality": "green",
   "category": "宝石",
   "price": 509,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-030",
   "name": "金色飞球",
   "quality": "green",
   "category": "宝石",
   "price": 498,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-031",
   "name": "游戏机",
   "quality": "green",
   "category": "科技",
   "price": 1216,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-032",
   "name": "轨道之心",
   "quality": "green",
   "category": "科技",
   "price": 1055,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-033",
   "name": "吃薯片专用洗指机",
   "quality": "green",
   "category": "科技",
   "price": 1040,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-034",
   "name": "梦中茧",
   "quality": "green",
   "category": "科技",
   "price": 918,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-035",
   "name": "几何灯",
   "quality": "green",
   "category": "科技",
   "price": 561,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-036",
   "name": "抹茶粉",
   "quality": "green",
   "category": "食品",
   "price": 1353,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-037",
   "name": "惠比寿宫廷小塔",
   "quality": "green",
   "category": "食品",
   "price": 1056,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-038",
   "name": "千代家自酿生啤",
   "quality": "green",
   "category": "食品",
   "price": 1046,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-039",
   "name": "碳烤青花鱼",
   "quality": "green",
   "category": "食品",
   "price": 893,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-040",
   "name": "炭火脆皮烤肉",
   "quality": "green",
   "category": "食品",
   "price": 557,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-041",
   "name": "M1000模型",
   "quality": "green",
   "category": "日用",
   "price": 4081,
   "shape": "4x4",
   "w": 4,
   "h": 4,
   "cells": 16
  },
  {
   "id": "item-042",
   "name": "团三郎玩偶",
   "quality": "green",
   "category": "日用",
   "price": 1220,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-043",
   "name": "巡弋轮滑",
   "quality": "green",
   "category": "日用",
   "price": 1210,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-044",
   "name": "多彩暴龙",
   "quality": "green",
   "category": "日用",
   "price": 1197,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-045",
   "name": "拍拍球",
   "quality": "green",
   "category": "日用",
   "price": 548,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-046",
   "name": "新口味上市",
   "quality": "green",
   "category": "异象",
   "price": 2745,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-047",
   "name": "断线之筝",
   "quality": "green",
   "category": "异象",
   "price": 1072,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-048",
   "name": "斑斓的一尾",
   "quality": "green",
   "category": "异象",
   "price": 1070,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-049",
   "name": "毛茸茸的肯定",
   "quality": "green",
   "category": "异象",
   "price": 813,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-050",
   "name": "毛毛球",
   "quality": "green",
   "category": "异象",
   "price": 602,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-051",
   "name": "艺术画深林",
   "quality": "blue",
   "category": "古董",
   "price": 6069,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-052",
   "name": "断落的剑刃",
   "quality": "blue",
   "category": "古董",
   "price": 3665,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-053",
   "name": "断落的剑柄",
   "quality": "blue",
   "category": "古董",
   "price": 2139,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-054",
   "name": "断落的剑格",
   "quality": "blue",
   "category": "古董",
   "price": 2139,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-055",
   "name": "复古圆桌",
   "quality": "blue",
   "category": "古董",
   "price": 1682,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-056",
   "name": "蓝釉瓶",
   "quality": "blue",
   "category": "古董",
   "price": 1616,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-057",
   "name": "复古暖灯",
   "quality": "blue",
   "category": "古董",
   "price": 995,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-058",
   "name": "灯塔",
   "quality": "blue",
   "category": "宝石",
   "price": 4034,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-059",
   "name": "烟紫水晶",
   "quality": "blue",
   "category": "宝石",
   "price": 3987,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-060",
   "name": "麟纹",
   "quality": "blue",
   "category": "宝石",
   "price": 3677,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-061",
   "name": "觊觎钱币",
   "quality": "blue",
   "category": "宝石",
   "price": 3618,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-062",
   "name": "银铃",
   "quality": "blue",
   "category": "宝石",
   "price": 1094,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-063",
   "name": "无梦果核",
   "quality": "blue",
   "category": "宝石",
   "price": 1012,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-064",
   "name": "手机",
   "quality": "blue",
   "category": "科技",
   "price": 8848,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-065",
   "name": "液晶视屏",
   "quality": "blue",
   "category": "科技",
   "price": 8135,
   "shape": "4x3",
   "w": 4,
   "h": 3,
   "cells": 12
  },
  {
   "id": "item-066",
   "name": "清晨的痛击",
   "quality": "blue",
   "category": "科技",
   "price": 4843,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-067",
   "name": "引航者望远镜",
   "quality": "blue",
   "category": "科技",
   "price": 4840,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-068",
   "name": "销魂挠挠抓",
   "quality": "blue",
   "category": "科技",
   "price": 3598,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-069",
   "name": "空气清新剂",
   "quality": "blue",
   "category": "科技",
   "price": 1795,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-070",
   "name": "能量棒",
   "quality": "blue",
   "category": "科技",
   "price": 1012,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-071",
   "name": "大师飞镖",
   "quality": "blue",
   "category": "科技",
   "price": 996,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-072",
   "name": "绝对是亲手钓的鱼",
   "quality": "blue",
   "category": "食品",
   "price": 9952,
   "shape": "5x5",
   "w": 5,
   "h": 5,
   "cells": 25
  },
  {
   "id": "item-073",
   "name": "番茄百分百果冻",
   "quality": "blue",
   "category": "食品",
   "price": 3185,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-074",
   "name": "柠檬气泡水",
   "quality": "blue",
   "category": "食品",
   "price": 2224,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-075",
   "name": "清凉凉止痛药",
   "quality": "blue",
   "category": "食品",
   "price": 1815,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-076",
   "name": "扭扭饼干",
   "quality": "blue",
   "category": "食品",
   "price": 1021,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-077",
   "name": "棉花糖",
   "quality": "blue",
   "category": "食品",
   "price": 995,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-078",
   "name": "褪色谜",
   "quality": "blue",
   "category": "日用",
   "price": 3351,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-079",
   "name": "心猎铁骑L1星影狩猎",
   "quality": "blue",
   "category": "日用",
   "price": 3232,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-080",
   "name": "心猎铁骑L2获胜法则",
   "quality": "blue",
   "category": "日用",
   "price": 2439,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-081",
   "name": "心猎铁骑L3骑士飞踢",
   "quality": "blue",
   "category": "日用",
   "price": 2432,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-082",
   "name": "棉绒绒手办",
   "quality": "blue",
   "category": "日用",
   "price": 2101,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-083",
   "name": "漫画书",
   "quality": "blue",
   "category": "日用",
   "price": 1114,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-084",
   "name": "失落的甲胄",
   "quality": "blue",
   "category": "异象",
   "price": 3626,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-085",
   "name": "涂鸦板",
   "quality": "blue",
   "category": "异象",
   "price": 3502,
   "shape": "4x1",
   "w": 4,
   "h": 1,
   "cells": 4
  },
  {
   "id": "item-086",
   "name": "观蝶纪念章",
   "quality": "blue",
   "category": "异象",
   "price": 2095,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-087",
   "name": "沸腾之火",
   "quality": "blue",
   "category": "异象",
   "price": 1642,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-088",
   "name": "专属客服",
   "quality": "blue",
   "category": "异象",
   "price": 1632,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-089",
   "name": "拳王的战意",
   "quality": "blue",
   "category": "异象",
   "price": 1012,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-090",
   "name": "毛茸茸的应答",
   "quality": "blue",
   "category": "异象",
   "price": 993,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-091",
   "name": "拈花小像",
   "quality": "purple",
   "category": "古董",
   "price": 18075,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-092",
   "name": "留声机",
   "quality": "purple",
   "category": "古董",
   "price": 9946,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-093",
   "name": "雀蓝簪",
   "quality": "purple",
   "category": "古董",
   "price": 8065,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-094",
   "name": "青花碗",
   "quality": "purple",
   "category": "古董",
   "price": 7996,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-095",
   "name": "红釉花瓶",
   "quality": "purple",
   "category": "古董",
   "price": 5997,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-096",
   "name": "青釉花瓶",
   "quality": "purple",
   "category": "古董",
   "price": 5959,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-097",
   "name": "秋枫镇纸",
   "quality": "purple",
   "category": "古董",
   "price": 3675,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-098",
   "name": "春花镇纸",
   "quality": "purple",
   "category": "古董",
   "price": 3584,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-099",
   "name": "鎏金坠",
   "quality": "purple",
   "category": "古董",
   "price": 1997,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-100",
   "name": "金角月芒",
   "quality": "purple",
   "category": "宝石",
   "price": 8128,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-101",
   "name": "奇异引火石",
   "quality": "purple",
   "category": "宝石",
   "price": 7639,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-102",
   "name": "海水蓝",
   "quality": "purple",
   "category": "宝石",
   "price": 4590,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-103",
   "name": "圣聆晶石",
   "quality": "purple",
   "category": "宝石",
   "price": 4481,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-104",
   "name": "饕目",
   "quality": "purple",
   "category": "宝石",
   "price": 3060,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-105",
   "name": "月白沙",
   "quality": "purple",
   "category": "宝石",
   "price": 2441,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-106",
   "name": "幽灵态",
   "quality": "purple",
   "category": "宝石",
   "price": 2040,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-107",
   "name": "霞红钻",
   "quality": "purple",
   "category": "宝石",
   "price": 2036,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-108",
   "name": "数码相机",
   "quality": "purple",
   "category": "科技",
   "price": 18363,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-109",
   "name": "寻星者望远镜",
   "quality": "purple",
   "category": "科技",
   "price": 18317,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-110",
   "name": "方盒科技平板",
   "quality": "purple",
   "category": "科技",
   "price": 11038,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-111",
   "name": "智能笔筒",
   "quality": "purple",
   "category": "科技",
   "price": 8177,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-112",
   "name": "方盒科技耳机",
   "quality": "purple",
   "category": "科技",
   "price": 5997,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-113",
   "name": "万能遥控器",
   "quality": "purple",
   "category": "科技",
   "price": 4557,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-114",
   "name": "随身感应灯",
   "quality": "purple",
   "category": "科技",
   "price": 4484,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-115",
   "name": "结的艺术",
   "quality": "purple",
   "category": "科技",
   "price": 3652,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-116",
   "name": "环的冥思",
   "quality": "purple",
   "category": "科技",
   "price": 3644,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-117",
   "name": "杯装日出",
   "quality": "purple",
   "category": "食品",
   "price": 10743,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-118",
   "name": "角斗士之歌",
   "quality": "purple",
   "category": "食品",
   "price": 8019,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-119",
   "name": "黄金薯饼",
   "quality": "purple",
   "category": "食品",
   "price": 7463,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-120",
   "name": "大将军章鱼烧",
   "quality": "purple",
   "category": "食品",
   "price": 3667,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-121",
   "name": "双色冰棍",
   "quality": "purple",
   "category": "食品",
   "price": 3666,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-122",
   "name": "海中栗",
   "quality": "purple",
   "category": "食品",
   "price": 2036,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-123",
   "name": "焰火海鲜饭",
   "quality": "purple",
   "category": "食品",
   "price": 2035,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-124",
   "name": "闪闪金平糖",
   "quality": "purple",
   "category": "食品",
   "price": 1988,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-125",
   "name": "阿瑞斯跑步机",
   "quality": "purple",
   "category": "日用",
   "price": 24180,
   "shape": "4x3",
   "w": 4,
   "h": 3,
   "cells": 12
  },
  {
   "id": "item-126",
   "name": "阿瑞斯动感单车",
   "quality": "purple",
   "category": "日用",
   "price": 17847,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-127",
   "name": "落雪水晶球",
   "quality": "purple",
   "category": "日用",
   "price": 15257,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-128",
   "name": "纳库佩达模型",
   "quality": "purple",
   "category": "日用",
   "price": 10029,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-129",
   "name": "跳跳兔盒",
   "quality": "purple",
   "category": "日用",
   "price": 7222,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-130",
   "name": "四角魔方",
   "quality": "purple",
   "category": "日用",
   "price": 5955,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-131",
   "name": "炫彩扭蛋",
   "quality": "purple",
   "category": "日用",
   "price": 2011,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-132",
   "name": "弹性球",
   "quality": "purple",
   "category": "日用",
   "price": 1992,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-133",
   "name": "囿于窠巢",
   "quality": "purple",
   "category": "异象",
   "price": 14934,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-134",
   "name": "洄游的一旗",
   "quality": "purple",
   "category": "异象",
   "price": 7225,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-135",
   "name": "切玉",
   "quality": "purple",
   "category": "异象",
   "price": 6011,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-136",
   "name": "半翼战队",
   "quality": "purple",
   "category": "异象",
   "price": 6005,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-137",
   "name": "笼残羽",
   "quality": "purple",
   "category": "异象",
   "price": 5096,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-138",
   "name": "蔚蓝旋律",
   "quality": "purple",
   "category": "异象",
   "price": 3037,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-139",
   "name": "压缩纸盒",
   "quality": "purple",
   "category": "异象",
   "price": 2028,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-140",
   "name": "棉花心",
   "quality": "purple",
   "category": "异象",
   "price": 2001,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-141",
   "name": "乔望尼金雕像",
   "quality": "gold",
   "category": "古董",
   "price": 271827,
   "shape": "4x5",
   "w": 4,
   "h": 5,
   "cells": 20
  },
  {
   "id": "item-142",
   "name": "片刻驻足",
   "quality": "gold",
   "category": "古董",
   "price": 88888,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-143",
   "name": "青花花瓶",
   "quality": "gold",
   "category": "古董",
   "price": 62456,
   "shape": "1x4",
   "w": 1,
   "h": 4,
   "cells": 4
  },
  {
   "id": "item-144",
   "name": "万花筒",
   "quality": "gold",
   "category": "古董",
   "price": 21012,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-145",
   "name": "缠枝花纹筷",
   "quality": "gold",
   "category": "古董",
   "price": 20238,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-146",
   "name": "截云",
   "quality": "gold",
   "category": "古董",
   "price": 18288,
   "shape": "1x5",
   "w": 1,
   "h": 5,
   "cells": 5
  },
  {
   "id": "item-147",
   "name": "生春鞘",
   "quality": "gold",
   "category": "古董",
   "price": 15309,
   "shape": "1x4",
   "w": 1,
   "h": 4,
   "cells": 4
  },
  {
   "id": "item-148",
   "name": "黄釉雅器",
   "quality": "gold",
   "category": "古董",
   "price": 13632,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-149",
   "name": "名为显赫的权杖",
   "quality": "gold",
   "category": "宝石",
   "price": 77777,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-150",
   "name": "澄空之眼",
   "quality": "gold",
   "category": "宝石",
   "price": 60285,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-151",
   "name": "灿金环",
   "quality": "gold",
   "category": "宝石",
   "price": 38316,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-152",
   "name": "凝华海露",
   "quality": "gold",
   "category": "宝石",
   "price": 19926,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-153",
   "name": "名为尊贵的冠冕",
   "quality": "gold",
   "category": "宝石",
   "price": 18193,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-154",
   "name": "盈雪点翠",
   "quality": "gold",
   "category": "宝石",
   "price": 15037,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-155",
   "name": "绯红宝石",
   "quality": "gold",
   "category": "宝石",
   "price": 9938,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-156",
   "name": "桂冠",
   "quality": "gold",
   "category": "宝石",
   "price": 7648,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-157",
   "name": "落日珍珠",
   "quality": "gold",
   "category": "宝石",
   "price": 4975,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-158",
   "name": "罐装随心泥",
   "quality": "gold",
   "category": "科技",
   "price": 124816,
   "shape": "4x3",
   "w": 4,
   "h": 3,
   "cells": 12
  },
  {
   "id": "item-159",
   "name": "映像机",
   "quality": "gold",
   "category": "科技",
   "price": 76591,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-160",
   "name": "万有星仪",
   "quality": "gold",
   "category": "科技",
   "price": 51077,
   "shape": "5x5",
   "w": 5,
   "h": 5,
   "cells": 25
  },
  {
   "id": "item-161",
   "name": "万能适配器",
   "quality": "gold",
   "category": "科技",
   "price": 18031,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-162",
   "name": "方盒科技电容笔",
   "quality": "gold",
   "category": "科技",
   "price": 12116,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-163",
   "name": "方盒科技充电宝",
   "quality": "gold",
   "category": "科技",
   "price": 11981,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-164",
   "name": "自由数据线",
   "quality": "gold",
   "category": "科技",
   "price": 11974,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-165",
   "name": "方盒科技智能手表",
   "quality": "gold",
   "category": "科技",
   "price": 7500,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-166",
   "name": "大饼",
   "quality": "gold",
   "category": "食品",
   "price": 202798,
   "shape": "4x5",
   "w": 4,
   "h": 5,
   "cells": 20
  },
  {
   "id": "item-167",
   "name": "金龙鱼",
   "quality": "gold",
   "category": "食品",
   "price": 111111,
   "shape": "4x1",
   "w": 4,
   "h": 1,
   "cells": 4
  },
  {
   "id": "item-168",
   "name": "条纹椰",
   "quality": "gold",
   "category": "食品",
   "price": 101537,
   "shape": "4x3",
   "w": 4,
   "h": 3,
   "cells": 12
  },
  {
   "id": "item-169",
   "name": "莓果总汇奶油长棍面包",
   "quality": "gold",
   "category": "食品",
   "price": 30452,
   "shape": "2x5",
   "w": 2,
   "h": 5,
   "cells": 10
  },
  {
   "id": "item-170",
   "name": "海盐心迷宫",
   "quality": "gold",
   "category": "食品",
   "price": 30211,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-171",
   "name": "猫丸秘制豚骨拉面",
   "quality": "gold",
   "category": "食品",
   "price": 9040,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-172",
   "name": "大满贯手握",
   "quality": "gold",
   "category": "食品",
   "price": 7610,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-173",
   "name": "海星",
   "quality": "gold",
   "category": "食品",
   "price": 5555,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-174",
   "name": "双颈玉瓶白",
   "quality": "gold",
   "category": "日用",
   "price": 80754,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-175",
   "name": "巡哨干练精英",
   "quality": "gold",
   "category": "日用",
   "price": 37558,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-176",
   "name": "浅绯祈手办",
   "quality": "gold",
   "category": "日用",
   "price": 30264,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-177",
   "name": "强身好伙伴",
   "quality": "gold",
   "category": "日用",
   "price": 27246,
   "shape": "1x5",
   "w": 1,
   "h": 5,
   "cells": 5
  },
  {
   "id": "item-178",
   "name": "轮椅模型",
   "quality": "gold",
   "category": "日用",
   "price": 27159,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-179",
   "name": "心猎铁骑L1一击必杀",
   "quality": "gold",
   "category": "日用",
   "price": 22847,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-180",
   "name": "心猎铁骑L2闪焰冲锋",
   "quality": "gold",
   "category": "日用",
   "price": 22770,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-181",
   "name": "心猎铁骑L3一以当千",
   "quality": "gold",
   "category": "日用",
   "price": 22297,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-182",
   "name": "光之方",
   "quality": "gold",
   "category": "日用",
   "price": 5041,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-183",
   "name": "赤色来电",
   "quality": "gold",
   "category": "异象",
   "price": 101554,
   "shape": "4x4",
   "w": 4,
   "h": 4,
   "cells": 16
  },
  {
   "id": "item-184",
   "name": "琉璃尾",
   "quality": "gold",
   "category": "异象",
   "price": 101403,
   "shape": "4x1",
   "w": 4,
   "h": 1,
   "cells": 4
  },
  {
   "id": "item-185",
   "name": "算力面包",
   "quality": "gold",
   "category": "异象",
   "price": 60040,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-186",
   "name": "絮语之种",
   "quality": "gold",
   "category": "异象",
   "price": 22336,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-187",
   "name": "蓝焰火花塞",
   "quality": "gold",
   "category": "异象",
   "price": 15108,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-188",
   "name": "气象指南",
   "quality": "gold",
   "category": "异象",
   "price": 15024,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-189",
   "name": "骑士车贴",
   "quality": "gold",
   "category": "异象",
   "price": 12164,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-190",
   "name": "缄默花瓣",
   "quality": "gold",
   "category": "异象",
   "price": 7547,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-191",
   "name": "第23页",
   "quality": "gold",
   "category": "异象",
   "price": 5047,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-192",
   "name": "古旧手提箱",
   "quality": "red",
   "category": "古董",
   "price": 577777,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-193",
   "name": "曜目权柄",
   "quality": "red",
   "category": "古董",
   "price": 288888,
   "shape": "5x1",
   "w": 5,
   "h": 1,
   "cells": 5
  },
  {
   "id": "item-194",
   "name": "古旧摆钟",
   "quality": "red",
   "category": "古董",
   "price": 150933,
   "shape": "2x5",
   "w": 2,
   "h": 5,
   "cells": 10
  },
  {
   "id": "item-195",
   "name": "细颈莲纹瓶",
   "quality": "red",
   "category": "古董",
   "price": 101860,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  },
  {
   "id": "item-196",
   "name": "摇星",
   "quality": "red",
   "category": "古董",
   "price": 31618,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-197",
   "name": "永恒之心",
   "quality": "red",
   "category": "宝石",
   "price": 1314520,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-198",
   "name": "他山之石",
   "quality": "red",
   "category": "宝石",
   "price": 150051,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-199",
   "name": "莹碧翡翠",
   "quality": "red",
   "category": "宝石",
   "price": 81088,
   "shape": "2x4",
   "w": 2,
   "h": 4,
   "cells": 8
  },
  {
   "id": "item-200",
   "name": "鸣佩",
   "quality": "red",
   "category": "宝石",
   "price": 78800,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-201",
   "name": "泪滴",
   "quality": "red",
   "category": "宝石",
   "price": 50000,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-202",
   "name": "未知门禁卡",
   "quality": "red",
   "category": "科技",
   "price": 366112,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-203",
   "name": "便携式折叠屏",
   "quality": "red",
   "category": "科技",
   "price": 239342,
   "shape": "3x2",
   "w": 3,
   "h": 2,
   "cells": 6
  },
  {
   "id": "item-204",
   "name": "家用游戏机",
   "quality": "red",
   "category": "科技",
   "price": 119211,
   "shape": "3x4",
   "w": 3,
   "h": 4,
   "cells": 12
  },
  {
   "id": "item-205",
   "name": "图特U盘",
   "quality": "red",
   "category": "科技",
   "price": 76008,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-206",
   "name": "混沌谜核",
   "quality": "red",
   "category": "科技",
   "price": 61740,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-207",
   "name": "白龙王",
   "quality": "red",
   "category": "食品",
   "price": 300000,
   "shape": "1x4",
   "w": 1,
   "h": 4,
   "cells": 4
  },
  {
   "id": "item-208",
   "name": "酷辣辣辣条",
   "quality": "red",
   "category": "食品",
   "price": 280000,
   "shape": "1x2",
   "w": 1,
   "h": 2,
   "cells": 2
  },
  {
   "id": "item-209",
   "name": "九格小吃",
   "quality": "red",
   "category": "食品",
   "price": 240208,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-210",
   "name": "霜铁交响",
   "quality": "red",
   "category": "食品",
   "price": 80608,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-211",
   "name": "酥酥酥天丼",
   "quality": "red",
   "category": "食品",
   "price": 29977,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-212",
   "name": "储钱小哼",
   "quality": "red",
   "category": "日用",
   "price": 500001,
   "shape": "5x5",
   "w": 5,
   "h": 5,
   "cells": 25
  },
  {
   "id": "item-213",
   "name": "烟云盏",
   "quality": "red",
   "category": "日用",
   "price": 500000,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-214",
   "name": "永生花环",
   "quality": "red",
   "category": "日用",
   "price": 200201,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-215",
   "name": "崭新的限量排球",
   "quality": "red",
   "category": "日用",
   "price": 88600,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-216",
   "name": "K01模型",
   "quality": "red",
   "category": "日用",
   "price": 59440,
   "shape": "4x4",
   "w": 4,
   "h": 4,
   "cells": 16
  },
  {
   "id": "item-217",
   "name": "一簇幽火",
   "quality": "red",
   "category": "异象",
   "price": 260423,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-218",
   "name": "吨吨锤",
   "quality": "red",
   "category": "异象",
   "price": 100000,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-219",
   "name": "几何摆件",
   "quality": "red",
   "category": "异象",
   "price": 61803,
   "shape": "1x1",
   "w": 1,
   "h": 1,
   "cells": 1
  },
  {
   "id": "item-220",
   "name": "鲸歌",
   "quality": "red",
   "category": "异象",
   "price": 52000,
   "shape": "4x4",
   "w": 4,
   "h": 4,
   "cells": 16
  },
  {
   "id": "item-221",
   "name": "最爱的披萨",
   "quality": "red",
   "category": "异象",
   "price": 29977,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-222",
   "name": "碧波天垂",
   "quality": "red_special",
   "category": "古董",
   "price": 11235813,
   "shape": "2x2",
   "w": 2,
   "h": 2,
   "cells": 4
  },
  {
   "id": "item-223",
   "name": "超级储存盘",
   "quality": "red_special",
   "category": "科技",
   "price": 5121024,
   "shape": "2x1",
   "w": 2,
   "h": 1,
   "cells": 2
  },
  {
   "id": "item-224",
   "name": "Pendragon模型",
   "quality": "red_special",
   "category": "日用",
   "price": 20171210,
   "shape": "5x5",
   "w": 5,
   "h": 5,
   "cells": 25
  },
  {
   "id": "item-225",
   "name": "金锦鲤雕像",
   "quality": "red_special",
   "category": "异象",
   "price": 22668888,
   "shape": "4x4",
   "w": 4,
   "h": 4,
   "cells": 16
  },
  {
   "id": "item-226",
   "name": "翠刃",
   "quality": "red_special",
   "category": "宝石",
   "price": 8989898,
   "shape": "3x1",
   "w": 3,
   "h": 1,
   "cells": 3
  },
  {
   "id": "item-227",
   "name": "夜光杯",
   "quality": "red_special",
   "category": "食品",
   "price": 16800000,
   "shape": "3x3",
   "w": 3,
   "h": 3,
   "cells": 9
  },
  {
   "id": "item-228",
   "name": "家用电影机",
   "quality": "red",
   "category": "科技",
   "price": 3210000,
   "shape": "3x4",
   "w": 3,
   "h": 4,
   "cells": 12
  },
  {
   "id": "item-229",
   "name": "乐园巧克力",
   "quality": "red",
   "category": "食品",
   "price": 2333333,
   "shape": "2x3",
   "w": 2,
   "h": 3,
   "cells": 6
  },
  {
   "id": "item-230",
   "name": "守望者",
   "quality": "red",
   "category": "古董",
   "price": 1100000,
   "shape": "1x3",
   "w": 1,
   "h": 3,
   "cells": 3
  }
 ],
 "VENUES": {
  "shell": {
   "venue": "shell",
   "name": "海贝场",
   "tier": "低级场",
   "games": 360,
   "avgItems": 22.43,
   "avgCells": 64.73,
   "avgValue": 193659,
   "itemsRange": [
    10,
    45
   ],
   "itemsPercentiles": {
    "5": 13,
    "10": 15,
    "25": 18,
    "50": 22,
    "75": 26,
    "90": 31,
    "95": 35
   },
   "cellsRange": [
    32,
    125
   ],
   "cellsPercentiles": {
    "5": 38,
    "10": 42,
    "25": 53,
    "50": 65,
    "75": 74,
    "90": 90,
    "95": 99
   },
   "qualityRatios": {
    "white": 0.1174,
    "green": 0.1264,
    "blue": 0.213,
    "purple": 0.3754,
    "gold": 0.1403,
    "red": 0.0275,
    "red_special": 0.0
   },
   "boxTypeDistribution": {
    "无名包裹": 0.2417,
    "完整的包裹": 0.2639,
    "浸水的包裹": 0.2583,
    "破损的包裹": 0.2361
   },
   "boxTypes": {
    "无名包裹": {
     "games": 87,
     "weight": 0.2417,
     "avgItems": 22.84,
     "avgCells": 67.51,
     "avgValue": 228210,
     "colorRatios": {
      "white": 0.1087,
      "green": 0.1324,
      "blue": 0.1928,
      "purple": 0.379,
      "gold": 0.155,
      "red": 0.0322
     },
     "specialRules": {},
     "doublingGames": 9,
     "shiningGames": 0
    },
    "完整的包裹": {
     "games": 95,
     "weight": 0.2639,
     "avgItems": 21.65,
     "avgCells": 61.59,
     "avgValue": 181958,
     "colorRatios": {
      "white": 0.1269,
      "green": 0.1138,
      "blue": 0.2168,
      "purple": 0.3704,
      "gold": 0.1454,
      "red": 0.0267
     },
     "specialRules": {},
     "doublingGames": 6,
     "shiningGames": 0
    },
    "浸水的包裹": {
     "games": 93,
     "weight": 0.2583,
     "avgItems": 22.1,
     "avgCells": 64.31,
     "avgValue": 183051,
     "colorRatios": {
      "white": 0.1129,
      "green": 0.1236,
      "blue": 0.2165,
      "purple": 0.3859,
      "gold": 0.1343,
      "red": 0.0268
     },
     "specialRules": {},
     "doublingGames": 14,
     "shiningGames": 0
    },
    "破损的包裹": {
     "games": 85,
     "weight": 0.2361,
     "avgItems": 23.25,
     "avgCells": 65.87,
     "avgValue": 182980,
     "colorRatios": {
      "white": 0.121,
      "green": 0.1366,
      "blue": 0.2257,
      "purple": 0.3659,
      "gold": 0.1265,
      "red": 0.0243
     },
     "specialRules": {},
     "doublingGames": 7,
     "shiningGames": 0
    }
   },
   "specialRules": {},
   "doublingGames": {
    "purple": 29,
    "gold": 7,
    "none": 324,
    "unknown": 0
   },
   "shiningGames": {
    "yes": 0,
    "no": 360,
    "unknown": 0
   },
   "clueKinds": {
    "color_count": 97,
    "color_cells": 81,
    "random_full": 58,
    "color_avg_value": 98,
    "random_quality": 83,
    "random_outline": 31,
    "purple_gold_red_count": 1,
    "other": 4
   },
   "clueCounts": {
    "1": 222,
    "2": 111,
    "0": 24,
    "3": 3
   }
  },
  "coral": {
   "venue": "coral",
   "name": "珊瑚场",
   "tier": "中级场",
   "games": 364,
   "avgItems": 27.7,
   "avgCells": 96.92,
   "avgValue": 821344,
   "itemsRange": [
    13,
    57
   ],
   "itemsPercentiles": {
    "5": 16,
    "10": 17,
    "25": 21,
    "50": 27,
    "75": 33,
    "90": 38,
    "95": 43
   },
   "cellsRange": [
    53,
    194
   ],
   "cellsPercentiles": {
    "5": 60,
    "10": 65,
    "25": 74,
    "50": 93,
    "75": 116,
    "90": 134,
    "95": 143
   },
   "qualityRatios": {
    "white": 0.1074,
    "green": 0.1395,
    "blue": 0.222,
    "purple": 0.2724,
    "gold": 0.1964,
    "red": 0.0619,
    "red_special": 0.0003
   },
   "boxTypeDistribution": {
    "实木宝箱": 0.1813,
    "皮制宝箱": 0.1758,
    "美食宝箱": 0.1236,
    "机械宝箱": 0.1593,
    "螺钿宝箱": 0.1813,
    "琉璃宝箱": 0.1786
   },
   "boxTypes": {
    "实木宝箱": {
     "games": 66,
     "weight": 0.1813,
     "avgItems": 27.48,
     "avgCells": 99.36,
     "avgValue": 978219,
     "colorRatios": {
      "white": 0.113,
      "green": 0.1406,
      "blue": 0.215,
      "purple": 0.2657,
      "gold": 0.1974,
      "red": 0.0678,
      "red_special": 0.0006
     },
     "specialRules": {
      "天黑了": 5
     },
     "doublingGames": 5,
     "shiningGames": 0
    },
    "皮制宝箱": {
     "games": 64,
     "weight": 0.1758,
     "avgItems": 27.77,
     "avgCells": 94.05,
     "avgValue": 755098,
     "colorRatios": {
      "white": 0.1035,
      "green": 0.1519,
      "blue": 0.2026,
      "purple": 0.2802,
      "gold": 0.2015,
      "red": 0.0597,
      "red_special": 0.0006
     },
     "specialRules": {
      "天黑了": 8
     },
     "doublingGames": 0,
     "shiningGames": 0
    },
    "美食宝箱": {
     "games": 45,
     "weight": 0.1236,
     "avgItems": 28.02,
     "avgCells": 100.8,
     "avgValue": 725632,
     "colorRatios": {
      "white": 0.1197,
      "green": 0.1301,
      "blue": 0.2205,
      "purple": 0.2736,
      "gold": 0.1935,
      "red": 0.0626
     },
     "specialRules": {
      "天黑了": 5
     },
     "doublingGames": 5,
     "shiningGames": 1
    },
    "机械宝箱": {
     "games": 58,
     "weight": 0.1593,
     "avgItems": 27.03,
     "avgCells": 97.34,
     "avgValue": 1017119,
     "colorRatios": {
      "white": 0.102,
      "green": 0.132,
      "blue": 0.22,
      "purple": 0.28,
      "gold": 0.2009,
      "red": 0.0644,
      "red_special": 0.0006
     },
     "specialRules": {
      "天黑了": 6
     },
     "doublingGames": 7,
     "shiningGames": 0
    },
    "螺钿宝箱": {
     "games": 66,
     "weight": 0.1813,
     "avgItems": 27.56,
     "avgCells": 96.55,
     "avgValue": 690995,
     "colorRatios": {
      "white": 0.1083,
      "green": 0.1391,
      "blue": 0.2386,
      "purple": 0.2672,
      "gold": 0.1908,
      "red": 0.0561
     },
     "specialRules": {
      "天黑了": 6
     },
     "doublingGames": 6,
     "shiningGames": 0
    },
    "琉璃宝箱": {
     "games": 65,
     "weight": 0.1786,
     "avgItems": 28.38,
     "avgCells": 94.58,
     "avgValue": 751206,
     "colorRatios": {
      "white": 0.1008,
      "green": 0.1398,
      "blue": 0.2341,
      "purple": 0.2694,
      "gold": 0.1946,
      "red": 0.0612
     },
     "specialRules": {
      "天黑了": 4
     },
     "doublingGames": 4,
     "shiningGames": 0
    }
   },
   "specialRules": {
    "天黑了": 34
   },
   "doublingGames": {
    "purple": 19,
    "gold": 8,
    "none": 337,
    "unknown": 0
   },
   "shiningGames": {
    "yes": 1,
    "no": 363,
    "unknown": 0
   },
   "clueKinds": {
    "color_cells": 85,
    "color_count": 113,
    "color_avg_value": 70,
    "random_outline": 59,
    "other": 2,
    "random_full": 75,
    "random_quality": 81,
    "purple_gold_red_count": 8
   },
   "clueCounts": {
    "0": 47,
    "2": 145,
    "1": 161,
    "3": 2,
    "4": 9
   }
  },
  "pearl": {
   "venue": "pearl",
   "name": "真珠场",
   "tier": "高级场",
   "games": 1495,
   "avgItems": 34.68,
   "avgCells": 128.91,
   "avgValue": 1681720,
   "itemsRange": [
    16,
    66
   ],
   "itemsPercentiles": {
    "5": 22,
    "10": 24,
    "25": 28,
    "50": 34,
    "75": 40,
    "90": 47,
    "95": 51
   },
   "cellsRange": [
    71,
    215
   ],
   "cellsPercentiles": {
    "5": 84,
    "10": 90,
    "25": 106,
    "50": 126,
    "75": 149,
    "90": 172,
    "95": 182
   },
   "qualityRatios": {
    "white": 0.0864,
    "green": 0.1338,
    "blue": 0.1972,
    "purple": 0.2515,
    "gold": 0.2122,
    "red": 0.1185,
    "red_special": 0.0005
   },
   "boxTypeDistribution": {
    "精工的保险箱": 0.1532,
    "古典的保险箱": 0.1612,
    "锈蚀的保险箱": 0.1672,
    "璀璨的保险箱": 0.1592,
    "奇趣的保险箱": 0.1539,
    "完整的保险箱": 0.1499,
    "（未选择）": 0.0553
   },
   "boxTypes": {
    "精工的保险箱": {
     "games": 229,
     "weight": 0.1532,
     "avgItems": 34.55,
     "avgCells": 127.36,
     "avgValue": 1627115,
     "colorRatios": {
      "white": 0.0848,
      "green": 0.1293,
      "blue": 0.2027,
      "purple": 0.2549,
      "gold": 0.2097,
      "red": 0.1183,
      "red_special": 0.0003
     },
     "specialRules": {
      "天黑了": 25
     },
     "doublingGames": 14,
     "shiningGames": 0
    },
    "古典的保险箱": {
     "games": 241,
     "weight": 0.1612,
     "avgItems": 34.42,
     "avgCells": 126.56,
     "avgValue": 1745130,
     "colorRatios": {
      "white": 0.0815,
      "green": 0.1333,
      "blue": 0.1905,
      "purple": 0.2541,
      "gold": 0.2233,
      "red": 0.1167,
      "red_special": 0.0006
     },
     "specialRules": {
      "天黑了": 30
     },
     "doublingGames": 18,
     "shiningGames": 2
    },
    "锈蚀的保险箱": {
     "games": 250,
     "weight": 0.1672,
     "avgItems": 34.85,
     "avgCells": 131.26,
     "avgValue": 1786859,
     "colorRatios": {
      "white": 0.0849,
      "green": 0.133,
      "blue": 0.2019,
      "purple": 0.2468,
      "gold": 0.209,
      "red": 0.1238,
      "red_special": 0.0006
     },
     "specialRules": {
      "天黑了": 32
     },
     "doublingGames": 15,
     "shiningGames": 0
    },
    "璀璨的保险箱": {
     "games": 238,
     "weight": 0.1592,
     "avgItems": 34.79,
     "avgCells": 128.75,
     "avgValue": 1361988,
     "colorRatios": {
      "white": 0.0935,
      "green": 0.1378,
      "blue": 0.1946,
      "purple": 0.2505,
      "gold": 0.2085,
      "red": 0.115,
      "red_special": 0.0001
     },
     "specialRules": {
      "天黑了": 40
     },
     "doublingGames": 13,
     "shiningGames": 1
    },
    "奇趣的保险箱": {
     "games": 230,
     "weight": 0.1538,
     "avgItems": 34.74,
     "avgCells": 129.08,
     "avgValue": 1557164,
     "colorRatios": {
      "white": 0.087,
      "green": 0.1382,
      "blue": 0.1977,
      "purple": 0.2566,
      "gold": 0.2051,
      "red": 0.1149,
      "red_special": 0.0005
     },
     "specialRules": {
      "天黑了": 27
     },
     "doublingGames": 8,
     "shiningGames": 2
    },
    "完整的保险箱": {
     "games": 224,
     "weight": 0.1498,
     "avgItems": 34.78,
     "avgCells": 129.86,
     "avgValue": 2005686,
     "colorRatios": {
      "white": 0.0858,
      "green": 0.1311,
      "blue": 0.1949,
      "purple": 0.2506,
      "gold": 0.2163,
      "red": 0.1205,
      "red_special": 0.0009
     },
     "specialRules": {
      "天黑了": 29
     },
     "doublingGames": 12,
     "shiningGames": 0
    },
    "（未选择）": {
     "games": 83,
     "weight": 0.0555,
     "avgItems": 34.63,
     "avgCells": 130.4,
     "avgValue": 1719234,
     "colorRatios": {
      "white": 0.0891,
      "green": 0.1329,
      "blue": 0.199,
      "purple": 0.2394,
      "gold": 0.2157,
      "red": 0.1232,
      "red_special": 0.0007
     },
     "specialRules": {},
     "doublingGames": 0,
     "shiningGames": 0
    }
   },
   "specialRules": {
    "天黑了": 183
   },
   "doublingGames": {
    "purple": 49,
    "gold": 31,
    "none": 1216,
    "unknown": 199
   },
   "shiningGames": {
    "yes": 5,
    "no": 1294,
    "unknown": 196
   },
   "clueKinds": {
    "color_avg_value": 251,
    "random_quality": 245,
    "color_cells": 242,
    "random_outline": 261,
    "random_full": 242,
    "purple_gold_red_count": 41,
    "other": 8,
    "color_count": 196
   },
   "clueCounts": {
    "2": 457,
    "1": 384,
    "0": 607,
    "3": 24,
    "4": 29
   }
  }
 },
 "INSTRUMENT_GROUPS": [
  {
   "name": "初级泛用仪器组",
   "tier": "初级",
   "type": "泛用",
   "price": 2000,
   "priceNote": "截图时剩余1，价格显示0（已拥有，使用不花钱）",
   "count": 3,
   "instruments": [
    "微型品鉴仪器",
    "微型尺寸仪器",
    "微型鉴定仪器"
   ]
  },
  {
   "name": "初级数据仪器组",
   "tier": "初级",
   "type": "数据",
   "price": 2000,
   "priceNote": "",
   "count": 4,
   "instruments": [
    "绿品计数仪器",
    "绿品均价仪器",
    "绿品占格仪器",
    "绿品估值仪器"
   ]
  },
  {
   "name": "中级泛用仪器组",
   "tier": "中级",
   "type": "泛用",
   "price": 5000,
   "priceNote": "",
   "count": 4,
   "instruments": [
    "小型品鉴仪器",
    "小型尺寸仪器",
    "小型鉴定仪器",
    "蓝品均价仪器"
   ]
  },
  {
   "name": "中级价值仪器组",
   "tier": "中级",
   "type": "价值",
   "price": 5000,
   "priceNote": "",
   "count": 4,
   "instruments": [
    "小型品鉴仪器",
    "小型尺寸仪器",
    "小型鉴定仪器",
    "紫品估值仪器"
   ]
  },
  {
   "name": "中级数量仪器组",
   "tier": "中级",
   "type": "数量",
   "price": 5000,
   "priceNote": "",
   "count": 4,
   "instruments": [
    "小型品鉴仪器",
    "小型尺寸仪器",
    "小型鉴定仪器",
    "蓝品计数仪器"
   ]
  },
  {
   "name": "古董仪器组",
   "tier": "专类",
   "type": "古董",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "古董品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "宝石仪器组",
   "tier": "专类",
   "type": "宝石",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "宝石品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "异象仪器组",
   "tier": "专类",
   "type": "异象",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "异象品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "日用仪器组",
   "tier": "专类",
   "type": "日用",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "日用品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "科技仪器组",
   "tier": "专类",
   "type": "科技",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "科技品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "食品仪器组",
   "tier": "专类",
   "type": "食品",
   "price": 10000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "食品品鉴仪器",
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "紫品均价仪器"
   ]
  },
  {
   "name": "进阶泛用仪器组",
   "tier": "进阶",
   "type": "泛用",
   "price": 15000,
   "priceNote": "",
   "count": 5,
   "instruments": [
    "中型品鉴仪器",
    "中型尺寸仪器",
    "中型鉴定仪器",
    "特殊尺寸仪器",
    "紫品占格仪器"
   ]
  },
  {
   "name": "高级泛用仪器组",
   "tier": "高级",
   "type": "泛用",
   "price": 50000,
   "priceNote": "截图时剩余1，价格显示0（已拥有）；列表一页显示不全，共2张截图",
   "count": 6,
   "instruments": [
    "大型品鉴仪器",
    "大型尺寸仪器",
    "大型鉴定仪器",
    "金品估值仪器",
    "金品占格仪器",
    "二格均价仪器"
   ]
  },
  {
   "name": "高级品鉴仪器组",
   "tier": "高级",
   "type": "品鉴",
   "price": 50000,
   "priceNote": "截图时剩余1，价格显示0（已拥有）；列表一页显示不全，共2张截图",
   "count": 6,
   "instruments": [
    "大型品鉴仪器",
    "大型尺寸仪器",
    "大型鉴定仪器",
    "紫品计数仪器",
    "金品均价仪器",
    "特殊品鉴仪器"
   ]
  },
  {
   "name": "超级品鉴仪器组",
   "tier": "超级",
   "type": "品鉴",
   "price": 100000,
   "priceNote": "截图时剩余1，价格显示0（已拥有）",
   "count": 5,
   "instruments": [
    "特殊鉴定仪器",
    "超级品鉴仪器",
    "超级尺寸仪器",
    "超级鉴定仪器",
    "金品计数仪器"
   ]
  },
  {
   "name": "超级估值仪器组",
   "tier": "超级",
   "type": "估值",
   "price": 150000,
   "priceNote": "截图时剩余1，价格显示0（已拥有）",
   "count": 5,
   "instruments": [
    "特殊估值仪器",
    "超级品鉴仪器",
    "超级尺寸仪器",
    "超级鉴定仪器",
    "金品计数仪器"
   ]
  },
  {
   "name": "至尊仪器组",
   "tier": "至尊",
   "type": "至尊",
   "price": 200000,
   "priceNote": "截图时剩余1，价格显示0（已拥有）",
   "count": 5,
   "instruments": [
    "至尊鉴定仪器",
    "超级品鉴仪器",
    "超级尺寸仪器",
    "超级鉴定仪器",
    "九格均价仪器"
   ]
  }
 ],
 "INSTRUMENTS": [
  {
   "name": "微型品鉴仪器",
   "category": "品鉴",
   "display": "品质",
   "count": "2",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示2件藏品的品质。",
   "groups": [
    "初级泛用仪器组"
   ]
  },
  {
   "name": "微型尺寸仪器",
   "category": "尺寸",
   "display": "轮廓",
   "count": "4",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示4件藏品的轮廓。",
   "groups": [
    "初级泛用仪器组"
   ]
  },
  {
   "name": "微型鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "1",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示1件藏品。",
   "groups": [
    "初级泛用仪器组"
   ]
  },
  {
   "name": "绿品计数仪器",
   "category": "统计",
   "display": "总数量",
   "count": "—",
   "target": "绿色品质藏品",
   "stat": "count",
   "effect": "显示所有绿色品质藏品的总数量。",
   "groups": [
    "初级数据仪器组"
   ]
  },
  {
   "name": "绿品均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "绿色品质藏品",
   "stat": "avg",
   "effect": "显示所有绿色品质藏品的平均价值。",
   "groups": [
    "初级数据仪器组"
   ]
  },
  {
   "name": "绿品占格仪器",
   "category": "统计",
   "display": "所占格数",
   "count": "—",
   "target": "绿色品质藏品",
   "stat": "cells",
   "effect": "显示所有绿色品质藏品的所占格数。",
   "groups": [
    "初级数据仪器组"
   ]
  },
  {
   "name": "绿品估值仪器",
   "category": "统计",
   "display": "总价值",
   "count": "—",
   "target": "绿色品质藏品",
   "stat": "total",
   "effect": "显示所有绿色品质藏品的总价值。",
   "groups": [
    "初级数据仪器组"
   ]
  },
  {
   "name": "小型品鉴仪器",
   "category": "品鉴",
   "display": "品质",
   "count": "4",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示4件藏品的品质。",
   "groups": [
    "中级泛用仪器组",
    "中级价值仪器组",
    "中级数量仪器组"
   ]
  },
  {
   "name": "小型尺寸仪器",
   "category": "尺寸",
   "display": "轮廓",
   "count": "6",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示6件藏品的轮廓。",
   "groups": [
    "中级泛用仪器组",
    "中级价值仪器组",
    "中级数量仪器组"
   ]
  },
  {
   "name": "小型鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "2",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示2件藏品。",
   "groups": [
    "中级泛用仪器组",
    "中级价值仪器组",
    "中级数量仪器组"
   ]
  },
  {
   "name": "蓝品均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "蓝色品质藏品",
   "stat": "avg",
   "effect": "显示所有蓝色品质藏品的平均价值。",
   "groups": [
    "中级泛用仪器组"
   ]
  },
  {
   "name": "紫品估值仪器",
   "category": "统计",
   "display": "总价值",
   "count": "—",
   "target": "紫色品质藏品",
   "stat": "total",
   "effect": "显示所有紫色品质藏品的总价值。",
   "groups": [
    "中级价值仪器组"
   ]
  },
  {
   "name": "蓝品计数仪器",
   "category": "统计",
   "display": "总数量",
   "count": "—",
   "target": "蓝色品质藏品",
   "stat": "count",
   "effect": "显示所有蓝色品质藏品的总数量。",
   "groups": [
    "中级数量仪器组"
   ]
  },
  {
   "name": "古董品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "古董类藏品",
   "stat": "—",
   "effect": "随机展示3件古董类藏品的颜色品质。",
   "groups": [
    "古董仪器组"
   ]
  },
  {
   "name": "中型品鉴仪器",
   "category": "品鉴",
   "display": "品质",
   "count": "6",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示6件藏品的品质。",
   "groups": [
    "古董仪器组",
    "宝石仪器组",
    "异象仪器组",
    "日用仪器组",
    "科技仪器组",
    "食品仪器组",
    "进阶泛用仪器组"
   ]
  },
  {
   "name": "中型尺寸仪器",
   "category": "尺寸",
   "display": "轮廓",
   "count": "8",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示8件藏品的轮廓。",
   "groups": [
    "古董仪器组",
    "宝石仪器组",
    "异象仪器组",
    "日用仪器组",
    "科技仪器组",
    "食品仪器组",
    "进阶泛用仪器组"
   ]
  },
  {
   "name": "中型鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "3",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示3件藏品。",
   "groups": [
    "古董仪器组",
    "宝石仪器组",
    "异象仪器组",
    "日用仪器组",
    "科技仪器组",
    "食品仪器组",
    "进阶泛用仪器组"
   ]
  },
  {
   "name": "紫品均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "紫色品质藏品",
   "stat": "avg",
   "effect": "显示所有紫色品质藏品的平均价值。",
   "groups": [
    "古董仪器组",
    "宝石仪器组",
    "异象仪器组",
    "日用仪器组",
    "科技仪器组",
    "食品仪器组"
   ]
  },
  {
   "name": "宝石品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "宝石类藏品",
   "stat": "—",
   "effect": "随机展示3件宝石类藏品的颜色品质。",
   "groups": [
    "宝石仪器组"
   ]
  },
  {
   "name": "异象品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "异象残留物类藏品",
   "stat": "—",
   "effect": "随机展示3件异象残留物类藏品的颜色品质。",
   "groups": [
    "异象仪器组"
   ]
  },
  {
   "name": "日用品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "日用品类藏品",
   "stat": "—",
   "effect": "随机展示3件日用品类藏品的颜色品质。",
   "groups": [
    "日用仪器组"
   ]
  },
  {
   "name": "科技品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "科技类藏品",
   "stat": "—",
   "effect": "随机展示3件科技类藏品的颜色品质。",
   "groups": [
    "科技仪器组"
   ]
  },
  {
   "name": "食品品鉴仪器",
   "category": "品鉴",
   "display": "颜色品质",
   "count": "3",
   "target": "食品类藏品",
   "stat": "—",
   "effect": "随机展示3件食品类藏品的颜色品质。",
   "groups": [
    "食品仪器组"
   ]
  },
  {
   "name": "特殊尺寸仪器",
   "category": "特殊",
   "display": "轮廓",
   "count": "1",
   "target": "所占格数最多的藏品",
   "stat": "—",
   "effect": "随机展示所占格数最多的一件藏品的轮廓。",
   "groups": [
    "进阶泛用仪器组"
   ]
  },
  {
   "name": "紫品占格仪器",
   "category": "统计",
   "display": "所占格数",
   "count": "—",
   "target": "紫色品质藏品",
   "stat": "cells",
   "effect": "显示所有紫色品质藏品的所占格数。",
   "groups": [
    "进阶泛用仪器组"
   ]
  },
  {
   "name": "大型品鉴仪器",
   "category": "品鉴",
   "display": "品质",
   "count": "8",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示8件藏品的品质。",
   "groups": [
    "高级泛用仪器组",
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "大型尺寸仪器",
   "category": "尺寸",
   "display": "轮廓",
   "count": "10",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示10件藏品的轮廓。",
   "groups": [
    "高级泛用仪器组",
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "大型鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "5",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示5件藏品。",
   "groups": [
    "高级泛用仪器组",
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "金品估值仪器",
   "category": "统计",
   "display": "总价值",
   "count": "—",
   "target": "金色品质藏品",
   "stat": "total",
   "effect": "显示所有金色品质藏品的总价值。",
   "groups": [
    "高级泛用仪器组"
   ]
  },
  {
   "name": "金品占格仪器",
   "category": "统计",
   "display": "所占格数",
   "count": "—",
   "target": "金色品质藏品",
   "stat": "cells",
   "effect": "显示所有金色品质藏品的所占格数。",
   "groups": [
    "高级泛用仪器组"
   ]
  },
  {
   "name": "二格均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "二格藏品",
   "stat": "avg2",
   "effect": "显示二格藏品的平均价值。",
   "groups": [
    "高级泛用仪器组"
   ]
  },
  {
   "name": "紫品计数仪器",
   "category": "统计",
   "display": "总数量",
   "count": "—",
   "target": "紫色品质藏品",
   "stat": "count",
   "effect": "显示所有紫色品质藏品的总数量。",
   "groups": [
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "金品均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "金色品质藏品",
   "stat": "avg",
   "effect": "显示所有金色品质藏品的平均价值。",
   "groups": [
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "特殊品鉴仪器",
   "category": "特殊",
   "display": "品质",
   "count": "1",
   "target": "所占格数最多的藏品",
   "stat": "—",
   "effect": "随机展示所占格数最多的一件藏品的品质。",
   "groups": [
    "高级品鉴仪器组"
   ]
  },
  {
   "name": "特殊鉴定仪器",
   "category": "特殊",
   "display": "完整信息",
   "count": "1",
   "target": "所占格数最多的藏品",
   "stat": "—",
   "effect": "随机显示所占格数最多的一件藏品。",
   "groups": [
    "超级品鉴仪器组"
   ]
  },
  {
   "name": "超级品鉴仪器",
   "category": "品鉴",
   "display": "品质",
   "count": "10",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示10件藏品的品质。",
   "groups": [
    "超级品鉴仪器组",
    "超级估值仪器组",
    "至尊仪器组"
   ]
  },
  {
   "name": "超级尺寸仪器",
   "category": "尺寸",
   "display": "轮廓",
   "count": "12",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示12件藏品的轮廓。",
   "groups": [
    "超级品鉴仪器组",
    "超级估值仪器组",
    "至尊仪器组"
   ]
  },
  {
   "name": "超级鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "6",
   "target": "随机藏品",
   "stat": "—",
   "effect": "随机展示6件藏品。",
   "groups": [
    "超级品鉴仪器组",
    "超级估值仪器组",
    "至尊仪器组"
   ]
  },
  {
   "name": "金品计数仪器",
   "category": "统计",
   "display": "总数量",
   "count": "—",
   "target": "金色品质藏品",
   "stat": "count",
   "effect": "显示所有金色品质藏品的总数量。",
   "groups": [
    "超级品鉴仪器组",
    "超级估值仪器组"
   ]
  },
  {
   "name": "特殊估值仪器",
   "category": "特殊",
   "display": "价值",
   "count": "1",
   "target": "所占格数最多的藏品",
   "stat": "—",
   "effect": "随机显示所占格数最多的一件藏品的价值。",
   "groups": [
    "超级估值仪器组"
   ]
  },
  {
   "name": "至尊鉴定仪器",
   "category": "鉴定",
   "display": "完整信息",
   "count": "1",
   "target": "信息完全未知且品质最高的藏品",
   "stat": "—",
   "effect": "随机显示信息完全未知且品质最高的一件藏品。",
   "groups": [
    "至尊仪器组"
   ]
  },
  {
   "name": "九格均价仪器",
   "category": "统计",
   "display": "平均价值",
   "count": "—",
   "target": "九格藏品",
   "stat": "avg9",
   "effect": "显示九格藏品的平均价值。",
   "groups": [
    "至尊仪器组"
   ]
  }
 ],
 "CHARACTERS": [
  {
   "index": 1,
   "name": "阿德勒",
   "desc": "男性。深棕色长发扎成马尾，戴细框眼镜、眯眼微笑；红色衬衫外罩白色外套，肩背带状装备。橙色背景。",
   "line": "盲人未必盲目。",
   "skill": "无鹿",
   "effect": "第一回合展示所有白色品质藏品的轮廓；第二回合展示所有绿色品质藏品的轮廓；第三回合展示所有蓝色品质藏品的轮廓；第四回合展示所有紫色品质藏品的轮廓。",
   "skills": [
    {
     "skill": "无鹿",
     "timing": "指定回合",
     "rounds": "1",
     "display": "轮廓",
     "target": "所有白色品质藏品",
     "count": "全部",
     "note": ""
    },
    {
     "skill": "无鹿",
     "timing": "指定回合",
     "rounds": "2",
     "display": "轮廓",
     "target": "所有绿色品质藏品",
     "count": "全部",
     "note": ""
    },
    {
     "skill": "无鹿",
     "timing": "指定回合",
     "rounds": "3",
     "display": "轮廓",
     "target": "所有蓝色品质藏品",
     "count": "全部",
     "note": ""
    },
    {
     "skill": "无鹿",
     "timing": "指定回合",
     "rounds": "4",
     "display": "轮廓",
     "target": "所有紫色品质藏品",
     "count": "全部",
     "note": ""
    }
   ]
  },
  {
   "index": 2,
   "name": "哈尼娅",
   "desc": "女性。粉紫色长发，带绿色挑染，头顶兔耳状发饰和星形发夹；戴红色头戴式耳机，比“V”字手势；黑色外套。橙色背景。",
   "line": "抽卡99次，总会有好结果……的吧？",
   "skill": "抽牌！",
   "effect": "竞拍开始时，随机展示5件藏品的品质和轮廓。之后每回合展示2件信息完全未知藏品的品质。",
   "skills": [
    {
     "skill": "抽牌！",
     "timing": "竞拍开始",
     "rounds": "开始",
     "display": "品质+轮廓",
     "target": "随机藏品",
     "count": "5件",
     "note": ""
    },
    {
     "skill": "抽牌！",
     "timing": "每回合",
     "rounds": "开始后每回合（含第5回合）",
     "display": "品质",
     "target": "信息完全未知的藏品",
     "count": "2件",
     "note": "已确认：包括第五回合"
    }
   ]
  },
  {
   "index": 3,
   "name": "九原",
   "desc": "女性。灰白色长卷发，戴黑色大檐女巫帽（紫蓝色花饰），胸前紫蓝色蝴蝶结；面带微笑。橙色背景。",
   "line": "最重要的情报当然要优先看。",
   "skill": "玫约速递",
   "effect": "竞拍开始时，随机展示一件品质最高的藏品的轮廓。此后每回合展示一件随机藏品的品质与轮廓。",
   "skills": [
    {
     "skill": "玫约速递",
     "timing": "竞拍开始",
     "rounds": "开始",
     "display": "轮廓",
     "target": "品质最高的藏品（随机一件）",
     "count": "1件",
     "note": ""
    },
    {
     "skill": "玫约速递",
     "timing": "每回合",
     "rounds": "开始后每回合",
     "display": "品质+轮廓",
     "target": "随机藏品",
     "count": "1件",
     "note": ""
    }
   ]
  },
  {
   "index": 4,
   "name": "小吱",
   "desc": "女性。粉色卷发，头侧有羊角状卷发和白色护士帽/头饰，嘴边有泡泡糖；白色蕾丝服饰，带小老鼠图案。橙色背景。",
   "line": "咬一口金苹果。",
   "skill": "下午茶",
   "effect": "竞拍开始时，随机展示8件藏品的轮廓。在第三回合显示第一回合展示的8件藏品。",
   "skills": [
    {
     "skill": "下午茶",
     "timing": "竞拍开始",
     "rounds": "开始",
     "display": "轮廓",
     "target": "随机藏品",
     "count": "8件",
     "note": ""
    },
    {
     "skill": "下午茶",
     "timing": "指定回合",
     "rounds": "3",
     "display": "完整信息",
     "target": "第一回合（竞拍开始）展示的那8件藏品",
     "count": "8件",
     "note": "已确认：完全显示这些藏品，不只是轮廓或颜色"
    }
   ]
  },
  {
   "index": 5,
   "name": "哈索尔",
   "desc": "女性。银白色短发，黑色发带配黄色点缀，侧脸；黑白相间的机能风服饰。橙色背景。",
   "line": "谋定而后动。",
   "skill": "上膛",
   "effect": "第五回合开始时，展示全部藏品的品质。",
   "skills": [
    {
     "skill": "上膛",
     "timing": "指定回合",
     "rounds": "5（回合开始时）",
     "display": "品质",
     "target": "全部藏品",
     "count": "全部",
     "note": ""
    }
   ]
  },
  {
   "index": 6,
   "name": "埃德嘉",
   "desc": "少年。蓝色短发，戴深蓝贝雷帽（单手压帽檐），黑色露指手套；深蓝围巾、橙色领结，灰蓝色外套。橙色背景。",
   "line": "保守，也是一种策略。",
   "skill": "图书馆守则",
   "effect": "竞拍开始时，显示白色，绿色和蓝色品质藏品的品质和轮廓。",
   "skills": [
    {
     "skill": "图书馆守则",
     "timing": "竞拍开始",
     "rounds": "开始",
     "display": "品质+轮廓",
     "target": "所有白色、绿色、蓝色品质藏品",
     "count": "全部",
     "note": ""
    }
   ]
  },
  {
   "index": 7,
   "name": "达芙蒂尔",
   "desc": "女性。黑色短发带亮蓝色挑染，白色手套，手持带蓝色绳结的刀（刀鞘）；黑色服饰。橙色背景。",
   "line": "一眼观全局。",
   "skill": "千眼其一",
   "effect": "竞拍开始时，显示紫色，金色和红色品质藏品的总件数。",
   "skills": [
    {
     "skill": "千眼其一",
     "timing": "竞拍开始",
     "rounds": "开始",
     "display": "总件数",
     "target": "紫色、金色、红色品质藏品（三色合计）",
     "count": "—",
     "note": "对应拍卖师“紫金红总件数”那一类情报"
    }
   ]
  },
  {
   "index": 8,
   "name": "浔",
   "desc": "女性。深棕黑色长发，红色眼眸，和风黑红服饰，红色蛇形/带状装饰，背景有金色圆环与长柄物。",
   "line": "不要小看古董店老板的眼光。",
   "skill": "时间长河",
   "effect": "在第一到第三回合中，每回合展示1种未知的随机类型藏品的轮廓。在第五回合展示所有品质已知的藏品的轮廓。",
   "skills": [
    {
     "skill": "时间长河",
     "timing": "指定回合",
     "rounds": "1、2、3（每回合）",
     "display": "轮廓",
     "target": "1种未知的随机类型的藏品",
     "count": "1种类型",
     "note": "已确认：“类型”指古董/宝石等物品类型"
    },
    {
     "skill": "时间长河",
     "timing": "指定回合",
     "rounds": "5",
     "display": "轮廓",
     "target": "所有品质已知的藏品",
     "count": "全部",
     "note": ""
    }
   ]
  },
  {
   "index": 9,
   "name": "黑羽",
   "desc": "女性。黑色长发遮住左眼，金黄色瞳孔，肩披黑色羽毛，颈带铁链；整体偏暗，黄黑背景。",
   "line": "匿于阴影的珍宝，逃不过她的眼睛。",
   "skill": "未卜先知",
   "effect": "在第一，第三，第五回合中随机揭示一条命运的启言。\r\n命运的启言1：展示本局藏品的总件数\r\n命运的启言2：随机展示1件最高品质藏品的轮廓\r\n命运的启言3：随机显示3件藏品\r\n命运的启言4：随机展示6件藏品的品质\r\n命运的启言5：随机展示6件藏品的轮廓\r\n命运的启言6：展示本局随机一件最高品质藏品的价值\r\n命运的启言1-5概率均等，命运的启言6概率始终为15%。",
   "skills": [
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言1：总件数",
     "target": "本局全部藏品",
     "count": "—",
     "note": ""
    },
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言2：轮廓",
     "target": "最高品质藏品（随机）",
     "count": "1件",
     "note": ""
    },
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言3：完整信息",
     "target": "随机藏品",
     "count": "3件",
     "note": "已确认：完全显示这些藏品"
    },
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言4：品质",
     "target": "随机藏品",
     "count": "6件",
     "note": ""
    },
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言5：轮廓",
     "target": "随机藏品",
     "count": "6件",
     "note": ""
    },
    {
     "skill": "未卜先知",
     "timing": "指定回合",
     "rounds": "1、3、5 中每回合随机揭示其中一条",
     "display": "命运的启言6：价值",
     "target": "本局随机一件最高品质藏品",
     "count": "1件",
     "note": "价值=价格"
    }
   ]
  },
  {
   "index": 10,
   "name": "曳尔沐",
   "desc": "女性。银白色凌乱短发，粉紫色眼睛，头侧有粉色兔耳状发饰；白色与淡蓝紫未来感服饰，手持半透明蓝色终端设备，深蓝紫背景。",
   "line": "信息不足时，求助一下人脉网吧~",
   "skill": "神秘来电",
   "effect": "每回合随机展示4件信息完全未知藏品的轮廓。若上回合出价并非最高，获得一条场外来电。\r\n场外来电将随机展示3件其他竞拍者的已知藏品信息，不会与自身已知信息重复。",
   "skills": [
    {
     "skill": "神秘来电",
     "timing": "每回合",
     "rounds": "每回合",
     "display": "轮廓",
     "target": "信息完全未知的藏品",
     "count": "4件",
     "note": "若上回合出价不是最高，追加触发「场外来电」"
    },
    {
     "skill": "场外来电",
     "timing": "上回合非最高出价",
     "rounds": "上一回合出价并非最高",
     "display": "其他竞拍者已知藏品信息",
     "target": "其他竞拍者已知且自身未知的藏品",
     "count": "3件",
     "note": "不会与自身已知信息重复"
    }
   ]
  }
 ]
}

export default realGameData
