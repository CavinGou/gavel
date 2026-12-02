// 真实数据版游戏配置（品质/品类/会场/经济规则）
// 数据来源：realGameData.ts（由 .local/records/ 自动生成）
import realGameData from './realGameData'
import type { RealGameData, RealQuality } from '../types-real'
import type { VenueKey } from '../types-game'

export const QUALITY_KEYS: RealQuality[] = ['white', 'green', 'blue', 'purple', 'gold', 'red']

/** 对外展示统一把内部「特殊红」归并为红色（数据层仍保留 red_special 用于掉落/价值计算） */
export function displayQuality(quality: RealQuality): RealQuality {
  return quality === 'red_special' ? 'red' : quality
}

export interface QualityMeta {
  key: RealQuality
  label: string
  shortLabel: string
  color: string
  order: number
  valueTier: number
  avgPrice: number
  minPrice: number
  maxPrice: number
}

const QUALITY_SHORT: Record<RealQuality, string> = {
  white: '白', green: '绿', blue: '蓝', purple: '紫', gold: '金', red: '红', red_special: '红',
}

function buildQualityMeta(): Record<RealQuality, QualityMeta> {
  const out = {} as Record<RealQuality, QualityMeta>
  for (const meta of realGameData.QUALITY_META) {
    const prices = realGameData.ITEMS.filter((item) => item.quality === meta.key).map((item) => item.price)
    out[meta.key] = {
      key: meta.key,
      label: meta.key === 'red_special' ? '红色' : meta.label,
      shortLabel: QUALITY_SHORT[meta.key],
      color: meta.color,
      order: meta.order,
      valueTier: meta.valueTier,
      avgPrice: prices.length ? Math.round(prices.reduce((sum, value) => sum + value, 0) / prices.length) : 0,
      minPrice: prices.length ? Math.min(...prices) : 0,
      maxPrice: prices.length ? Math.max(...prices) : 0,
    }
  }
  return out
}

export let QUALITY_META: Record<RealQuality, QualityMeta> = buildQualityMeta()

export const QUALITY_ORDER: RealQuality[] = [...QUALITY_KEYS]

/** 官方展柜：15 列 × 8 行格子，可自由摆放；仅红色品质藏品可入展 */
export const EXHIBITION_COLS = 15
export const EXHIBITION_ROWS = 8
export const EXHIBITION_QUALITIES: RealQuality[] = ['red', 'red_special']

export function canExhibitQuality(quality: RealQuality): boolean {
  return EXHIBITION_QUALITIES.includes(quality)
}

export const CATEGORIES = realGameData.CATEGORIES as string[]

export const CATEGORY_LABEL: Record<string, string> = {
  古董: '古董',
  宝石: '宝石',
  科技: '科技',
  日用: '日用',
  食品: '食品',
  异象: '异象',
}

/** 规则（官方玩法说明） */
export const GAME_RULES = {
  boxWidth: 10,
  boxHeight: 25,
  boxCells: 250,
  rounds: 5,
  overtimeRound: 6,
  buyoutMultipliers: { 1: 2.0, 2: 1.6, 3: 1.3, 4: 1.1 } as Record<number, number>,
  dividendRate: 0.1,
  clueRounds: [1, 3] as number[],
  maxOvertimeLeaders: 4,
}

/** 经济参数（初始 10,000,000 金贝铢） */
export const INITIAL_CURRENCY = 10_000_000
export const BID_STEP = 5000
export const MIN_BID = 1000
export const ENTRY_FEE: Record<VenueKey, number> = { shell: 0, coral: 5000, pearl: 20000 }
export const ASSET_REQUIREMENT: Record<VenueKey, number> = { shell: 0, coral: 1_000_000, pearl: 5_000_000 }

export interface RealVenueConfig {
  id: VenueKey
  name: string
  tier: string
  desc: string
  assetRequirement: number
  entryFee: number
  avgItems: number
  avgCells: number
  avgValue: number
  boxTypes: string[]
  specialRuleHint: string
}

function buildVenues(): RealVenueConfig[] {
  const descs: Record<VenueKey, string> = {
    shell: '无资产要求、无入场费。低级场，箱子平均价值约 194,000 金贝铢。',
    coral: '资产不少于 1,000,000，入场费 5,000。中级场，箱子平均价值约 821,000，偶尔出现「天黑了」。',
    pearl: '资产不少于 5,000,000，入场费 20,000。高级场，箱子平均价值约 1,682,000，特殊规则与高价值物品更多。',
  }
  return (['shell', 'coral', 'pearl'] as VenueKey[]).map((id) => {
    const venue = realGameData.VENUES[id]
    const boxTypes = Object.entries(venue.boxTypes)
      .filter(([name]) => name !== '（未选择）')
      .sort((a, b) => b[1].games - a[1].games)
      .map(([name]) => name)
    return {
      id,
      name: venue.name,
      tier: venue.tier,
      desc: descs[id],
      assetRequirement: ASSET_REQUIREMENT[id],
      entryFee: ENTRY_FEE[id],
      avgItems: venue.avgItems,
      avgCells: venue.avgCells,
      avgValue: venue.avgValue,
      boxTypes,
      specialRuleHint:
        id === 'shell' ? '无特殊规则' : id === 'coral' ? '可能出现「天黑了」、紫/金翻倍、闪耀之心' : '较常出现「天黑了」，另有紫/金翻倍、闪耀之心',
    }
  })
}

export const VENUE_KEYS: VenueKey[] = ['shell', 'coral', 'pearl']

export const REAL_VENUES: Record<VenueKey, RealVenueConfig> = buildVenues().reduce(
  (acc, venue) => ({ ...acc, [venue.id]: venue }),
  {} as Record<VenueKey, RealVenueConfig>,
)

export const VENUES: RealVenueConfig[] = VENUE_KEYS.map((id) => REAL_VENUES[id])

export const CHARACTERS = realGameData.CHARACTERS
export const INSTRUMENT_GROUPS = realGameData.INSTRUMENT_GROUPS
export const INSTRUMENTS = realGameData.INSTRUMENTS
export const DEFAULT_INSTRUMENT_GROUP_NAME = '初级泛用仪器组'
export const DEFAULT_OWNED_INSTRUMENT_GROUPS = INSTRUMENT_GROUPS.some(
  (group) => group.name === DEFAULT_INSTRUMENT_GROUP_NAME,
) ? [DEFAULT_INSTRUMENT_GROUP_NAME] : []

export function getInstrumentByName(name: string) {
  return INSTRUMENTS.find((instrument) => instrument.name === name) ?? null
}

export function getInstrumentGroupByName(name: string) {
  return INSTRUMENT_GROUPS.find((group) => group.name === name) ?? null
}

export function getCharacterByIndex(index: number) {
  return CHARACTERS.find((character) => character.index === index) ?? null
}

export function applyPublishedContent(content: Partial<Pick<
  RealGameData,
  'CATEGORIES' | 'ITEMS' | 'INSTRUMENT_GROUPS' | 'INSTRUMENTS' | 'CHARACTERS'
>>): void {
  const replaceEnabled = <T extends { enabled?: boolean }>(target: T[], next: T[] | undefined): void => {
    if (!Array.isArray(next)) return
    target.splice(0, target.length, ...next.filter((entry) => entry?.enabled !== false))
  }
  if (Array.isArray(content.CATEGORIES)) {
    realGameData.CATEGORIES.splice(0, realGameData.CATEGORIES.length, ...content.CATEGORIES)
  }
  replaceEnabled(realGameData.ITEMS, content.ITEMS)
  replaceEnabled(realGameData.INSTRUMENT_GROUPS, content.INSTRUMENT_GROUPS)
  replaceEnabled(realGameData.INSTRUMENTS, content.INSTRUMENTS)
  replaceEnabled(realGameData.CHARACTERS, content.CHARACTERS)
  QUALITY_META = buildQualityMeta()
}

/** 单件藏品实际价值（含紫/金翻倍与特殊红） */
export function itemActualValue(
  item: { price: number; quality: RealQuality },
  doubling: { purple: boolean; gold: boolean },
): number {
  if (doubling.purple && item.quality === 'purple') return item.price * 2
  if (doubling.gold && item.quality === 'gold') return item.price * 2
  return item.price
}
