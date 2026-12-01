// 多人房间真实数据版（协议 v2）类型定义
// 协议契约见 D:\workspace\gavel\SPEC-multiplayer-real.md
import type { RealQuality } from './types-real'
import type { WarehouseCloudState } from './types-save'

export type MultiplayerVenueId = 'shell' | 'coral' | 'pearl'
export type RoomStatus = 'waiting' | 'playing' | 'finished'

/** 每个座位对每件物品的已知信息（服务端按 viewer 裁剪后下发） */
export interface SnapshotKnowledge {
  quality: boolean
  outline: boolean
  category: boolean
  full: boolean
  /** 仅品级状态下，品级色块在箱子中的绝对格子坐标 */
  markerX?: number
  markerY?: number
}

/**
 * room_state.items 里的一件物品。
 * 服务端只下发「本座位有任何已知信息」的物品；隐藏物品不下发。
 * - quality 仅在 quality/full 时下发；category 在 category/full 时下发；
 * - name/price 仅在 full 下发；
 * - w/h/x/y 始终下发（轮廓状态需要形状，颜色状态只用到锚点 x/y）。
 */
export interface SnapshotItem {
  uid: string
  x: number
  y: number
  w: number
  h: number
  knowledge: SnapshotKnowledge
  quality: RealQuality | null
  qualityLabel: string | null
  color: string | null
  name: string | null
  category: string | null
  price: number | null
}

/** 拍卖师情报（第 1、3 回合，对全桌公开） */
export interface SnapshotClue {
  id: string
  round: number
  type: string
  text: string
  /** 出现时间（用于与技能/仪器效果按时间顺序混排） */
  at?: number
  quality?: RealQuality | null
  value?: number | null
  count?: number | null
}

export interface SnapshotSeat {
  id: string
  name: string
  isAI: boolean
  connected: boolean
  isHost: boolean
  active: boolean
  /** 本回合是否已提交（出价或弃权） */
  submitted: boolean
  /** 仅上一回合公开出价；本回合未结算前为 null；「天黑了」时全部为 null */
  bid: number | null
  /** 「天黑了」：全部座位的出价名次（1=最高，同价并列；未出价为 null） */
  bidRank?: number | null
  isYou: boolean
  /** 已选角色（协议 C2；未选择为 null） */
  characterIndex?: number | null
  characterName?: string | null
  characterSkill?: string | null
  /** 已选仪器组名称（协议 C2；未选择为 null） */
  instrumentGroup?: string | null
  /** 等待房：非房主玩家是否已准备 */
  ready?: boolean
  /** 结算后是否已确认返回房间 */
  returnedToRoom?: boolean
  /** 各回合出价 / 使用的仪器（已结算回合；当前回合可能只有仪器） */
  rounds?: Array<{
    round: number
    bid: number | null
    /** 「天黑了」：该回合出价名次 */
    rank?: number | null
    passed: boolean
    instrument: string | null
    pending?: boolean
  }>
}

/** 本人角色摘要（协议 C2 room_state.myCharacter） */
export interface RoomCharacterSummary {
  index: number
  name: string
  skill: string
  effect: string
}

/** 本人仪器组摘要（协议 C2 room_state.myInstrumentGroup） */
export interface RoomInstrumentGroupSummary {
  name: string
  tier: string
  price: number
  instruments: string[]
}

/** 私有揭示消息（仪器 / 角色技能效果，协议 C2） */
export interface RevealNotice {
  id: string
  kind: 'instrument' | 'skill'
  message: string
  at: number
  /** 收到该揭示时所在的回合（用于与拍卖师情报按时间排序） */
  round?: number
}

export interface SnapshotDoubling {
  purple: boolean
  gold: boolean
}

/** room_state.room（按 viewer 裁剪） */
export interface MultiplayerRoomSnapshot {
  code: string
  venueId: MultiplayerVenueId
  venueName: string
  status: RoomStatus
  phase: string
  hostId: string
  round: number
  deadline: number | null
  tieBreakSeatIds: string[] | null
  boxType: string | null
  boxRows: number | null
  /** 箱子总件数（公开） */
  boxItemCount: number | null
  specialRule: string | null
  shining: boolean
  doubling: SnapshotDoubling
  /** 只含本座位已知的物品 */
  items: SnapshotItem[]
  clues: SnapshotClue[]
  /** 上一回合公开出价：seatId -> amount */
  lastRoundBids: Record<string, number | null>
  /** 本人上一回合出价；「天黑了」下公开金额隐藏但本人仍可复用。 */
  myLastBid: number | null
  /** 「天黑了」：本局进行中全部玩家出价金额不可见，只显示名次 */
  darkBids?: boolean
  /** 「天黑了」：seatId → 出价名次（未出价/弃权不在其中） */
  lastRoundRanks?: Record<string, number | null>
  seats: SnapshotSeat[]
  /** 本人是否已在结算后确认返回房间 */
  myReturnedToRoom: boolean
  /** 本座位本回合最低出价（第 6 回合=自己第 5 回合出价；其余=1,000） */
  minBid: number | null
  winnerId: string | null
  winnerName: string | null
  finalPrice: number | null
  realTotal: number | null
  result: 'pending' | 'sold' | 'void' | null
  logs: string[]
  /* ---- 协议 C2：角色与仪器（本人视角） ---- */
  myCharacter: RoomCharacterSummary | null
  myInstrumentGroup: RoomInstrumentGroupSummary | null
  availableInstruments: string[]
  usedInstrumentThisRound: boolean
  canUseInstrument: boolean
}

/** 大厅公开房间列表项 */
export interface MultiplayerRoomSummary {
  code: string
  venueId: MultiplayerVenueId
  venueName: string
  humans: number
  seats: number
  hostName: string
  createdAt: number
}

/* ---------------- 结算（协议 v2） ---------------- */

export interface MultiplayerSettlementItem {
  name: string
  quality: RealQuality
  qualityLabel: string
  price: number
}

export interface MultiplayerSettlementResult {
  playerId: string
  name: string
  isWinner: boolean
  profit: number
  dividend: number
  items: MultiplayerSettlementItem[]
}

export interface MultiplayerSettlement {
  settlementId: string
  roomCode: string
  venueId: MultiplayerVenueId
  venueName: string
  /** 部分服务端版本会带上箱型；缺失时用 room 快照回退 */
  boxType?: string | null
  finishedAt: number
  round: number
  winnerId: string | null
  winnerName: string | null
  finalPrice: number | null
  realTotal: number
  /** 成交者收益（成交者可能是 AI，此时 results 中无其条目） */
  winnerProfit?: number
  /** 成交者获得的全部藏品（适用于 AI 成交的情况） */
  winnerItems?: MultiplayerSettlementItem[]
  /** 部分服务端版本会带上 result；缺失时按 finalPrice 推断 */
  result?: 'sold' | 'void' | null
  results: MultiplayerSettlementResult[]
}

/* ---------------- Profile（协议 v2） ---------------- */

export interface MultiplayerProfileRecord {
  settlementId: string
  roomCode: string
  venueId: MultiplayerVenueId
  venueName: string
  boxType: string
  finishedAt: number
  round: number
  isWinner: boolean
  finalPrice: number | null
  realTotal: number
  profit: number
  dividend: number
  items: MultiplayerSettlementItem[]
}

export interface MultiplayerStats {
  games: number
  wins: number
  totalProfit: number
  bestProfit: number
}

export interface MultiplayerProfile {
  playerId: string
  name: string
  createdAt?: number
  updatedAt?: number
  stats: MultiplayerStats
  history: MultiplayerProfileRecord[]
  /** 金贝铢余额（多人账号，用于购买仪器组） */
  currency?: number
  /** 已拥有的仪器组名称 */
  ownedInstrumentGroups?: string[]
  /** 账号持久化的各仪器组剩余仪器名称 */
  instrumentInventory?: Record<string, string[]>
  /** 账号云同步的仓库、展柜、图鉴与展柜 5 分钟周期状态 */
  warehouse?: WarehouseCloudState
}

export interface MultiplayerAccount {
  username: string
  nickname: string
  playerId: string
  token: string
  createdAt?: number
  passwordChangedAt?: number
  mustChangePassword?: boolean
}

/* ---------------- WebSocket 消息 ---------------- */

export type MultiplayerServerMessage =
  | { type: 'welcome'; playerId: string; llmEnabled?: boolean; account?: MultiplayerAccount | null }
  | { type: 'account'; account: MultiplayerAccount }
  | { type: 'connected' }
  | { type: 'room_list'; rooms: MultiplayerRoomSummary[] }
  | { type: 'room_state'; room: MultiplayerRoomSnapshot }
  | { type: 'profile'; profile: MultiplayerProfile }
  | { type: 'settlement'; settlement: MultiplayerSettlement }
  | { type: 'reveal'; kind: 'instrument' | 'skill'; message: string }
  | { type: 'notice'; message: string }
  | { type: 'error'; message?: string }
  | { type: 'pong'; [key: string]: unknown }

export type MultiplayerClientMessageType =
  | 'hello'
  | 'register_account'
  | 'login_account'
  | 'change_password'
  | 'rename_account'
  | 'sync_currency'
  | 'initialize_warehouse'
  | 'sync_warehouse'
  | 'create_room'
  | 'join_room'
  | 'resume_room'
  | 'leave_room'
  | 'start_room'
  | 'set_ready'
  | 'return_to_room'
  | 'buy_instrument_group'
  | 'place_bid'
  | 'pass_round'
  | 'select_character'
  | 'select_instrument_group'
  | 'use_instrument'
  | 'get_profile'
  | 'ping'

/* ---------------- 视图辅助类型 ---------------- */

export interface MultiplayerSeatView extends SnapshotSeat {
  /** 上一回合公开出价的可读文本 */
  bidLabel: string
}
