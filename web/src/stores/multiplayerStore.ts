// 多人房间状态（真实数据版，协议 v2）
// 协议契约见 D:\workspace\gavel\SPEC-multiplayer-real.md
//
// 职责：
// 1) WebSocket 连接 / 断线重连 / hello / welcome / resume_room；
// 2) 房间快照归一化（服务端按 viewer 裁剪后的 items/clues/seats/lastRoundBids）；
// 3) 把快照 items 映射成 ItemGrid 需要的 PlacedItem（knowledge 决定显示状态）；
// 4) 结算消息 + profile 历史按 settlementId 幂等写回 realPlayerStore（新存档 gavel-real-save-v1）。
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { PlacedItem } from '../types-game'
import type { RealItem, RealQuality } from '../types-real'
import type { MultiplayerSettleRecord, OwnedItem, WarehouseCloudState } from '../types-save'
import { useRealPlayerStore } from './realPlayerStore'
import { CATEGORIES, CHARACTERS, DEFAULT_OWNED_INSTRUMENT_GROUPS, INSTRUMENT_GROUPS, QUALITY_META, REAL_VENUES } from '../data/realConfig'
import type {
  MultiplayerProfile,
  MultiplayerProfileRecord,
  MultiplayerAccount,
  MultiplayerRoomSnapshot,
  MultiplayerRoomSummary,
  MultiplayerServerMessage,
  MultiplayerSettlement,
  MultiplayerSettlementItem,
  MultiplayerSettlementResult,
  MultiplayerVenueId,
  RevealNotice,
  RoomCharacterSummary,
  RoomInstrumentGroupSummary,
  SnapshotClue,
  SnapshotItem,
  SnapshotKnowledge,
  SnapshotSeat,
} from '../types-multiplayer-real'

const PLAYER_KEY = 'gavel-room-player-id'
const ROOM_KEY = 'gavel-room-code'
const NAME_KEY = 'gavel-room-player-name'
const ACCOUNT_TOKEN_KEY = 'gavel-account-token'
const ACCOUNT_CACHE_KEY = 'gavel-account-cache'
const WAREHOUSE_REVISION_KEY = 'gavel-warehouse-revision'
const WAREHOUSE_DIRTY_KEY = 'gavel-warehouse-dirty'
/** 协议 v2：与旧版 gavel-applied-settlements 隔离 */
const APPLIED_SETTLEMENTS_KEY = 'gavel-real-applied-settlements'
const APPLIED_SETTLEMENTS_LIMIT = 50
const MAX_RECONNECT_ATTEMPTS = 8
const MAX_ROWS = 25
const COLS = 10
const QUALITY_KEYS: RealQuality[] = ['white', 'green', 'blue', 'purple', 'gold', 'red', 'red_special']

/* ---------------- storage ---------------- */

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 严格浏览器模式下可能不可用
  }
}

function readAccountCache(): MultiplayerAccount | null {
  const token = readStorage(ACCOUNT_TOKEN_KEY)
  if (!token) return null
  try {
    const cached = JSON.parse(readStorage(ACCOUNT_CACHE_KEY)) as MultiplayerAccount
    if (!cached?.username || !cached?.playerId || cached.token !== token) return null
    return cached
  } catch {
    return null
  }
}

function writeAccountCache(account: MultiplayerAccount | null): void {
  writeStorage(ACCOUNT_CACHE_KEY, account ? JSON.stringify(account) : '')
}

function readAppliedSettlementIds(): string[] {
  try {
    const raw = localStorage.getItem(APPLIED_SETTLEMENTS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
      .slice(0, APPLIED_SETTLEMENTS_LIMIT)
  } catch {
    return []
  }
}

function writeAppliedSettlementIds(ids: string[]): void {
  writeStorage(APPLIED_SETTLEMENTS_KEY, JSON.stringify(ids.slice(0, APPLIED_SETTLEMENTS_LIMIT)))
}

/* ---------------- 字段归一化（服务端数据异常时安全降级） ---------------- */

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asBoolean(value: unknown): boolean {
  return value === true
}

function asVenueId(value: unknown): MultiplayerVenueId {
  return value === 'coral' || value === 'pearl' ? value : 'shell'
}

function asQuality(value: unknown): RealQuality | null {
  return typeof value === 'string' && (QUALITY_KEYS as string[]).includes(value)
    ? (value as RealQuality)
    : null
}

function asCategory(value: unknown): RealItem['category'] | null {
  return typeof value === 'string' && CATEGORIES.includes(value)
    ? (value as RealItem['category'])
    : null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function qualityLabel(quality: RealQuality | null): string | null {
  return quality ? QUALITY_META[quality]?.label ?? null : null
}

/** 服务端历史字段可能仍用「特殊红色」，统一显示为「红色」 */
function normalizeQualityLabelText(label: string | null): string | null {
  return label ? label.split('特殊红色').join('红色').split('特殊红').join('红') : null
}

function qualityColor(quality: RealQuality | null): string | null {
  return quality ? QUALITY_META[quality]?.color ?? null : null
}

/* ---------------- 快照归一化 ---------------- */

function normalizeKnowledge(value: unknown): SnapshotKnowledge {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const full = asBoolean(raw.full)
  const knowledge: SnapshotKnowledge = {
    quality: full || asBoolean(raw.quality),
    outline: full || asBoolean(raw.outline),
    category: full || asBoolean(raw.category),
    full,
  }
  const markerX = asNumberOrNull(raw.markerX)
  const markerY = asNumberOrNull(raw.markerY)
  if (markerX !== null && markerY !== null) {
    knowledge.markerX = Math.round(markerX)
    knowledge.markerY = Math.round(markerY)
  }
  return knowledge
}

function normalizeSnapshotItem(value: unknown): SnapshotItem | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const uid = asString(raw.uid) || asString(raw.id)
  if (!uid) return null
  const quality = asQuality(raw.quality)
  return {
    uid,
    x: asNumber(raw.x),
    y: asNumber(raw.y),
    w: Math.max(1, asNumber(raw.w, 1)),
    h: Math.max(1, asNumber(raw.h, 1)),
    knowledge: normalizeKnowledge(raw.knowledge),
    quality,
    qualityLabel: normalizeQualityLabelText(asStringOrNull(raw.qualityLabel)) ?? qualityLabel(quality),
    color: asStringOrNull(raw.color) ?? qualityColor(quality),
    name: asStringOrNull(raw.name),
    category: asStringOrNull(raw.category),
    price: asNumberOrNull(raw.price),
  }
}

function normalizeClue(value: unknown): SnapshotClue | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const text = asString(raw.text)
  if (!text) return null
  const quality = asQuality(raw.quality)
  return {
    id: asString(raw.id) || `clue-${asNumber(raw.round)}-${text.slice(0, 6)}`,
    round: asNumber(raw.round),
    type: asString(raw.type),
    text: text.split('特殊红色').join('红色').split('特殊红').join('红'),
    at: asNumberOrNull(raw.at) ?? undefined,
    quality,
    value: asNumberOrNull(raw.value),
    count: asNumberOrNull(raw.count),
  }
}

function normalizeSeat(value: unknown): SnapshotSeat | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const id = asString(raw.id)
  if (!id) return null
  const characterIndex = asNumberOrNull(raw.characterIndex)
  return {
    id,
    name: asString(raw.name) || '玩家',
    isAI: asBoolean(raw.isAI),
    connected: raw.connected === undefined ? true : asBoolean(raw.connected),
    isHost: asBoolean(raw.isHost),
    active: raw.active === undefined ? true : asBoolean(raw.active),
    submitted: asBoolean(raw.submitted),
    bid: asNumberOrNull(raw.bid),
    bidRank: asNumberOrNull(raw.bidRank),
    isYou: asBoolean(raw.isYou),
    characterIndex,
    characterName: asStringOrNull(raw.characterName),
    characterSkill: asStringOrNull(raw.characterSkill),
    instrumentGroup: asStringOrNull(raw.instrumentGroup),
    ready: Boolean(raw.ready),
    returnedToRoom: asBoolean(raw.returnedToRoom),
    rounds: Array.isArray(raw.rounds)
      ? raw.rounds.map((entry) => {
        const item = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
        return {
          round: asNumber(item.round),
          bid: asNumberOrNull(item.bid),
          rank: asNumberOrNull(item.rank),
          passed: asBoolean(item.passed),
          instrument: asStringOrNull(item.instrument),
          pending: asBoolean(item.pending),
        }
      })
      : [],
  }
}

/** 协议 C2：本人角色摘要；服务端缺字段时用 CHARACTERS 兜底。 */
function normalizeMyCharacter(value: unknown): RoomCharacterSummary | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const index = asNumberOrNull(raw.index)
  if (index === null) return null
  const def = CHARACTERS.find((character) => character.index === index)
  return {
    index,
    name: asString(raw.name) || def?.name || `角色 ${index}`,
    skill: asString(raw.skill) || def?.skill || '',
    effect: asString(raw.effect) || def?.effect || '',
  }
}

/** 协议 C2：本人仪器组摘要；服务端缺字段时用 INSTRUMENT_GROUPS 兜底。 */
function normalizeMyInstrumentGroup(value: unknown): RoomInstrumentGroupSummary | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const name = asString(raw.name)
  if (!name) return null
  const def = INSTRUMENT_GROUPS.find((group) => group.name === name)
  const instruments = Array.isArray(raw.instruments)
    ? raw.instruments.filter((entry): entry is string => typeof entry === 'string')
    : [...(def?.instruments ?? [])]
  return {
    name,
    tier: asString(raw.tier) || def?.tier || '',
    price: asNumber(raw.price, def?.price ?? 0),
    instruments,
  }
}

function normalizeStringArray(value: unknown, limit = 64): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    .slice(0, limit)
}

function normalizeLastRoundBids(value: unknown): Record<string, number | null> {
  if (!value || typeof value !== 'object') return {}
  const out: Record<string, number | null> = {}
  for (const [seatId, amount] of Object.entries(value as Record<string, unknown>)) {
    out[seatId] = asNumberOrNull(amount)
  }
  return out
}

/** 「天黑了」名次表：seatId → 1..4（同价并列） */
function normalizeRankMap(value: unknown): Record<string, number | null> {
  if (!value || typeof value !== 'object') return {}
  const out: Record<string, number | null> = {}
  for (const [seatId, rank] of Object.entries(value as Record<string, unknown>)) {
    out[seatId] = asNumberOrNull(rank)
  }
  return out
}

function normalizeRoom(value: unknown): MultiplayerRoomSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const code = asString(raw.code)
  if (!code) return null
  const venueId = asVenueId(raw.venueId)
  const statusRaw = asString(raw.status)
  const status = statusRaw === 'playing' || statusRaw === 'finished' ? statusRaw : 'waiting'
  const resultRaw = asString(raw.result)
  const result = resultRaw === 'sold' || resultRaw === 'void' || resultRaw === 'pending' ? resultRaw : null
  const doublingRaw = raw.doubling && typeof raw.doubling === 'object'
    ? (raw.doubling as Record<string, unknown>)
    : {}
  const items: SnapshotItem[] = []
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      const item = normalizeSnapshotItem(entry)
      if (item) items.push(item)
    }
  }
  const clues: SnapshotClue[] = []
  if (Array.isArray(raw.clues)) {
    for (const entry of raw.clues) {
      const clue = normalizeClue(entry)
      if (clue) clues.push(clue)
    }
  }
  const seats: SnapshotSeat[] = []
  if (Array.isArray(raw.seats)) {
    for (const entry of raw.seats) {
      const seat = normalizeSeat(entry)
      if (seat) seats.push(seat)
    }
  }
  const tieBreakSeatIds = Array.isArray(raw.tieBreakSeatIds)
    ? raw.tieBreakSeatIds.filter((id): id is string => typeof id === 'string')
    : null
  const logs = Array.isArray(raw.logs)
    ? raw.logs.filter((line): line is string => typeof line === 'string')
    : []
  const boxRows = asNumberOrNull(raw.boxRows)
  return {
    code,
    venueId,
    venueName: asString(raw.venueName) || REAL_VENUES[venueId]?.name || venueId,
    status,
    phase: asString(raw.phase),
    hostId: asString(raw.hostId),
    round: Math.max(1, asNumber(raw.round, 1)),
    deadline: asNumberOrNull(raw.deadline),
    tieBreakSeatIds: tieBreakSeatIds && tieBreakSeatIds.length ? tieBreakSeatIds : null,
    boxType: asStringOrNull(raw.boxType),
    boxRows: boxRows === null ? null : clamp(Math.round(boxRows), 1, MAX_ROWS),
    boxItemCount: asNumberOrNull(raw.boxItemCount),
    specialRule: asStringOrNull(raw.specialRule),
    shining: asBoolean(raw.shining),
    doubling: {
      purple: asBoolean(doublingRaw.purple),
      gold: asBoolean(doublingRaw.gold),
    },
    items,
    clues,
    lastRoundBids: normalizeLastRoundBids(raw.lastRoundBids),
    myLastBid: asNumberOrNull(raw.myLastBid),
    darkBids: asBoolean(raw.darkBids),
    lastRoundRanks: normalizeRankMap(raw.lastRoundRanks),
    seats,
    myReturnedToRoom: asBoolean(raw.myReturnedToRoom),
    minBid: asNumberOrNull(raw.minBid),
    winnerId: asStringOrNull(raw.winnerId),
    winnerName: asStringOrNull(raw.winnerName),
    finalPrice: asNumberOrNull(raw.finalPrice),
    realTotal: asNumberOrNull(raw.realTotal),
    result,
    logs: logs.slice(-60),
    myCharacter: normalizeMyCharacter(raw.myCharacter),
    myInstrumentGroup: normalizeMyInstrumentGroup(raw.myInstrumentGroup),
    availableInstruments: normalizeStringArray(raw.availableInstruments),
    usedInstrumentThisRound: asBoolean(raw.usedInstrumentThisRound),
    canUseInstrument: asBoolean(raw.canUseInstrument),
  }
}

function normalizeRoomSummary(value: unknown): MultiplayerRoomSummary | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const code = asString(raw.code)
  if (!code) return null
  const venueId = asVenueId(raw.venueId)
  return {
    code,
    venueId,
    venueName: asString(raw.venueName) || REAL_VENUES[venueId]?.name || venueId,
    humans: asNumber(raw.humans),
    seats: asNumber(raw.seats),
    hostName: asString(raw.hostName) || '—',
    createdAt: asNumber(raw.createdAt, Date.now()),
  }
}

function normalizeSettlementItem(value: unknown): MultiplayerSettlementItem | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const name = asString(raw.name)
  if (!name) return null
  const quality = asQuality(raw.quality) ?? 'white'
  return {
    name,
    quality,
    qualityLabel: normalizeQualityLabelText(asString(raw.qualityLabel)) || QUALITY_META[quality]?.label || quality,
    price: asNumber(raw.price),
  }
}

function normalizeSettlementResult(value: unknown): MultiplayerSettlementResult | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const playerId = asString(raw.playerId)
  if (!playerId) return null
  const items: MultiplayerSettlementItem[] = []
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      const item = normalizeSettlementItem(entry)
      if (item) items.push(item)
    }
  }
  return {
    playerId,
    name: asString(raw.name) || '玩家',
    isWinner: asBoolean(raw.isWinner),
    profit: asNumber(raw.profit),
    dividend: asNumber(raw.dividend),
    items,
  }
}

function normalizeSettlement(value: unknown): MultiplayerSettlement | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const settlementId = asString(raw.settlementId)
  if (!settlementId) return null
  const results: MultiplayerSettlementResult[] = []
  if (Array.isArray(raw.results)) {
    for (const entry of raw.results) {
      const result = normalizeSettlementResult(entry)
      if (result) results.push(result)
    }
  }
  const resultRaw = asString(raw.result)
  const winnerItems: MultiplayerSettlementItem[] = []
  if (Array.isArray(raw.winnerItems)) {
    for (const entry of raw.winnerItems) {
      const item = normalizeSettlementItem(entry)
      if (item) winnerItems.push(item)
    }
  }
  return {
    settlementId,
    roomCode: asString(raw.roomCode),
    venueId: asVenueId(raw.venueId),
    venueName: asString(raw.venueName) || REAL_VENUES[asVenueId(raw.venueId)]?.name || '',
    boxType: asStringOrNull(raw.boxType),
    finishedAt: asNumber(raw.finishedAt, Date.now()),
    round: asNumber(raw.round),
    winnerId: asStringOrNull(raw.winnerId),
    winnerName: asStringOrNull(raw.winnerName),
    finalPrice: asNumberOrNull(raw.finalPrice),
    realTotal: asNumber(raw.realTotal),
    winnerProfit: typeof raw.winnerProfit === 'number' ? raw.winnerProfit : undefined,
    winnerItems,
    result: resultRaw === 'sold' || resultRaw === 'void' ? resultRaw : null,
    results,
  }
}

function normalizeProfileRecord(value: unknown): MultiplayerProfileRecord | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const settlementId = asString(raw.settlementId)
  if (!settlementId) return null
  const venueId = asVenueId(raw.venueId)
  const items: MultiplayerSettlementItem[] = []
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      const item = normalizeSettlementItem(entry)
      if (item) items.push(item)
    }
  }
  return {
    settlementId,
    roomCode: asString(raw.roomCode),
    venueId,
    venueName: asString(raw.venueName) || REAL_VENUES[venueId]?.name || '',
    boxType: asString(raw.boxType) || '真实藏品箱',
    finishedAt: asNumber(raw.finishedAt),
    round: asNumber(raw.round),
    isWinner: asBoolean(raw.isWinner),
    finalPrice: asNumberOrNull(raw.finalPrice),
    realTotal: asNumber(raw.realTotal),
    profit: asNumber(raw.profit),
    dividend: asNumber(raw.dividend),
    items,
  }
}

function normalizeProfile(value: unknown): MultiplayerProfile | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const playerId = asString(raw.playerId)
  if (!playerId) return null
  const statsRaw = raw.stats && typeof raw.stats === 'object' ? (raw.stats as Record<string, unknown>) : {}
  const history: MultiplayerProfileRecord[] = []
  if (Array.isArray(raw.history)) {
    for (const entry of raw.history) {
      const record = normalizeProfileRecord(entry)
      if (record) history.push(record)
    }
  }
  return {
    playerId,
    name: asString(raw.name) || '无名买家',
    createdAt: asNumberOrNull(raw.createdAt) ?? undefined,
    updatedAt: asNumberOrNull(raw.updatedAt) ?? undefined,
    stats: {
      games: asNumber(statsRaw.games),
      wins: asNumber(statsRaw.wins),
      totalProfit: asNumber(statsRaw.totalProfit),
      bestProfit: asNumber(statsRaw.bestProfit),
    },
    history,
    currency: asNumberOrNull(raw.currency) ?? undefined,
    ownedInstrumentGroups: Array.isArray(raw.ownedInstrumentGroups)
      ? raw.ownedInstrumentGroups.filter((name): name is string => typeof name === 'string')
      : undefined,
    instrumentInventory: (() => {
      const source = raw.instrumentInventory
      if (!source || typeof source !== 'object') return undefined
      const map: Record<string, string[]> = {}
      for (const [groupName, value] of Object.entries(source)) {
        if (Array.isArray(value)) {
          map[groupName] = value.filter((name): name is string => typeof name === 'string')
        }
      }
      return map
    })(),
    warehouse: (() => {
      const source = raw.warehouse
      if (!source || typeof source !== 'object') return undefined
      const warehouseRaw = source as Record<string, unknown>
      const inventory = Array.isArray(warehouseRaw.inventory)
        ? warehouseRaw.inventory.filter((entry): entry is OwnedItem => Boolean(entry && typeof entry === 'object'))
        : []
      const exhibition = Array.isArray(warehouseRaw.exhibition)
        ? warehouseRaw.exhibition.filter((entry): entry is OwnedItem => Boolean(entry && typeof entry === 'object'))
        : []
      const collectionBook = warehouseRaw.collectionBook && typeof warehouseRaw.collectionBook === 'object'
        ? warehouseRaw.collectionBook as WarehouseCloudState['collectionBook']
        : {}
      return {
        initialized: Boolean(warehouseRaw.initialized),
        revision: asNumber(warehouseRaw.revision),
        updatedAt: asNumber(warehouseRaw.updatedAt),
        inventory,
        exhibition,
        collectionBook,
        exhibitionPendingShells: asNumber(warehouseRaw.exhibitionPendingShells),
        exhibitionCycleStartedAt: asNumber(warehouseRaw.exhibitionCycleStartedAt),
        exhibitionCycleRatePerHour: asNumber(warehouseRaw.exhibitionCycleRatePerHour),
        exhibitionNextRatePerHour: asNumberOrNull(warehouseRaw.exhibitionNextRatePerHour),
      }
    })(),
  }
}

/* ---------------- 快照 → ItemGrid 数据 ---------------- */

function toPlacedItem(item: SnapshotItem): PlacedItem {
  const width = clamp(Math.round(item.w), 1, COLS)
  const height = clamp(Math.round(item.h), 1, MAX_ROWS)
  const quality = item.quality ?? 'white'
  const category = asCategory(item.category) ?? '异象'
  const def: RealItem = {
    id: item.uid,
    name: item.name ?? '未知藏品',
    quality,
    category,
    price: item.price ?? 0,
    shape: `${width}x${height}`,
    w: width,
    h: height,
    cells: width * height,
  }
  return {
    uid: item.uid,
    def,
    x: clamp(Math.round(item.x), 0, COLS - 1),
    y: clamp(Math.round(item.y), 0, MAX_ROWS - 1),
    knowledge: { ...item.knowledge },
  }
}

/* ---------------- store ---------------- */

export const useMultiplayerStore = defineStore('multiplayer', () => {
  const playerId = ref(readStorage(PLAYER_KEY) || crypto.randomUUID())
  const playerName = ref(readStorage(NAME_KEY) || '')
  const account = ref<MultiplayerAccount | null>(readAccountCache())
  const accountToken = ref(readStorage(ACCOUNT_TOKEN_KEY))
  const room = ref<MultiplayerRoomSnapshot | null>(null)
  const rooms = ref<MultiplayerRoomSummary[]>([])
  const connected = ref(false)
  const connecting = ref(false)
  const error = ref('')
  /** 服务端操作提示（购买成功等） */
  const notice = ref('')
  const llmEnabled = ref(false)
  const currentRoomCode = ref(readStorage(ROOM_KEY))
  const profile = ref<MultiplayerProfile | null>(null)
  const settlement = ref<MultiplayerSettlement | null>(null)
  const appliedSettlementIds = ref<string[]>(readAppliedSettlementIds())
  /** 协议 C2：本人收到的私有揭示消息（仪器 / 角色技能效果，新→旧，最多 30 条） */
  const reveals = ref<RevealNotice[]>([])

  let socket: WebSocket | null = null
  let connectPromise: Promise<void> | null = null
  let reconnectTimer = 0
  let reconnectAttempts = 0
  let revealSeq = 0
  const playerStore = useRealPlayerStore()
  let currencySynced = false
  let applyingServerCurrency = false
  let warehouseRevision = 0
  let warehouseLocalVersion = 0
  let warehouseSyncedVersion = 0
  let warehouseInFlightVersion = 0
  let warehouseSyncTimer = 0
  let warehouseInitialized = false
  let applyingServerWarehouse = false
  let warehouseInitRequestedFor = ''

  writeStorage(PLAYER_KEY, playerId.value)
  playerStore.setPersistListener(() => {
    if (applyingServerWarehouse) return
    warehouseLocalVersion += 1
    markWarehouseDirty()
    scheduleWarehouseSync()
  })

  const isHost = computed(() => Boolean(room.value && room.value.hostId === playerId.value))
  const mySeat = computed(() => room.value?.seats.find((seat) => seat.id === playerId.value) ?? null)
  const meetsVenueRequirement = computed(() => {
    const venue = room.value ? REAL_VENUES[room.value.venueId] : null
    if (!venue) return false
    const balance = profile.value?.currency ?? playerStore.currency
    return balance >= venue.assetRequirement && balance >= venue.entryFee
  })
  const canStart = computed(() => {
    const snapshot = room.value
    if (!snapshot || !isHost.value || snapshot.status !== 'waiting' || !meetsVenueRequirement.value) return false
    const hostSeat = snapshot.seats.find((seat) => seat.id === snapshot.hostId)
    if (!hostSeat?.characterIndex) return false
    return snapshot.seats
      .filter((seat) => !seat.isAI && seat.id !== snapshot.hostId)
      .every((seat) => seat.connected && Boolean(seat.ready))
  })
  const isReady = computed(() => Boolean(mySeat.value?.ready))
  const canReady = computed(() =>
    Boolean(
      room.value
      && room.value.status === 'waiting'
      && !isHost.value
      && meetsVenueRequirement.value
      && mySeat.value?.characterIndex
    ),
  )
  const profileCurrency = computed(() => profile.value?.currency ?? 0)
  const ownedInstrumentGroups = computed<string[]>(() => {
    const owned = profile.value?.ownedInstrumentGroups
    const inventory = profile.value?.instrumentInventory ?? {}
    const names = Array.isArray(owned) && owned.length
      ? owned
      : [...DEFAULT_OWNED_INSTRUMENT_GROUPS]
    return names.filter((name) => !Array.isArray(inventory[name]) || inventory[name].length > 0)
  })
  /** 协议 C2：本人角色 / 仪器组 / 仪器可用状态 */
  const myCharacter = computed<RoomCharacterSummary | null>(() => room.value?.myCharacter ?? null)
  const myInstrumentGroup = computed<RoomInstrumentGroupSummary | null>(
    () => room.value?.myInstrumentGroup ?? null,
  )
  const availableInstruments = computed<string[]>(() => room.value?.availableInstruments ?? [])
  const usedInstrumentThisRound = computed(() => room.value?.usedInstrumentThisRound ?? false)
  const canUseInstrument = computed(() => room.value?.canUseInstrument ?? false)
  const isTieBreak = computed(() => room.value?.round === 6)
  const isTieBreakSpectator = computed(() => {
    const snapshot = room.value
    if (!snapshot || snapshot.round !== 6 || !snapshot.tieBreakSeatIds) return false
    const seat = mySeat.value
    return Boolean(seat && !snapshot.tieBreakSeatIds.includes(seat.id))
  })
  const canAct = computed(() => {
    const snapshot = room.value
    const seat = mySeat.value
    if (!snapshot || !seat) return false
    if (snapshot.status !== 'playing') return false
    if (snapshot.phase && snapshot.phase !== 'accepting') return false
    if (!seat.active || seat.submitted) return false
    if (isTieBreakSpectator.value) return false
    return true
  })

  const boardRows = computed(() => clamp(room.value?.boxRows ?? 1, 1, MAX_ROWS))
  const boardItems = computed<PlacedItem[]>(() => (room.value?.items ?? []).map(toPlacedItem))
  const revealedCount = computed(() => room.value?.items.length ?? 0)
  /** 箱子总件数（协议 v2 公开字段；部分服务端版本暂未下发时为 null） */
  const boxItemCount = computed<number | null>(() => room.value?.boxItemCount ?? null)
  const lastRoundTopBid = computed(() => {
    const bids = room.value?.lastRoundBids ?? {}
    const amounts = Object.values(bids).filter((amount): amount is number => typeof amount === 'number' && amount >= 0)
    return amounts.length ? Math.max(...amounts) : 0
  })
  const myLastBid = computed(() => {
    const snapshot = room.value
    const seat = mySeat.value
    if (!snapshot || !seat) return null
    if (typeof snapshot.myLastBid === 'number') return snapshot.myLastBid
    return snapshot.lastRoundBids[seat.id] ?? null
  })
  const currentSettlement = computed(() => {
    const current = settlement.value
    if (!current || !room.value) return null
    return current.roomCode === room.value.code ? current : null
  })
  const mySettlementResult = computed<MultiplayerSettlementResult | null>(() => {
    const current = currentSettlement.value
    if (!current) return null
    return current.results.find((result) => result.playerId === playerId.value) ?? null
  })
  const settlementApplied = computed(() => {
    const current = settlement.value
    if (!current) return false
    return appliedSettlementIds.value.includes(current.settlementId)
  })

  /* ---------- 结算写回（幂等，新存档） ---------- */

  function pushAppliedSettlementId(settlementId: string): void {
    if (!settlementId || appliedSettlementIds.value.includes(settlementId)) return
    appliedSettlementIds.value = [settlementId, ...appliedSettlementIds.value].slice(0, APPLIED_SETTLEMENTS_LIMIT)
    writeAppliedSettlementIds(appliedSettlementIds.value)
  }

  function toSettleItems(items: MultiplayerSettlementItem[]): MultiplayerSettleRecord['items'] {
    return items.map((item) => ({
      name: item.name,
      quality: item.quality,
      qualityLabel: item.qualityLabel,
      price: item.price,
    }))
  }

  function makeRecordFromSettlement(
    current: MultiplayerSettlement,
    mine: MultiplayerSettlementResult,
  ): MultiplayerSettleRecord {
    const isVoid = current.result === 'void' || current.finalPrice === null
    return {
      settlementId: current.settlementId,
      roomCode: current.roomCode,
      venueId: current.venueId,
      venueName: current.venueName,
      boxType: current.boxType || room.value?.boxType || '真实藏品箱',
      finishedAt: current.finishedAt || Date.now(),
      round: current.round,
      isWinner: mine.isWinner,
      finalPrice: current.finalPrice,
      realTotal: current.realTotal,
      profit: mine.profit,
      dividend: mine.dividend,
      winnerName: current.winnerName || '—',
      result: isVoid ? 'void' : 'sold',
      items: toSettleItems(mine.items),
    }
  }

  function makeRecordFromProfileRecord(
    record: MultiplayerProfileRecord,
    profileName: string,
  ): MultiplayerSettleRecord {
    const isVoid = record.finalPrice === null
    return {
      settlementId: record.settlementId,
      roomCode: record.roomCode,
      venueId: record.venueId,
      venueName: record.venueName,
      boxType: record.boxType || room.value?.boxType || '真实藏品箱',
      finishedAt: record.finishedAt || Date.now(),
      round: record.round,
      isWinner: record.isWinner,
      finalPrice: record.finalPrice,
      realTotal: record.realTotal,
      profit: record.profit,
      dividend: record.dividend,
      winnerName: record.isWinner ? profileName : '其他玩家',
      result: isVoid ? 'void' : 'sold',
      items: toSettleItems(record.items),
    }
  }

  /** 写入一条多人结算；已应用过的 settlementId 直接跳过（幂等）。 */
  function applySettlementRecord(record: MultiplayerSettleRecord): boolean {
    if (!record.settlementId) return false
    if (appliedSettlementIds.value.includes(record.settlementId)) return true
    const player = useRealPlayerStore()
    const ok = player.applyMultiplayerRecord(record)
    if (ok) pushAppliedSettlementId(record.settlementId)
    return ok
  }

  /** 收到 settlement：只写入自己那条 result。 */
  function applySettlementPayload(current: MultiplayerSettlement): void {
    const mine = current.results.find((result) => result.playerId === playerId.value)
    if (mine) applySettlementRecord(makeRecordFromSettlement(current, mine))
  }

  /**
   * 用 profile.history 补写本地存档（断线重连 / 收到 settlement 后拉 profile 两条路径都生效）。
   * profile.history 为新→旧；从旧到新逐条写入，保证本地 history 顺序与新存档一致。
   */
  function applyProfileHistory(
    history: MultiplayerProfileRecord[],
    profileName: string,
  ): number {
    if (!Array.isArray(history) || history.length === 0) return 0
    const applied = new Set(appliedSettlementIds.value)
    const pending = history.filter((record) => Boolean(record.settlementId) && !applied.has(record.settlementId))
    if (pending.length === 0) return 0
    let count = 0
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const record = pending[index]
      if (applied.has(record.settlementId)) continue
      if (applySettlementRecord(makeRecordFromProfileRecord(record, profileName))) {
        applied.add(record.settlementId)
        count += 1
      }
    }
    return count
  }

  /* ---------- WebSocket ---------- */

  function send(type: string, payload: Record<string, unknown> = {}): void {
    if (socket?.readyState !== WebSocket.OPEN) {
      error.value = '房间服务尚未连接，请稍后重试。'
      return
    }
    socket.send(JSON.stringify({ type, ...payload }))
  }

  function warehouseStorageKey(base: string, targetPlayerId = account.value?.playerId || ''): string {
    return targetPlayerId ? `${base}:${targetPlayerId}` : ''
  }

  function saveWarehouseRevision(revision: number): void {
    const key = warehouseStorageKey(WAREHOUSE_REVISION_KEY)
    if (key) writeStorage(key, String(Math.max(0, Math.floor(revision))))
  }

  function markWarehouseDirty(): void {
    const key = warehouseStorageKey(WAREHOUSE_DIRTY_KEY)
    if (key) writeStorage(key, '1')
  }

  function clearWarehouseDirty(): void {
    const key = warehouseStorageKey(WAREHOUSE_DIRTY_KEY)
    if (key) writeStorage(key, '')
  }

  function pushWarehouseSync(): void {
    warehouseSyncTimer = 0
    if (
      applyingServerWarehouse
      || !account.value
      || !connected.value
      || !warehouseInitialized
      || socket?.readyState !== WebSocket.OPEN
      || warehouseLocalVersion <= warehouseSyncedVersion
    ) return
    const version = warehouseLocalVersion
    warehouseInFlightVersion = version
    send('sync_warehouse', {
      baseRevision: warehouseRevision,
      warehouse: playerStore.cloudWarehouseSnapshot(warehouseRevision),
    })
  }

  function scheduleWarehouseSync(delayMs = 350): void {
    if (applyingServerWarehouse || !account.value || !connected.value || !warehouseInitialized) return
    window.clearTimeout(warehouseSyncTimer)
    warehouseSyncTimer = window.setTimeout(pushWarehouseSync, delayMs)
  }

  function applyWarehouseFromProfile(nextProfile: MultiplayerProfile): void {
    const remote = nextProfile.warehouse
    if (!account.value) return
    if (!remote?.initialized) {
      const requestKey = account.value.playerId
      if (
        warehouseInitRequestedFor === requestKey
        || socket?.readyState !== WebSocket.OPEN
      ) return
      warehouseInitRequestedFor = requestKey
      applyingServerWarehouse = true
      try {
        playerStore.prepareCloudWarehouseOwner(requestKey)
      } finally {
        applyingServerWarehouse = false
      }
      send('initialize_warehouse', {
        warehouse: playerStore.cloudWarehouseSnapshot(0),
      })
      return
    }

    const targetPlayerId = account.value.playerId
    const revisionKey = warehouseStorageKey(WAREHOUSE_REVISION_KEY, targetPlayerId)
    const dirtyKey = warehouseStorageKey(WAREHOUSE_DIRTY_KEY, targetPlayerId)
    const knownRevision = Math.max(0, Number(readStorage(revisionKey)) || 0)
    const dirty = readStorage(dirtyKey) === '1'
    const remoteRevision = Math.max(0, Number(remote.revision) || 0)

    if (warehouseInFlightVersion > 0 && warehouseLocalVersion > warehouseInFlightVersion) {
      warehouseRevision = remoteRevision
      warehouseSyncedVersion = warehouseInFlightVersion
      warehouseInFlightVersion = 0
      saveWarehouseRevision(remoteRevision)
      scheduleWarehouseSync(0)
      return
    }

    if (dirty && remoteRevision === knownRevision) {
      warehouseRevision = remoteRevision
      warehouseInitialized = true
      warehouseLocalVersion = Math.max(warehouseLocalVersion, warehouseSyncedVersion + 1)
      saveWarehouseRevision(remoteRevision)
      scheduleWarehouseSync(0)
      return
    }

    window.clearTimeout(warehouseSyncTimer)
    warehouseSyncTimer = 0
    applyingServerWarehouse = true
    try {
      playerStore.applyCloudWarehouse(remote, targetPlayerId)
    } finally {
      applyingServerWarehouse = false
    }
    warehouseRevision = remoteRevision
    warehouseInitialized = true
    warehouseSyncedVersion = warehouseLocalVersion
    warehouseInFlightVersion = 0
    warehouseInitRequestedFor = ''
    clearWarehouseDirty()
    saveWarehouseRevision(remoteRevision)
  }

  // 单机/多人共用总余额：本地余额变化时同步给服务端
  watch(
    () => playerStore.currency,
    (value) => {
      if (!connected.value || !currencySynced || applyingServerCurrency) return
      send('sync_currency', { amount: value })
    },
  )

  /** 协议 C2：记录本人收到的私有揭示消息（新→旧，最多 30 条）。 */
  function pushReveal(kind: 'instrument' | 'skill', message: string): void {
    const text = String(message || '').trim()
    if (!text) return
    reveals.value = [
      {
        id: `reveal-${Date.now()}-${++revealSeq}`,
        kind,
        message: text,
        at: Date.now(),
        round: room.value?.round ?? 0,
      },
      ...reveals.value,
    ].slice(0, 30)
  }

  function handleMessage(message: MultiplayerServerMessage): void {
    if (message.type === 'room_list') {
      rooms.value = message.rooms
        .map(normalizeRoomSummary)
        .filter((entry): entry is MultiplayerRoomSummary => entry !== null)
      return
    }
    if (message.type === 'room_state') {
      const snapshot = normalizeRoom(message.room)
      if (!snapshot) return
      const previous = room.value
      // 切换房间时清空上一局的私有揭示消息
      if (previous && previous.code !== snapshot.code) reveals.value = []
      // 回到等待房时清空上一局揭示。不能在开始游戏时清空：
      // 服务端会先发首回合技能揭示，再广播 playing 快照。
      if (snapshot.status === 'waiting' && previous?.status !== 'waiting') {
        reveals.value = []
      }
      // 服务端可能在 startRound 时清空 lastRoundBids；为满足协议「上一回合公开出价」语义，
      // 这里用上一份快照（结算后、进入新回合前那份）补回上一回合出价。
      if (
        previous
        && previous.code === snapshot.code
        && snapshot.round > previous.round
        && Object.keys(snapshot.lastRoundBids).length === 0
        && Object.keys(previous.lastRoundBids).length > 0
      ) {
        snapshot.lastRoundBids = { ...previous.lastRoundBids }
        for (const seat of snapshot.seats) {
          if (seat.bid === null) seat.bid = snapshot.lastRoundBids[seat.id] ?? null
        }
      }
      room.value = snapshot
      currentRoomCode.value = snapshot.code
      writeStorage(ROOM_KEY, snapshot.code)
      if (settlement.value && settlement.value.roomCode !== snapshot.code) settlement.value = null
      error.value = ''
      return
    }
    if (message.type === 'profile') {
      const nextProfile = normalizeProfile(message.profile)
      if (!nextProfile) return
      profile.value = nextProfile
      if (!nextProfile.warehouse?.initialized) {
        applyProfileHistory(nextProfile.history, nextProfile.name)
      }
      applyWarehouseFromProfile(nextProfile)
      if (currencySynced && typeof nextProfile.currency === 'number') {
        applyingServerCurrency = true
        playerStore.setCurrency(nextProfile.currency)
        queueMicrotask(() => {
          applyingServerCurrency = false
        })
      }
      return
    }
    if (message.type === 'settlement') {
      const nextSettlement = normalizeSettlement(message.settlement)
      if (!nextSettlement) return
      settlement.value = nextSettlement
      applySettlementPayload(nextSettlement)
      // 结算到达后拉取最新 profile：history 路径可补写 settlement 中缺失的信息
      void refreshProfile()
      return
    }
    if (message.type === 'reveal') {
      pushReveal(message.kind === 'skill' ? 'skill' : 'instrument', message.message)
      return
    }
    if (message.type === 'account') {
      account.value = message.account
      writeAccountCache(message.account)
      accountToken.value = message.account.token
      writeStorage(ACCOUNT_TOKEN_KEY, message.account.token)
      playerId.value = message.account.playerId
      writeStorage(PLAYER_KEY, playerId.value)
      playerName.value = message.account.nickname
      writeStorage(NAME_KEY, playerName.value)
      currencySynced = true
      error.value = ''
      return
    }
    if (message.type === 'notice') {
      notice.value = message.message
      error.value = ''
      return
    }
    if (message.type === 'error') {
      const reason = message.message || '房间操作失败。'
      if (reason.includes('仓库已在其他设备更新')) {
        error.value = ''
        notice.value = '云仓库已同步到最新版本。'
        return
      }
      // 刷新/重连时旧房间可能已结束、被清理或服务端重启：清掉本地房间码，回到大厅
      if (reason.includes('无法恢复该房间') || reason.includes('房间已结束或不存在')) {
        currentRoomCode.value = ''
        writeStorage(ROOM_KEY, '')
        room.value = null
        settlement.value = null
        reveals.value = []
        error.value = '原房间已结束或不存在，已返回房间大厅。'
        return
      }
      error.value = reason
    }
  }

  function connect(): Promise<void> {
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve()
    if (connectPromise) return connectPromise
    connecting.value = true
    connectPromise = new Promise((resolve, reject) => {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${protocol}//${location.host}/gavel-ws`)
      socket = ws
      let settled = false
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true
          connecting.value = false
          connectPromise = null
          ws.close()
          reject(new Error('房间服务连接超时'))
        }
      }, 8000)
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({
          type: 'hello',
          playerId: playerId.value,
          name: playerName.value,
          token: accountToken.value || undefined,
          currency: playerStore.currency,
        }))
      })
      ws.addEventListener('message', (event) => {
        let message: MultiplayerServerMessage
        try {
          message = JSON.parse(String(event.data)) as MultiplayerServerMessage
        } catch {
          return
        }
        if (message.type === 'welcome') {
          playerId.value = String(message.playerId || playerId.value)
          writeStorage(PLAYER_KEY, playerId.value)
          if (message.account) {
            account.value = message.account
            writeAccountCache(message.account)
            accountToken.value = message.account.token
            writeStorage(ACCOUNT_TOKEN_KEY, message.account.token)
            playerName.value = message.account.nickname
            writeStorage(NAME_KEY, playerName.value)
          } else if (accountToken.value) {
            // token 已失效：回到未登录状态
            account.value = null
            writeAccountCache(null)
            accountToken.value = ''
            writeStorage(ACCOUNT_TOKEN_KEY, '')
          }
          llmEnabled.value = Boolean(message.llmEnabled)
          connected.value = true
          currencySynced = Boolean(message.account)
          connecting.value = false
          reconnectAttempts = 0
          error.value = ''
          if (!settled) {
            settled = true
            window.clearTimeout(timer)
            connectPromise = null
            resolve()
          }
          // 断线重连：优先恢复原房间与自己的 knowledge
          if (currentRoomCode.value) send('resume_room', { code: currentRoomCode.value })
          if (message.account) send('get_profile')
          return
        }
        handleMessage(message)
      })
      ws.addEventListener('close', () => {
        connected.value = false
        connecting.value = false
        socket = null
        connectPromise = null
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          reject(new Error('房间服务连接失败'))
        }
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttempts += 1
          window.clearTimeout(reconnectTimer)
          reconnectTimer = window.setTimeout(
            () => void connect().catch(() => {}),
            Math.min(1000 * reconnectAttempts, 5000),
          )
        }
      })
      ws.addEventListener('error', () => {
        error.value = '房间服务连接失败。'
      })
    })
    return connectPromise
  }

  /* ---------- 房间 actions ---------- */

  function rememberName(name: string): void {
    playerName.value = name.trim().slice(0, 12)
    writeStorage(NAME_KEY, playerName.value)
  }

  async function createRoom(name: string, venueId: MultiplayerVenueId): Promise<void> {
    rememberName(name)
    await connect()
    send('create_room', { name: playerName.value, venueId })
  }

  function setPlayerName(name: string): void {
    const value = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 12)
    if (!value) return
    playerName.value = value
    writeStorage(NAME_KEY, value)
  }

  async function registerAccount(username: string, password: string, nickname: string): Promise<void> {
    await connect()
    send('register_account', { username, password, nickname })
  }

  async function loginAccount(username: string, password: string): Promise<void> {
    await connect()
    send('login_account', { username, password })
  }

  function changePassword(currentPassword: string, newPassword: string): void {
    if (!account.value) {
      error.value = '请先登录账号。'
      return
    }
    send('change_password', { currentPassword, newPassword })
  }

  function renameAccount(nickname: string): void {
    if (!account.value) {
      error.value = '请先登录账号。'
      return
    }
    send('rename_account', { nickname })
  }

  function logoutAccount(): void {
    account.value = null
    writeAccountCache(null)
    accountToken.value = ''
    writeStorage(ACCOUNT_TOKEN_KEY, '')
    writeStorage(NAME_KEY, '')
    // 清空账号后重新加载
    try {
      socket?.close()
    } catch {
      // ignore
    }
    location.reload()
  }

  async function joinRoom(code: string, name: string): Promise<void> {
    rememberName(name)
    await connect()
    send('join_room', { code: code.trim().toUpperCase(), name: playerName.value })
  }

  async function resumeRoom(): Promise<void> {
    if (!currentRoomCode.value) return
    await connect()
    send('resume_room', { code: currentRoomCode.value })
  }

  function startRoom(): void {
    if (room.value) send('start_room')
  }

  function placeBid(amount: number): void {
    if (!room.value) return
    const value = Math.round(Number(amount))
    if (!Number.isFinite(value)) {
      error.value = '请输入有效的出价金额。'
      return
    }
    send('place_bid', { amount: value })
  }

  function passRound(): void {
    if (room.value) send('pass_round')
  }

  /** 协议 C2：等待房选择角色（1~9，来自 realGameData.CHARACTERS） */
  function selectCharacter(index: number): void {
    const snapshot = room.value
    if (!snapshot) return
    if (snapshot.status !== 'waiting') {
      error.value = '只能在等待房选择角色。'
      return
    }
    if (!CHARACTERS.some((character) => character.index === index)) {
      error.value = '无效的角色。'
      return
    }
    send('select_character', { index })
  }

  /** 等待房：非房主准备 / 取消准备 */
  function setReady(ready?: boolean): void {
    const snapshot = room.value
    if (!snapshot || snapshot.status !== 'waiting') return
    if (isHost.value) {
      error.value = '房主无需准备，其他人准备完成后即可开始。'
      return
    }
    send('set_ready', ready === undefined ? {} : { ready })
  }

  /** 结算后返回房间准备阶段（服务端重置房间） */
  function returnToRoom(): void {
    if (room.value?.status === 'finished') send('return_to_room')
  }

  /** 等待房：购买仪器组（服务端扣金贝铢，成功后自动选中） */
  function buyInstrumentGroup(name: string): void {
    const group = INSTRUMENT_GROUPS.find((entry) => entry.name === name)
    if (!group) {
      error.value = '无效的仪器组。'
      return
    }
    const owned = ownedInstrumentGroups.value.includes(name)
    const remaining = new Set(profile.value?.instrumentInventory?.[name] ?? [])
    const missing = group.instruments.filter((instrument) => !remaining.has(instrument))
    const cost = owned
      ? Math.ceil((group.price / group.instruments.length) * missing.length)
      : group.price
    if (owned && missing.length === 0) {
      error.value = '该仪器组是完整的。'
      return
    }
    if (profileCurrency.value < cost) {
      error.value = owned ? '金贝铢不足，无法补全仪器组。' : '金贝铢不足，无法购买该仪器组。'
      return
    }
    send('buy_instrument_group', { name })
  }

  /** 协议 C2：等待房选择仪器组（17 组名称之一，需已拥有） */
  function selectInstrumentGroup(name: string): void {
    const snapshot = room.value
    if (!snapshot) return
    if (snapshot.status !== 'waiting') {
      error.value = '只能在等待房选择仪器组。'
      return
    }
    if (!INSTRUMENT_GROUPS.some((group) => group.name === name)) {
      error.value = '无效的仪器组。'
      return
    }
    if (!ownedInstrumentGroups.value.includes(name)) {
      error.value = '请先购买该仪器组。'
      return
    }
    send('select_instrument_group', { name })
  }

  /** 协议 C2：对局中使用仪器（每回合限 1 件、仅 accepting 阶段、本座位 active） */
  function useInstrument(name: string): void {
    const snapshot = room.value
    if (!snapshot) return
    if (snapshot.status !== 'playing') {
      error.value = '当前不能使用仪器。'
      return
    }
    if (!snapshot.canUseInstrument) {
      error.value = '当前阶段不能使用仪器。'
      return
    }
    if (snapshot.usedInstrumentThisRound) {
      error.value = '本回合已经使用过仪器。'
      return
    }
    if (!snapshot.availableInstruments.includes(name)) {
      error.value = '该仪器不可用（已使用或不在仪器组中）。'
      return
    }
    send('use_instrument', { name })
  }

  function leaveRoom(): void {
    if (room.value) send('leave_room')
    room.value = null
    settlement.value = null
    reveals.value = []
    currentRoomCode.value = ''
    writeStorage(ROOM_KEY, '')
  }

  async function refreshProfile(): Promise<void> {
    try {
      await connect()
    } catch {
      return
    }
    send('get_profile')
  }

  function clearError(): void {
    error.value = ''
  }

  return {
    playerId,
    playerName,
    setPlayerName,
    account,
    registerAccount,
    loginAccount,
    changePassword,
    renameAccount,
    logoutAccount,
    room,
    rooms,
    connected,
    connecting,
    error,
    notice,
    llmEnabled,
    currentRoomCode,
    profile,
    settlement,
    appliedSettlementIds,
    reveals,
    isHost,
    mySeat,
    canStart,
    isReady,
    canReady,
    profileCurrency,
    ownedInstrumentGroups,
    meetsVenueRequirement,
    canAct,
    myCharacter,
    myInstrumentGroup,
    availableInstruments,
    usedInstrumentThisRound,
    canUseInstrument,
    isTieBreak,
    isTieBreakSpectator,
    boardRows,
    boardItems,
    revealedCount,
    boxItemCount,
    lastRoundTopBid,
    myLastBid,
    currentSettlement,
    mySettlementResult,
    settlementApplied,
    connect,
    createRoom,
    joinRoom,
    resumeRoom,
    startRoom,
    setReady,
    returnToRoom,
    buyInstrumentGroup,
    placeBid,
    passRound,
    selectCharacter,
    selectInstrumentGroup,
    useInstrument,
    leaveRoom,
    refreshProfile,
    applySettlementRecord,
    applyProfileHistory,
    clearError,
  }
})

export type { MultiplayerSettleRecord }
