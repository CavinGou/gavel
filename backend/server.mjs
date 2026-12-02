// 「即刻落槌」真人房间服务（真实数据版，协议 v2）
// 规则：4 席（真人 + AI 补位）；每回合独立出价；35 秒；1-4 回合买断；第 5 回合价高者得；
// 并列进第 6 回合（仅并列者、下限=各自第 5 回合出价、再并列作废）；真实价值结算与 10% 分红。
import { createServer } from 'node:http'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocketServer, WebSocket } from 'ws'
import REAL_GAME_DATA from './real-game-data.mjs'
import { createAuditLogger } from './logger.mjs'
import { createStorage } from './database.mjs'
import { createAdminApi } from './admin-api.mjs'
import {
  chooseAIInstrument,
  chooseAIInstrumentGroup,
  chooseAIMode,
  chooseAIThinkDelay,
  createAIPlayerEngine,
  fallbackAIDecision,
  summarizeAIValuation,
  venueAnchorForRound,
} from './ai-player.mjs'

const PORT = Number(process.env.PORT || 18002)
const MAX_SEATS = 4
const ROUND_TIMEOUT_MS = 35_000
const ROOM_TTL_MS = 2 * 60 * 60 * 1000
const DATA_DIR = process.env.GAVEL_DATA_DIR || '/app/data'
const LOG_DIR = process.env.GAVEL_LOG_DIR || join(DATA_DIR, 'logs')
const LLM_API_KEY = process.env.GAVEL_LLM_API_KEY || ''
const PROFILE_FILE = join(DATA_DIR, 'players.json')
const ACCOUNT_FILE = join(DATA_DIR, 'accounts.json')
const STORAGE = createStorage({ dataDir: DATA_DIR })
STORAGE.initializeContent(structuredClone(REAL_GAME_DATA), 'system')
const ACTIVE_CONTENT_RECORD = STORAGE.getActiveContentRecord()
const RUNTIME_CONTENT_VERSION_ID = ACTIVE_CONTENT_RECORD?.id || ''
if (ACTIVE_CONTENT_RECORD?.content) {
  const content = ACTIVE_CONTENT_RECORD.content
  const enabledOnly = (list) => Array.isArray(list) ? list.filter((entry) => entry?.enabled !== false) : []
  REAL_GAME_DATA.ITEMS = enabledOnly(content.ITEMS)
  REAL_GAME_DATA.INSTRUMENT_GROUPS = enabledOnly(content.INSTRUMENT_GROUPS)
  REAL_GAME_DATA.INSTRUMENTS = enabledOnly(content.INSTRUMENTS)
  REAL_GAME_DATA.CHARACTERS = enabledOnly(content.CHARACTERS)
  if (Array.isArray(content.CATEGORIES)) REAL_GAME_DATA.CATEGORIES = content.CATEGORIES
}
const { generateRealBox, validateRealBox, BOX_MAX_ROWS } = await import('./real-box.mjs')
const { applyCharacterSkillsForRound, applyInstrumentToKnowledge } = await import('./real-reveal.mjs')
const MAX_PROFILE_HISTORY = 30
const MIN_BID = 0
const MAX_BID = 100_000_000
const MAX_WAREHOUSE_ITEMS = 5_000
const MAX_EXHIBITION_ITEMS = 99
const EXHIBITION_COLS = 15
const EXHIBITION_ROWS = 8
const REQUIRE_ACCOUNT = process.env.GAVEL_REQUIRE_ACCOUNT !== '0'
const AUDIT_LOG = createAuditLogger({
  dir: LOG_DIR,
  retentionMs: Number(process.env.GAVEL_LOG_RETENTION_MS || 24 * 60 * 60 * 1000),
  redactValues: [LLM_API_KEY],
})
const AI_ENGINE = createAIPlayerEngine({
  configFile: process.env.GAVEL_LLM_CONFIG || '',
  apiKey: LLM_API_KEY,
  baseUrl: process.env.GAVEL_LLM_BASE_URL || '',
  clientType: process.env.GAVEL_LLM_CLIENT_TYPE || 'openai_responses',
  providerName: process.env.GAVEL_LLM_PROVIDER || 'Gavel',
  modelIdentifier: process.env.GAVEL_LLM_MODEL || 'deepseek-flash',
  timeoutMs: Number(process.env.GAVEL_LLM_TIMEOUT_MS || 8_000),
  trace: (event, data) => AUDIT_LOG.flow({
    direction: 'internal',
    event: `ai.${event}`,
    category: 'ai_trace',
    playerId: data?.seatId || '',
    roomCode: data?.roomCode || '',
    payload: data,
    extra: {
      round: data?.round ?? null,
      seatName: data?.seatName ?? '',
      mode: data?.mode ?? '',
    },
  }),
})
const VENUE_RULES = {
  shell: { assetRequirement: 0, entryFee: 0 },
  coral: { assetRequirement: 1_000_000, entryFee: 5_000 },
  pearl: { assetRequirement: 5_000_000, entryFee: 20_000 },
}
const BUYOUT_MULTIPLIER = { 1: 2.0, 2: 1.6, 3: 1.3, 4: 1.1 }
const AI_NAMES = ['AI·临川', 'AI·栖夏', 'AI·白砾']
const MAX_SEAT_LOGS = 120

const QUALITY_META = new Map(REAL_GAME_DATA.QUALITY_META.map((item) => [item.key, item]))
const VENUES = REAL_GAME_DATA.VENUES
const ITEM_BY_NAME = new Map(REAL_GAME_DATA.ITEMS.map((item) => [item.name, item]))
const CHARACTERS = REAL_GAME_DATA.CHARACTERS
const CHARACTER_BY_INDEX = new Map(CHARACTERS.map((character) => [character.index, character]))
const INSTRUMENT_GROUPS = REAL_GAME_DATA.INSTRUMENT_GROUPS
const INSTRUMENT_GROUP_BY_NAME = new Map(INSTRUMENT_GROUPS.map((group) => [group.name, group]))
const INSTRUMENTS = new Map(REAL_GAME_DATA.INSTRUMENTS.map((instrument) => [instrument.name, instrument]))
const DEFAULT_INSTRUMENT_GROUP = INSTRUMENT_GROUPS.find((group) => group.name === '初级泛用仪器组')?.name ?? INSTRUMENT_GROUPS[0]?.name ?? null
const INITIAL_PROFILE_CURRENCY = 10_000_000
const DEFAULT_OWNED_GROUPS = DEFAULT_INSTRUMENT_GROUP ? [DEFAULT_INSTRUMENT_GROUP] : []

const rooms = new Map()
const sockets = new Map()
const profiles = new Map()
const accounts = new Map()
let profilePersistWarned = false
let storageBackupTimer = null

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function randomId(prefix = '') {
  return `${prefix}${randomBytes(8).toString('hex')}`
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min)
}

function pickWeighted(entries) {
  const total = entries.reduce((sum, entry) => sum + entry[1], 0)
  let roll = Math.random() * total
  for (const [key, weight] of entries) {
    roll -= weight
    if (roll <= 0) return key
  }
  return entries.at(-1)?.[0]
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString('en-US')
}

function recordAssetLedger(entry) {
  try {
    STORAGE.appendAssetLedger(entry)
  } catch (error) {
    console.warn('Asset ledger write failed:', error instanceof Error ? error.message : String(error))
  }
}

function hasUsableInstrumentGroup(profile, groupName) {
  return profile.ownedInstrumentGroups.includes(groupName)
    && (profile.instrumentInventory?.[groupName] ?? []).length > 0
}

function validateVenueEntry(profile, venueId) {
  const venue = VENUES[venueId]
  const rule = VENUE_RULES[venueId] ?? VENUE_RULES.shell
  if (profile.currency < rule.assetRequirement) {
    return {
      ok: false,
      message: `进入${venue?.name ?? '该会场'}需要至少 ${formatMoney(rule.assetRequirement)} 金贝铢资产。`,
    }
  }
  if (profile.currency < rule.entryFee) {
    return {
      ok: false,
      message: `入场费不足，需要 ${formatMoney(rule.entryFee)} 金贝铢。`,
    }
  }
  return { ok: true, entryFee: rule.entryFee }
}

function chargeVenueEntry(profile, venueId) {
  const entry = validateVenueEntry(profile, venueId)
  if (!entry.ok) return entry
  const rule = VENUE_RULES[venueId] ?? VENUE_RULES.shell
  const beforeCurrency = profile.currency
  profile.currency -= rule.entryFee
  profile.updatedAt = Date.now()
  return { ok: true, entryFee: rule.entryFee, beforeCurrency, afterCurrency: profile.currency }
}

function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  do {
    code = Array.from({ length: 6 }, () => alphabet[randInt(0, alphabet.length - 1)]).join('')
  } while (rooms.has(code))
  return code
}

function normalizeName(value, fallback = '无名买家') {
  const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 12)
  return name || fallback
}

function qualityMeta(quality) {
  return QUALITY_META.get(quality) ?? { key: quality, label: String(quality), color: '#8a8f98', order: 9 }
}

function actualItemPrice(item, doubling) {
  if (doubling?.purple && item.def.quality === 'purple') return item.def.price * 2
  if (doubling?.gold && item.def.quality === 'gold') return item.def.price * 2
  return item.def.price
}

function revealItemsForRoom(room) {
  return room.items.map((item) => ({
    ...item,
    def: {
      ...item.def,
      price: actualItemPrice(item, room.doubling),
    },
  }))
}

function boxActualTotal(room) {
  return room.items.reduce((sum, item) => sum + actualItemPrice(item, room.doubling), 0)
}

function humanSeats(room) {
  return room.seats.filter((seat) => !seat.isAI)
}

function findSeat(room, id) {
  return room.seats.find((seat) => seat.id === id)
}

function connectedHumans(room) {
  return room.seats.filter((seat) => !seat.isAI && seat.connected)
}

function roomLog(room, message) {
  room.logs.push(message)
  if (room.logs.length > MAX_SEAT_LOGS) room.logs.splice(0, room.logs.length - MAX_SEAT_LOGS)
  room.updatedAt = Date.now()
}

function clearRoundTimer(room) {
  if (room.timer) clearTimeout(room.timer)
  room.timer = null
}

function send(ws, payload) {
  const ctx = sockets.get(ws)
  AUDIT_LOG.flow({
    direction: 's2c',
    event: String(payload?.type || 'unknown'),
    playerId: ctx?.playerId || '',
    sessionId: ctx?.sessionId || '',
    roomCode: ctx?.roomCode || payload?.room?.code || '',
    payload,
  })
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload))
}

function sendError(ws, message) {
  const ctx = sockets.get(ws)
  const room = ctx?.roomCode ? rooms.get(ctx.roomCode) : null
  AUDIT_LOG.event('operation.error', {
    action: ctx?.lastAction || 'unknown',
    message,
    sessionId: ctx?.sessionId || '',
    playerId: ctx?.playerId || '',
    roomCode: ctx?.roomCode || '',
    round: room?.round ?? null,
    phase: room?.phase || '',
  })
  send(ws, { type: 'error', message })
}

/* ------------------------------------------------------------------ */
/* 玩家档案持久化                                                      */
/* ------------------------------------------------------------------ */

function normalizeHistoryRecord(record) {
  const items = Array.isArray(record?.items)
    ? record.items.map((item) => {
      const name = String(item?.name || '神秘藏品')
      const def = ITEM_BY_NAME.get(name)
      return {
        uid: String(item?.uid || ''),
        itemId: String(item?.itemId || def?.id || ''),
        name,
        image: item?.image || def?.image || null,
        quality: String(item?.quality || def?.quality || 'white'),
        qualityLabel: String(item?.qualityLabel || qualityMeta(item?.quality || def?.quality).label),
        category: String(item?.category || def?.category || '未知'),
        shape: String(item?.shape || def?.shape || ''),
        w: Math.max(1, Number(item?.w ?? def?.w) || 1),
        h: Math.max(1, Number(item?.h ?? def?.h) || 1),
        x: Number.isInteger(Number(item?.x)) ? Number(item.x) : undefined,
        y: Number.isInteger(Number(item?.y)) ? Number(item.y) : undefined,
        price: Number(item?.price ?? item?.realValue ?? 0) || 0,
      }
    })
    : []
  return {
    settlementId: String(record?.settlementId || ''),
    roomCode: String(record?.roomCode || ''),
    venueId: String(record?.venueId || 'shell'),
    venueName: String(record?.venueName || ''),
    boxType: String(record?.boxType || ''),
    finishedAt: Number(record?.finishedAt) || 0,
    round: Number(record?.round) || 0,
    isWinner: Boolean(record?.isWinner),
    finalPrice: record?.finalPrice === null || record?.finalPrice === undefined ? null : Number(record.finalPrice),
    realTotal: Number(record?.realTotal) || 0,
    profit: Number(record?.profit) || 0,
    dividend: Number(record?.dividend) || 0,
    items,
  }
}

function normalizeOwnedItem(item, exhibition = false) {
  if (!item || typeof item !== 'object') return null
  const name = String(item.name || '').slice(0, 80)
  const uid = String(item.uid || '').slice(0, 100)
  if (!name || !uid) return null
  const def = ITEM_BY_NAME.get(name)
  const quality = QUALITY_META.has(String(item.quality)) ? String(item.quality) : def?.quality || 'white'
  const width = Math.max(1, Math.min(EXHIBITION_COLS, Math.floor(Number(item.w ?? def?.w) || 1)))
  const height = Math.max(1, Math.min(BOX_MAX_ROWS, Math.floor(Number(item.h ?? def?.h) || 1)))
  const owned = {
    uid,
    itemId: String(item.itemId || def?.id || `cloud-${name}`).slice(0, 100),
    name,
    quality,
    category: String(item.category || def?.category || '未知').slice(0, 40),
    price: Math.max(0, Math.round(Number(item.price ?? def?.price) || 0)),
    shape: String(item.shape || def?.shape || `${width}x${height}`).slice(0, 20),
    w: width,
    h: height,
    cells: width * height,
    obtainedAt: Math.max(0, Number(item.obtainedAt) || Date.now()),
    source: item.source === 'multiplayer' ? 'multiplayer' : 'single',
    sourceSettlementId: item.sourceSettlementId
      ? String(item.sourceSettlementId).slice(0, 100)
      : undefined,
    sourceItemIndex: Number.isInteger(item.sourceItemIndex)
      ? Math.max(0, Number(item.sourceItemIndex))
      : undefined,
  }
  if (exhibition) {
    owned.x = Math.max(0, Math.min(EXHIBITION_COLS - width, Math.floor(Number(item.x) || 0)))
    owned.y = Math.max(0, Math.min(EXHIBITION_ROWS - height, Math.floor(Number(item.y) || 0)))
  }
  return owned
}

function emptyWarehouseState() {
  return {
    initialized: false,
    revision: 0,
    updatedAt: 0,
    inventory: [],
    exhibition: [],
    collectionBook: {},
    exhibitionPendingShells: 0,
    exhibitionCycleStartedAt: 0,
    exhibitionCycleRatePerHour: 0,
    exhibitionNextRatePerHour: null,
  }
}

function normalizeWarehouse(raw) {
  if (!raw || typeof raw !== 'object' || !raw.initialized) return emptyWarehouseState()
  const inventory = Array.isArray(raw.inventory)
    ? raw.inventory.slice(0, MAX_WAREHOUSE_ITEMS).map((item) => normalizeOwnedItem(item)).filter(Boolean)
    : []
  const exhibition = Array.isArray(raw.exhibition)
    ? raw.exhibition.slice(0, MAX_EXHIBITION_ITEMS).map((item) => normalizeOwnedItem(item, true)).filter(Boolean)
    : []
  const collectionBook = {}
  if (raw.collectionBook && typeof raw.collectionBook === 'object') {
    for (const [key, value] of Object.entries(raw.collectionBook).slice(0, MAX_WAREHOUSE_ITEMS)) {
      if (!value || typeof value !== 'object') continue
      const itemId = String(value.itemId || key).slice(0, 100)
      const name = String(value.name || '').slice(0, 80)
      if (!itemId || !name) continue
      collectionBook[itemId] = {
        itemId,
        name,
        quality: QUALITY_META.has(String(value.quality)) ? String(value.quality) : 'white',
        category: String(value.category || '未知').slice(0, 40),
        price: Math.max(0, Math.round(Number(value.price) || 0)),
        unlockedAt: Math.max(0, Number(value.unlockedAt) || Date.now()),
        count: Math.max(0, Math.floor(Number(value.count) || 0)),
      }
    }
  }
  return {
    initialized: true,
    revision: Math.max(0, Math.floor(Number(raw.revision) || 0)),
    updatedAt: Math.max(0, Number(raw.updatedAt) || Date.now()),
    inventory,
    exhibition,
    collectionBook,
    exhibitionPendingShells: Math.max(0, Number(raw.exhibitionPendingShells) || 0),
    exhibitionCycleStartedAt: Math.max(0, Number(raw.exhibitionCycleStartedAt) || 0),
    exhibitionCycleRatePerHour: Math.max(0, Number(raw.exhibitionCycleRatePerHour) || 0),
    exhibitionNextRatePerHour: raw.exhibitionNextRatePerHour === null
      ? null
      : Math.max(0, Number(raw.exhibitionNextRatePerHour) || 0),
  }
}

function normalizeProfile(raw, playerId) {
  const stats = raw?.stats && typeof raw.stats === 'object' ? raw.stats : {}
  const ownedInstrumentGroups = Array.isArray(raw?.ownedInstrumentGroups)
    ? [...new Set(raw.ownedInstrumentGroups.filter((name) => INSTRUMENT_GROUP_BY_NAME.has(name)))]
    : [...DEFAULT_OWNED_GROUPS]
  const savedInventory = raw?.instrumentInventory && typeof raw.instrumentInventory === 'object'
    ? raw.instrumentInventory
    : {}
  const instrumentInventory = {}
  for (const groupName of ownedInstrumentGroups) {
    const group = INSTRUMENT_GROUP_BY_NAME.get(groupName)
    if (!group) continue
    const saved = Array.isArray(savedInventory[groupName]) ? savedInventory[groupName] : null
    const remaining = saved
      ? [...new Set(saved.filter((name) => group.instruments.includes(name)))]
      : [...group.instruments]
    instrumentInventory[groupName] = remaining
  }
  return {
    playerId,
    name: String(raw?.name || '无名买家').slice(0, 12),
    createdAt: Number(raw?.createdAt) || Date.now(),
    updatedAt: Number(raw?.updatedAt) || Date.now(),
    stats: {
      games: Math.max(0, Number(stats.games) || 0),
      wins: Math.max(0, Number(stats.wins) || 0),
      totalProfit: Number(stats.totalProfit) || 0,
      bestProfit: Number(stats.bestProfit) || 0,
    },
    history: Array.isArray(raw?.history)
      ? raw.history.map(normalizeHistoryRecord).filter((record) => record.settlementId).slice(0, MAX_PROFILE_HISTORY)
      : [],
    currency: Math.max(0, Number(raw?.currency ?? INITIAL_PROFILE_CURRENCY) || 0),
    ownedInstrumentGroups,
    instrumentInventory,
    warehouse: normalizeWarehouse(raw?.warehouse),
  }
}

function loadProfiles() {
  try {
    const stored = STORAGE.loadProfiles()
    if (stored.length) {
      for (const profile of stored) profiles.set(profile.playerId, normalizeProfile(profile, profile.playerId))
      console.log(`Loaded ${profiles.size} player profiles from ${STORAGE.databaseFile}`)
      AUDIT_LOG.event('profiles.loaded', { count: profiles.size, source: 'sqlite' }, 'persistence')
      return
    }
    const parsed = JSON.parse(readFileSync(PROFILE_FILE, 'utf8'))
    const entries = parsed && typeof parsed === 'object' && parsed.players ? Object.entries(parsed.players) : []
    for (const [playerId, profile] of entries) {
      if (profile && typeof profile === 'object') profiles.set(playerId, normalizeProfile(profile, playerId))
    }
    if (profiles.size) STORAGE.importLegacyProfiles([...profiles.values()])
    console.log(`Migrated ${profiles.size} player profiles from ${PROFILE_FILE} to SQLite`)
    AUDIT_LOG.event('profiles.loaded', { count: profiles.size, source: 'legacy_json' }, 'persistence')
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('Profile load failed:', error instanceof Error ? error.message : String(error))
    AUDIT_LOG.event('profiles.load_failed', { error: error instanceof Error ? error.message : String(error) }, 'persistence')
  }
}

function persistProfiles() {
  try {
    STORAGE.saveProfiles([...profiles.values()])
    mkdirSync(DATA_DIR, { recursive: true })
    const payload = JSON.stringify({ version: 2, updatedAt: Date.now(), players: Object.fromEntries(profiles) })
    const tempFile = `${PROFILE_FILE}.tmp-${process.pid}`
    writeFileSync(tempFile, payload)
    renameSync(tempFile, PROFILE_FILE)
    AUDIT_LOG.event('profiles.persisted', {
      count: profiles.size,
      bytes: Buffer.byteLength(payload),
    }, 'persistence')
  } catch (error) {
    if (!profilePersistWarned) {
      profilePersistWarned = true
      console.warn('Profile persist failed:', error instanceof Error ? error.message : String(error))
    }
    AUDIT_LOG.event('profiles.persist_failed', {
      error: error instanceof Error ? error.message : String(error),
      count: profiles.size,
    }, 'persistence')
  }
}

/* ---------------- 账号 ---------------- */

function passwordHash(password, salt) {
  return scryptSync(password, salt, 32).toString('hex')
}

function accountInfo(account) {
  return {
    username: account.username,
    nickname: account.nickname,
    playerId: account.playerId,
    token: account.token,
    createdAt: account.createdAt,
    passwordChangedAt: account.passwordChangedAt || 0,
    mustChangePassword: Boolean(account.mustChangePassword),
  }
}

function findAccountByToken(token) {
  if (!token) return null
  for (const account of accounts.values()) {
    if (account.token === token && account.status !== 'disabled') return account
  }
  return null
}

function findAccountByPlayerId(playerId) {
  for (const account of accounts.values()) {
    if (account.playerId === playerId && account.status !== 'disabled') return account
  }
  return null
}

function markAccountSeen(account) {
  if (!account) return
  const now = Date.now()
  if (now - (Number(account.lastSeenAt) || 0) < 60_000) return
  account.lastSeenAt = now
  persistAccounts()
}

function loadAccounts() {
  try {
    const stored = STORAGE.loadAccounts()
    if (stored.length) {
      for (const account of stored) accounts.set(account.username.toLowerCase(), account)
      console.log(`Loaded ${accounts.size} accounts from ${STORAGE.databaseFile}`)
      AUDIT_LOG.event('accounts.loaded', { count: accounts.size, source: 'sqlite' }, 'persistence')
      return
    }
    const parsed = JSON.parse(readFileSync(ACCOUNT_FILE, 'utf8'))
    const entries = parsed && typeof parsed === 'object' && parsed.accounts ? Object.entries(parsed.accounts) : []
    for (const [key, account] of entries) {
      if (account && typeof account === 'object' && account.playerId && account.token) {
        accounts.set(key, {
          username: String(account.username || key),
          nickname: normalizeName(account.nickname, String(account.username || key)),
          playerId: String(account.playerId),
          salt: String(account.salt || ''),
          passwordHash: String(account.passwordHash || ''),
          token: String(account.token),
          createdAt: Number(account.createdAt) || Date.now(),
          lastLoginAt: Number(account.lastLoginAt) || 0,
          lastSeenAt: Number(account.lastSeenAt) || Number(account.lastLoginAt) || 0,
          status: account.status === 'disabled' ? 'disabled' : 'active',
          disabledAt: Number(account.disabledAt) || 0,
          disabledReason: String(account.disabledReason || ''),
          passwordChangedAt: Number(account.passwordChangedAt) || 0,
          mustChangePassword: Boolean(account.mustChangePassword),
        })
      }
    }
    if (accounts.size) STORAGE.importLegacyAccounts([...accounts.values()])
    console.log(`Migrated ${accounts.size} accounts from ${ACCOUNT_FILE} to SQLite`)
    AUDIT_LOG.event('accounts.loaded', { count: accounts.size, source: 'legacy_json' }, 'persistence')
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('Account load failed:', error instanceof Error ? error.message : String(error))
    AUDIT_LOG.event('accounts.load_failed', { error: error instanceof Error ? error.message : String(error) }, 'persistence')
  }
}

function persistAccounts() {
  try {
    STORAGE.saveAccounts([...accounts.values()])
    mkdirSync(DATA_DIR, { recursive: true })
    const payload = JSON.stringify({ version: 1, updatedAt: Date.now(), accounts: Object.fromEntries(accounts) })
    const tempFile = `${ACCOUNT_FILE}.tmp-${process.pid}`
    writeFileSync(tempFile, payload)
    renameSync(tempFile, ACCOUNT_FILE)
    AUDIT_LOG.event('accounts.persisted', {
      count: accounts.size,
      bytes: Buffer.byteLength(payload),
    }, 'persistence')
  } catch (error) {
    console.warn('Account persist failed:', error instanceof Error ? error.message : String(error))
    AUDIT_LOG.event('accounts.persist_failed', {
      error: error instanceof Error ? error.message : String(error),
      count: accounts.size,
    }, 'persistence')
  }
}

function attachAccountToSocket(ws, ctx, account) {
  ctx.authenticated = true
  ctx.playerId = account.playerId
  ctx.name = account.nickname
  markAccountSeen(account)
  const profile = getOrCreateProfile(account.playerId, account.nickname)
  profile.name = account.nickname
  persistProfiles()
  send(ws, { type: 'account', account: accountInfo(account) })
  send(ws, { type: 'profile', profile: profileSnapshot(profile) })
}

function handleRegisterAccount(ctx, ws, message) {
  if (ctx.roomCode) return sendError(ws, '请先离开房间再注册账号。')
  const username = String(message.username || '').trim()
  const password = String(message.password || '')
  const nickname = normalizeName(message.nickname, username)
  if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/.test(username)) {
    return sendError(ws, '账号需为 3-16 位中文、字母、数字或下划线。')
  }
  if (password.length < 6 || password.length > 64) return sendError(ws, '密码需为 6-64 位。')
  const key = username.toLowerCase()
  if (accounts.has(key)) return sendError(ws, '该账号已存在。')
  const salt = randomBytes(16).toString('hex')
  const account = {
    username,
    nickname,
    playerId: randomId('acc-'),
    salt,
    passwordHash: passwordHash(password, salt),
    token: randomBytes(24).toString('hex'),
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    lastSeenAt: Date.now(),
    status: 'active',
    disabledAt: 0,
    disabledReason: '',
    passwordChangedAt: Date.now(),
    mustChangePassword: false,
  }
  accounts.set(key, account)
  persistAccounts()
  attachAccountToSocket(ws, ctx, account)
  send(ws, { type: 'notice', message: `账号「${username}」注册成功。` })
}

function handleLoginAccount(ctx, ws, message) {
  if (ctx.roomCode) return sendError(ws, '请先离开房间再登录账号。')
  const username = String(message.username || '').trim()
  const password = String(message.password || '')
  const account = accounts.get(username.toLowerCase())
  if (!account) return sendError(ws, '账号或密码不正确。')
  if (account.status === 'disabled') return sendError(ws, '该账号已被停用，请联系管理员。')
  try {
    const attempt = Buffer.from(passwordHash(password, account.salt), 'hex')
    const expected = Buffer.from(account.passwordHash, 'hex')
    if (attempt.length !== expected.length || !timingSafeEqual(attempt, expected)) {
      return sendError(ws, '账号或密码不正确。')
    }
  } catch {
    return sendError(ws, '账号或密码不正确。')
  }
  account.lastLoginAt = Date.now()
  account.lastSeenAt = Date.now()
  persistAccounts()
  attachAccountToSocket(ws, ctx, account)
  send(ws, { type: 'notice', message: `已登录账号「${account.username}」。` })
}

function handleChangePassword(ctx, ws, message) {
  const account = accounts.get(String(ctx.name || '').toLowerCase())
    || [...accounts.values()].find((entry) => entry.playerId === ctx.playerId)
  if (!ctx.authenticated || !account) return sendError(ws, '请先登录账号。')
  try {
    const result = STORAGE.changePlayerPassword(
      account.playerId,
      String(message.currentPassword || ''),
      String(message.newPassword || ''),
    )
    accounts.set(result.after.username.toLowerCase(), result.after)
    persistAccounts()
    send(ws, { type: 'account', account: accountInfo(result.after) })
    send(ws, { type: 'notice', message: '密码已修改。' })
  } catch (error) {
    return sendError(ws, error instanceof Error ? error.message : '密码修改失败。')
  }
}

function warehouseAccountForContext(ctx) {
  const account = findAccountByPlayerId(ctx.playerId)
  return account?.status === 'disabled' ? null : account
}

function handleInitializeWarehouse(ctx, ws, message) {
  const account = warehouseAccountForContext(ctx)
  if (!account) return sendError(ws, '请先登录账号。')
  const profile = getOrCreateProfile(account.playerId, account.nickname)
  if (profile.warehouse.initialized) {
    sendProfileTo(account.playerId)
    return
  }
  profile.warehouse = normalizeWarehouse({
    ...message.warehouse,
    initialized: true,
    revision: 1,
    updatedAt: Date.now(),
  })
  recordAssetLedger({
    playerId: account.playerId,
    kind: 'warehouse_initialized',
    currencyDelta: 0,
    balanceBefore: profile.currency,
    balanceAfter: profile.currency,
    quantity: profile.warehouse.inventory.length,
    before: null,
    after: {
      revision: profile.warehouse.revision,
      inventory: profile.warehouse.inventory.length,
      exhibition: profile.warehouse.exhibition.length,
    },
    source: 'warehouse_sync',
    sourceId: account.playerId,
    operatorType: 'player',
    operatorId: account.playerId,
    operatorName: account.nickname,
    reason: '首次把本地仓库迁移到账号云存档',
    requestId: `warehouse-init:${account.playerId}:${Date.now()}:${randomId()}`,
  })
  persistProfiles()
  sendProfileTo(account.playerId)
  send(ws, { type: 'notice', message: '本地藏品仓库已迁移到账号云存档。' })
}

function handleSyncWarehouse(ctx, ws, message) {
  const account = warehouseAccountForContext(ctx)
  if (!account) return sendError(ws, '请先登录账号。')
  const profile = getOrCreateProfile(account.playerId, account.nickname)
  if (!profile.warehouse.initialized) {
    return handleInitializeWarehouse(ctx, ws, message)
  }
  const baseRevision = Math.max(0, Math.floor(Number(message.baseRevision) || 0))
  if (baseRevision !== profile.warehouse.revision) {
    sendProfileTo(account.playerId)
    return send(ws, { type: 'notice', message: '仓库已在其他设备更新，已载入最新云存档。' })
  }
  const beforeWarehouse = profile.warehouse
  profile.warehouse = normalizeWarehouse({
    ...message.warehouse,
    initialized: true,
    revision: profile.warehouse.revision + 1,
    updatedAt: Date.now(),
  })
  recordAssetLedger({
    playerId: account.playerId,
    kind: 'warehouse_sync',
    currencyDelta: 0,
    balanceBefore: profile.currency,
    balanceAfter: profile.currency,
    quantity: profile.warehouse.inventory.length,
    before: {
      revision: beforeWarehouse.revision,
      inventory: beforeWarehouse.inventory.length,
      exhibition: beforeWarehouse.exhibition.length,
    },
    after: {
      revision: profile.warehouse.revision,
      inventory: profile.warehouse.inventory.length,
      exhibition: profile.warehouse.exhibition.length,
    },
    source: 'warehouse_sync',
    sourceId: account.playerId,
    operatorType: 'player',
    operatorId: account.playerId,
    operatorName: account.nickname,
    reason: '玩家同步云仓库',
    requestId: `warehouse-sync:${account.playerId}:${profile.warehouse.revision}:${Date.now()}:${randomId()}`,
  })
  persistProfiles()
  sendProfileTo(account.playerId)
}

function handleRenameAccount(ctx, ws, message) {
  const account = findAccountByPlayerId(ctx.playerId)
  if (!account) return sendError(ws, '请先登录账号。')
  if (ctx.roomCode) return sendError(ws, '请先离开房间再修改昵称。')
  const nickname = normalizeName(message.nickname, '')
  if (!nickname) return sendError(ws, '昵称不能为空。')
  account.nickname = nickname
  persistAccounts()
  ctx.name = nickname
  const profile = getOrCreateProfile(account.playerId, nickname)
  profile.name = nickname
  persistProfiles()
  send(ws, { type: 'account', account: accountInfo(account) })
  send(ws, { type: 'profile', profile: profileSnapshot(profile) })
  send(ws, { type: 'notice', message: `昵称已改为「${nickname}」。` })
}

function getOrCreateProfile(playerId, name) {
  let profile = profiles.get(playerId)
  if (!profile) {
    profile = normalizeProfile({ name, createdAt: Date.now() }, playerId)
    profiles.set(playerId, profile)
  } else if (name && profile.name !== name) {
    profile.name = name
    profile.updatedAt = Date.now()
  }
  return profile
}

function profileSnapshot(profile) {
  return {
    playerId: profile.playerId,
    name: profile.name,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    stats: { ...profile.stats },
    currency: profile.currency,
    ownedInstrumentGroups: [...profile.ownedInstrumentGroups],
    instrumentInventory: Object.fromEntries(
      Object.entries(profile.instrumentInventory ?? {}).map(([name, instruments]) => [name, [...instruments]]),
    ),
    warehouse: structuredClone(profile.warehouse ?? emptyWarehouseState()),
    history: profile.history.map((record) => ({ ...record, items: record.items.map((item) => ({ ...item })) })),
  }
}

function sendProfileTo(playerId) {
  const profile = profiles.get(playerId)
  if (!profile) return
  for (const [ws, ctx] of sockets) {
    if (ctx.playerId === playerId) send(ws, { type: 'profile', profile: profileSnapshot(profile) })
  }
}

function sendToSeat(playerId, payload) {
  for (const [ws, ctx] of sockets) {
    if (ctx.playerId === playerId) send(ws, payload)
  }
}

/* ------------------------------------------------------------------ */
/* 知识（每个座位独立）                                                 */
/* ------------------------------------------------------------------ */

function initKnowledge(room) {
  room.knowledge = {}
  for (const seat of room.seats) {
    const map = {}
    for (const item of room.items) map[item.uid] = { quality: false, outline: false, category: false, full: false }
    room.knowledge[seat.id] = map
  }
}

function ensureQualityMarker(item, state) {
  if (!state?.quality || !item) return null
  const width = Math.max(1, item.def.w)
  const height = Math.max(1, item.def.h)
  const valid = Number.isInteger(state.markerX)
    && Number.isInteger(state.markerY)
    && state.markerX >= item.x
    && state.markerX < item.x + width
    && state.markerY >= item.y
    && state.markerY < item.y + height
  if (!valid) {
    state.markerX = item.x + randInt(0, width - 1)
    state.markerY = item.y + randInt(0, height - 1)
  }
  return { x: state.markerX, y: state.markerY }
}

function revealToSeats(room, seatIds, uids, kind) {
  for (const seatId of seatIds) {
    const map = room.knowledge[seatId]
    if (!map) continue
    for (const uid of uids) {
      const state = map[uid]
      if (!state) continue
      const item = room.items.find((entry) => entry.uid === uid)
      if (kind === 'quality') {
        state.quality = true
        ensureQualityMarker(item, state)
      }
      else if (kind === 'outline') state.outline = true
      else if (kind === 'category') state.category = true
      else if (kind === 'category+outline') {
        state.category = true
        state.outline = true
      }
      else if (kind === 'full') {
        state.full = true
        state.quality = true
        state.outline = true
        state.category = true
      }
    }
  }
}

function knowledgeOf(room, seatId, uid) {
  return room.knowledge?.[seatId]?.[uid] ?? { quality: false, outline: false, category: false, full: false }
}

/* ------------------------------------------------------------------ */
/* 拍卖师情报                                                          */
/* ------------------------------------------------------------------ */

const CLUE_COUNT_CHOICES = {
  random_quality: [2, 4, 6],
  random_outline: [4, 6, 8],
  random_full: [2, 3, 5],
}
const CLUE_STAT_FALLBACKS = [
  'color_count',
  'color_cells',
  'color_avg_value',
  'purple_gold_red_count',
  'total_count',
  'total_cells',
]

function clueWeightsFor(venueId) {
  const kinds = VENUES[venueId]?.clueKinds ?? {}
  const usable = Object.entries(kinds)
    .filter(([kind, count]) => count > 0 && kind !== 'other' && kind !== 'total_count' && kind !== 'total_cells')
  if (!usable.length) return [['random_quality', 1], ['color_count', 1], ['color_avg_value', 1]]
  return usable
}

function colorCount(room, quality) {
  return room.items.filter((item) => item.def.quality === quality).length
}

function colorCells(room, quality) {
  return room.items.filter((item) => item.def.quality === quality).reduce((sum, item) => sum + item.def.cells, 0)
}

function colorAvgValue(room, quality) {
  const items = room.items.filter((item) => item.def.quality === quality)
  if (!items.length) return 0
  const total = items.reduce((sum, item) => sum + actualItemPrice(item, room.doubling), 0)
  return Math.round(total / items.length)
}

function pickKnownQuality(room, predicate) {
  const qualities = [...new Set(room.items.map((item) => item.def.quality))].filter(predicate)
  return qualities.length ? qualities[randInt(0, qualities.length - 1)] : null
}

function randomUnknownItems(room, kind, count) {
  const allSeatIds = room.seats.map((seat) => seat.id)
  const candidates = room.items.filter((item) => allSeatIds.some((seatId) => {
    const state = knowledgeOf(room, seatId, item.uid)
    if (kind === 'quality') return !state.quality && !state.full
    if (kind === 'outline') return !state.outline && !state.full
    return !state.full
  }))
  const shuffled = candidates.slice()
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = randInt(0, i)
    const tmp = shuffled[i]
    shuffled[i] = shuffled[j]
    shuffled[j] = tmp
  }
  return shuffled.slice(0, Math.min(count, shuffled.length)).map((item) => item.uid)
}

function clueTypeAvailable(room, type) {
  if (type === 'random_quality' || type === 'random_outline' || type === 'random_full') {
    return randomUnknownItems(room, type.replace('random_', ''), 1).length > 0
  }
  return true
}

function unusedStatClueWeights(room) {
  const used = new Set(room.clues.map((clue) => clue.type))
  return CLUE_STAT_FALLBACKS
    .filter((type) => !used.has(type))
    .map((type) => [type, 1])
}

function drawAuctioneerClue(room, round) {
  const usedTypes = new Set(room.clues.map((clue) => clue.type))
  const availableWeights = clueWeightsFor(room.venueId)
    .filter(([type]) => !usedTypes.has(type) && clueTypeAvailable(room, type))
  const fallbackWeights = unusedStatClueWeights(room)
  const type = pickWeighted(
    availableWeights.length > 0
      ? availableWeights
      : fallbackWeights.length > 0
        ? fallbackWeights
        : [['total_count', 1]],
  )
  const seats = room.seats.map((seat) => seat.id)
  const clue = { id: randomId('clue-'), type, round, text: '', at: Date.now() }

  if (type === 'random_quality' || type === 'random_outline' || type === 'random_full') {
    const countOptions = CLUE_COUNT_CHOICES[type]
    const count = countOptions[randInt(0, countOptions.length - 1)]
    const uids = randomUnknownItems(room, type.replace('random_', ''), count)
    if (uids.length) {
      revealToSeats(room, seats, uids, type.replace('random_', ''))
      clue.targetUids = uids
      clue.count = uids.length
      clue.text = type === 'random_quality'
        ? `随机展示 ${uids.length} 件藏品的品质。`
        : type === 'random_outline'
          ? `随机展示 ${uids.length} 件藏品的轮廓。`
          : `随机展示 ${uids.length} 件藏品。`
      return clue
    }
    // 降级为尚未使用过的统计情报
    clue.type = unusedStatClueWeights(room).length > 0
      ? pickWeighted(unusedStatClueWeights(room))
      : 'total_count'
  }

  if (clue.type === 'color_count') {
    const quality = pickKnownQuality(room, (q) => q !== 'gold' && q !== 'red' && q !== 'red_special' && colorCount(room, q) > 0)
      ?? pickKnownQuality(room, (q) => colorCount(room, q) > 0)
    if (quality) {
      clue.quality = quality
      clue.count = colorCount(room, quality)
      clue.text = `${qualityMeta(quality).label} 总数量 ${clue.count}`
      return clue
    }
  }

  if (clue.type === 'color_cells') {
    const quality = pickKnownQuality(room, (q) => q !== 'red' && q !== 'red_special' && colorCount(room, q) > 0)
      ?? pickKnownQuality(room, (q) => colorCount(room, q) > 0)
    if (quality) {
      clue.quality = quality
      clue.value = colorCells(room, quality)
      clue.text = `${qualityMeta(quality).label} 所占格数 ${clue.value}`
      return clue
    }
  }

  if (clue.type === 'color_avg_value') {
    const quality = pickKnownQuality(room, (q) => q !== 'red' && q !== 'red_special' && colorCount(room, q) > 0)
      ?? pickKnownQuality(room, (q) => colorCount(room, q) > 0)
    if (quality) {
      clue.quality = quality
      clue.value = colorAvgValue(room, quality)
      clue.text = `${qualityMeta(quality).label} 平均价值 ${formatMoney(clue.value)}`
      return clue
    }
  }

  if (clue.type === 'purple_gold_red_count') {
    const count = room.items.filter((item) => ['purple', 'gold', 'red', 'red_special'].includes(item.def.quality)).length
    clue.count = count
    clue.value = count
    clue.text = `紫金红 总件数 ${count}`
    return clue
  }

  // 兜底：总件数
  clue.type = 'total_count'
  clue.count = room.items.length
  clue.value = room.items.length
  clue.text = `本局藏品总件数 ${clue.count}`
  return clue
}

/* ------------------------------------------------------------------ */
/* 快照                                                                */
/* ------------------------------------------------------------------ */

function minBidForSeat(room, seat) {
  if (room.round === 6 && Array.isArray(room.tieBreakSeatIds) && room.tieBreakSeatIds.includes(seat.id)) {
    return Math.max(MIN_BID, seat.round5Bid ?? 0)
  }
  return MIN_BID
}

function clampBidForSeat(room, seat, amount) {
  const minimum = minBidForSeat(room, seat)
  const value = Number(amount)
  if (!Number.isFinite(value)) return minimum
  return Math.min(MAX_BID, Math.max(minimum, Math.round(value)))
}

function snapshotItem(room, item, viewerId) {
  const state = knowledgeOf(room, viewerId, item.uid)
  if (!state.quality && !state.outline && !state.category && !state.full) return null
  const knowQuality = state.quality || state.full
  const knowOutline = state.outline || state.full
  const knowCategory = state.category || state.full
  const marker = knowQuality && !knowOutline ? ensureQualityMarker(item, state) : null
  const meta = qualityMeta(item.def.quality)
  return {
    uid: item.uid,
    x: item.x,
    y: item.y,
    w: knowOutline ? item.def.w : 1,
    h: knowOutline ? item.def.h : 1,
    knowledge: {
      quality: knowQuality,
      outline: knowOutline,
      category: knowCategory,
      full: state.full,
      ...(marker ? { markerX: marker.x, markerY: marker.y } : {}),
    },
    quality: knowQuality ? item.def.quality : null,
    qualityLabel: knowQuality ? meta.label : null,
    color: knowQuality ? meta.color : null,
    name: state.full ? item.def.name : null,
    category: knowCategory ? item.def.category : null,
    price: state.full ? actualItemPrice(item, room.doubling) : null,
  }
}

/** 座位各回合的出价/仪器记录（出价和仪器都等价格揭示后再公开） */
function publicSeatRounds(room, seat) {
  const dark = room.specialRule === '天黑了' && room.status === 'playing'
  const rounds = []
  for (const entry of seat.roundHistory ?? []) {
    const revealed = entry.round < room.round || room.status === 'finished' || room.phase === 'revealing'
    if (revealed) {
      const roundBids = room.roundHistory.find((record) => record.round === entry.round)?.bids
        ?? (entry.round === room.round ? room.lastRoundBids : null)
      const ranks = dark ? computeBidRanks(roundBids ?? {}) : {}
      rounds.push({
        round: entry.round,
        bid: dark ? null : entry.bid,
        rank: dark ? ranks[seat.id] ?? null : null,
        passed: Boolean(entry.passed),
        instrument: entry.instrument ?? null,
      })
    }
  }
  return rounds.sort((a, b) => a.round - b.round)
}

function roomSnapshot(room, viewerId) {
  const me = findSeat(room, viewerId)
  const items = []
  for (const item of room.items) {
    const snapshot = snapshotItem(room, item, viewerId)
    if (snapshot) items.push(snapshot)
  }
  // 「天黑了」：对局进行中隐藏所有出价金额，只下发名次；结束后全部公开。
  const darkPlaying = room.specialRule === '天黑了' && room.status === 'playing'
  const actualBids = room.lastRoundBids ?? {}
  const ranks = computeBidRanks(actualBids)
  const visibleBids = {}
  for (const [seatId, amount] of Object.entries(actualBids)) {
    visibleBids[seatId] = darkPlaying ? null : amount
  }
  const myLastBid = me && typeof actualBids[me.id] === 'number' ? actualBids[me.id] : null
  return {
    code: room.code,
    venueId: room.venueId,
    venueName: VENUES[room.venueId]?.name ?? room.venueId,
    status: room.status,
    phase: room.phase,
    hostId: room.hostId,
    round: room.round,
    deadline: room.deadline,
    tieBreakSeatIds: Array.isArray(room.tieBreakSeatIds) ? [...room.tieBreakSeatIds] : null,
    boxType: room.boxType,
    boxRows: room.rows,
    boxItemCount: null,
    specialRule: room.specialRule,
    shining: room.shining,
    doubling: { ...room.doubling },
    items,
    clues: room.clues.map((clue) => ({ ...clue })),
    lastRoundBids: visibleBids,
    /** 本人上一回合出价；「天黑了」下仍可见自己的金额。 */
    myLastBid,
    lastRoundRanks: darkPlaying ? { ...ranks } : {},
    darkBids: darkPlaying,
    minBid: me && me.active ? minBidForSeat(room, me) : null,
    mySeatId: viewerId,
    seats: room.seats.map((seat) => {
      const character = CHARACTER_BY_INDEX.get(seat.characterIndex)
      return {
        id: seat.id,
        name: seat.name,
        isAI: seat.isAI,
        connected: seat.connected,
        isHost: seat.id === room.hostId,
        active: seat.active,
        submitted: seat.submittedRound === room.round,
        bid: visibleBids[seat.id] ?? null,
        bidRank: darkPlaying ? ranks[seat.id] ?? null : null,
        isYou: seat.id === viewerId,
        characterIndex: seat.characterIndex ?? null,
        characterName: character?.name ?? null,
        characterSkill: character?.skill ?? null,
        instrumentGroup: seat.instrumentGroup ?? null,
        ready: Boolean(seat.ready),
        returnedToRoom: Boolean(seat.returnedToRoom),
        rounds: publicSeatRounds(room, seat),
      }
    }),
    myReturnedToRoom: Boolean(me?.returnedToRoom),
    myCharacter: (() => {
      const character = me ? CHARACTER_BY_INDEX.get(me.characterIndex) : null
      return character
        ? { index: character.index, name: character.name, skill: character.skill, effect: character.effect }
        : null
    })(),
    myInstrumentGroup: (() => {
      const group = me?.instrumentGroup ? INSTRUMENT_GROUP_BY_NAME.get(me.instrumentGroup) : null
      return group ? { name: group.name, tier: group.tier, price: group.price, instruments: [...group.instruments] } : null
    })(),
    availableInstruments: me && !me.isAI ? [...(me.availableInstruments ?? [])] : [],
    usedInstrumentThisRound: Boolean(me?.usedInstrumentThisRound),
    canUseInstrument: Boolean(
      me
      && !me.isAI
      && room.status === 'playing'
      && room.phase === 'accepting'
      && me.active
      && !me.usedInstrumentThisRound
      && (me.availableInstruments?.length ?? 0) > 0,
    ),
    winnerId: room.winnerId,
    winnerName: room.winnerName,
    finalPrice: room.finalPrice,
    realTotal: room.status === 'finished' ? boxActualTotal(room) : null,
    result: room.result,
    logs: room.logs.slice(-80),
  }
}

const SNAPSHOT_WIDTH = 10
const SNAPSHOT_EMPTY = 255

function fillSnapshotRect(grid, rows, x, y, width, height, value) {
  for (let row = Math.max(0, y); row < Math.min(rows, y + height); row += 1) {
    for (let column = Math.max(0, x); column < Math.min(SNAPSHOT_WIDTH, x + width); column += 1) {
      grid[row * SNAPSHOT_WIDTH + column] = value
    }
  }
}

function compactRoomSnapshot(room, eventName) {
  const rows = Math.max(0, Number(room.rows) || 0)
  const grid = Buffer.alloc(rows * SNAPSHOT_WIDTH, SNAPSHOT_EMPTY)
  const dictionary = room.items.map((item, index) => {
    if (index <= SNAPSHOT_EMPTY) {
      fillSnapshotRect(
        grid,
        rows,
        item.x,
        item.y,
        Math.max(1, item.def.w),
        Math.max(1, item.def.h),
        index,
      )
    }
    return {
      index,
      uid: item.uid,
      x: item.x,
      y: item.y,
      w: item.def.w,
      h: item.def.h,
      name: item.def.name,
      quality: item.def.quality,
      category: item.def.category,
      basePrice: item.def.price,
      price: actualItemPrice(item, room.doubling),
    }
  })
  const viewers = room.seats.map((seat) => {
    const knowledge = room.knowledge?.[seat.id] ?? {}
    const visibleGrid = Buffer.alloc(rows * SNAPSHOT_WIDTH, SNAPSHOT_EMPTY)
    const items = []
    for (let index = 0; index < room.items.length; index += 1) {
      const item = room.items[index]
      const state = knowledge[item.uid] ?? {}
      if (!state.quality && !state.outline && !state.category && !state.full) continue
      const knowQuality = Boolean(state.quality || state.full)
      const knowOutline = Boolean(state.outline || state.full)
      const marker = knowQuality && !knowOutline ? ensureQualityMarker(item, state) : null
      if (knowOutline) {
        fillSnapshotRect(
          visibleGrid,
          rows,
          item.x,
          item.y,
          Math.max(1, item.def.w),
          Math.max(1, item.def.h),
          index,
        )
      } else if (marker) {
        fillSnapshotRect(visibleGrid, rows, marker.x, marker.y, 1, 1, index)
      }
      items.push({
        index,
        quality: knowQuality,
        outline: knowOutline,
        category: Boolean(state.category || state.full),
        full: Boolean(state.full),
        ...(marker ? { markerX: marker.x, markerY: marker.y } : {}),
      })
    }
    return {
      seatId: seat.id,
      seatName: seat.name,
      isAI: Boolean(seat.isAI),
      gridEncoding: 'base64-uint8-row-major; 255=unknown; n=dictionary[index]',
      grid: visibleGrid.toString('base64'),
      items,
    }
  })
  return {
    schema: 'gavel-box-snapshot-v1',
    event: eventName,
    roomCode: room.code,
    venueId: room.venueId,
    status: room.status,
    phase: room.phase,
    round: room.round,
    boxType: room.boxType,
    specialRule: room.specialRule,
    shining: room.shining,
    doubling: { ...room.doubling },
    width: SNAPSHOT_WIDTH,
    rows,
    totalCells: room.totalCells,
    itemCount: room.items.length,
    gridEncoding: 'base64-uint8-row-major; 255=empty; n=dictionary[index]',
    grid: grid.toString('base64'),
    dictionary,
    clues: room.clues.map((clue) => ({ ...clue })),
    bids: {
      current: { ...(room.roundBids ?? {}) },
      last: { ...(room.lastRoundBids ?? {}) },
    },
    seats: room.seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      isAI: Boolean(seat.isAI),
      active: Boolean(seat.active),
      submittedRound: seat.submittedRound,
      roundBid: seat.roundBid,
      characterIndex: seat.characterIndex ?? null,
      instrumentGroup: seat.instrumentGroup ?? null,
      availableInstruments: [...(seat.availableInstruments ?? [])],
    })),
    viewers,
  }
}

function logRoomSnapshot(room, eventName = 'room_broadcast') {
  if (!room || !room.items?.length) return
  try {
    AUDIT_LOG.flow({
      direction: 'internal',
      category: 'snapshot',
      event: eventName,
      roomCode: room.code,
      payload: compactRoomSnapshot(room, eventName),
      extra: {
        round: room.round,
        phase: room.phase,
        status: room.status,
      },
    })
  } catch (error) {
    console.warn('Room snapshot log failed:', error instanceof Error ? error.message : String(error))
  }
}

function broadcastRoom(room) {
  logRoomSnapshot(room)
  for (const [ws, ctx] of sockets) {
    if (ctx.roomCode === room.code) send(ws, { type: 'room_state', room: roomSnapshot(room, ctx.playerId) })
  }
}

/** 「天黑了」：按出价金额计算名次（1=最高；同价并列，竞赛排名 1,1,3…） */
function computeBidRanks(bids) {
  const entries = Object.entries(bids ?? {})
    .filter(([, amount]) => typeof amount === 'number' && amount >= 0)
    .sort((a, b) => b[1] - a[1])
  const ranks = {}
  let previousAmount = null
  let previousRank = 0
  entries.forEach(([seatId, amount], index) => {
    if (previousAmount !== null && amount === previousAmount) ranks[seatId] = previousRank
    else {
      ranks[seatId] = index + 1
      previousRank = index + 1
      previousAmount = amount
    }
  })
  return ranks
}

function roomSummary(room) {
  return {
    code: room.code,
    venueId: room.venueId,
    venueName: VENUES[room.venueId]?.name ?? room.venueId,
    humans: humanSeats(room).length,
    seats: room.seats.length,
    hostName: room.seats.find((seat) => seat.id === room.hostId)?.name || '—',
    boxType: room.boxType,
    status: room.status,
    createdAt: room.createdAt,
  }
}

function broadcastLobby() {
  const openRooms = [...rooms.values()]
    .filter((room) => room.status === 'waiting' && humanSeats(room).length < MAX_SEATS)
    .map(roomSummary)
    .sort((a, b) => b.createdAt - a.createdAt)
  for (const [ws, ctx] of sockets) {
    if (!ctx.roomCode) send(ws, { type: 'room_list', rooms: openRooms })
  }
}

/* ------------------------------------------------------------------ */
/* 房间/回合                                                           */
/* ------------------------------------------------------------------ */

function makeHumanSeat(playerId, name) {
  return {
    id: playerId,
    name,
    isAI: false,
    connected: true,
    isHost: false,
    active: true,
    submittedRound: 0,
    roundBid: null,
    round5Bid: null,
    lastBid: 0,
    characterIndex: null,
    instrumentGroup: null,
    availableInstruments: [],
    usedInstruments: [],
    usedInstrumentThisRound: false,
    skillMemory: {},
    ready: false,
    returnedToRoom: false,
    roundHistory: [],
  }
}

function makeAiSeat(room, index) {
  const instrumentGroup = chooseAIInstrumentGroup(room.venueId, index, INSTRUMENT_GROUPS)
    ?? DEFAULT_INSTRUMENT_GROUP
  return {
    id: randomId('ai-'),
    name: AI_NAMES[index % AI_NAMES.length],
    isAI: true,
    connected: true,
    isHost: false,
    active: true,
    submittedRound: 0,
    roundBid: null,
    round5Bid: null,
    lastBid: 0,
    characterIndex: randInt(1, CHARACTERS.length),
    instrumentGroup,
    availableInstruments: [],
    usedInstruments: [],
    usedInstrumentThisRound: false,
    skillMemory: {},
    roundHistory: [],
    aiState: {
      lastMode: 'serious',
      riskFactor: randomBetween(0.78, 1.32),
      privateIntel: [],
      decision: null,
      decisionRound: 0,
      decisionPromise: null,
    },
  }
}

function attachSeat(room, seat) {
  seat.connected = true
  room.emptySince = null
  room.updatedAt = Date.now()
}

function assignHost(room) {
  const current = findSeat(room, room.hostId)
  if (current?.connected) return
  const next = room.seats.find((seat) => !seat.isAI && seat.connected)
  if (next) room.hostId = next.id
  for (const seat of room.seats) seat.isHost = seat.id === room.hostId
}

function startRoom(room) {
  const box = generateRealBox({ venue: room.venueId })
  const validation = validateRealBox(box)
  if (!validation.ok) {
    roomLog(room, `箱子生成失败：${validation.errors.join('；')}`)
    return { ok: false, message: `箱子生成失败：${validation.errors.join('；')}` }
  }
  const gameId = randomId('game-')
  room.gameId = gameId
  const humanEntryFees = []
  for (const seat of humanSeats(room)) {
    const profile = getOrCreateProfile(seat.id, seat.name)
    const entry = validateVenueEntry(profile, room.venueId)
    if (!entry.ok) {
      return { ok: false, message: `${seat.name}：${entry.message}` }
    }
    humanEntryFees.push({ seat, profile, entryFee: entry.entryFee })
  }
  let charged = false
  for (const { seat, profile } of humanEntryFees) {
    const entry = chargeVenueEntry(profile, room.venueId)
    if (!entry.ok) return entry
    if (entry.entryFee > 0) {
      charged = true
      recordAssetLedger({
        playerId: seat.id,
        kind: 'venue_entry_fee',
        currencyDelta: -entry.entryFee,
        balanceBefore: entry.beforeCurrency,
        balanceAfter: entry.afterCurrency,
        source: 'game',
        sourceId: room.code,
        operatorType: 'system',
        reason: `进入${VENUES[room.venueId]?.name || room.venueId}入场费`,
        requestId: `entry:${room.code}:${gameId}:${seat.id}`,
      })
    }
  }
  if (charged) {
    persistProfiles()
    for (const { seat } of humanEntryFees) sendProfileTo(seat.id)
  }
  room.items = box.items
  room.boxType = box.boxType
  // 对局箱体高度固定为 25 行，避免玩家通过棋盘边界反推实际占用行数。
  room.rows = BOX_MAX_ROWS
  room.totalCells = box.totalCells
  room.doubling = box.doubling
  room.specialRule = box.specialRule
  room.shining = box.shining
  room.status = 'playing'
  room.phase = 'lobby'
  room.round = 0
  for (const seat of room.seats) seat.ready = false
  room.winnerId = null
  room.winnerName = null
  room.finalPrice = null
  room.result = null
  room.tieBreakSeatIds = null
  room.lastRoundBids = {}
  room.roundHistory = []
  room.clues = []
  room.logs = []
  while (room.seats.length < MAX_SEATS) room.seats.push(makeAiSeat(room, room.seats.length))

  initKnowledge(room)
  for (const seat of room.seats) {
    seat.active = true
    seat.roundBid = null
    seat.round5Bid = null
    seat.submittedRound = 0
    seat.lastBid = 0
    if (!seat.characterIndex || !CHARACTER_BY_INDEX.has(seat.characterIndex)) {
      seat.characterIndex = randInt(1, CHARACTERS.length)
    }
    if (seat.isAI) {
      if (!seat.instrumentGroup || !INSTRUMENT_GROUP_BY_NAME.has(seat.instrumentGroup)) {
        seat.instrumentGroup = DEFAULT_INSTRUMENT_GROUP
      }
      const group = INSTRUMENT_GROUP_BY_NAME.get(seat.instrumentGroup)
      seat.availableInstruments = [...(group?.instruments ?? [])]
    } else {
      const profile = getOrCreateProfile(seat.id, seat.name)
      if (!seat.instrumentGroup || !hasUsableInstrumentGroup(profile, seat.instrumentGroup)) {
        seat.instrumentGroup = null
        seat.availableInstruments = []
      } else {
        seat.availableInstruments = [...(profile.instrumentInventory?.[seat.instrumentGroup] ?? [])]
      }
    }
    seat.usedInstruments = []
    seat.usedInstrumentThisRound = false
    seat.skillMemory = {}
    seat.roundHistory = []
  }
  const characterNames = room.seats.map((seat) => `${seat.name}：${CHARACTER_BY_INDEX.get(seat.characterIndex)?.name ?? '—'}`)
  roomLog(room, `角色分配：${characterNames.join('、')}。`)
  roomLog(room, `房间已满员：${room.seats.filter((seat) => seat.isAI).length} 名机器人补位。`)
  roomLog(room, `${box.boxType}：共 ${box.items.length} 件藏品、${box.totalCells} 格。`)
  if (box.specialRule) roomLog(room, `本局特殊规则：${box.specialRule}。`)
  if (box.shining) roomLog(room, '本局【闪耀之心】：所有 1×1 藏品化为珠宝类。')
  if (box.doubling.purple) roomLog(room, '本局【紫翻倍】：紫色藏品价值 ×2。')
  if (box.doubling.gold) roomLog(room, '本局【金翻倍】：金色藏品价值 ×2。')
  startRound(room, 1)
  return { ok: true }
}

function previousBidRankForSeat(room, seat, round) {
  if (round <= 1) return null
  const previousRound = round - 1
  const record = (room.roundHistory ?? []).find((entry) => entry.round === previousRound)
  const bids = record?.bids ?? room.lastRoundBids ?? {}
  const rawOwnBid = bids?.[seat.id]
  const ownBid = typeof rawOwnBid === 'number' && Number.isFinite(rawOwnBid) ? rawOwnBid : null
  if (ownBid === null || ownBid < 0) return null
  const amounts = [...new Set(
    Object.values(bids)
      .filter((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0),
  )].sort((a, b) => b - a)
  const rank = amounts.indexOf(ownBid)
  return rank >= 0 ? rank + 1 : null
}

function previousBidWasHighestForSeat(room, seat, round) {
  return previousBidRankForSeat(room, seat, round) === 1
}

function startRound(room, round) {
  clearRoundTimer(room)
  room.round = round
  room.phase = 'accepting'
  room.deadline = Date.now() + ROUND_TIMEOUT_MS
  room.roundBids = {}
  const revealItems = revealItemsForRoom(room)
  // 保留上一回合公开出价（lastRoundBids），供 UI 显示「上一回合最高价/席位出价」；startRoom 会初始化。
  for (const seat of room.seats) {
    seat.submittedRound = 0
    seat.roundBid = null
    if (seat.isAI && seat.aiState) {
      seat.aiState.decision = null
      seat.aiState.decisionRound = 0
      seat.aiState.decisionPromise = null
    }
  }
  if (round === 6) {
    const eligible = room.tieBreakSeatIds ?? []
    for (const seat of room.seats) {
      if (!eligible.includes(seat.id)) seat.active = false
    }
    const names = room.seats.filter((seat) => eligible.includes(seat.id)).map((seat) => seat.name).join('、')
    roomLog(room, `第 6 回合加赛：仅第 5 回合并列的 ${names} 可再次出价（不得低于各自第 5 回合出价）。`)
  }
  roomLog(room, `第 ${round} 回合开始，请在 ${Math.floor(ROUND_TIMEOUT_MS / 1000)} 秒内出价或弃权。`)

  if (round === 1 || round === 3) {
    const clue = drawAuctioneerClue(room, round)
    room.clues.push(clue)
    roomLog(room, `【拍卖师情报】${clue.text}`)
    // 先让客户端拿到拍卖师情报，再发送本回合角色技能揭示。
    broadcastRoom(room)
  }

  // 每回合重置仪器使用 + 触发角色技能；AI 再根据回合选择并使用仪器
  for (const seat of room.seats) {
    seat.usedInstrumentThisRound = false
    if (!seat.active) continue
    const character = CHARACTER_BY_INDEX.get(seat.characterIndex)
    if (!character) continue
    const result = applyCharacterSkillsForRound(
      revealItems,
      room.knowledge[seat.id] ?? {},
      character.index,
      round,
      seat.skillMemory ?? {},
      undefined,
      {
        previousBidRank: previousBidRankForSeat(room, seat, round),
        previousBidWasHighest: previousBidWasHighestForSeat(room, seat, round),
        otherKnowledge: room.knowledge,
        selfSeatId: seat.id,
      },
    )
    room.knowledge[seat.id] = result.knowledge
    seat.skillMemory = result.memory ?? {}
    if (result.messages?.length) {
      if (seat.isAI) {
        seat.aiState.privateIntel.push(...result.messages)
      } else {
        for (const message of result.messages) sendToSeat(seat.id, { type: 'reveal', kind: 'skill', message })
        roomLog(room, `${seat.name} 的角色技能「${character.skill}」触发。`)
      }
    }
    if (seat.isAI && !seat.usedInstrumentThisRound) {
      const instrumentName = chooseAIInstrument(seat.availableInstruments, round)
      if (instrumentName) {
        const instrumentResult = applyInstrumentToKnowledge(
          revealItems,
          room.knowledge[seat.id] ?? {},
          instrumentName,
        )
        room.knowledge[seat.id] = instrumentResult.knowledge
        seat.availableInstruments = (seat.availableInstruments ?? []).filter((name) => name !== instrumentName)
        seat.usedInstruments.push(instrumentName)
        seat.usedInstrumentThisRound = true
        let roundEntry = seat.roundHistory.find((entry) => entry.round === round)
        if (!roundEntry) {
          roundEntry = { round, bid: null, passed: false, instrument: null }
          seat.roundHistory.push(roundEntry)
        }
        roundEntry.instrument = instrumentName
        seat.aiState.privateIntel.push(instrumentResult.message)
        if (seat.aiState.privateIntel.length > 20) {
          seat.aiState.privateIntel.splice(0, seat.aiState.privateIntel.length - 20)
        }
      }
    }
  }

  const token = ++room.roundToken
  room.timer = setTimeout(() => {
    if (room.status !== 'playing' || room.phase !== 'accepting' || room.roundToken !== token) return
    for (const seat of room.seats) {
      if (!seat.isAI && seat.active && seat.submittedRound !== room.round) {
        seat.active = false
        seat.submittedRound = room.round
        roomLog(room, `${seat.name} 超时未操作，自动弃权。`)
      }
    }
    scheduleResolveRound(room, 0)
  }, ROUND_TIMEOUT_MS)

  // 没有可出价的真人（都已弃权/离场）时，直接让 AI 快速结算，不再等待 35 秒倒计时
  const hasActiveHuman = room.seats.some((seat) => !seat.isAI && seat.active)
  if (!hasActiveHuman) {
    clearTimeout(room.timer)
    room.timer = setTimeout(() => {
      if (room.status !== 'playing' || room.phase !== 'accepting' || room.roundToken !== token) return
      scheduleResolveRound(room, 0)
    }, 250)
  }
  logRoomSnapshot(room, 'round_start')
  broadcastRoom(room)
  primeAIDecisions(room, round)
}

function knowledgeSummary(knowledge) {
  const states = Object.values(knowledge ?? {})
  return {
    full: states.filter((state) => state.full).length,
    outline: states.filter((state) => state.outline && !state.full).length,
    quality: states.filter((state) => state.quality && !state.outline && !state.full).length,
    category: states.filter((state) => state.category && !state.quality && !state.outline && !state.full).length,
  }
}

async function decideAISeat(room, seat, round) {
  const knowledge = room.knowledge[seat.id] ?? {}
  const valuation = summarizeAIValuation(
    room.items,
    knowledge,
    REAL_GAME_DATA.ITEMS,
    room.doubling,
    room.rows,
  )
  const character = CHARACTER_BY_INDEX.get(seat.characterIndex)
  const venueAverage = VENUES[room.venueId]?.avgValue ?? 0
  const darkRule = room.specialRule === '天黑了'
  const visibleLastBids = darkRule ? {} : room.lastRoundBids ?? {}
  const lastTop = Object.values(visibleLastBids)
    .filter((amount) => typeof amount === 'number' && amount >= 0)
    .reduce((max, amount) => Math.max(max, amount), 0)
  const roundFloor = minBidForSeat(room, seat)
  const mode = chooseAIMode(seat.aiState.lastMode, round)
  seat.aiState.lastMode = mode
  const anchor = Math.max(MIN_BID, valuation.value, venueAnchorForRound(venueAverage, round))
  const fallback = fallbackAIDecision({
    mode,
    estimate: valuation.value,
    venueAverage,
    round,
    riskFactor: seat.aiState.riskFactor,
    lastTop: lastTop || null,
    roundFloor,
  })
  const context = {
    venue: {
      name: VENUES[room.venueId]?.name ?? room.venueId,
      tier: VENUES[room.venueId]?.tier ?? '',
      historicalAverageValue: venueAverage,
    },
    round,
    box: {
      type: room.boxType,
      specialRule: room.specialRule,
      doubling: { ...room.doubling },
    },
    self: {
      name: seat.name,
      character: character
        ? { name: character.name, skill: character.skill, effect: character.effect }
        : null,
      instrumentGroup: seat.instrumentGroup,
      remainingInstruments: (seat.availableInstruments ?? []).map((name) => ({
        name,
        effect: INSTRUMENTS.get(name)?.effect ?? '',
      })),
    },
    auctioneerClues: room.clues.map((clue) => clue.text),
    privateReveals: (seat.aiState.privateIntel ?? []).slice(-12),
    knowledge: {
      ...knowledgeSummary(knowledge),
      lowerBoundValue: valuation.value,
      fullyKnownItems: valuation.knownNames,
    },
    bidding: {
      minimum: roundFloor,
      previousTop: lastTop || null,
      previousOwnBid: darkRule ? null : visibleLastBids[seat.id] ?? null,
      activeSeats: room.seats.filter((entry) => entry.active).length,
      mode,
      roundAnchor: Math.round(anchor),
    },
    riskProfile: {
      aggression: Number(seat.aiState.riskFactor.toFixed(2)),
      note: '像真人一样会有情绪和误判：允许压价、试探、跟风、冲动高估，也可能临时放弃。',
    },
  }
  const decision = await AI_ENGINE.decide({
    mode,
    round,
    context,
    fallback,
    anchor,
    floor: roundFloor,
    aggression: seat.aiState.riskFactor,
    traceContext: {
      roomCode: room.code,
      seatId: seat.id,
      seatName: seat.name,
    },
  })
  seat.aiState.lastEstimate = valuation.value
  return decision
}

function isCurrentAIDecision(room, seat, round) {
  return room.status === 'playing'
    && room.round === round
    && seat.active
    && seat.aiState?.decisionRound === round
}

function ensureAIDecision(room, seat, round) {
  const state = seat.aiState
  if (state.decisionRound === round && state.decision) return Promise.resolve(state.decision)
  if (state.decisionRound === round && state.decisionPromise) return state.decisionPromise

  state.decisionRound = round
  state.decision = null
  const promise = (async () => {
    await delay(chooseAIThinkDelay(round))
    if (!isCurrentAIDecision(room, seat, round)) return null
    try {
      const decision = await decideAISeat(room, seat, round)
      if (!isCurrentAIDecision(room, seat, round)) return null
      state.decision = decision
      return decision
    } catch {
      const fallback = fallbackAIDecision({
        mode: 'serious',
        estimate: state.lastEstimate ?? 0,
        venueAverage: VENUES[room.venueId]?.avgValue ?? 0,
        round,
        riskFactor: state.riskFactor ?? 1,
        roundFloor: minBidForSeat(room, seat),
      })
      state.lastMode = 'serious'
      if (!isCurrentAIDecision(room, seat, round)) return null
      state.decision = fallback
      return fallback
    }
  })()
  state.decisionPromise = promise
  const clearPromise = () => {
    if (state.decisionPromise === promise) state.decisionPromise = null
  }
  void promise.then(clearPromise, clearPromise)
  return promise
}

function primeAIDecisions(room, round) {
  for (const seat of room.seats) {
    if (!seat.isAI || !seat.active) continue
    if (round === 6 && !(room.tieBreakSeatIds ?? []).includes(seat.id)) continue
    void ensureAIDecision(room, seat, round).catch(() => null)
  }
}

async function resolveAIDecisions(room, round) {
  const seats = room.seats.filter((seat) =>
    seat.isAI
    && seat.active
    && (round !== 6 || (room.tieBreakSeatIds ?? []).includes(seat.id)),
  )
  await Promise.all(seats.map((seat) => ensureAIDecision(room, seat, round)))
}

function launchResolveRound(room) {
  void resolveRound(room).catch((error) => {
    console.error('Round resolve failed:', error instanceof Error ? error.message : String(error))
    if (room.status === 'playing') {
      finishRoom(room, null, null, 'void', '回合结算异常，本场作废。')
    }
  })
}

function scheduleResolveRound(room, thinkDelayMs) {
  if (room.status !== 'playing' || room.phase !== 'accepting') return
  room.phase = 'resolving'
  room.deadline = null
  clearRoundTimer(room)
  broadcastRoom(room)
  if (thinkDelayMs <= 0) {
    launchResolveRound(room)
    return
  }
  const token = room.roundToken
  room.timer = setTimeout(() => {
    if (room.status !== 'playing' || room.phase !== 'resolving' || room.roundToken !== token) return
    launchResolveRound(room)
  }, thinkDelayMs)
}

function maybeResolve(room) {
  if (room.status !== 'playing' || room.phase !== 'accepting') return
  const waiting = room.seats.filter((seat) => !seat.isAI && seat.active && seat.submittedRound !== room.round)
  if (waiting.length) return
  scheduleResolveRound(room, 0)
}

function scheduleNextRound(room, nextRound) {
  clearRoundTimer(room)
  room.phase = 'revealing'
  room.deadline = null
  broadcastRoom(room)
  const currentRound = room.round
  room.timer = setTimeout(() => {
    if (room.status !== 'playing' || room.phase !== 'revealing' || room.round !== currentRound) return
    startRound(room, nextRound)
  }, 5000)
}

function scheduleSettlement(room, winnerId, finalPrice, result, message) {
  clearRoundTimer(room)
  room.phase = 'revealing'
  room.settleToken = ++room.roundToken
  room.settleAt = Date.now() + 5000
  const settleToken = room.settleToken
  const settleAt = room.settleAt
  broadcastRoom(room)
  room.timer = setTimeout(() => {
    if (room.status !== 'playing' || room.phase !== 'revealing' || room.settleToken !== settleToken) return
    if (Date.now() < settleAt) return
    room.settleToken = null
    room.settleAt = null
    finishRoom(room, winnerId, finalPrice, result, message)
  }, 5000)
}

async function resolveRound(room) {
  if (room.status !== 'playing' || room.phase !== 'resolving') return
  clearRoundTimer(room)
  const round = room.round
  await resolveAIDecisions(room, round)
  if (room.status !== 'playing' || room.phase !== 'resolving') return

  // AI 出价
  const darkRule = room.specialRule === '天黑了'
  for (const seat of room.seats) {
    if (!seat.isAI || !seat.active) continue
    if (round === 6 && !(room.tieBreakSeatIds ?? []).includes(seat.id)) {
      seat.active = false
      continue
    }
    const decision = seat.aiState?.decision
    const amount = decision?.action === 'bid' ? Number(decision.amount) : null
    if (!Number.isFinite(amount)) {
      seat.active = false
      roomLog(room, `${seat.name} 选择弃权。`)
    } else {
      seat.roundBid = clampBidForSeat(room, seat, amount)
      roomLog(room, darkRule
        ? `${seat.name} 出价（天黑了：金额不可见）。`
        : `${seat.name} 出价 ${formatMoney(seat.roundBid)}。`)
    }
    if (seat.aiState) {
      seat.aiState.decision = null
      seat.aiState.decisionPromise = null
    }
  }
  for (const seat of room.seats) {
    if (seat.isAI) continue
    if (seat.roundBid !== null && seat.active) {
      roomLog(room, darkRule ? `${seat.name} 出价（天黑了：金额不可见）。` : `${seat.name} 出价 ${formatMoney(seat.roundBid)}。`)
    }
  }

  for (const seat of room.seats) {
    const existing = (seat.roundHistory ?? []).find((entry) => entry.round === round)
    const entry = {
      round,
      bid: seat.active && seat.roundBid !== null ? seat.roundBid : null,
      passed: !seat.active || seat.roundBid === null,
      instrument: existing?.instrument ?? null,
    }
    if (!Array.isArray(seat.roundHistory)) seat.roundHistory = []
    const index = seat.roundHistory.findIndex((item) => item.round === round)
    if (index >= 0) seat.roundHistory[index] = entry
    else seat.roundHistory.push(entry)
    if (entry.instrument) roomLog(room, `${seat.name} 使用了「${entry.instrument}」。`)
  }
  const bids = {}
  for (const seat of room.seats) bids[seat.id] = seat.roundBid
  room.roundHistory.push({ round, bids: { ...bids } })
  room.lastRoundBids = { ...bids }
  logRoomSnapshot(room, 'round_resolve')

  const participants = room.seats.filter((seat) => seat.active && seat.roundBid !== null && seat.roundBid >= 0)
  if (!participants.length) {
    finishRoom(room, null, null, 'void', '无人出价，本场作废，无人获得藏品。')
    return
  }
  const sorted = participants.slice().sort((a, b) => b.roundBid - a.roundBid)
  const max = sorted[0].roundBid
  const leaders = participants.filter((seat) => seat.roundBid === max)
  const secondSeat = sorted.find((seat) => seat.roundBid < max)
  const second = secondSeat?.roundBid ?? null

  if (round <= 4) {
    const multiplier = BUYOUT_MULTIPLIER[round]
    const bought = participants.length === 1 || (second !== null && max > second * multiplier)
    if (bought && leaders.length === 1) {
      scheduleSettlement(room, leaders[0].id, max, 'sold', `第 ${round} 回合达到买断阈值（${multiplier} 倍），${leaders[0].name} 以 ${formatMoney(max)} 成交！`)
      return
    }
    broadcastRoom(room)
    scheduleNextRound(room, round + 1)
    return
  }

  if (round === 5) {
    if (leaders.length === 1) {
      scheduleSettlement(room, leaders[0].id, max, 'sold', `第 5 回合价高者得，${leaders[0].name} 以 ${formatMoney(max)} 成交！`)
      return
    }
    for (const seat of room.seats) seat.round5Bid = seat.roundBid
    room.tieBreakSeatIds = leaders.map((seat) => seat.id)
    roomLog(
      room,
      darkRule
        ? `第 5 回合最高价出现 ${leaders.length} 人并列（天黑了：金额不可见），进入第 6 回合加赛。`
        : `第 5 回合最高价 ${formatMoney(max)} 出现 ${leaders.length} 人并列，进入第 6 回合加赛。`,
    )
    broadcastRoom(room)
    scheduleNextRound(room, 6)
    return
  }

  // 第 6 回合
  if (leaders.length === 1) {
    scheduleSettlement(room, leaders[0].id, max, 'sold', `第 6 回合加赛，${leaders[0].name} 以 ${formatMoney(max)} 成交！`)
  } else {
    scheduleSettlement(room, null, null, 'void', '第 6 回合加赛仍然并列，本场作废，无人获得藏品。')
  }
}

function finishRoom(room, winnerId, finalPrice, result, message) {
  clearRoundTimer(room)
  room.status = 'finished'
  room.phase = 'finished'
  room.result = result
  room.winnerId = winnerId
  room.winnerName = winnerId ? findSeat(room, winnerId)?.name ?? '—' : null
  room.finalPrice = finalPrice
  room.finishedAt = Date.now()
  room.deadline = null
  for (const seat of humanSeats(room)) seat.returnedToRoom = false
  roomLog(room, message)
  spreadKnowledge(room)
  logRoomSnapshot(room, 'room_finish')
  broadcastRoom(room)
  settleRoom(room)
  broadcastLobby()
}

/** 结算后「返回房间」：清空本局，回到房间准备阶段（保留真人席位与角色/仪器选择） */
function resetRoomToWaiting(room) {
  clearRoundTimer(room)
  room.status = 'waiting'
  room.gameId = null
  room.phase = 'lobby'
  room.round = 0
  room.roundToken += 1
  room.items = []
  room.rows = 0
  room.totalCells = 0
  room.boxType = null
  room.doubling = { purple: false, gold: false }
  room.specialRule = null
  room.shining = false
  room.knowledge = {}
  room.clues = []
  room.lastRoundBids = {}
  room.roundBids = {}
  room.roundHistory = []
  room.deadline = null
  room.tieBreakSeatIds = null
  room.winnerId = null
  room.winnerName = null
  room.finalPrice = null
  room.result = null
  room.settled = false
  room.settlement = null
  room.finishedAt = null
  room.emptySince = null

  room.seats = room.seats.filter((seat) => !seat.isAI)
  for (const seat of room.seats) {
    const profile = getOrCreateProfile(seat.id, seat.name)
    if (seat.instrumentGroup && !hasUsableInstrumentGroup(profile, seat.instrumentGroup)) {
      seat.instrumentGroup = null
    }
    seat.active = true
    seat.submittedRound = 0
    seat.roundBid = null
    seat.round5Bid = null
    seat.lastBid = 0
    seat.ready = false
    seat.availableInstruments = []
    seat.usedInstruments = []
    seat.usedInstrumentThisRound = false
    seat.skillMemory = {}
    seat.returnedToRoom = false
    seat.roundHistory = []
  }
  const currentHost = room.seats.find((seat) => seat.id === room.hostId && seat.connected)
    ?? room.seats.find((seat) => seat.connected)
    ?? room.seats[0]
  room.hostId = currentHost?.id ?? room.hostId
  for (const seat of room.seats) seat.isHost = seat.id === room.hostId
  roomLog(room, '本局结束，已返回房间准备阶段，等待开始下一局。')
  broadcastRoom(room)
  broadcastLobby()
}

function maybeResetFinishedRoom(room) {
  if (room.status !== 'finished') return
  const humans = connectedHumans(room)
  if (humans.length && humans.every((seat) => seat.returnedToRoom)) {
    resetRoomToWaiting(room)
    return
  }
  broadcastRoom(room)
}

function handleReturnToRoom(ctx, ws) {
  const room = rooms.get(ctx.roomCode)
  if (!room) return sendError(ws, '房间不存在。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  if (room.status !== 'finished') return
  seat.returnedToRoom = true
  maybeResetFinishedRoom(room)
}

/** 结束后向所有真人公开全部信息 */
function spreadKnowledge(room) {
  for (const seat of humanSeats(room)) {
    for (const item of room.items) revealToSeats(room, [seat.id], [item.uid], 'full')
  }
}

function appendSettlementItemsToWarehouse(profile, items, settlementId, finishedAt) {
  const warehouse = profile.warehouse
  if (!warehouse?.initialized || !Array.isArray(items) || !items.length) return
  items.forEach((item, index) => {
    const def = ITEM_BY_NAME.get(item.name)
    const owned = normalizeOwnedItem({
      uid: randomId('own-'),
      itemId: def?.id ?? `mp-${item.name}`,
      name: item.name,
      quality: item.quality,
      category: def?.category ?? '未知',
      price: item.price,
      shape: def?.shape,
      w: def?.w,
      h: def?.h,
      obtainedAt: finishedAt,
      source: 'multiplayer',
      sourceSettlementId: settlementId,
      sourceItemIndex: index,
    })
    if (!owned) return
    warehouse.inventory.push(owned)
    recordAssetLedger({
      playerId: profile.playerId,
      kind: 'settlement_item_grant',
      currencyDelta: 0,
      balanceBefore: profile.currency,
      balanceAfter: profile.currency,
      itemUid: owned.uid,
      itemId: owned.itemId,
      itemName: owned.name,
      quantity: 1,
      before: null,
      after: owned,
      source: 'settlement',
      sourceId: settlementId,
      operatorType: 'system',
      reason: '成交藏品入云仓库',
      requestId: `settle-item:${settlementId}:${profile.playerId}:${index}`,
    })
    if (warehouse.inventory.length > MAX_WAREHOUSE_ITEMS) {
      warehouse.inventory.splice(0, warehouse.inventory.length - MAX_WAREHOUSE_ITEMS)
    }
    const collection = warehouse.collectionBook[owned.itemId] ?? {
      itemId: owned.itemId,
      name: owned.name,
      quality: owned.quality,
      category: owned.category,
      price: def?.price ?? owned.price,
      unlockedAt: finishedAt,
      count: 0,
    }
    collection.count += 1
    collection.unlockedAt = Math.min(collection.unlockedAt || finishedAt, finishedAt)
    warehouse.collectionBook[owned.itemId] = collection
  })
  warehouse.revision += 1
  warehouse.updatedAt = finishedAt
}

function settleRoom(room) {
  if (room.settled) return
  room.settled = true
  const realTotal = boxActualTotal(room)
  const finishedAt = room.finishedAt || Date.now()
  const settlementId = `st-${room.code}-${finishedAt}`
  const winner = room.winnerId ? findSeat(room, room.winnerId) : null
  const winnerLoss = winner && room.finalPrice ? Math.max(0, room.finalPrice - realTotal) : 0
  const winnerItems = winner
    ? room.items.map((item) => ({
      uid: item.uid,
      itemId: item.def.id,
      name: item.def.name,
      image: item.def.image || null,
      quality: item.def.quality,
      qualityLabel: qualityMeta(item.def.quality).label,
      category: item.def.category,
      shape: item.def.shape,
      w: item.def.w,
      h: item.def.h,
      x: item.x,
      y: item.y,
      price: actualItemPrice(item, room.doubling),
    }))
    : []
  const results = []
  const records = []
  for (const seat of humanSeats(room)) {
    const isWinner = Boolean(winner && seat.id === room.winnerId)
    const dividend = isWinner ? 0 : Math.round(winnerLoss * 0.1)
    const profit = isWinner ? realTotal - (room.finalPrice ?? 0) : dividend
    const profile = getOrCreateProfile(seat.id, seat.name)
    profile.name = seat.name
    profile.updatedAt = finishedAt
    // Auction money is settled exactly once on the server:
    // winner pays the hammer price; non-winners receive the loss dividend.
    const beforeCurrency = profile.currency
    if (isWinner) {
      profile.currency = Math.max(0, profile.currency - (room.finalPrice ?? 0))
    } else if (dividend > 0) {
      profile.currency += dividend
    }
    const currencyDelta = profile.currency - beforeCurrency
    if (currencyDelta !== 0) {
      recordAssetLedger({
        playerId: seat.id,
        kind: isWinner ? 'settlement_winner_payment' : 'settlement_dividend',
        currencyDelta,
        balanceBefore: beforeCurrency,
        balanceAfter: profile.currency,
        source: 'settlement',
        sourceId: settlementId,
        operatorType: 'system',
        reason: isWinner ? '结算成交扣款' : '非成交者亏差分红',
        requestId: `settle-balance:${settlementId}:${seat.id}`,
      })
    }
    profile.stats.games += 1
    if (isWinner) profile.stats.wins += 1
    profile.stats.totalProfit += profit
    if (profit > profile.stats.bestProfit) profile.stats.bestProfit = profit
    const record = normalizeHistoryRecord({
      settlementId,
      roomCode: room.code,
      venueId: room.venueId,
      venueName: VENUES[room.venueId]?.name ?? room.venueId,
      boxType: room.boxType ?? '',
      finishedAt,
      round: room.round,
      isWinner,
      finalPrice: room.finalPrice ?? null,
      realTotal,
      profit,
      dividend,
      items: isWinner ? winnerItems : [],
    })
    profile.history.unshift(record)
    if (profile.history.length > MAX_PROFILE_HISTORY) profile.history.length = MAX_PROFILE_HISTORY
    if (isWinner) appendSettlementItemsToWarehouse(profile, winnerItems, settlementId, finishedAt)
    records.push(record)
    results.push({
      playerId: seat.id,
      name: seat.name,
      isWinner,
      profit,
      dividend,
      items: record.items,
    })
  }
  if (results.length) {
    persistProfiles()
    room.settlement = {
      settlementId,
      roomCode: room.code,
      venueId: room.venueId,
      venueName: VENUES[room.venueId]?.name ?? room.venueId,
      boxType: room.boxType ?? '',
      finishedAt,
      round: room.round,
      result: room.result,
      winnerId: room.winnerId,
      winnerName: room.winnerName,
      finalPrice: room.finalPrice,
      realTotal,
      winnerProfit: winner ? realTotal - (room.finalPrice ?? 0) : 0,
      winnerItems,
      results,
    }
    for (const [ws, ctx] of sockets) {
      if (ctx.roomCode === room.code) send(ws, { type: 'settlement', settlement: room.settlement })
    }
    for (const seat of humanSeats(room)) sendProfileTo(seat.id)
  }
}

/* ------------------------------------------------------------------ */
/* 消息处理                                                            */
/* ------------------------------------------------------------------ */

function leaveRoom(ctx, disconnected = false) {
  const room = rooms.get(ctx.roomCode)
  if (!room) {
    ctx.roomCode = null
    return
  }
  const seat = findSeat(room, ctx.playerId)
  let autoPassed = false
  if (seat) {
    seat.connected = false
    if (room.status === 'playing' && seat.active && seat.submittedRound !== room.round) {
      seat.active = false
      seat.submittedRound = room.round
      seat.roundBid = null
      autoPassed = true
      roomLog(room, `${seat.name} 离开房间，本回合视为弃权。`)
    }
    if (room.status === 'waiting') room.seats = room.seats.filter((item) => item !== seat)
  }
  ctx.roomCode = null
  if (!humanSeats(room).length) {
    clearRoundTimer(room)
    rooms.delete(room.code)
  } else if (room.status === 'waiting' || room.status === 'finished') {
    // 等待/结束房间无人时按 TTL 清理
    if (!connectedHumans(room).length) room.emptySince = Date.now()
    assignHost(room)
    if (room.status === 'waiting') broadcastRoom(room)
    else maybeResetFinishedRoom(room)
  } else {
    if (!connectedHumans(room).length) room.emptySince = Date.now()
    assignHost(room)
    broadcastRoom(room)
    if (autoPassed) maybeResolve(room)
  }
  broadcastLobby()
}

function handleCreate(ctx, ws, message) {
  if (ctx.roomCode) leaveRoom(ctx)
  const venueId = VENUES[message.venueId] ? message.venueId : 'shell'
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  const entry = validateVenueEntry(profile, venueId)
  if (!entry.ok) return sendError(ws, entry.message)
  const room = {
    code: makeRoomCode(),
    gameId: null,
    venueId,
    status: 'waiting',
    phase: 'lobby',
    hostId: ctx.playerId,
    seats: [makeHumanSeat(ctx.playerId, normalizeName(message.name, ctx.name))],
    items: [],
    rows: 0,
    totalCells: 0,
    boxType: null,
    doubling: { purple: false, gold: false },
    specialRule: null,
    shining: false,
    knowledge: {},
    clues: [],
    lastRoundBids: {},
    roundBids: {},
    roundHistory: [],
    round: 0,
    roundToken: 0,
    deadline: null,
    tieBreakSeatIds: null,
    winnerId: null,
    winnerName: null,
    finalPrice: null,
    result: null,
    settled: false,
    settlement: null,
    finishedAt: null,
    logs: ['房间已创建，等待玩家加入。'],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    emptySince: null,
    timer: null,
  }
  room.seats[0].isHost = true
  rooms.set(room.code, room)
  ctx.roomCode = room.code
  send(ws, { type: 'room_state', room: roomSnapshot(room, ctx.playerId) })
  broadcastLobby()
}

function handleJoin(ctx, ws, message) {
  const code = String(message.code || '').trim().toUpperCase()
  if (ctx.roomCode && ctx.roomCode !== code) leaveRoom(ctx)
  const room = rooms.get(code)
  if (!room) return sendError(ws, '房间不存在。')
  const existing = findSeat(room, ctx.playerId)
  if (existing) {
    attachSeat(room, existing)
    ctx.roomCode = code
    broadcastRoom(room)
    return
  }
  if (room.status !== 'waiting') return sendError(ws, '房间已经开始。')
  if (humanSeats(room).length >= MAX_SEATS) return sendError(ws, '房间已满。')
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  const entry = validateVenueEntry(profile, room.venueId)
  if (!entry.ok) return sendError(ws, entry.message)
  const seat = makeHumanSeat(ctx.playerId, normalizeName(message.name, ctx.name))
  room.seats.push(seat)
  attachSeat(room, seat)
  ctx.roomCode = code
  roomLog(room, `${seat.name} 加入房间。`)
  broadcastRoom(room)
  broadcastLobby()
}

function handleStart(ctx, ws) {
  const room = rooms.get(ctx.roomCode)
  if (!room) return sendError(ws, '房间不存在。')
  if (room.hostId !== ctx.playerId) return sendError(ws, '只有房主可以开始。')
  if (room.status !== 'waiting') return sendError(ws, '房间已经开始。')
  const hostProfile = getOrCreateProfile(ctx.playerId, ctx.name)
  const hostEntry = validateVenueEntry(hostProfile, room.venueId)
  if (!hostEntry.ok) return sendError(ws, `房主无法开局：${hostEntry.message}`)
  const humans = humanSeats(room)
  if (humans.length < 1) return sendError(ws, '至少需要一名真人。')
  const disconnected = humans.filter((seat) => !seat.connected)
  if (disconnected.length) {
    return sendError(ws, `等待玩家重新连接：${disconnected.map((seat) => seat.name).join('、')}。`)
  }
  const unselected = humans.filter((seat) => !seat.characterIndex)
  if (unselected.length) {
    return sendError(ws, `请先选择角色：${unselected.map((seat) => seat.name).join('、')}。`)
  }
  const notReady = humans.filter((seat) => seat.id !== room.hostId && !seat.ready)
  if (notReady.length) {
    return sendError(ws, `等待其他玩家准备：${notReady.map((seat) => seat.name).join('、')}。`)
  }
  const started = startRoom(room)
  if (!started.ok) return sendError(ws, started.message)
}

function handleSetReady(ctx, ws, message) {
  const room = rooms.get(ctx.roomCode)
  if (!room) return sendError(ws, '房间不存在。')
  if (room.status !== 'waiting') return sendError(ws, '房间已经开始。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  if (seat.id === room.hostId) return sendError(ws, '房主无需准备，其他人准备完成后即可开始。')
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  const entry = validateVenueEntry(profile, room.venueId)
  if (!entry.ok) return sendError(ws, `当前额度不足，不能准备：${entry.message}`)
  if (!seat.characterIndex) {
    return sendError(ws, '请先选择角色再准备。')
  }
  seat.ready = message?.ready === undefined ? !seat.ready : Boolean(message.ready)
  roomLog(room, `${seat.name} ${seat.ready ? '已准备' : '取消准备'}。`)
  broadcastRoom(room)
}

function handleBuyInstrumentGroup(ctx, ws, message) {
  const group = INSTRUMENT_GROUP_BY_NAME.get(String(message?.name || ''))
  if (!group) return sendError(ws, '仪器组不存在。')
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  const owned = hasUsableInstrumentGroup(profile, group.name)
  let cost = group.price
  const beforeCurrency = profile.currency
  const purchaseKind = owned ? '补全' : '购买'
  if (owned) {
    const remaining = new Set(profile.instrumentInventory?.[group.name] ?? [])
    const missing = group.instruments.filter((name) => !remaining.has(name))
    if (missing.length === 0) return sendError(ws, '该仪器组是完整的。')
    cost = Math.ceil((group.price / group.instruments.length) * missing.length)
    if (profile.currency < cost) return sendError(ws, '金贝铢不足，无法补全仪器组。')
    profile.currency -= cost
    profile.instrumentInventory[group.name] = [...group.instruments]
  } else {
    if (profile.currency < group.price) return sendError(ws, '金贝铢不足，无法购买该仪器组。')
    profile.currency -= group.price
    if (!profile.ownedInstrumentGroups.includes(group.name)) {
      profile.ownedInstrumentGroups.push(group.name)
    }
    profile.instrumentInventory[group.name] = [...group.instruments]
  }
  profile.updatedAt = Date.now()
  recordAssetLedger({
    playerId: profile.playerId,
    kind: 'instrument_group_purchase',
    currencyDelta: profile.currency - beforeCurrency,
    balanceBefore: beforeCurrency,
    balanceAfter: profile.currency,
    source: 'instrument',
    sourceId: group.name,
    operatorType: 'player',
    operatorId: profile.playerId,
    operatorName: profile.name,
    reason: `${purchaseKind}仪器组「${group.name}」`,
    requestId: `instrument:${profile.playerId}:${Date.now()}:${randomId()}`,
  })
  persistProfiles()
  sendProfileTo(ctx.playerId)
  send(ws, {
    type: 'notice',
    message: owned
      ? `已补全「${group.name}」，花费 ${formatMoney(cost)} 金贝铢。`
      : `已购买「${group.name}」，花费 ${formatMoney(cost)} 金贝铢。`,
  })

  const room = rooms.get(ctx.roomCode)
  if (room && room.status === 'waiting') {
    const seat = findSeat(room, ctx.playerId)
    if (seat && !seat.isAI && !owned) {
      seat.instrumentGroup = group.name
      seat.ready = false
      roomLog(room, `${seat.name} 购买并选择了仪器组「${group.name}」。`)
      broadcastRoom(room)
    }
  }
}

function handleBid(ctx, ws, message) {
  const room = rooms.get(ctx.roomCode)
  if (!room || room.status !== 'playing' || room.phase !== 'accepting') return sendError(ws, '当前不能出价。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  if (room.round === 6 && Array.isArray(room.tieBreakSeatIds) && !room.tieBreakSeatIds.includes(seat.id)) {
    return sendError(ws, '第 6 回合加赛仅限第 5 回合并列领先者。')
  }
  if (!seat.active) return sendError(ws, '你已经离场。')
  if (seat.submittedRound === room.round) return sendError(ws, '本回合已经提交过。')
  const rawAmount = message.amount
  if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
    return sendError(ws, '请输入有效的出价金额。')
  }
  const amount = Math.round(Number(rawAmount))
  const minimum = minBidForSeat(room, seat)
  if (!Number.isFinite(amount) || amount < minimum) return sendError(ws, `最低出价为 ${formatMoney(minimum)}。`)
  if (amount > MAX_BID) return sendError(ws, '出价超出允许范围。')
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  if (amount > profile.currency) {
    return sendError(ws, `可用金贝铢不足，当前余额 ${formatMoney(profile.currency)}。`)
  }
  seat.roundBid = amount
  seat.lastBid = amount
  seat.submittedRound = room.round
  broadcastRoom(room)
  maybeResolve(room)
}

function handlePass(ctx, ws) {
  const room = rooms.get(ctx.roomCode)
  if (!room || room.status !== 'playing' || room.phase !== 'accepting') return sendError(ws, '当前不能弃权。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  if (room.round === 6 && Array.isArray(room.tieBreakSeatIds) && !room.tieBreakSeatIds.includes(seat.id)) {
    return sendError(ws, '第 6 回合加赛仅限第 5 回合并列领先者。')
  }
  if (!seat.active) return sendError(ws, '你已经离场。')
  if (seat.submittedRound === room.round) return sendError(ws, '本回合已经提交过。')
  seat.active = false
  seat.submittedRound = room.round
  seat.roundBid = null
  roomLog(room, `${seat.name} 选择弃权。`)
  broadcastRoom(room)
  maybeResolve(room)
}

function handleSelectCharacter(ctx, ws, message) {
  const room = rooms.get(ctx.roomCode)
  if (!room) return sendError(ws, '房间不存在。')
  if (room.status !== 'waiting') return sendError(ws, '对局开始后不能更换角色。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  const character = CHARACTER_BY_INDEX.get(Number(message.index))
  if (!character) return sendError(ws, '角色不存在。')
  seat.characterIndex = character.index
  seat.ready = false
  roomLog(room, `${seat.name} 选择了角色「${character.name}」。`)
  broadcastRoom(room)
}

function handleSelectInstrumentGroup(ctx, ws, message) {
  const room = rooms.get(ctx.roomCode)
  if (!room) return sendError(ws, '房间不存在。')
  if (room.status !== 'waiting') return sendError(ws, '对局开始后不能更换仪器组。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI) return sendError(ws, '你已经离场。')
  const group = INSTRUMENT_GROUP_BY_NAME.get(String(message.name || ''))
  if (!group) return sendError(ws, '仪器组不存在。')
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  if (!hasUsableInstrumentGroup(profile, group.name)) return sendError(ws, '请先购买该仪器组。')
  seat.instrumentGroup = group.name
  seat.ready = false
  roomLog(room, `${seat.name} 携带仪器组「${group.name}」。`)
  broadcastRoom(room)
}

function handleUseInstrument(ctx, ws, message) {
  const room = rooms.get(ctx.roomCode)
  if (!room || room.status !== 'playing' || room.phase !== 'accepting') return sendError(ws, '当前不能使用仪器。')
  const seat = findSeat(room, ctx.playerId)
  if (!seat || seat.isAI || !seat.active) return sendError(ws, '你已经离场。')
  if (seat.usedInstrumentThisRound) return sendError(ws, '本回合已经使用过仪器。')
  const name = String(message.name || '')
  if (!INSTRUMENTS.has(name)) return sendError(ws, '未知仪器。')
  if (!(seat.availableInstruments ?? []).includes(name)) return sendError(ws, '该仪器不在本局携带的仪器组中或已使用。')
  const result = applyInstrumentToKnowledge(
    revealItemsForRoom(room),
    room.knowledge[seat.id] ?? {},
    name,
  )
  room.knowledge[seat.id] = result.knowledge
  seat.availableInstruments = seat.availableInstruments.filter((item) => item !== name)
  seat.usedInstruments.push(name)
  seat.usedInstrumentThisRound = true
  const profile = getOrCreateProfile(ctx.playerId, ctx.name)
  if (seat.instrumentGroup && Array.isArray(profile.instrumentInventory?.[seat.instrumentGroup])) {
    const beforeInventory = [...profile.instrumentInventory[seat.instrumentGroup]]
    profile.instrumentInventory[seat.instrumentGroup] = profile.instrumentInventory[seat.instrumentGroup].filter((item) => item !== name)
    profile.updatedAt = Date.now()
    recordAssetLedger({
      playerId: profile.playerId,
      kind: 'instrument_consumed',
      currencyDelta: 0,
      balanceBefore: profile.currency,
      balanceAfter: profile.currency,
      itemId: seat.instrumentGroup,
      itemName: name,
      quantity: 1,
      before: { remaining: beforeInventory },
      after: { remaining: profile.instrumentInventory[seat.instrumentGroup] },
      source: 'game',
      sourceId: room.code,
      operatorType: 'player',
      operatorId: profile.playerId,
      operatorName: profile.name,
      reason: `第 ${room.round} 回合使用仪器`,
      requestId: `instrument-use:${room.code}:${profile.playerId}:${room.round}:${name}`,
    })
    persistProfiles()
    sendProfileTo(ctx.playerId)
  }
  if (!Array.isArray(seat.roundHistory)) seat.roundHistory = []
  let roundEntry = seat.roundHistory.find((entry) => entry.round === room.round)
  if (!roundEntry) {
    roundEntry = { round: room.round, bid: null, passed: false, instrument: null }
    seat.roundHistory.push(roundEntry)
  }
  roundEntry.instrument = name
  sendToSeat(seat.id, { type: 'reveal', kind: 'instrument', message: result.message })
  broadcastRoom(room)
}

function handleMessage(ws, raw) {
  const ctx = sockets.get(ws)
  if (!ctx) return
  let message
  try {
    message = JSON.parse(raw.toString())
  } catch {
    return sendError(ws, '消息格式错误。')
  }
  if (!message || typeof message.type !== 'string') return sendError(ws, '缺少消息类型。')
  ctx.lastAction = message.type
  if (message.type === 'hello') {
    const account = findAccountByToken(String(message.token || ''))
    ctx.authenticated = Boolean(account)
    if (account) {
      ctx.playerId = account.playerId
      ctx.name = account.nickname
      markAccountSeen(account)
    } else {
      ctx.playerId = String(message.playerId || randomId('player-')).slice(0, 64)
      ctx.name = normalizeName(message.name, '无名买家')
    }
    if (REQUIRE_ACCOUNT && !account) {
      send(ws, {
        type: 'welcome',
        playerId: ctx.playerId,
        llmEnabled: false,
        account: null,
      })
      return
    }
    const profile = getOrCreateProfile(ctx.playerId, ctx.name)
    // 总余额以客户端当前存档为准（多人购买与单机共用同一笔金贝铢）
    if (Number.isFinite(Number(message.currency))) {
      const beforeCurrency = profile.currency
      profile.currency = Math.max(0, Math.min(1_000_000_000_000, Math.floor(Number(message.currency))))
      if (profile.currency !== beforeCurrency) {
        recordAssetLedger({
          playerId: profile.playerId,
          kind: 'client_currency_sync',
          currencyDelta: profile.currency - beforeCurrency,
          balanceBefore: beforeCurrency,
          balanceAfter: profile.currency,
          source: 'client_sync',
          operatorType: 'player',
          operatorId: profile.playerId,
          operatorName: profile.name,
          reason: '玩家登录时同步本地总余额',
          requestId: `hello-currency:${profile.playerId}:${Date.now()}:${randomId()}`,
        })
      }
      persistProfiles()
    }
    send(ws, {
      type: 'welcome',
      playerId: ctx.playerId,
      llmEnabled: false,
      account: account ? accountInfo(account) : null,
    })
    send(ws, { type: 'room_list', rooms: [...rooms.values()].filter((room) => room.status === 'waiting').map(roomSummary) })
    send(ws, { type: 'profile', profile: profileSnapshot(profile) })
    return
  }
  if (!ctx.playerId) return sendError(ws, '请先发送 hello。')
  if (ctx.authenticated) markAccountSeen(findAccountByPlayerId(ctx.playerId))
  const authExempt = message.type === 'register_account'
    || message.type === 'login_account'
    || message.type === 'ping'
  if (REQUIRE_ACCOUNT && !ctx.authenticated && !authExempt) {
    return sendError(ws, '请先登录账号。')
  }
  if (message.type === 'sync_currency') {
    const amount = Math.floor(Number(message.amount))
    if (!Number.isFinite(amount)) return sendError(ws, '余额无效。')
    const profile = getOrCreateProfile(ctx.playerId, ctx.name)
    const beforeCurrency = profile.currency
    profile.currency = Math.max(0, Math.min(1_000_000_000_000, amount))
    if (profile.currency !== beforeCurrency) {
      recordAssetLedger({
        playerId: profile.playerId,
        kind: 'client_currency_sync',
        currencyDelta: profile.currency - beforeCurrency,
        balanceBefore: beforeCurrency,
        balanceAfter: profile.currency,
        source: 'client_sync',
        operatorType: 'player',
        operatorId: profile.playerId,
        operatorName: profile.name,
        reason: '玩家客户端同步总余额',
        requestId: `sync-currency:${profile.playerId}:${Date.now()}:${randomId()}`,
      })
    }
    persistProfiles()
    return send(ws, { type: 'profile', profile: profileSnapshot(profile) })
  }
  if (message.type === 'register_account') return handleRegisterAccount(ctx, ws, message)
  if (message.type === 'login_account') return handleLoginAccount(ctx, ws, message)
  if (message.type === 'change_password') return handleChangePassword(ctx, ws, message)
  if (message.type === 'rename_account') return handleRenameAccount(ctx, ws, message)
  if (message.type === 'get_profile') {
    const profile = getOrCreateProfile(ctx.playerId, ctx.name)
    return send(ws, { type: 'profile', profile: profileSnapshot(profile) })
  }
  if (message.type === 'initialize_warehouse') return handleInitializeWarehouse(ctx, ws, message)
  if (message.type === 'sync_warehouse') return handleSyncWarehouse(ctx, ws, message)
  if (message.type === 'list_rooms') return broadcastLobby()
  if (message.type === 'create_room') return handleCreate(ctx, ws, message)
  if (message.type === 'join_room') return handleJoin(ctx, ws, message)
  if (message.type === 'resume_room') {
    const room = rooms.get(String(message.code || '').toUpperCase())
    const seat = room && findSeat(room, ctx.playerId)
    if (!room || !seat) return sendError(ws, '房间已结束或不存在，请重新创建或加入。')
    attachSeat(room, seat)
    ctx.roomCode = room.code
    broadcastRoom(room)
    if (room.settlement) send(ws, { type: 'settlement', settlement: room.settlement })
    return
  }
  if (message.type === 'leave_room') return leaveRoom(ctx)
  if (message.type === 'start_room') return handleStart(ctx, ws)
  if (message.type === 'set_ready') return handleSetReady(ctx, ws, message)
  if (message.type === 'return_to_room') return handleReturnToRoom(ctx, ws, message)
  if (message.type === 'buy_instrument_group') return handleBuyInstrumentGroup(ctx, ws, message)
  if (message.type === 'select_character') return handleSelectCharacter(ctx, ws, message)
  if (message.type === 'select_instrument_group') return handleSelectInstrumentGroup(ctx, ws, message)
  if (message.type === 'place_bid') return handleBid(ctx, ws, message)
  if (message.type === 'pass_round') return handlePass(ctx, ws)
  if (message.type === 'use_instrument') return handleUseInstrument(ctx, ws, message)
  if (message.type === 'ping') return send(ws, { type: 'pong', now: Date.now() })
  sendError(ws, '未知消息类型。')
}

/* ------------------------------------------------------------------ */
/* HTTP / WebSocket                                                    */
/* ------------------------------------------------------------------ */

function adminRoomSummary(room) {
  return {
    code: room.code,
    venueId: room.venueId,
    venueName: VENUES[room.venueId]?.name || room.venueId,
    status: room.status,
    phase: room.phase,
    round: room.round,
    seats: room.seats.length,
    humans: room.seats.filter((seat) => !seat.isAI).length,
    connectedHumans: connectedHumans(room).length,
    hostName: room.seats.find((seat) => seat.id === room.hostId)?.name || '',
    winnerName: room.winnerName || null,
    finalPrice: room.finalPrice,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    deadline: room.deadline,
  }
}

function adminRoomDetails(room) {
  return {
    ...adminRoomSummary(room),
    boxType: room.boxType,
    boxItemCount: room.items.length,
    realTotal: room.items.length ? boxActualTotal(room) : 0,
    specialRule: room.specialRule,
    doubling: { ...room.doubling },
    items: room.items.map((item) => ({
      uid: item.uid,
      itemId: item.def.id,
      name: item.def.name,
      quality: item.def.quality,
      qualityLabel: qualityMeta(item.def.quality).label,
      category: item.def.category,
      shape: item.def.shape,
      x: item.x,
      y: item.y,
      w: item.def.w,
      h: item.def.h,
      cells: item.def.cells,
      image: item.def.image || null,
      realPrice: actualItemPrice(item, room.doubling),
    })),
    seats: room.seats.map((seat) => ({
      id: seat.id,
      name: seat.name,
      isAI: seat.isAI,
      connected: seat.connected,
      isHost: seat.isHost,
      active: seat.active,
      ready: seat.ready,
      characterIndex: seat.characterIndex,
      characterName: CHARACTER_BY_INDEX.get(seat.characterIndex)?.name || null,
      instrumentGroup: seat.instrumentGroup,
      lastBid: seat.lastBid,
      roundBid: seat.roundBid,
      submittedRound: seat.submittedRound,
      usedInstruments: [...(seat.usedInstruments || [])],
    })),
    lastRoundBids: { ...room.lastRoundBids },
    roundBids: structuredClone(room.roundBids || {}),
    roundHistory: structuredClone(room.roundHistory || []),
    clues: room.clues.map((clue) => ({ ...clue })),
    logs: room.logs.slice(-80),
  }
}

function adminRoomStats() {
  const connected = new Set()
  for (const room of rooms.values()) {
    for (const seat of room.seats) {
      if (!seat.isAI && seat.connected) connected.add(seat.id)
    }
  }
  return {
    activeRooms: rooms.size,
    waitingRooms: [...rooms.values()].filter((room) => room.status === 'waiting').length,
    playingRooms: [...rooms.values()].filter((room) => room.status === 'playing').length,
    finishedRooms: [...rooms.values()].filter((room) => room.status === 'finished').length,
    connectedPlayers: connected.size,
  }
}

const ADMIN_API = createAdminApi({
  storage: STORAGE,
  realGameData: REAL_GAME_DATA,
  getRoomStats: adminRoomStats,
  listRooms: () => [...rooms.values()]
    .map(adminRoomSummary)
    .sort((left, right) => right.updatedAt - left.updatedAt),
  getRoomDetails: (code) => {
    const room = rooms.get(String(code || '').toUpperCase())
    return room ? adminRoomDetails(room) : null
  },
  onProfileUpdated: (profile) => {
    profiles.set(profile.playerId, normalizeProfile(profile, profile.playerId))
    sendProfileTo(profile.playerId)
  },
  onAccountUpdated: (account) => {
    accounts.set(account.username.toLowerCase(), account)
  },
  disconnectPlayerSessions: (playerId, message) => {
    for (const [ws, ctx] of sockets) {
      if (ctx.playerId !== playerId) continue
      send(ws, { type: 'error', message })
      setTimeout(() => {
        try {
          ws.close(4003, 'account_session_revoked')
        } catch {
          // Socket may already be closed.
        }
      }, 30)
    }
  },
  requestSafeRestart: () => {
    if (process.env.GAVEL_SELF_RESTART !== '1') return
    process.kill(process.pid, 'SIGTERM')
  },
  runtimeContentVersionId: RUNTIME_CONTENT_VERSION_ID,
  secureCookie: process.env.GAVEL_ADMIN_COOKIE_SECURE !== '0',
  logger: AUDIT_LOG,
})

const server = createServer(async (req, res) => {
  try {
    if (await ADMIN_API.handle(req, res)) return
  } catch (error) {
    console.error('Admin API request failed:', error instanceof Error ? error.message : String(error))
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
    }
    res.end(JSON.stringify({ error: '管理后台暂时不可用。' }))
    return
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({
      ok: true,
      rooms: rooms.size,
      profiles: profiles.size,
      llmEnabled: AI_ENGINE.enabled,
      storage: 'sqlite',
      data: DATA_DIR,
      uptime: Math.round(process.uptime()),
    }))
    return
  }
  if (req.url === '/public-api/bootstrap') {
    const releases = STORAGE.listReleases().filter((release) => release.status === 'published')
    const latestReleases = ['pwa', 'apk'].flatMap((channel) => {
      const latest = releases
        .filter((release) => release.channel === channel)
        .sort((left, right) => Number(right.publishedAt || 0) - Number(left.publishedAt || 0))[0]
      return latest ? [latest] : []
    })
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify({
      announcements: STORAGE.listAnnouncements({ includeAll: false }),
      releases: latestReleases,
      serverTime: Date.now(),
    }))
    return
  }
  if (req.url === '/public-api/content') {
    const active = STORAGE.getActiveContentRecord()
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify(active ? {
      id: active.id,
      versionNumber: active.versionNumber,
      note: active.note,
      createdAt: active.createdAt,
      content: active.content,
    } : {
      id: 'static',
      versionNumber: 0,
      note: 'static fallback',
      createdAt: 0,
      content: REAL_GAME_DATA,
    }))
    return
  }
  if (req.method === 'GET' && req.url.startsWith('/content-assets/')) {
    const name = decodeURIComponent(req.url.slice('/content-assets/'.length)).split('/').pop()
    if (!name || !/^[A-Za-z0-9_.-]+$/.test(name)) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Invalid asset name')
      return
    }
    try {
      const file = readFileSync(join(DATA_DIR, 'content-assets', name))
      const extension = name.split('.').pop()?.toLowerCase()
      const type = extension === 'png' ? 'image/png'
        : extension === 'webp' ? 'image/webp'
          : 'image/jpeg'
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': file.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(file)
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
    }
    return
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('Not found')
})

const wss = new WebSocketServer({ server, path: '/gavel-ws' })

wss.on('connection', (ws) => {
  const sessionId = randomId('ws-')
  const ctx = {
    sessionId,
    playerId: '',
    name: '',
    authenticated: false,
    roomCode: null,
    isAlive: true,
  }
  sockets.set(ws, ctx)
  AUDIT_LOG.event('ws.connect', { sessionId }, 'connection')
  send(ws, { type: 'connected' })
  ws.on('pong', () => { ctx.isAlive = true })
  ws.on('message', (raw) => {
    let payload = null
    try {
      payload = JSON.parse(raw.toString())
    } catch {
      const ctx = sockets.get(ws)
      if (ctx) ctx.lastAction = 'invalid_json'
      payload = { type: 'invalid_json', bytes: Buffer.byteLength(raw) }
    }
    AUDIT_LOG.flow({
      direction: 'c2s',
      event: String(payload?.type || 'invalid_json'),
      playerId: ctx.playerId,
      sessionId: ctx.sessionId,
      roomCode: ctx.roomCode || '',
      payload,
    })
    handleMessage(ws, raw)
  })
  ws.on('close', () => {
    AUDIT_LOG.event('ws.close', {
      sessionId: ctx.sessionId,
      playerId: ctx.playerId,
      roomCode: ctx.roomCode,
    }, 'connection')
    const room = rooms.get(ctx.roomCode)
    if (room) {
      const seat = findSeat(room, ctx.playerId)
      if (seat) seat.connected = false
      assignHost(room)
      if (!connectedHumans(room).length) room.emptySince = Date.now()
      broadcastRoom(room)
    }
    sockets.delete(ws)
    broadcastLobby()
  })
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    clearInterval(storageBackupTimer)
    ADMIN_API.close()
    STORAGE.close()
    void AUDIT_LOG.close().finally(() => process.exit(0))
  })
}

setInterval(() => {
  for (const [ws, ctx] of sockets) {
    if (!ctx.isAlive) {
      ws.terminate()
      continue
    }
    ctx.isAlive = false
    ws.ping()
  }
}, 30000)

setInterval(() => {
  const now = Date.now()
  for (const [code, room] of rooms) {
    const humans = connectedHumans(room).length
    if ((room.status === 'finished' || room.status === 'waiting') && now - room.updatedAt > ROOM_TTL_MS) {
      clearRoundTimer(room)
      rooms.delete(code)
    } else if (room.emptySince && now - room.emptySince > 5 * 60 * 1000) {
      clearRoundTimer(room)
      rooms.delete(code)
    } else if (room.status === 'waiting' && humans === 0) {
      clearRoundTimer(room)
      rooms.delete(code)
    }
  }
  broadcastLobby()
}, 60000)

loadProfiles()
loadAccounts()

function backupStorage() {
  try {
    const file = STORAGE.backup()
    AUDIT_LOG.event('storage.backup', { file }, 'persistence')
  } catch (error) {
    console.warn('Database backup failed:', error instanceof Error ? error.message : String(error))
    AUDIT_LOG.event('storage.backup_failed', {
      error: error instanceof Error ? error.message : String(error),
    }, 'persistence')
  }
}

backupStorage()
storageBackupTimer = setInterval(backupStorage, 24 * 60 * 60 * 1000)
storageBackupTimer.unref?.()

const bootstrapUsername = String(process.env.GAVEL_ADMIN_USERNAME || '').trim()
const bootstrapPassword = String(process.env.GAVEL_ADMIN_PASSWORD || '')
if (bootstrapUsername && bootstrapPassword && STORAGE.listAdminUsers().length === 0) {
  try {
    const admin = STORAGE.bootstrapAdmin({
      username: bootstrapUsername,
      password: bootstrapPassword,
      displayName: String(process.env.GAVEL_ADMIN_DISPLAY_NAME || bootstrapUsername),
    })
    console.log(`Bootstrapped admin account ${admin.username}`)
  } catch (error) {
    console.warn('Admin bootstrap failed:', error instanceof Error ? error.message : String(error))
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Gavel room server (real-data v2) listening on ${PORT}; data=${DATA_DIR}; llm=${AI_ENGINE.enabled ? `${AI_ENGINE.provider}/${AI_ENGINE.model}` : 'disabled'}`)
})
