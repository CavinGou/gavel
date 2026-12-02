// 全量还原后的游戏状态类型（真实数据版）
// 设计契约见 SPEC-real-rebuild.md
import type { RealItem, RealQuality } from './types-real'

export type VenueKey = 'shell' | 'coral' | 'pearl'

/** 某件藏品「已知的信息」，四类互相独立、可叠加（full 隐含另外三者） */
export interface ItemKnowledge {
  quality: boolean
  outline: boolean
  category: boolean
  full: boolean
  markerX?: number
  markerY?: number
}

/** 摆放在 10×25 箱子里的藏品 */
export interface PlacedItem {
  uid: string
  def: RealItem
  x: number // 列 0..9
  y: number // 行 0..24
  knowledge: ItemKnowledge
}

export interface DoublingFlags {
  purple: boolean
  gold: boolean
}

/** 一局生成的箱子 */
export interface BoxState {
  venue: VenueKey
  boxType: string
  rows: number
  items: PlacedItem[]
  totalCells: number
  /** Σ def.price（不含翻倍；结算时按 doubling 计算实际价值） */
  realTotal: number
  doubling: DoublingFlags
  specialRule: string | null
  shining: boolean
}

export type ClueType =
  | 'random_quality'
  | 'random_outline'
  | 'random_full'
  | 'color_count'
  | 'color_cells'
  | 'color_avg_value'
  | 'purple_gold_red_count'
  | 'total_count'
  | 'total_cells'

export interface ClueCard {
  id: string
  type: ClueType
  round: number
  text: string
  quality?: RealQuality
  value?: number
  count?: number
  targetUids?: string[]
}

/** 角色（来自 realGameData.CHARACTERS） */
export interface CharacterChoice {
  index: number
  name: string
  skill: string
  effect: string
}

/** 仪器组（来自 realGameData.INSTRUMENT_GROUPS） */
export interface InstrumentGroupChoice {
  name: string
  tier: string
  type: string
  price: number
  instruments: string[]
}

/** 每个回合的独立出价；null = 弃权/未出价 */
export type BidTable = Record<string, number | null>

export interface RoundRecord {
  round: number
  bids: BidTable
  clue: ClueCard | null
  note?: string
}

export interface BotState {
  id: string
  name: string
  characterIndex: number
  /** 对整箱的私人估值 */
  valuation: number
  /** 0.75~1.15 的风格系数 */
  aggression: number
  lastBid: number | null
  active: boolean
}

export type AuctionResult = 'pending' | 'sold' | 'void'

export interface AuctionState {
  venue: VenueKey
  box: BoxState
  characterIndex: number
  instrumentGroup: string | null
  /** 本局剩余的可用仪器（组内仪器名，使用后移除） */
  availableInstruments: string[]
  usedInstruments: string[]
  playerName: string
  bots: BotState[]
  round: number
  /** 当前回合已提交的出价 */
  currentBids: BidTable
  /** 第 5 回合结束后的加赛资格者 id */
  overtimeEligible: string[] | null
  rounds: RoundRecord[]
  clues: ClueCard[]
  logs: string[]
  result: AuctionResult
  winnerId: string | null
  finalPrice: number | null
  buyoutTriggered: boolean
}

/** 结算（页面用） */
export interface SettlementOutcome {
  venue: VenueKey
  box: BoxState
  realTotal: number
  finalPrice: number | null
  winnerId: string | null
  winnerName: string
  winnerIsPlayer: boolean
  result: 'sold' | 'void'
  /** 玩家盈亏（不含入场费） */
  playerProfit: number
  dividend: number
  entryFee: number
  items: PlacedItem[]
}
