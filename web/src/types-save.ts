// 真实数据版存档结构（新 localStorage key：gavel-real-save-v1）
import type { RealItem, RealQuality } from './types-real'

export interface OwnedItem {
  uid: string
  itemId: string
  name: string
  quality: RealQuality
  category: string
  price: number
  shape: string
  w: number
  h: number
  cells: number
  /** 展柜内左上角格子坐标（仅入展物品使用；0-based） */
  x?: number
  y?: number
  obtainedAt: number
  source: 'single' | 'multiplayer'
  /** 多人结算来源（用于结算弹窗按件出售时精确定位） */
  sourceSettlementId?: string
  sourceItemIndex?: number
}

export interface RealHistoryRecord {
  id: string
  venueId: 'shell' | 'coral' | 'pearl'
  venueName: string
  date: string
  result: 'win' | 'botWin' | 'void'
  boxType: string
  itemsCount: number
  realTotal: number
  finalPrice: number
  playerProfit: number
  dividend: number
  entryFee: number
  winnerName: string
}

export interface CollectionEntry {
  itemId: string
  name: string
  quality: RealQuality
  category: string
  price: number
  unlockedAt: number
  count: number
}

export interface WarehouseCloudState {
  initialized: boolean
  revision: number
  updatedAt: number
  inventory: OwnedItem[]
  exhibition: OwnedItem[]
  collectionBook: Record<string, CollectionEntry>
  exhibitionPendingShells: number
  exhibitionCycleStartedAt: number
  exhibitionCycleRatePerHour: number
  exhibitionNextRatePerHour: number | null
}

export interface RealPlayerAsset {
  currency: number
  totalProfit: number
  bestSingleProfit: number
  inventory: OwnedItem[]
  exhibition: OwnedItem[]
  wins: number
  games: number
  lowDailyCount: number
  lastLowDate: string
  /** 已领取的展览柜贝壳 */
  shells: number
  /** 已完成 5 分钟周期、尚未领取的展柜收益 */
  exhibitionPendingShells: number
  /** 当前 5 分钟周期开始时间 */
  exhibitionCycleStartedAt: number
  /** 当前周期锁定的展柜小时额度 */
  exhibitionCycleRatePerHour: number
  /** 本周期内发生变更后，下一周期生效的小时额度 */
  exhibitionNextRatePerHour: number | null
  /** 上次领取展览柜收益的时间（按小时累计贝壳） */
  exhibitionClaimedAt: number
  /** 已拥有的仪器组名称 */
  ownedInstrumentGroups: string[]
  /** 上一次选择的角色 index（流程便利，不强制） */
  lastCharacterIndex: number | null
}

export interface RealSaveData {
  version: 2
  /** 当前本地缓存所属账号；旧存档为空时由首次账号登录认领 */
  accountPlayerId?: string
  player: RealPlayerAsset
  history: RealHistoryRecord[]
  collectionBook: Record<string, CollectionEntry>
  season: { cycleDays: number; startAt: string; profitRank: { name: string; profit: number }[] }
}

export type { RealItem }

/** 多人房间结算记录（服务器 settlement.results 中自己那一份 + 房间公共字段） */
export interface MultiplayerSettleRecord {
  settlementId: string
  roomCode: string
  venueId: 'shell' | 'coral' | 'pearl'
  venueName: string
  boxType: string
  finishedAt: number
  round: number
  isWinner: boolean
  finalPrice: number | null
  realTotal: number
  profit: number
  dividend: number
  winnerName: string
  result: 'sold' | 'void'
  items: Array<{ name: string; quality: RealQuality; qualityLabel: string; price: number }>
}

