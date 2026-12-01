// 真实游戏数据的类型定义（与 realGameData.ts 配套）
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
