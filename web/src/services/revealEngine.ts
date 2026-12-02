/**
 * 揭示引擎（阶段 A/B）：拍卖师情报、仪器效果、角色技能的统一「揭示/统计」逻辑。
 *
 * 契约见 SPEC-real-rebuild.md §3.3；本文件只做纯逻辑：
 *  - 输入 PlacedItem[]（含 knowledge），输出新的 PlacedItem[]（不修改入参）+ 官方口吻文案；
 *  - 不依赖 Vue / store / DOM，可被 UI、机器人与测试脚本复用。
 *
 * 数据来源：
 *  - 拍卖师情报类型频率：realGameData.VENUES[*].clueKinds（真实对局统计，含 other 噪声类型，已剔除）；
 *  - 情报/仪器/技能文案格式：.local/analysis/extracted/games-*.json.gz 中 clues[].raw 与角色/仪器清单原文；
 *  - 42 件仪器效果与角色技能结构化字段：realGameData.INSTRUMENTS / CHARACTERS。
 */
import { realGameData } from '../data/realGameData'
import type { ClueCard, ClueType, ItemKnowledge, PlacedItem, VenueKey } from '../types-game'
import type { RealItem, RealQuality } from '../types-real'

/* ========================================================================== *
 * 基础类型
 * ========================================================================== */

type Rng = () => number
type Category = RealItem['category']

/** 需要写入 knowledge 的信息种类；组合类型会一次性写入多个维度 */
export type KnowledgeKind = 'quality' | 'outline' | 'category' | 'full' | 'quality+outline' | 'category+outline'

/** 仪器展示/统计的维度 */
export type InstrumentStatKind = 'count' | 'cells' | 'avg' | 'total' | 'avg2' | 'avg9'

/** 仪器（与 realGameData.INSTRUMENTS 结构兼容；groups 可省略便于测试构造） */
export interface InstrumentDef {
  name: string
  category: string
  display: string
  count: string
  target: string
  stat: string
  effect: string
  groups?: string[]
}

/** 角色技能单行（与 realGameData.CHARACTERS[*].skills 结构兼容） */
export interface CharacterSkillEffect {
  skill?: string
  display: string
  target: string
  count: string
  rounds: string
  timing: string
  note?: string
}

export interface CharacterSkillContext {
  previousBidWasHighest?: boolean
  previousBidRank?: number | null
  otherKnowledge?: Record<string, Record<string, Partial<ItemKnowledge>>>
  selfSeatId?: string
}

export interface RevealResult {
  items: PlacedItem[]
  message: string
}

/** 颜色统计（供 UI / 结算复用） */
export interface ColorStats {
  quality: RealQuality
  label: string
  count: number
  cells: number
  totalValue: number
  avgValue: number
}

export interface TotalStats {
  count: number
  cells: number
  totalValue: number
  avgValue: number
}

export interface CategoryStats {
  category: Category
  count: number
  cells: number
  totalValue: number
}

/* ========================================================================== *
 * 品质/数字/随机 基础设施
 * ========================================================================== */

const QUALITY_META = realGameData.QUALITY_META
const QUALITY_BY_KEY = new Map<RealQuality, (typeof QUALITY_META)[number]>(
  QUALITY_META.map((meta) => [meta.key, meta]),
)
const ALL_QUALITIES: RealQuality[] = QUALITY_META.map((meta) => meta.key)
/** 真实记录里 color_* 情报只出现蓝/紫/金三种品质（见 .local/analysis/data-summary.md） */
const COLOR_CLUE_QUALITIES: RealQuality[] = ['blue', 'purple', 'gold']

export function getQualityLabel(quality: RealQuality): string {
  return QUALITY_BY_KEY.get(quality)?.label ?? quality
}

export function getQualityOrder(quality: RealQuality): number {
  return QUALITY_BY_KEY.get(quality)?.order ?? 0
}

/** 千分位数字（官方文案使用，如 51,613） */
export function formatThousands(value: number): string {
  const rounded = Math.round(value)
  const sign = rounded < 0 ? '-' : ''
  return sign + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function rand(rng?: Rng): number {
  const value = rng ? rng() : Math.random()
  if (!Number.isFinite(value)) return Math.random()
  return Math.min(0.999999999, Math.max(0, value))
}

function randInt(rng: Rng | undefined, maxExclusive: number): number {
  return Math.floor(rand(rng) * maxExclusive)
}

function pickOne<T>(pool: T[], rng?: Rng): T | undefined {
  if (pool.length === 0) return undefined
  return pool[randInt(rng, pool.length)]
}

/** 复制后部分洗牌再取前 count 个：不修改入参，count >= 池大小时返回整池乱序 */
function pickSome<T>(pool: T[], count: number, rng?: Rng): T[] {
  if (pool.length === 0 || count <= 0) return []
  if (pool.length <= count) return shuffled(pool, rng)
  return shuffled(pool, rng).slice(0, count)
}

function shuffled<T>(list: T[], rng?: Rng): T[] {
  const result = list.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1)
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}

function weightedPick<T>(entries: Array<[T, number]>, rng?: Rng): T {
  const total = entries.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0)
  let roll = rand(rng) * total
  for (const [key, weight] of entries) {
    roll -= Math.max(0, weight)
    if (roll < 0) return key
  }
  return entries[entries.length - 1][0]
}

/* ========================================================================== *
 * 文案解析：品质 / 品类 / 数量 / 显示维度
 * ========================================================================== */

export function parseQuality(text: string): RealQuality | null {
  if (!text) return null
  if (text.includes('特殊红色')) return 'red_special'
  for (const meta of QUALITY_META) {
    if (meta.key === 'red_special') continue
    if (text.includes(meta.label)) return meta.key
  }
  return null
}

export function parseQualities(text: string): RealQuality[] {
  if (!text) return []
  const found: RealQuality[] = []
  if (text.includes('特殊红色')) found.push('red_special')
  for (const meta of QUALITY_META) {
    if (meta.key === 'red_special') continue
    if (text.includes(meta.label)) found.push(meta.key)
  }
  return found
}

function parseCategory(text: string): Category | null {
  if (!text) return null
  for (const category of realGameData.CATEGORIES) {
    if (text.includes(category)) return category
  }
  return null
}

/** 从「二格/九格藏品」中解析所占格数 */
function parseCellSize(text: string): number | null {
  const cn: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
  }
  const cnMatch = text.match(/([一二三四五六七八九十])格/)
  if (cnMatch) return cn?.[cnMatch[1]] ?? null
  const numMatch = text.match(/(\d+)\s*格/)
  return numMatch ? Number(numMatch[1]) : null
}

/** 归一化显示维度 → knowledge 变更种类；统计/价值类返回 null */
function normalizeKnowledgeDisplay(display: string): KnowledgeKind | null {
  const value = (display || '').replace(/\s/g, '')
  if (!value) return null
  if (value.includes('完整信息')) return 'full'
  if ((value.includes('类型') || value.includes('品类')) && value.includes('轮廓')) return 'category+outline'
  if (value.includes('品质') && value.includes('轮廓')) return 'quality+outline'
  if (value.includes('轮廓')) return 'outline'
  if (value.includes('类型') || value.includes('品类')) return 'category'
  if (value.includes('品质')) return 'quality'
  return null
}

function displayPhrase(display: string): string {
  const value = (display || '').replace(/\s/g, '')
  if (value.includes('品质') && value.includes('轮廓')) return '品质和轮廓'
  if (value.includes('完整信息')) return '完整信息'
  if (value.includes('轮廓')) return '轮廓'
  if (value.includes('品质')) return '品质'
  return value
}

/** 去掉目标描述里的括注，便于拼官方口吻句子 */
function cleanTarget(target: string): string {
  return (target || '')
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
}

/* ========================================================================== *
 * knowledge 读写
 * ========================================================================== */

/** 判断物品是否尚未掌握某类信息（full 隐含 quality/outline/category） */
function lacksKnowledge(item: PlacedItem, kind: KnowledgeKind): boolean {
  const knowledge = item.knowledge
  if (kind === 'full') return !knowledge.full
  if (kind === 'quality') return !knowledge.quality && !knowledge.full
  if (kind === 'outline') return !knowledge.outline && !knowledge.full
  if (kind === 'category') return !knowledge.category && !knowledge.full
  if (kind === 'category+outline') return !(knowledge.category && knowledge.outline) && !knowledge.full
  return !knowledge.full && (!knowledge.quality || !knowledge.outline)
}

/** 返回带新 knowledge 的物品副本（不修改入参） */
function withKnowledge(item: PlacedItem, kind: KnowledgeKind): PlacedItem {
  const next = { ...item.knowledge }
  if (kind === 'full') {
    next.full = true
    next.quality = true
    next.outline = true
    next.category = true
  } else if (kind === 'quality') {
    next.quality = true
    if (!Number.isInteger(next.markerX) || !Number.isInteger(next.markerY)) {
      next.markerX = item.x + Math.floor(Math.random() * Math.max(1, item.def.w))
      next.markerY = item.y + Math.floor(Math.random() * Math.max(1, item.def.h))
    }
  } else if (kind === 'outline') {
    next.outline = true
  } else if (kind === 'category') {
    next.category = true
  } else if (kind === 'quality+outline') {
    next.quality = true
    next.outline = true
  } else {
    next.category = true
    next.outline = true
  }
  return { ...item, knowledge: next }
}

interface KnownDimensions {
  quality: boolean
  outline: boolean
  category: boolean
  full: boolean
}

function normalizeKnownDimensions(knowledge?: Partial<ItemKnowledge>): KnownDimensions {
  const full = Boolean(knowledge?.full)
  return {
    quality: full || Boolean(knowledge?.quality),
    outline: full || Boolean(knowledge?.outline),
    category: full || Boolean(knowledge?.category),
    full,
  }
}

function knownDimensionsFromOthers(context: CharacterSkillContext, uid: string): KnownDimensions {
  const merged: KnownDimensions = { quality: false, outline: false, category: false, full: false }
  for (const [seatId, seatKnowledge] of Object.entries(context.otherKnowledge ?? {})) {
    if (seatId === context.selfSeatId) continue
    const state = normalizeKnownDimensions(seatKnowledge?.[uid])
    merged.quality ||= state.quality
    merged.outline ||= state.outline
    merged.category ||= state.category
    merged.full ||= state.full
  }
  return merged
}

function missingDimensionsFromOthers(
  selfState: KnownDimensions,
  otherState: KnownDimensions,
): KnownDimensions {
  if (otherState.full && !selfState.full) {
    return { quality: false, outline: false, category: false, full: true }
  }
  return {
    quality: otherState.quality && !selfState.quality,
    outline: otherState.outline && !selfState.outline,
    category: otherState.category && !selfState.category,
    full: false,
  }
}

function hasKnownDimension(state: KnownDimensions): boolean {
  return state.quality || state.outline || state.category || state.full
}

function applyOtherKnownDimensions(item: PlacedItem, otherState: KnownDimensions): PlacedItem {
  if (otherState.full && !item.knowledge.full) return withKnowledge(item, 'full')
  let next = item
  if (otherState.quality && !next.knowledge.quality) next = withKnowledge(next, 'quality')
  if (otherState.outline && !next.knowledge.outline) next = withKnowledge(next, 'outline')
  if (otherState.category && !next.knowledge.category) next = withKnowledge(next, 'category')
  return next
}

function applyKnowledgeToUids(
  items: PlacedItem[],
  uids: Iterable<string>,
  kind: KnowledgeKind,
): PlacedItem[] {
  const targets = new Set(uids)
  return items.map((item) => (targets.has(item.uid) ? withKnowledge(item, kind) : item))
}

/* ========================================================================== *
 * 统计辅助（供 UI / 引擎复用）
 * ========================================================================== */

export function getColorStats(items: PlacedItem[], quality: RealQuality): ColorStats {
  const matched = items.filter((item) => item.def.quality === quality)
  const cells = matched.reduce((sum, item) => sum + item.def.cells, 0)
  const totalValue = matched.reduce((sum, item) => sum + item.def.price, 0)
  return {
    quality,
    label: getQualityLabel(quality),
    count: matched.length,
    cells,
    totalValue,
    avgValue: matched.length > 0 ? Math.round(totalValue / matched.length) : 0,
  }
}

export function getAllColorStats(items: PlacedItem[]): ColorStats[] {
  return ALL_QUALITIES.map((quality) => getColorStats(items, quality))
}

export function getTotalStats(items: PlacedItem[]): TotalStats {
  const cells = items.reduce((sum, item) => sum + item.def.cells, 0)
  const totalValue = items.reduce((sum, item) => sum + item.def.price, 0)
  return {
    count: items.length,
    cells,
    totalValue,
    avgValue: items.length > 0 ? Math.round(totalValue / items.length) : 0,
  }
}

/** 指定「所占格数」的藏品统计（二格/九格均价等仪器用） */
export function getCellSizeStats(items: PlacedItem[], sizeCells: number): TotalStats {
  return getTotalStats(items.filter((item) => item.def.cells === sizeCells))
}

export function getCountsByCategory(items: PlacedItem[]): Record<Category, number> {
  const counts = {} as Record<Category, number>
  for (const category of realGameData.CATEGORIES) counts[category] = 0
  for (const item of items) counts[item.def.category] = (counts[item.def.category] ?? 0) + 1
  return counts
}

export function getCategoryStats(items: PlacedItem[]): CategoryStats[] {
  return realGameData.CATEGORIES.map((category) => {
    const matched = items.filter((item) => item.def.category === category)
    return {
      category,
      count: matched.length,
      cells: matched.reduce((sum, item) => sum + item.def.cells, 0),
      totalValue: matched.reduce((sum, item) => sum + item.def.price, 0),
    }
  })
}

/** 紫+金+红（含特殊红）件数；对应「紫金红 总件数」与达芙蒂尔技能 */
export function countPurpleGoldRed(items: PlacedItem[]): number {
  return items.filter((item) => {
    const quality = item.def.quality
    return quality === 'purple' || quality === 'gold' || quality === 'red' || quality === 'red_special'
  }).length
}

export function getHighestQualityItems(items: PlacedItem[]): PlacedItem[] {
  if (items.length === 0) return []
  const maxOrder = Math.max(...items.map((item) => getQualityOrder(item.def.quality)))
  return items.filter((item) => getQualityOrder(item.def.quality) === maxOrder)
}

export function getLargestCellItems(items: PlacedItem[]): PlacedItem[] {
  if (items.length === 0) return []
  const maxCells = Math.max(...items.map((item) => item.def.cells))
  return items.filter((item) => item.def.cells === maxCells)
}

function qualityDistribution(items: PlacedItem[]): string {
  const counts = new Map<RealQuality, number>()
  for (const item of items) {
    counts.set(item.def.quality, (counts.get(item.def.quality) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => getQualityOrder(a[0]) - getQualityOrder(b[0]))
    .map(([quality, count]) => `${getQualityLabel(quality)}×${count}`)
    .join('、')
}

function itemFullDetail(item: PlacedItem): string {
  return `${item.def.name}（${getQualityLabel(item.def.quality)}，${formatThousands(item.def.price)}）`
}

/** 完整信息文案：最多列 3 件，其余用「等 N 件」收尾 */
function fullItemsDetail(items: PlacedItem[]): string {
  const head = items.slice(0, 3).map(itemFullDetail).join('、')
  return items.length > 3 ? `${head} 等 ${items.length} 件` : head
}

/* ========================================================================== *
 * 一、拍卖师情报
 * ========================================================================== */

const CLUE_TYPES: ClueType[] = [
  'random_quality',
  'random_outline',
  'random_full',
  'color_count',
  'color_cells',
  'color_avg_value',
  'purple_gold_red_count',
  'total_count',
  'total_cells',
]

const RANDOM_CLUE_TYPES: ClueType[] = ['random_quality', 'random_outline', 'random_full']

/** 真实记录中各会场 random_* 情报的展示件数（来自 games-*.json.gz 统计） */
const RANDOM_CLUE_COUNTS: Record<
  VenueKey | 'all',
  Partial<Record<'random_quality' | 'random_outline' | 'random_full', number[]>>
> = {
  shell: { random_quality: [2, 4, 6], random_outline: [4], random_full: [2, 3] },
  coral: { random_quality: [2, 4, 6], random_outline: [4, 6, 8], random_full: [2, 3, 5] },
  pearl: { random_quality: [2, 4, 6], random_outline: [4, 6, 8], random_full: [2, 3, 5] },
  all: { random_quality: [2, 4, 6], random_outline: [4, 6, 8], random_full: [2, 3, 5] },
}

let clueSequence = 0

function isClueType(value: string): value is ClueType {
  return (CLUE_TYPES as string[]).includes(value)
}

function isVenueKey(value: string): value is VenueKey {
  return value === 'shell' || value === 'coral' || value === 'pearl'
}

function clueWeights(venue?: VenueKey): Array<[ClueType, number]> {
  const venues = venue ? [realGameData.VENUES[venue]] : Object.values(realGameData.VENUES)
  const totals = new Map<ClueType, number>()
  for (const row of venues) {
    if (!row) continue
    for (const [kind, count] of Object.entries(row.clueKinds ?? {})) {
      if (!isClueType(kind)) continue // 'other' 为记录噪声（残缺/错别字情报），不参与抽取
      totals.set(kind, (totals.get(kind) ?? 0) + count)
    }
  }
  return [...totals.entries()].filter(([, count]) => count > 0)
}

/** 该情报类型当前是否还有可揭示目标；统计类永远可用 */
function clueAvailable(items: PlacedItem[], type: ClueType): boolean {
  if (type === 'random_quality') return items.some((item) => lacksKnowledge(item, 'quality'))
  if (type === 'random_outline') return items.some((item) => lacksKnowledge(item, 'outline'))
  if (type === 'random_full') return items.some((item) => lacksKnowledge(item, 'full'))
  return true
}

function unknownPool(items: PlacedItem[], type: ClueType): PlacedItem[] {
  if (type === 'random_quality') return items.filter((item) => lacksKnowledge(item, 'quality'))
  if (type === 'random_outline') return items.filter((item) => lacksKnowledge(item, 'outline'))
  if (type === 'random_full') return items.filter((item) => lacksKnowledge(item, 'full'))
  return items.slice()
}

function pickColorClueQuality(items: PlacedItem[], rng?: Rng): RealQuality {
  const present = COLOR_CLUE_QUALITIES.filter((quality) =>
    items.some((item) => item.def.quality === quality),
  )
  return pickOne(present.length > 0 ? present : ALL_QUALITIES, rng) ?? 'blue'
}

function makeClue(
  type: ClueType,
  round: number,
  extra: Omit<ClueCard, 'id' | 'type' | 'round'> & { text: string },
): ClueCard {
  clueSequence += 1
  return { id: `clue-r${round}-${clueSequence}`, type, round, ...extra }
}

/**
 * 抽取一张拍卖师情报。
 *
 * - 情报类型按 `realGameData.VENUES[venue].clueKinds` 的真实出现频率加权抽取；
 * - 不传 venue（或第三参传 rng）时按三会场总频率抽取（兼容 SPEC §3.3 的旧签名）；
 * - random_* 只从「尚未掌握对应信息」的藏品中随机选，返回 targetUids（不改 items）；
 * - color_* / purple_gold_red_count 按箱子当前真实统计生成文字（数值带千分位）；
 * - 若所有 random_* 都无未知目标，会降级为统计类情报（color_*），不会返回空目标。
 */
export function drawAuctioneerClue(
  items: PlacedItem[],
  round: number,
  venueOrRng?: VenueKey | Rng,
  rng?: () => number,
  usedClues: ClueCard[] = [],
): ClueCard {
  let venue: VenueKey | undefined
  let random: Rng | undefined = rng
  if (typeof venueOrRng === 'function') {
    random = venueOrRng
  } else if (typeof venueOrRng === 'string' && isVenueKey(venueOrRng)) {
    venue = venueOrRng
  }

  const usedTypes = new Set(usedClues.map((clue) => clue.type))
  const available = clueWeights(venue).filter(([type]) =>
    !usedTypes.has(type) && clueAvailable(items, type),
  )
  const fallbackAll: Array<[ClueType, number]> = [
    ['color_count', 1],
    ['color_cells', 1],
    ['color_avg_value', 1],
    ['purple_gold_red_count', 1],
    ['total_count', 1],
    ['total_cells', 1],
  ]
  const fallback = fallbackAll.filter(([type]) => !usedTypes.has(type))
  const candidates = available.length > 0
    ? available
    : fallback.length > 0
      ? fallback
      : [['total_count', 1] as [ClueType, number]]
  const type = weightedPick(candidates, random)

  if (RANDOM_CLUE_TYPES.includes(type)) {
    return drawRandomClue(type, items, round, venue, random)
  }

  if (type === 'color_count' || type === 'color_cells' || type === 'color_avg_value') {
    const quality = pickColorClueQuality(items, random)
    const stats = getColorStats(items, quality)
    if (type === 'color_count') {
      return makeClue(type, round, {
        text: `${stats.label} 总数量 ${stats.count}`,
        quality,
        count: stats.count,
        value: stats.count,
      })
    }
    if (type === 'color_cells') {
      return makeClue(type, round, {
        text: `${stats.label} 所占格数 ${stats.cells}`,
        quality,
        value: stats.cells,
      })
    }
    return makeClue(type, round, {
      text: `${stats.label} 平均价值 ${formatThousands(stats.avgValue)}`,
      quality,
      value: stats.avgValue,
    })
  }

  if (type === 'purple_gold_red_count') {
    const count = countPurpleGoldRed(items)
    return makeClue(type, round, { text: `紫金红 总件数 ${count}`, count, value: count })
  }

  const totals = getTotalStats(items)
  if (type === 'total_cells') {
    return makeClue(type, round, { text: `总格数 ${totals.cells}`, value: totals.cells })
  }
  return makeClue(type, round, { text: `总件数 ${totals.count}`, count: totals.count, value: totals.count })
}

function drawRandomClue(
  type: ClueType,
  items: PlacedItem[],
  round: number,
  venue: VenueKey | undefined,
  rng?: Rng,
): ClueCard {
  const countTable = RANDOM_CLUE_COUNTS[venue ?? 'all']
  const candidates = countTable[type as 'random_quality' | 'random_outline' | 'random_full'] ?? [1]
  const want = pickOne(candidates, rng) ?? 1
  const pool = unknownPool(items, type)
  const chosen = pickSome(pool, want, rng)
  const count = chosen.length
  // 兜底：过滤后理论上不会为 0；万一发生则降级为统计类，避免空情报
  if (count === 0) {
    const stats = getColorStats(items, 'purple')
    return makeClue(type, round, {
      text: `${stats.label} 总数量 ${stats.count}`,
      targetUids: [],
    })
  }
  const text =
    type === 'random_quality'
      ? `随机展示${count}件藏品的品质。`
      : type === 'random_outline'
        ? `随机展示${count}件藏品的轮廓。`
        : `随机展示${count}件藏品。`
  return makeClue(type, round, { text, count, targetUids: chosen.map((item) => item.uid) })
}

/**
 * 把情报落到物品 knowledge 上：
 * - random_quality / random_outline 设置对应项；
 * - random_full 同时设置 quality/outline/full（full 隐含两者）；
 * - color_* / total_* / purple_gold_red_count 为纯文字情报，不改任何状态。
 */
export function applyClueToItems(items: PlacedItem[], clue: ClueCard): PlacedItem[] {
  const kind =
    clue.type === 'random_quality'
      ? 'quality'
      : clue.type === 'random_outline'
        ? 'outline'
        : clue.type === 'random_full'
          ? 'full'
          : null
  if (!kind) return items
  if (!clue.targetUids || clue.targetUids.length === 0) return items
  return applyKnowledgeToUids(items, clue.targetUids, kind)
}

/* ========================================================================== *
 * 二、仪器效果
 * ========================================================================== */

type InstrumentTarget =
  | { kind: 'all' }
  | { kind: 'quality'; qualities: RealQuality[] }
  | { kind: 'category'; category: Category }
  | { kind: 'largest-cells' }
  | { kind: 'highest-unknown' }

type InstrumentPlan =
  | {
      kind: 'reveal'
      knowledge: KnowledgeKind | 'value'
      count: number
      target: InstrumentTarget
      effect: string
    }
  | {
      kind: 'stat'
      stat: InstrumentStatKind
      quality?: RealQuality
      sizeCells?: number
      effect: string
    }

function isStatDisplay(display: string): boolean {
  const value = (display || '').replace(/\s/g, '')
  return (
    value.includes('总数量') ||
    value.includes('所占格数') ||
    value.includes('平均价值') ||
    value.includes('总价值')
  )
}

function deriveDisplay(instrument: InstrumentDef): string {
  const declared = (instrument.display ?? '').trim()
  if (declared) return declared
  const effect = instrument.effect ?? ''
  if (effect.includes('完整信息')) return '完整信息'
  if (effect.includes('轮廓')) return '轮廓'
  if (effect.includes('品质')) return '品质'
  if (effect.includes('总价值')) return '总价值'
  if (effect.includes('平均价值')) return '平均价值'
  if (effect.includes('所占格数')) return '所占格数'
  if (effect.includes('总数量')) return '总数量'
  if (effect.includes('价值')) return '价值'
  return '品质'
}

function parseInstrumentCount(instrument: InstrumentDef): number {
  const direct = Number.parseInt((instrument.count ?? '').replace(/[^\d]/g, ''), 10)
  if (Number.isFinite(direct) && direct > 0) return direct
  const matched = (instrument.effect ?? '').match(/(\d+)\s*件/)
  return matched ? Number(matched[1]) : 1
}

function parseInstrumentTarget(text: string): InstrumentTarget {
  if (text.includes('信息完全未知')) return { kind: 'highest-unknown' }
  if (text.includes('格数最多')) return { kind: 'largest-cells' }
  const category = parseCategory(text)
  if (category) return { kind: 'category', category }
  const qualities = parseQualities(text)
  if (qualities.length > 0) return { kind: 'quality', qualities }
  return { kind: 'all' }
}

function buildStatPlan(instrument: InstrumentDef): InstrumentPlan {
  const target = instrument.target ?? ''
  const display = deriveDisplay(instrument)
  const quality = parseQuality(target)
  const sizeCells = parseCellSize(target)
  const declaredStat = (instrument.stat ?? '').trim()
  let stat: InstrumentStatKind
  if (
    declaredStat === 'count' ||
    declaredStat === 'cells' ||
    declaredStat === 'total' ||
    declaredStat === 'avg' ||
    declaredStat === 'avg2' ||
    declaredStat === 'avg9'
  ) {
    stat = declaredStat === 'avg2' || declaredStat === 'avg9' ? 'avg' : declaredStat
  } else if (display.includes('总数量')) {
    stat = 'count'
  } else if (display.includes('所占格数')) {
    stat = 'cells'
  } else if (display.includes('总价值')) {
    stat = 'total'
  } else {
    stat = 'avg'
  }
  return {
    kind: 'stat',
    stat,
    quality: quality ?? undefined,
    sizeCells: sizeCells ?? undefined,
    effect: instrument.effect ?? '',
  }
}

function buildInstrumentPlan(instrument: InstrumentDef): InstrumentPlan {
  const display = deriveDisplay(instrument)
  const category = (instrument.category ?? '').trim()
  if (category === '统计' || (category !== '特殊' && isStatDisplay(display))) {
    return buildStatPlan(instrument)
  }
  const knowledge = normalizeKnowledgeDisplay(display)
  const valueOnly = knowledge === null && (display.includes('价值') || instrument.effect.includes('价值'))
  return {
    kind: 'reveal',
    knowledge: knowledge ?? (valueOnly ? 'value' : 'quality'),
    count: parseInstrumentCount(instrument),
    target: parseInstrumentTarget(instrument.target ?? instrument.effect ?? ''),
    effect: instrument.effect ?? '',
  }
}

function instrumentPool(items: PlacedItem[], target: InstrumentTarget): PlacedItem[] {
  switch (target.kind) {
    case 'quality':
      return items.filter((item) => target.qualities.includes(item.def.quality))
    case 'category':
      return items.filter((item) => item.def.category === target.category)
    case 'largest-cells':
      return getLargestCellItems(items)
    case 'highest-unknown': {
      const unknown = items.filter((item) => (
        !item.knowledge.quality
        && !item.knowledge.outline
        && !item.knowledge.full
      ))
      if (unknown.length === 0) return []
      const maxOrder = Math.max(...unknown.map((item) => getQualityOrder(item.def.quality)))
      return unknown.filter((item) => getQualityOrder(item.def.quality) === maxOrder)
    }
    default:
      return items.slice()
  }
}

function stripPeriod(text: string): string {
  return text.replace(/[。．.]\s*$/, '')
}

function statValueText(value: number, stat: InstrumentStatKind): string {
  if (stat === 'count' || stat === 'cells') return String(value)
  return formatThousands(value)
}

function computeStat(items: PlacedItem[], plan: Extract<InstrumentPlan, { kind: 'stat' }>): number {
  let pool = items
  if (plan.quality) pool = pool.filter((item) => item.def.quality === plan.quality)
  if (plan.sizeCells) pool = pool.filter((item) => item.def.cells === plan.sizeCells)
  const totals = getTotalStats(pool)
  switch (plan.stat) {
    case 'count':
      return totals.count
    case 'cells':
      return totals.cells
    case 'total':
      return totals.totalValue
    default:
      return totals.avgValue
  }
}

/**
 * 执行一件仪器的效果（按效果原文解析，42 件仪器全部覆盖）。
 * - 品鉴/尺寸/鉴定/特殊：随机或定向展示品质/轮廓/完整信息，写入 knowledge；
 * - 统计类：只按当前箱子真实数据计算文字，不改 knowledge；
 * - 「特殊估值仪器」只显示价值文字；「至尊鉴定仪器」优先鉴定信息完全未知的最高品质藏品。
 * - 无可用目标时返回文字提示并保持 items 不变（降级）。
 */
export function applyInstrument(
  items: PlacedItem[],
  instrument: InstrumentDef,
  rng?: () => number,
): RevealResult {
  const plan = buildInstrumentPlan(instrument)
  const effect = plan.effect || instrument.effect || ''
  const prefix = `【${instrument.name}】`

  if (plan.kind === 'stat') {
    const value = computeStat(items, plan)
    return {
      items,
      message: `${prefix}${stripPeriod(effect)}：${statValueText(value, plan.stat)}。`,
    }
  }

  const pool = instrumentPool(items, plan.target)
  if (plan.knowledge === 'value') {
    const chosen = pickSome(pool, plan.count, rng)
    if (chosen.length === 0) {
      return { items, message: `${prefix}${effect} 暂无可展示目标：箱子内没有符合条件的藏品。` }
    }
    return {
      items,
      message: `${prefix}${effect} 价值：${chosen
        .map((item) => formatThousands(item.def.price))
        .join('、')}。`,
    }
  }

  // 普通仪器允许随机命中已知藏品；仅「至尊鉴定仪器」在目标池阶段限制为完全未知。
  const chosen = pickSome(pool, plan.count, rng)
  if (chosen.length === 0) {
    return {
      items,
      message: `${prefix}${effect} 暂无可揭示目标：相关藏品信息均已掌握。`,
    }
  }
  let next = applyKnowledgeToUids(
    items,
    chosen.map((item) => item.uid),
    plan.knowledge as KnowledgeKind,
  )
  if (plan.target.kind === 'category') {
    next = applyKnowledgeToUids(
      next,
      chosen.map((item) => item.uid),
      'category',
    )
  }
  let detail: string
  if (plan.knowledge === 'quality') detail = `品质：${qualityDistribution(chosen)}。`
  else if (plan.knowledge === 'outline') detail = `已标记 ${chosen.length} 件轮廓。`
  else if (plan.knowledge === 'full') detail = `已鉴定：${fullItemsDetail(chosen)}。`
  else detail = `品质：${qualityDistribution(chosen)}；已标记轮廓。`
  return { items: next, message: `${prefix}${effect} ${detail}` }
}

/* ========================================================================== *
 * 三、角色技能
 * ========================================================================== */

/**
 * 跨回合记忆：小吱「下午茶」第三回合要展示第一回合展示过的同一批 8 件藏品。
 * key = 技能名 + 本箱全部 uid（排序后），因此与 items 数组引用/复制无关。
 */
const skillMemory = new Map<string, string[]>()

/** 黑羽「未卜先知」：同一回合只随机揭示一条命运启言（调用方遍历 6 行也不会重复触发） */
const fateRoundGuard = new Set<string>()

/** 清空跨回合记忆（新开一局 / 测试用例之间调用） */
export function resetCharacterSkillMemory(): void {
  skillMemory.clear()
  fateRoundGuard.clear()
}

function boxUidKey(items: PlacedItem[]): string {
  return items
    .map((item) => item.uid)
    .sort()
    .join('|')
}

function skillMemoryKey(skill: CharacterSkillEffect, items: PlacedItem[]): string {
  return `${skill.skill ?? 'character'}::${boxUidKey(items)}`
}

function extractNumbers(text: string): number[] {
  return (text.match(/\d+/g) ?? []).map((value) => Number(value))
}

/** 技能是否在指定回合触发（依据结构化 rounds/timing 字段） */
function skillRoundMatches(
  skill: CharacterSkillEffect,
  round: number,
  context: CharacterSkillContext = {},
): boolean {
  const rounds = (skill.rounds ?? '').trim()
  const timing = (skill.timing ?? '').trim()
  if (rounds.includes('上一回合') || timing.includes('上回合')) {
    const wasHighest = typeof context.previousBidWasHighest === 'boolean'
      ? context.previousBidWasHighest
      : Number(context.previousBidRank) === 1
    return round >= 2 && round <= 5 && !wasHighest
  }
  if (timing === '竞拍开始' || rounds === '开始') return round === 1
  if (rounds.includes('随机揭示其中一条')) return round === 1 || round === 3 || round === 5
  if (
    rounds.includes('含第5回合')
    || rounds.includes('开始后每回合')
    || rounds.includes('此后每回合')
  ) {
    return round >= 2 && round <= 5
  }
  const numbers = extractNumbers(rounds)
  if (numbers.length > 0) return numbers.includes(round)
  if (rounds.includes('每回合')) return round >= 1 && round <= 5
  if (timing === '每回合') return round >= 1 && round <= 5
  return false
}

/** 黑羽「未卜先知」的 6 条命运启言（从真实数据取，保证文案与结构一致） */
function fateRows(skillName?: string): CharacterSkillEffect[] {
  const holder =
    realGameData.CHARACTERS.find((character) =>
      skillName ? character.skills.some((row) => row.skill === skillName) : character.name === '黑羽',
    ) ?? realGameData.CHARACTERS.find((character) => character.name === '黑羽')
  if (!holder) return []
  return holder.skills.filter((row) => (row.display ?? '').startsWith('命运的启言'))
}

function pickFateRow(rows: CharacterSkillEffect[], rng?: Rng): CharacterSkillEffect | undefined {
  if (rows.length === 0) return undefined
  const ordered = rows.slice().sort((left, right) => (
    (parseFateDisplay(left.display ?? '')?.index ?? 99)
    - (parseFateDisplay(right.display ?? '')?.index ?? 99)
  ))
  const fateSix = ordered.find((row) => parseFateDisplay(row.display ?? '')?.index === 6)
  const firstFive = ordered.filter((row) => {
    const index = parseFateDisplay(row.display ?? '')?.index
    return index !== undefined && index >= 1 && index <= 5
  })
  const roll = rand(rng)
  if (fateSix && roll < 0.15) return fateSix
  const pool = firstFive.length ? firstFive : ordered.filter((row) => row !== fateSix)
  if (pool.length === 0) return fateSix
  const scaled = Math.min(0.999999999, Math.max(0, (roll - 0.15) / 0.85))
  return pool[Math.floor(scaled * pool.length)]
}

function parseFateDisplay(display: string): { index: number; value: string } | null {
  const matched = (display ?? '').match(/^命运的启言\s*(\d+)\s*[：:]\s*(.*)$/)
  if (!matched) return null
  return { index: Number(matched[1]), value: matched[2].trim() }
}

function parseSkillCount(count: string): number | 'all' | null {
  const text = (count ?? '').trim()
  if (!text) return null
  if (text.includes('全部')) return 'all'
  const matched = text.match(/(\d+)\s*(件|种)/)
  if (matched) return Number(matched[1])
  return null
}

function characterTargetPool(items: PlacedItem[], target: string): PlacedItem[] {
  if (
    target.includes('全部藏品') ||
    target.includes('本局全部藏品') ||
    target.includes('本局藏品') ||
    target.includes('随机藏品')
  ) {
    return items.slice()
  }
  if (target.includes('信息完全未知')) {
    return items.filter(
      (item) => !item.knowledge.quality && !item.knowledge.outline && !item.knowledge.full,
    )
  }
  if (target.includes('品质已知')) return items.filter((item) => item.knowledge.quality)
  // 真实数据结构里两种语序都存在：「品质最高的藏品」与「最高品质藏品」
  if (target.includes('品质最高') || target.includes('最高品质')) return getHighestQualityItems(items)
  const qualities = parseQualities(target)
  if (qualities.length > 0) return items.filter((item) => qualities.includes(item.def.quality))
  const category = parseCategory(target)
  if (category) return items.filter((item) => item.def.category === category)
  return items.slice()
}

function skillSentence(
  display: string,
  target: string,
  countSpec: number | 'all' | null,
  rawCount: string,
): string {
  const phrase = displayPhrase(display)
  const cleaned = cleanTarget(target)
  if (cleaned.includes('那8件藏品')) return `展示第一回合展示的那8件藏品的${phrase}`
  if (cleaned.includes('1种未知的随机类型')) return `展示1种未知的随机类型的藏品的${phrase}`
  const unit = (rawCount ?? '').includes('种') ? '种' : '件'
  const countPhrase = countSpec === 'all' || countSpec === null ? '' : `${countSpec}${unit}`
  return `展示${countPhrase}${cleaned}的${phrase}`
}

function finishSkillMessage(
  prefix: string,
  fatePrefix: string,
  body: string,
  detail?: string | null,
): string {
  let message = `${prefix}${fatePrefix}${body}`
  if (detail) message += /[。！？]$/.test(body) ? ` ${detail}` : `；${detail}`
  if (!/[。！？]$/.test(message)) message += '。'
  return message
}

function revealDetail(kind: KnowledgeKind, chosen: PlacedItem[]): string {
  if (kind === 'quality') return `品质：${qualityDistribution(chosen)}。`
  if (kind === 'outline') return `已标记 ${chosen.length} 件轮廓。`
  if (kind === 'full') return `已确认：${fullItemsDetail(chosen)}。`
  return `品质：${qualityDistribution(chosen)}；已标记轮廓。`
}

interface SkillRun {
  items: PlacedItem[]
  message: string
  triggered: boolean
}

/**
 * 执行角色技能的一行结构化技能。
 * 调用方（store）每回合遍历当前角色的 skills 逐行调用即可，本函数内部按 rounds/timing 过滤回合。
 */
function runSkillRow(
  items: PlacedItem[],
  skill: CharacterSkillEffect,
  round: number,
  rng: Rng | undefined,
  fatePicked: boolean,
  context: CharacterSkillContext = {},
): SkillRun {
  if (!skillRoundMatches(skill, round, context)) return { items, message: '', triggered: false }

  // 黑羽：1/3/5 回合从 6 条命运启言中随机揭示一条（无论调用方传的是哪一行）
  if (!fatePicked && (skill.rounds ?? '').includes('随机揭示其中一条')) {
    const guardKey = `${skill.skill ?? '未卜先知'}::${boxUidKey(items)}::${round}`
    if (fateRoundGuard.has(guardKey)) return { items, message: '', triggered: false }
    fateRoundGuard.add(guardKey)
    const rows = fateRows(skill.skill)
    const chosenRow = pickFateRow(rows, rng)
    if (chosenRow) return runSkillRow(items, chosenRow, round, rng, true, context)
  }

  const fate = parseFateDisplay(skill.display ?? '')
  const display = fate ? fate.value : (skill.display ?? '')
  const fatePrefix = fate ? `命运的启言${fate.index}：` : ''
  const target = skill.target ?? ''
  const rawCount = skill.count ?? ''
  const countSpec = parseSkillCount(rawCount)
  const prefix = skill.skill ? `【${skill.skill}】` : '【角色技能】'

  // --- 曳尔沐「场外来电」：只补其他竞拍者已知、自身仍缺失的信息维度 ---
  if (skill.skill === '场外来电' || target.includes('其他竞拍者已知')) {
    const otherSeats = Object.keys(context.otherKnowledge ?? {})
      .filter((seatId) => seatId !== context.selfSeatId)
    if (otherSeats.length === 0) return { items, message: '', triggered: true }
    const candidates = items.filter((item) => {
      const selfState = normalizeKnownDimensions(item.knowledge)
      const otherState = knownDimensionsFromOthers(context, item.uid)
      return hasKnownDimension(missingDimensionsFromOthers(selfState, otherState))
    })
    const chosen = pickSome(
      candidates,
      countSpec === 'all' || countSpec === null ? 1 : countSpec,
      rng,
    )
    if (chosen.length === 0) {
      return {
        items,
        message: finishSkillMessage(prefix, fatePrefix, '暂无可展示目标：其他竞拍者没有自身缺失的藏品情报'),
        triggered: true,
      }
    }
    const chosenUids = new Set(chosen.map((item) => item.uid))
    const next = items.map((item) => {
      if (!chosenUids.has(item.uid)) return item
      return applyOtherKnownDimensions(item, knownDimensionsFromOthers(context, item.uid))
    })
    return {
      items: next,
      message: `${prefix}${fatePrefix}已展示 ${chosen.length} 件其他竞拍者掌握的缺失情报。`,
      triggered: true,
    }
  }

  // --- 纯文字情报：总件数 ---
  if (display.includes('总件数')) {
    const threeColor = target.includes('三色') || target.includes('紫色、金色和红色')
    const count = threeColor ? countPurpleGoldRed(items) : items.length
    return {
      items,
      message: finishSkillMessage(
        prefix,
        fatePrefix,
        `展示${cleanTarget(target)}的总件数：${count}`,
      ),
      triggered: true,
    }
  }

  // --- 纯文字情报：价值（命运的启言6 / 特殊估值类） ---
  if (display.includes('价值')) {
    const pool = target.includes('最高品质') ? getHighestQualityItems(items) : items
    const wanted = countSpec === 'all' || countSpec === null ? 1 : countSpec
    const chosen = pickSome(pool, wanted, rng)
    if (chosen.length === 0) {
      return {
        items,
        message: finishSkillMessage(
          prefix,
          fatePrefix,
          `展示${cleanTarget(target)}的价值；暂无可展示目标。`,
        ),
        triggered: true,
      }
    }
    return {
      items,
      message: finishSkillMessage(
        prefix,
        fatePrefix,
        `展示${cleanTarget(target)}的价值：${chosen
          .map((item) => formatThousands(item.def.price))
          .join('、')}`,
      ),
      triggered: true,
    }
  }

  const knowledge = normalizeKnowledgeDisplay(display)
  if (!knowledge) return { items, message: '', triggered: true }
  const sentence = skillSentence(display, target, countSpec, rawCount)

  // --- 小吱「下午茶」第三回合：展示第一回合展示过的那 8 件（完整信息） ---
  if (target.includes('那8件藏品')) {
    const remembered = skillMemory.get(skillMemoryKey(skill, items))
    const rememberedSet = new Set(remembered ?? [])
    let chosen = items.filter((item) => rememberedSet.has(item.uid))
    let degraded = false
    if (chosen.length === 0) {
      degraded = true
      chosen = pickSome(items, 8, rng)
    }
    if (chosen.length === 0) {
      return {
        items,
        message: finishSkillMessage(prefix, fatePrefix, sentence, '暂无可揭示目标。'),
        triggered: true,
      }
    }
    const next = applyKnowledgeToUids(
      items,
      chosen.map((item) => item.uid),
      'full',
    )
    const detail = `已确认：${fullItemsDetail(chosen)}。${degraded ? '（未记录首轮展示，已改为随机展示 8 件）' : ''}`
    return { items: next, message: finishSkillMessage(prefix, fatePrefix, sentence, detail), triggered: true }
  }

  // --- 浔「时间长河」：展示 1 种未知的随机类型藏品的轮廓 ---
  if (target.includes('1种未知的随机类型')) {
    const candidatesByCategory = new Map<Category, PlacedItem[]>()
    for (const item of items) {
      if (!lacksKnowledge(item, 'outline')) continue
      const list = candidatesByCategory.get(item.def.category) ?? []
      list.push(item)
      candidatesByCategory.set(item.def.category, list)
    }
    const categories = [...candidatesByCategory.keys()]
    const category = pickOne(categories, rng)
    if (!category) {
      return {
        items,
        message: finishSkillMessage(prefix, fatePrefix, sentence, '暂无可揭示目标：已无信息未知的藏品类型。'),
        triggered: true,
      }
    }
    const chosen = candidatesByCategory.get(category) ?? []
    const next = applyKnowledgeToUids(
      items,
      chosen.map((item) => item.uid),
      'category+outline',
    )
    const detail = `已标记 ${category}类 ${chosen.length} 件轮廓。`
    return { items: next, message: finishSkillMessage(prefix, fatePrefix, sentence, detail), triggered: true }
  }

  // --- 常规：按目标范围 + 数量揭示品质/轮廓/完整信息 ---
  const pool = characterTargetPool(items, target)
  if (pool.length === 0) {
    return {
      items,
      message: finishSkillMessage(prefix, fatePrefix, sentence, '暂无可揭示目标：箱子内没有符合条件的藏品。'),
      triggered: true,
    }
  }

  // 只有目标明确写“信息完全未知”时才按已知信息去重。
  const candidates = target.includes('信息完全未知')
    ? pool.filter((item) => lacksKnowledge(item, knowledge))
    : pool
  if (candidates.length === 0) {
    return {
      items,
      message: finishSkillMessage(prefix, fatePrefix, sentence, '暂无可揭示目标：相关藏品信息均已掌握。'),
      triggered: true,
    }
  }
  const chosen = countSpec === 'all'
    ? candidates
    : pickSome(candidates, countSpec === null ? 1 : countSpec, rng)

  // 小吱「下午茶」竞拍开始那 8 件：记入跨回合记忆，供第三回合复现
  if (
    knowledge === 'outline' &&
    target.includes('随机藏品') &&
    chosen.length > 0 &&
    round === 1
  ) {
    skillMemory.set(skillMemoryKey(skill, items), chosen.map((item) => item.uid))
  }

  const next = applyKnowledgeToUids(
    items,
    chosen.map((item) => item.uid),
    knowledge,
  )
  return {
    items: next,
    message: finishSkillMessage(prefix, fatePrefix, sentence, revealDetail(knowledge, chosen)),
    triggered: true,
  }
}

/**
 * 执行角色技能（全部结构化技能行）。
 *
 * - 按 `rounds` / `timing` 判断当前回合是否触发；不触发时返回原 items 与空 message；
 * - 展示内容 × 展示对象 × 数量 × 回合 都由结构化字段驱动，无硬编码角色分支
 *   （除小吱的跨回合记忆与黑羽的随机启言两条真实特殊规则）；
 * - 调用方每回合对当前角色的 skills 逐行调用即可。
 */
export function applyCharacterSkill(
  items: PlacedItem[],
  skillEffect: CharacterSkillEffect,
  round: number,
  rng?: () => number,
  context: CharacterSkillContext = {},
): RevealResult {
  const result = runSkillRow(items, skillEffect, round, rng, false, context)
  return { items: result.items, message: result.message }
}

/** 与 applyCharacterSkill 相同，额外返回本回合是否触发（供 store 记录日志/阶段判断） */
export function applyCharacterSkillWithTrigger(
  items: PlacedItem[],
  skillEffect: CharacterSkillEffect,
  round: number,
  rng?: () => number,
  context: CharacterSkillContext = {},
): RevealResult & { triggered: boolean } {
  const result = runSkillRow(items, skillEffect, round, rng, false, context)
  return { items: result.items, message: result.message, triggered: result.triggered }
}
