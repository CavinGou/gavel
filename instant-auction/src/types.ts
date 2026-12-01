export type Quality = 'gray' | 'blue' | 'purple' | 'gold' | 'red'
export type VenueId = 'shell' | 'coral' | 'pearl'
export type RevealType = 'outline' | 'quality' | 'full' | 'value' | 'size' | 'low'
export type Personality = 'conservative' | 'estimated' | 'aggressive' | 'dividend'

export interface CollectionItem {
  id: string
  name: string
  quality: Quality
  realValue: number
  size: [number, number]
  revealed: {
    outline: boolean
    quality: boolean
    name: boolean
    value: boolean
    size: boolean
    valueEstimate: number | null
  }
}

export interface Venue {
  id: VenueId
  name: string
  desc: string
  assetRequirement: number
  entryFee: number
  rarityWeight: Record<Quality, number>
  itemCount: [number, number]
}

export interface Helper {
  id: string
  name: string
  title: string
  desc: string
  revealType: RevealType
  revealCount: number
  revealRound: number
  dividendBonus: number
}

export interface Instrument {
  id: string
  name: string
  type: RevealType
  price: number
  desc: string
}

export interface BidRecord {
  playerId: string
  price: number
  active: boolean
}

export interface AuctionRound {
  round: number
  bids: BidRecord[]
  publicInfo: string[]
}

export interface BotProfile {
  id: string
  name: string
  personality: Personality
  capital: number
  valuation: number
  lastBid: number
  active: boolean
  dividendSkip: () => boolean
}

export interface AuctionState {
  venueId: VenueId
  items: CollectionItem[]
  helper: Helper | null
  instruments: Instrument[]
  activeInstrumentIds: string[]
  rounds: AuctionRound[]
  currentRound: number
  activePlayers: string[]
  standing: Record<string, number>
  playerLastBid: number
  playerPassed: boolean
  /** 第 5 回合最高价并列时，有资格参加第 6 回合加赛的买家 id 列表（含 'player'） */
  overtimeEligible?: string[]
  /** 玩家是否获得第 6 回合加赛资格（仅第 5 回合并列领先者为 true） */
  playerOvertimeEligible?: boolean
  bots: BotProfile[]
  winnerId: string | null
  finalPrice: number | null
  result: 'pending' | 'sold' | 'passed'
  buyoutTriggered: boolean
  logs: string[]
  entryFee: number
}

export interface AuctionOutcome {
  venueId: VenueId
  items: CollectionItem[]
  realTotal: number
  finalPrice: number
  entryFee: number
  winnerIsPlayer: boolean
  result: 'sold' | 'passed'
  playerProfit: number
  dividend: number
  botWinner: { id: string; name: string } | null
}

export interface AuctionHistoryRecord {
  id: string
  venueId: VenueId
  venueName: string
  date: string
  itemsCount: number
  realTotal: number
  finalPrice: number
  result: 'win' | 'pass' | 'botWin'
  playerProfit: number
  dividend: number
  entryFee: number
}

export interface PlayerAsset {
  currency: number
  totalProfit: number
  bestSingleProfit: number
  inventory: CollectionItem[]
  exhibition: CollectionItem[]
  lowDailyCount: number
  lastLowDate: string
  wins: number
  games: number
  instruments: Instrument[]
}

export interface SeasonStats {
  cycleDays: number
  startAt: string
  profitRank: { name: string; profit: number }[]
}

export interface SaveData {
  player: PlayerAsset
  history: AuctionHistoryRecord[]
  season: SeasonStats
  collectionBook: Record<string, unknown>
}

/* ---- 真人房间持久化协议（PERSISTENCE_SPEC.md v1） ---- */

export interface MultiplayerRoomItem {
  name: string
  quality: string
  qualityLabel: string
  realValue: number
}

export interface MultiplayerRoomRecord {
  settlementId: string
  roomCode: string
  venueId: VenueId
  venueName: string
  finishedAt: number
  round: number
  isWinner: boolean
  finalPrice: number | null
  realTotal: number
  profit: number
  dividend: number
  items: MultiplayerRoomItem[]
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
  history: MultiplayerRoomRecord[]
}

export interface MultiplayerSettlementResult {
  playerId: string
  name: string
  isWinner: boolean
  profit: number
  dividend: number
  items: MultiplayerRoomItem[]
}

export interface MultiplayerSettlement {
  settlementId: string
  roomCode: string
  venueId: VenueId
  venueName: string
  finishedAt: number
  round: number
  winnerId: string | null
  winnerName: string | null
  finalPrice: number | null
  realTotal: number
  results: MultiplayerSettlementResult[]
}