/**
 * 真实箱子生成器（阶段 A，负责人：box-gen）
 * ------------------------------------------------------------------
 * 依据 `SPEC-real-rebuild.md` 3.1 节实现：
 *   1) 箱型按 `realGameData.VENUES[venue].boxTypeDistribution` 抽取（排除「（未选择）」）；
 *   2) 物品件数 / 总格数按会场真实 `itemsPercentiles` / `cellsPercentiles` 的 P10~P90 线性插值抽样；
 *   3) 品质按该箱型真实 `colorRatios` 抽样（特殊红色使用真实极小概率）；
 *   4) 从 `realGameData.ITEMS` 中按「品质 + 尺寸」取物品，并把总格数校准到目标 ±5；
 *   5) 10 列网格、物品不可旋转、随机顺序、「从上到下、从左到右首次适配」摆放，行数 ≤ 25、无重叠；
 *   6) 特殊规则按真实出现率抽取：天黑了 / 闪耀之心 / 紫翻倍 / 金翻倍；
 *      闪耀之心 = 所有 1x1 物品品类改为「宝石」（品质不变）；天黑了仅记录标记。
 *
 * 校准来源：`.local/analysis/extracted/games-{shell,coral,pearl}.json.gz` 中 2225 局真实记录
 *   （其中 2020 局含完整格子布局，海贝 360 / 珊瑚 364 / 真珠 1296）。
 *
 * 说明：
 * - 本文件不修改 `realGameData.ts`；只读取其中的真实统计。
 * - 尺寸（品质 × 尺寸）联合分布与「按价格反向加权」两个校准表，是从真实记录反推得到的常数，
 *   目的：让生成箱子在 件数 / 格数 / 行数 / 六色比例 / 平均价值 上与真实对局一致。
 */
import { realGameData } from '../data/realGameData'
import type { RealItem, RealQuality, RealVenue } from '../types-real'
import type { VenueKey } from '../types-game'

/** 官方箱子网格：10 列 × 25 行，共 250 格 */
export const BOX_COLUMNS = 10
export const BOX_MAX_ROWS = 25

/** 记录中「箱型未选择」的占位值，生成时必须排除 */
const UNCHOSEN_BOX_TYPE = '（未选择）'
/** 特殊规则名称（官方口径） */
const DARK_RULE = '天黑了'

const QUALITY_KEYS: RealQuality[] = [
  'white',
  'green',
  'blue',
  'purple',
  'gold',
  'red',
  'red_special',
]

export interface GenerateOptions {
  venue: VenueKey
  /** 不传则按真实出现权重随机；传了则必须出现在该会场的合法箱型分布里 */
  boxType?: string
  /** 可注入随机源（测试 / 复现）；默认 Math.random */
  rng?: () => number
}

export interface GeneratedItem {
  def: RealItem
  /** 列 0..9 */
  x: number
  /** 行 0..24 */
  y: number
  /** 本箱唯一 id */
  uid: string
}

export interface GeneratedBox {
  venue: VenueKey
  boxType: string
  /** 已用行数（1..25），等于所有物品 max(y + h) */
  rows: number
  items: GeneratedItem[]
  totalCells: number
  /** Σ def.price（不含紫/金翻倍；翻倍在结算时按 doubling 计算） */
  realTotal: number
  doubling: { purple: boolean; gold: boolean }
  specialRule: string | null
  shining: boolean
}

export interface BoxValidationResult {
  ok: boolean
  errors: string[]
}

export interface BoxSummary {
  venue: VenueKey
  boxType: string
  itemCount: number
  totalCells: number
  rows: number
  /** 不含翻倍的 Σ def.price */
  realTotal: number
  colorCounts: Record<RealQuality, number>
  colorRatios: Record<RealQuality, number>
  doubling: { purple: boolean; gold: boolean }
  specialRule: string | null
  shining: boolean
}

export interface SpecialRuleRates {
  /** 天黑了出现率（按会场全部对局） */
  dark: number
  /** 闪耀之心出现率（按已知标记的对局） */
  shining: number
  /** 紫翻倍出现率（按已知标记的对局） */
  doublingPurple: number
  /** 金翻倍出现率（按已知标记的对局） */
  doublingGold: number
}

export interface BoxTypeWeight {
  boxType: string
  /** 「（未选择）」排除后重新归一化的权重，合计 1 */
  weight: number
}

/* ------------------------------------------------------------------ */
/* 校准表（从 2225 局真实记录反推；键为「品质 → 尺寸 → 出现次数」）      */
/* ------------------------------------------------------------------ */

type ShapeWeightTable = Partial<Record<RealQuality, Record<string, number>>>

/**
 * 品质 × 尺寸联合分布（2225 局真实记录中出现过的每一个「品质 + 尺寸」组合及其次数）。
 * 生成时先按箱型 colorRatios 抽品质，再按本表抽尺寸，从而同时复现
 * 「六色比例」与「平均格数 / 平均行数」。
 */
const SHAPE_WEIGHTS: Record<VenueKey, ShapeWeightTable> = {
  shell: {
    white: { '1x1': 520, '1x2': 136, '2x1': 40, '1x3': 21, '2x2': 160, '2x3': 71 },
    green: { '1x1': 557, '1x2': 111, '2x1': 203, '3x1': 43, '2x2': 19, '2x3': 38, '3x3': 23, '4x4': 27 },
    blue: { '1x1': 707, '1x2': 241, '2x1': 338, '1x3': 115, '2x2': 98, '4x1': 37, '2x3': 82, '3x2': 28, '3x3': 60, '4x3': 5, '5x5': 9 },
    purple: { '1x1': 977, '1x2': 403, '2x1': 448, '1x3': 277, '2x2': 522, '2x3': 169, '3x2': 224, '4x3': 11 },
    gold: { '1x1': 224, '1x2': 114, '2x1': 62, '1x3': 74, '3x1': 167, '1x4': 35, '2x2': 118, '1x5': 45, '2x3': 122, '3x3': 53, '2x5': 59, '4x3': 11, '4x4': 15, '5x5': 34 },
    red: { '1x1': 30, '2x1': 22, '1x3': 12, '3x1': 4, '2x2': 33, '5x1': 15, '2x3': 7, '3x2': 4, '2x4': 12, '3x3': 21, '2x5': 11, '3x4': 10, '4x4': 41 },
  },
  coral: {
    white: { '1x1': 647, '1x2': 172, '2x1': 56, '1x3': 14, '2x2': 145, '2x3': 49 },
    green: { '1x1': 756, '1x2': 164, '2x1': 296, '3x1': 58, '2x2': 27, '2x3': 44, '3x3': 27, '4x4': 35 },
    blue: { '1x1': 993, '1x2': 243, '2x1': 358, '1x3': 207, '2x2': 152, '4x1': 31, '2x3': 79, '3x2': 20, '3x3': 94, '4x3': 19, '5x5': 43 },
    purple: { '1x1': 1040, '1x2': 340, '2x1': 359, '1x3': 156, '2x2': 390, '2x3': 119, '3x2': 299, '4x3': 44 },
    gold: { '1x1': 201, '1x2': 187, '2x1': 113, '1x3': 141, '3x1': 223, '1x4': 35, '2x2': 222, '4x1': 68, '1x5': 50, '2x3': 228, '3x3': 77, '2x5': 60, '4x3': 150, '4x4': 46, '4x5': 126, '5x5': 54 },
    red: { '1x1': 86, '1x2': 55, '2x1': 57, '1x3': 14, '3x1': 10, '1x4': 15, '2x2': 70, '5x1': 21, '2x3': 10, '3x2': 57, '2x4': 29, '3x3': 79, '2x5': 29, '3x4': 28, '4x4': 54, '5x5': 10 },
    red_special: { '2x1': 1, '3x3': 2 },
  },
  pearl: {
    white: { '1x1': 2393, '1x2': 444, '2x1': 188, '1x3': 63, '2x2': 526, '2x3': 248 },
    green: { '1x1': 3216, '1x2': 663, '2x1': 1271, '3x1': 262, '2x2': 89, '2x3': 206, '3x3': 120, '4x4': 179 },
    blue: { '1x1': 4108, '1x2': 864, '2x1': 1452, '1x3': 751, '2x2': 610, '4x1': 110, '2x3': 271, '3x2': 81, '3x3': 335, '4x3': 94, '5x5': 161 },
    purple: { '1x1': 4420, '1x2': 1406, '2x1': 1453, '1x3': 685, '2x2': 1507, '2x3': 541, '3x2': 1206, '4x3': 172 },
    gold: { '1x1': 957, '1x2': 807, '2x1': 524, '1x3': 620, '3x1': 1001, '1x4': 235, '2x2': 1200, '4x1': 429, '1x5': 261, '2x3': 1096, '3x3': 394, '2x5': 226, '4x3': 655, '4x4': 222, '4x5': 633, '5x5': 262 },
    red: { '1x1': 873, '1x2': 557, '2x1': 487, '1x3': 193, '3x1': 172, '1x4': 199, '2x2': 476, '5x1': 154, '2x3': 96, '3x2': 494, '2x4': 178, '3x3': 590, '2x5': 182, '3x4': 219, '4x4': 363, '5x5': 113 },
    red_special: { '2x1': 4, '3x1': 2, '2x2': 2, '3x3': 6, '4x4': 5, '5x5': 4 },
  },
}

/**
 * 同品质同尺寸内部按价格反向加权的指数：真实记录里高价值物品更稀有。
 * 校准目标为「每件平均价格」与真实记录一致（不含翻倍）：
 *   海贝 8,387（指数 1.2 → ≈8,408）；珊瑚 29,272（指数 0 → ≈28,968）；
 *   真珠 48,419（指数 -0.15 → ≈49,133）。
 */
const PRICE_EXPONENT_BY_VENUE: Record<VenueKey, number> = {
  shell: 1.2,
  coral: 0,
  pearl: -0.15,
}

/* ------------------------------------------------------------------ */
/* 运行时索引（模块加载时构造一次）                                     */
/* ------------------------------------------------------------------ */

interface WeightedEntry<T> {
  value: T
  weight: number
}

const CATALOG_BY_QUALITY_SHAPE = new Map<string, RealItem[]>()
const CATALOG_BY_QUALITY = new Map<RealQuality, RealItem[]>()

for (const item of realGameData.ITEMS) {
  const qualityShapeKey = `${item.quality}|${item.shape}`
  const byShape = CATALOG_BY_QUALITY_SHAPE.get(qualityShapeKey)
  if (byShape) byShape.push(item)
  else CATALOG_BY_QUALITY_SHAPE.set(qualityShapeKey, [item])

  const byQuality = CATALOG_BY_QUALITY.get(item.quality)
  if (byQuality) byQuality.push(item)
  else CATALOG_BY_QUALITY.set(item.quality, [item])
}

const shapeEntryCache = new Map<string, { entries: WeightedEntry<string>[]; total: number }>()

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function pickWeighted<T>(entries: WeightedEntry<T>[], totalWeight: number, rng: () => number): T {
  let remaining = rng() * totalWeight
  for (const entry of entries) {
    remaining -= entry.weight
    if (remaining <= 0) return entry.value
  }
  return entries[entries.length - 1].value
}

function shuffle<T>(list: T[], rng: () => number): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = list[i]
    list[i] = list[j]
    list[j] = tmp
  }
}

/**
 * 按分位位置 `p`（0..1）对 percentile 表做分段线性插值。
 * realGameData 的 itemsPercentiles / cellsPercentiles 均提供 10/25/50/75/90 分位。
 */
function samplePercentileAt(percentiles: Record<string, number>, p: number): number {
  const anchors = Object.entries(percentiles)
    .map(([key, value]) => [Number(key) / 100, Number(value)] as const)
    .filter(([percentile]) => percentile >= 0.1 && percentile <= 0.9)
    .sort((a, b) => a[0] - b[0])

  if (anchors.length === 0) return 0
  if (anchors.length === 1) return anchors[0][1]

  const minP = anchors[0][0]
  const maxP = anchors[anchors.length - 1][0]
  const clampedP = clamp(p, minP, maxP)
  for (let i = 1; i < anchors.length; i++) {
    const [p0, q0] = anchors[i - 1]
    const [p1, q1] = anchors[i]
    if (clampedP <= p1) {
      const ratio = p1 === p0 ? 1 : (clampedP - p0) / (p1 - p0)
      return q0 + ratio * (q1 - q0)
    }
  }
  return anchors[anchors.length - 1][1]
}

/* ------------------------------------------------------------------ */
/* 抽样：箱型 / 品质 / 尺寸 / 物品 / 特殊规则                           */
/* ------------------------------------------------------------------ */

/** 箱型权重（排除「（未选择）」并重新归一化） */
export function getBoxTypeWeights(venue: VenueKey): BoxTypeWeight[] {
  const distribution = realGameData.VENUES[venue]?.boxTypeDistribution ?? {}
  const entries = Object.entries(distribution).filter(([boxType]) => boxType !== UNCHOSEN_BOX_TYPE)
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
  return entries.map(([boxType, weight]) => ({
    boxType,
    weight: total > 0 ? weight / total : 0,
  }))
}

/** 特殊规则出现率（直接来自 realGameData 的真实对局统计） */
export function getSpecialRuleRates(venue: VenueKey): SpecialRuleRates {
  const venueData = realGameData.VENUES[venue]
  if (!venueData) return { dark: 0, shining: 0, doublingPurple: 0, doublingGold: 0 }

  const games = Math.max(1, venueData.games)
  const dark = (venueData.specialRules[DARK_RULE] ?? 0) / games

  const shiningKnown = venueData.shiningGames.yes + venueData.shiningGames.no
  const shining = shiningKnown > 0 ? venueData.shiningGames.yes / shiningKnown : 0

  const doubling = venueData.doublingGames
  const doublingKnown = doubling.purple + doubling.gold + doubling.none
  const doublingPurple = doublingKnown > 0 ? doubling.purple / doublingKnown : 0
  const doublingGold = doublingKnown > 0 ? doubling.gold / doublingKnown : 0

  return { dark, shining, doublingPurple, doublingGold }
}

function resolveBoxType(venue: VenueKey, requested: string | undefined, rng: () => number): string {
  const weights = getBoxTypeWeights(venue)
  if (weights.length === 0) {
    throw new Error(`会场 ${venue} 没有可用的真实箱型分布`)
  }
  if (requested !== undefined) {
    if (requested === UNCHOSEN_BOX_TYPE || !weights.some((entry) => entry.boxType === requested)) {
      throw new Error(`会场 ${venue} 不存在合法箱型：${requested}`)
    }
    return requested
  }
  return pickWeighted(
    weights.map((entry) => ({ value: entry.boxType, weight: entry.weight })),
    weights.reduce((sum, entry) => sum + entry.weight, 0),
    rng,
  )
}

function sampleQuality(colorRatios: Record<string, number>, rng: () => number): RealQuality {
  const entries: WeightedEntry<RealQuality>[] = []
  let total = 0
  for (const quality of QUALITY_KEYS) {
    const weight = colorRatios[quality] ?? 0
    if (weight <= 0) continue
    entries.push({ value: quality, weight })
    total += weight
  }
  if (entries.length === 0) return 'purple'
  return pickWeighted(entries, total, rng)
}

function getShapeEntries(
  venue: VenueKey,
  quality: RealQuality,
): { entries: WeightedEntry<string>[]; total: number } {
  const cacheKey = `${venue}|${quality}`
  const cached = shapeEntryCache.get(cacheKey)
  if (cached) return cached

  const shapeWeights = SHAPE_WEIGHTS[venue][quality] ?? {}
  const entries: WeightedEntry<string>[] = []
  let total = 0
  for (const [shape, weight] of Object.entries(shapeWeights)) {
    if (weight <= 0) continue
    if (!CATALOG_BY_QUALITY_SHAPE.has(`${quality}|${shape}`)) continue
    entries.push({ value: shape, weight })
    total += weight
  }

  const result = { entries, total }
  shapeEntryCache.set(cacheKey, result)
  return result
}

function sampleShape(venue: VenueKey, quality: RealQuality, rng: () => number): string {
  const { entries, total } = getShapeEntries(venue, quality)
  if (entries.length === 0) {
    return CATALOG_BY_QUALITY.get(quality)?.[0]?.shape ?? '1x1'
  }
  return pickWeighted(entries, total, rng)
}

function pickItemByPrice(pool: RealItem[], exponent: number, rng: () => number): RealItem {
  if (pool.length === 1 || exponent === 0) {
    return pool[Math.floor(rng() * pool.length)]
  }
  const entries = pool.map((item) => ({
    value: item,
    weight: Math.pow(item.price, -exponent),
  }))
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0)
  return pickWeighted(entries, total, rng)
}

function pickItem(venue: VenueKey, quality: RealQuality, shape: string, rng: () => number): RealItem {
  const exponent = PRICE_EXPONENT_BY_VENUE[venue]
  const pool = CATALOG_BY_QUALITY_SHAPE.get(`${quality}|${shape}`)
  if (pool && pool.length > 0) return pickItemByPrice(pool, exponent, rng)

  // 理论上不会触发（校准表只含目录里存在的组合），保留兜底
  const qualityPool = CATALOG_BY_QUALITY.get(quality)
  if (qualityPool && qualityPool.length > 0) return pickItemByPrice(qualityPool, exponent, rng)
  return realGameData.ITEMS[Math.floor(rng() * realGameData.ITEMS.length)]
}

function sampleDoubling(
  rates: SpecialRuleRates,
  rng: () => number,
): { purple: boolean; gold: boolean } {
  const roll = rng()
  if (roll < rates.doublingPurple) return { purple: true, gold: false }
  if (roll < rates.doublingPurple + rates.doublingGold) return { purple: false, gold: true }
  return { purple: false, gold: false }
}

/** 闪耀之心：所有 1x1 物品品类改为「宝石」，品质不变 */
function applyShining(def: RealItem): RealItem {
  if (def.w !== 1 || def.h !== 1 || def.category === '宝石') return def
  return { ...def, category: '宝石' }
}

/* ------------------------------------------------------------------ */
/* 格数校准 + 摆放                                                     */
/* ------------------------------------------------------------------ */

/**
 * 把物品总格数校准到目标值 ±5 格：随机挑一件物品，替换为同品质、格数朝目标方向变化的目录物品。
 * 只调整「物品定义」，不改变件数 / 品质比例，因此不会破坏已抽好的六色结构；
 * 替换候选按「尺寸真实权重 × 价格反向加权」抽取，避免把整体平均价值拉高。
 */
function adjustCellTotal(
  items: RealItem[],
  targetCells: number,
  venue: VenueKey,
  rng: () => number,
): void {
  if (items.length === 0) return
  const maxAttempts = items.length * 16
  const exponent = PRICE_EXPONENT_BY_VENUE[venue]

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const totalCells = items.reduce((sum, item) => sum + item.cells, 0)
    const diff = targetCells - totalCells
    if (Math.abs(diff) <= 5) return

    const index = Math.floor(rng() * items.length)
    const current = items[index]
    const pool = CATALOG_BY_QUALITY.get(current.quality) ?? []
    const shapeWeights = SHAPE_WEIGHTS[venue][current.quality] ?? {}
    const candidates: WeightedEntry<RealItem>[] = []
    let totalWeight = 0

    for (const candidate of pool) {
      const delta = candidate.cells - current.cells
      const inDirection =
        diff > 0 ? delta > 0 && delta <= diff + 4 : delta < 0 && -delta <= -diff + 4
      if (!inDirection) continue
      const shapeWeight = shapeWeights[candidate.shape] ?? 0
      if (shapeWeight <= 0) continue
      const weight = shapeWeight * Math.pow(candidate.price, -exponent)
      candidates.push({ value: candidate, weight })
      totalWeight += weight
    }

    if (candidates.length === 0) continue
    items[index] = pickWeighted(candidates, totalWeight, rng)
  }
}

function findFirstFit(
  grid: boolean[][],
  width: number,
  height: number,
): { x: number; y: number } | null {
  if (width > BOX_COLUMNS || height > BOX_MAX_ROWS) return null
  for (let y = 0; y + height <= BOX_MAX_ROWS; y++) {
    for (let x = 0; x + width <= BOX_COLUMNS; x++) {
      let free = true
      for (let dy = 0; dy < height && free; dy++) {
        for (let dx = 0; dx < width; dx++) {
          if (grid[y + dy][x + dx]) {
            free = false
            break
          }
        }
      }
      if (free) return { x, y }
    }
  }
  return null
}

/**
 * 「从上到下、从左到右首次适配」摆放：按随机顺序逐件寻找第一个能完整放下的坐标。
 * 与真实记录还原出的摆放规则一致（2015/2020 局逐件位置可复现）。
 */
function placeItems(
  defs: RealItem[],
  rng: () => number,
): { items: GeneratedItem[]; rows: number } {
  const order = defs.slice()
  shuffle(order, rng)

  const grid: boolean[][] = Array.from({ length: BOX_MAX_ROWS }, () =>
    new Array<boolean>(BOX_COLUMNS).fill(false),
  )
  const placed: GeneratedItem[] = []

  for (const def of order) {
    const position = findFirstFit(grid, def.w, def.h)
    if (!position) continue // 极端情况下放不下则跳过，保证行数 ≤ 25
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        grid[position.y + dy][position.x + dx] = true
      }
    }
    placed.push({
      def,
      x: position.x,
      y: position.y,
      uid: `box-item-${placed.length + 1}`,
    })
  }

  const rows = placed.reduce((max, item) => Math.max(max, item.y + item.def.h), 0)
  return { items: placed, rows }
}

/* ------------------------------------------------------------------ */
/* 主入口                                                              */
/* ------------------------------------------------------------------ */

/**
 * 生成一个符合真实统计的 10×25 箱子。
 * 所有随机过程共享同一个 `rng`（可注入），因此给定种子即可完全复现。
 */
export function generateBox(options: GenerateOptions): GeneratedBox {
  const { venue } = options
  const venueData = realGameData.VENUES[venue]
  if (!venueData) throw new Error(`未知会场：${venue}`)

  const rng = options.rng ?? Math.random
  const boxType = resolveBoxType(venue, options.boxType, rng)
  const boxTypeData = venueData.boxTypes[boxType]
  const colorRatios = boxTypeData?.colorRatios ?? venueData.qualityRatios
  const rates = getSpecialRuleRates(venue)

  // 1) 件数 + 目标总格数：共用同一个分位位置，复现真实记录中「件数越多、格数越大」的相关性
  //    （itemsPercentiles / cellsPercentiles 的 P10~P90 线性插值）。
  const percentile = 0.1 + rng() * 0.8
  const [minItems, maxItems] = venueData.itemsRange
  const itemCount = clamp(
    Math.round(samplePercentileAt(venueData.itemsPercentiles, percentile)),
    Math.max(1, minItems),
    Math.min(maxItems, BOX_COLUMNS * BOX_MAX_ROWS),
  )
  const targetCells = Math.round(samplePercentileAt(venueData.cellsPercentiles, percentile))

  // 2) 品质（箱型 colorRatios）+ 尺寸（品质×尺寸真实联合分布）+ 目录物品（价格反向加权）
  const defs: RealItem[] = []
  for (let index = 0; index < itemCount; index++) {
    const quality = sampleQuality(colorRatios, rng)
    const shape = sampleShape(venue, quality, rng)
    defs.push(pickItem(venue, quality, shape, rng))
  }

  // 3) 总格数校准到目标 ±5
  adjustCellTotal(defs, targetCells, venue, rng)

  // 4) 特殊规则（真实出现率）
  const shining = rng() < rates.shining
  const specialRule = rng() < rates.dark ? DARK_RULE : null
  const doubling = sampleDoubling(rates, rng)
  const finalDefs = shining ? defs.map(applyShining) : defs

  // 5) 首次适配摆放
  const placed = placeItems(finalDefs, rng)
  const totalCells = placed.items.reduce((sum, item) => sum + item.def.cells, 0)
  const realTotal = placed.items.reduce((sum, item) => sum + item.def.price, 0)

  return {
    venue,
    boxType,
    rows: placed.rows,
    items: placed.items,
    totalCells,
    realTotal,
    doubling,
    specialRule,
    shining,
  }
}

/* ------------------------------------------------------------------ */
/* 校验与统计辅助                                                      */
/* ------------------------------------------------------------------ */

/**
 * 校验生成的箱子：
 * 越界 / 重叠 / 行数 / uid 唯一 / def.cells 与尺寸一致 / Σcells 与 totalCells 一致 / Σprice 与 realTotal 一致。
 */
export function validateGeneratedBox(box: GeneratedBox): BoxValidationResult {
  const errors: string[] = []

  if (box.venue !== 'shell' && box.venue !== 'coral' && box.venue !== 'pearl') {
    errors.push(`非法会场：${String(box.venue)}`)
  }
  if (!box.boxType || box.boxType === UNCHOSEN_BOX_TYPE) {
    errors.push(`非法箱型：${String(box.boxType)}`)
  }
  if (box.rows < 1 || box.rows > BOX_MAX_ROWS) {
    errors.push(`行数越界：${box.rows}（应为 1..${BOX_MAX_ROWS}）`)
  }
  if (box.items.length === 0) {
    errors.push('箱子没有任何藏品')
  }

  const occupancy: boolean[][] = Array.from({ length: BOX_MAX_ROWS }, () =>
    new Array<boolean>(BOX_COLUMNS).fill(false),
  )
  const seenUids = new Set<string>()
  let cellSum = 0
  let priceSum = 0
  let maxRows = 0

  for (const item of box.items) {
    const { def, x, y, uid } = item
    if (def.cells !== def.w * def.h) {
      errors.push(`物品「${def.name}」格数 ${def.cells} 与尺寸 ${def.w}x${def.h} 不一致`)
    }
    if (seenUids.has(uid)) errors.push(`uid 重复：${uid}`)
    seenUids.add(uid)

    cellSum += def.cells
    priceSum += def.price
    maxRows = Math.max(maxRows, y + def.h)

    const inBounds =
      x >= 0 && y >= 0 && x + def.w <= BOX_COLUMNS && y + def.h <= BOX_MAX_ROWS
    if (!inBounds) {
      errors.push(`物品「${def.name}」越界：(${x},${y}) ${def.w}x${def.h}`)
      continue
    }
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        if (occupancy[y + dy][x + dx]) {
          errors.push(`物品「${def.name}」与已有物品重叠于 (${x + dx},${y + dy})`)
        }
        occupancy[y + dy][x + dx] = true
      }
    }
  }

  if (cellSum !== box.totalCells) {
    errors.push(`totalCells=${box.totalCells} 与 Σcells=${cellSum} 不一致`)
  }
  if (priceSum !== box.realTotal) {
    errors.push(`realTotal=${box.realTotal} 与 Σprice=${priceSum} 不一致`)
  }
  if (box.items.length > 0 && maxRows !== box.rows) {
    errors.push(`rows=${box.rows} 与最大 y+h=${maxRows} 不一致`)
  }
  if (typeof box.doubling?.purple !== 'boolean' || typeof box.doubling?.gold !== 'boolean') {
    errors.push('翻倍标记缺失或类型错误')
  }
  if (typeof box.shining !== 'boolean') {
    errors.push('闪耀之心标记缺失或类型错误')
  }

  return { ok: errors.length === 0, errors }
}

/** 汇总一个箱子的统计信息（测试脚本 / 结算 / 情报引擎可直接复用） */
export function summarizeBox(box: GeneratedBox): BoxSummary {
  const colorCounts = {} as Record<RealQuality, number>
  for (const quality of QUALITY_KEYS) colorCounts[quality] = 0
  for (const item of box.items) colorCounts[item.def.quality] += 1

  const itemCount = box.items.length
  const colorRatios = {} as Record<RealQuality, number>
  for (const quality of QUALITY_KEYS) {
    colorRatios[quality] = itemCount > 0 ? colorCounts[quality] / itemCount : 0
  }

  return {
    venue: box.venue,
    boxType: box.boxType,
    itemCount,
    totalCells: box.totalCells,
    rows: box.rows,
    realTotal: box.realTotal,
    colorCounts,
    colorRatios,
    doubling: { ...box.doubling },
    specialRule: box.specialRule,
    shining: box.shining,
  }
}

/** 结算用：套用紫/金翻倍后的真实价值（不含特殊红色额外规则） */
export function getEffectiveValue(box: GeneratedBox): number {
  let value = box.realTotal
  if (box.doubling.purple) {
    value += box.items.reduce(
      (sum, item) => (item.def.quality === 'purple' ? sum + item.def.price : sum),
      0,
    )
  }
  if (box.doubling.gold) {
    value += box.items.reduce(
      (sum, item) => (item.def.quality === 'gold' ? sum + item.def.price : sum),
      0,
    )
  }
  return value
}

/** 会场真实统计的只读快照（测试 / 调试用） */
export interface VenueCalibration {
  venue: VenueKey
  games: number
  avgItems: number
  avgCells: number
  avgValue: number
  itemsRange: [number, number]
  cellsRange: [number, number]
  colorRatios: Record<string, number>
  boxTypes: BoxTypeWeight[]
  specialRuleRates: SpecialRuleRates
}

export function getVenueCalibration(venue: VenueKey): VenueCalibration {
  const venueData: RealVenue = realGameData.VENUES[venue]
  return {
    venue,
    games: venueData.games,
    avgItems: venueData.avgItems,
    avgCells: venueData.avgCells,
    avgValue: venueData.avgValue,
    itemsRange: [...venueData.itemsRange] as [number, number],
    cellsRange: [...venueData.cellsRange] as [number, number],
    colorRatios: { ...venueData.qualityRatios },
    boxTypes: getBoxTypeWeights(venue),
    specialRuleRates: getSpecialRuleRates(venue),
  }
}
