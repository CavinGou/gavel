<script setup lang="ts">
// 真人竞拍房间（真实数据版，协议 v2 + C2 角色/仪器）
// 大厅 → 等待房（选角色/仪器组）→ 对局（ItemGrid / 情报 / 35s / 出价弃权 / 仪器 / 席位 / 日志）→ 结算
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft,
  Clock3,
  Gavel,
  KeyRound,
  Users,
} from '@lucide/vue'
import ItemGrid from '../components/ItemGrid.vue'
import GridCollectionTile from '../components/GridCollectionTile.vue'
import {
  CHARACTERS,
  GAME_RULES,
  INSTRUMENT_GROUPS,
  QUALITY_META,
  REAL_VENUES,
  VENUES,
  getInstrumentByName,
  getInstrumentGroupByName,
} from '../data/realConfig'
import { itemGridIconUrlByName } from '../data/itemIcons'
import { realGameData } from '../data/realGameData'
import { characterAvatarUrl, instrumentIconUrlByName, venueArtUrl } from '../data/officialArt'
import { estimateCollectionValue } from '../services/collectionValuation'
import { useMultiplayerStore } from '../stores/multiplayerStore'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { formatMoney } from '../utils/format'
import type {
  MultiplayerSettlementResult,
  MultiplayerSettlementItem,
  MultiplayerVenueId,
  RoomInstrumentGroupSummary,
  SnapshotItem,
  SnapshotSeat,
} from '../types-multiplayer-real'
import type { RealQuality } from '../types-real'

const multiplayer = useMultiplayerStore()
const player = useRealPlayerStore()
const route = useRoute()
const router = useRouter()

const venueJoinCodes = ref<Record<MultiplayerVenueId, string>>({ shell: '', coral: '', pearl: '' })
const createVenueId = ref<MultiplayerVenueId>('shell')
const bidInput = ref<number | string>('')
const bidEdited = ref(false)
const selectedUid = ref<string | null>(null)
const submitting = ref(false)
const localNotice = ref('')
const copied = ref(false)
const now = ref(Date.now())
let clockTimer = 0
let copiedTimer = 0
let submittingTimer = 0
let autoCreateStarted = false

const room = computed(() => multiplayer.room)
const currentSettlement = computed(() => multiplayer.currentSettlement)
const myResult = computed(() => multiplayer.mySettlementResult)
const boardItems = computed(() => multiplayer.boardItems)
const canAct = computed(() => multiplayer.canAct)
const canStart = computed(() => multiplayer.canStart)
const spectating = computed(() => multiplayer.isTieBreakSpectator)
const emptySeats = computed(() => Math.max(0, 4 - (room.value?.seats.length ?? 0)))
const minBid = computed(() => Math.max(0, room.value?.minBid ?? 0))
const MAX_BID = 100_000_000
const lobbyCurrency = computed(() => multiplayer.profile?.currency ?? player.currency)
const maxBid = computed(() => Math.max(0, Math.min(MAX_BID, lobbyCurrency.value)))
const lastRoundTop = computed(() => multiplayer.lastRoundTopBid)
const myLastBid = computed(() => multiplayer.myLastBid)
function venueEntryIssue(venue: { assetRequirement: number; entryFee: number }): string {
  if (lobbyCurrency.value < venue.assetRequirement) {
    return `资产不足，还差 ${formatMoney(venue.assetRequirement - lobbyCurrency.value)}`
  }
  if (lobbyCurrency.value < venue.entryFee) {
    return `入场费不足，还差 ${formatMoney(venue.entryFee - lobbyCurrency.value)}`
  }
  return ''
}
function canEnterVenue(venue: { assetRequirement: number; entryFee: number }): boolean {
  return !venueEntryIssue(venue)
}
const currentBuyoutMultiplier = computed<number | null>(() => {
  const round = room.value?.round ?? 0
  return GAME_RULES.buyoutMultipliers[round] ?? null
})
const recommendedBid = computed(() => {
  const base = lastRoundTop.value ?? minBid.value
  return Math.min(maxBid.value, Math.max(minBid.value, Math.round(base)))
})
const mySeat = computed(() => multiplayer.mySeat)

// 准备页默认选中第一个角色与第一个已拥有仪器组
watch(
  [() => room.value?.status, () => mySeat.value?.characterIndex, () => mySeat.value?.instrumentGroup],
  () => {
    if (room.value?.status !== 'waiting' || !mySeat.value) return
    if (mySeat.value.characterIndex === null && CHARACTERS[0]) {
      multiplayer.selectCharacter(CHARACTERS[0].index)
    }
    if (!mySeat.value.instrumentGroup) {
      const firstOwned = INSTRUMENT_GROUPS.find(
        (group) => multiplayer.ownedInstrumentGroups.includes(group.name) && remainingInstruments(group.name).length > 0,
      )
      if (firstOwned) multiplayer.selectInstrumentGroup(firstOwned.name)
    }
  },
  { immediate: true },
)

/* ---------------- 协议 C2：角色 / 仪器 ---------------- */

const instrumentPending = ref(false)
const seatInstrumentDetailName = ref<string | null>(null)
let instrumentTimer = 0

/** 对局：本人仪器组（服务端 myInstrumentGroup，缺失时用座位选择回退） */
const playingGroup = computed<RoomInstrumentGroupSummary | null>(() => {
  const snapshot = room.value
  if (snapshot?.myInstrumentGroup) return snapshot.myInstrumentGroup
  const name = mySeat.value?.instrumentGroup ?? ''
  const def = getInstrumentGroupByName(name)
  if (!def) return null
  return { name: def.name, tier: def.tier, price: def.price, instruments: [...def.instruments] }
})

function instrumentEffect(name: string): string {
  return getInstrumentByName(name)?.effect ?? ''
}

const seatInstrumentDetail = computed(() => {
  const name = seatInstrumentDetailName.value
  if (!name) return null
  const instrument = getInstrumentByName(name)
  return {
    name,
    effect: instrument?.effect ?? instrumentEffect(name),
    icon: instrumentIconUrlByName(name),
  }
})

/** 对局：仪器列表状态（可用/本回合已用/本局已用/阶段不可用） */
const myInstrumentInfos = computed(() => {
  const group = playingGroup.value
  const snapshot = room.value
  const remaining = new Set(multiplayer.availableInstruments)
  const roundUsed = Boolean(snapshot?.usedInstrumentThisRound)
  const usableNow = Boolean(
    snapshot
    && snapshot.status === 'playing'
    && snapshot.canUseInstrument
    && !snapshot.usedInstrumentThisRound,
  )
  return (group?.instruments ?? []).map((name) => {
    const available = remaining.has(name)
    return {
      name,
      effect: instrumentEffect(name),
      available,
      used: !available,
      usable: usableNow && available,
      state: !available ? '已使用' : roundUsed ? '本回合已用' : usableNow ? '可使用' : '不可用',
    }
  })
})

const usedInstrumentThisRound = computed(() => multiplayer.usedInstrumentThisRound)
const canUseInstrument = computed(() => multiplayer.canUseInstrument)
const instrumentModalOpen = ref(false)
const bidModalOpen = ref(false)
const rawInfoTimeline = computed(() => {
  const entries: Array<{ id: string; kind: 'clue' | 'skill' | 'instrument'; round: number; at: number; text: string }> = []
  for (const clue of room.value?.clues ?? []) {
    entries.push({ id: `clue-${clue.id}`, kind: 'clue', round: clue.round, at: clue.at ?? 0, text: clue.text })
  }
  for (const reveal of multiplayer.reveals) {
    entries.push({
      id: reveal.id,
      kind: reveal.kind,
      round: reveal.round ?? room.value?.round ?? 0,
      at: reveal.at,
      text: reveal.message,
    })
  }
  return entries.sort((a, b) => a.at - b.at || a.round - b.round)
})

function infoTitle(kind: 'clue' | 'skill' | 'instrument', text: string): string {
  if (kind === 'clue') return '拍卖师情报'
  const matched = text.match(/^【([^】]+)】/)
  return matched?.[1] ?? (kind === 'instrument' ? '仪器' : '角色技能')
}

function infoText(kind: 'clue' | 'skill' | 'instrument', text: string): string {
  if (kind === 'clue') return text
  const matched = text.match(/^【([^】]+)】\s*/)
  const body = matched?.index !== undefined ? text.slice((matched.index ?? 0) + (matched?.[0]?.length ?? 0)) : text
  return (kind === 'skill' ? body.replace(/^命运的启言\d+：/, '') : body).trim()
}

const infoFeed = computed(() =>
  rawInfoTimeline.value.map((entry) => ({
    ...entry,
    title: infoTitle(entry.kind, entry.text),
    text: infoText(entry.kind, entry.text),
  })),
)
const infoScrollRef = ref<HTMLElement | null>(null)
watch(
  () => infoFeed.value.length,
  async (nextLength, previousLength) => {
    if (nextLength <= (previousLength ?? 0)) return
    await nextTick()
    const element = infoScrollRef.value
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  },
  { flush: 'post' },
)
const OFFICIAL_INTEL_ICON = '/images/intel/YH_UI_Auction_XinXi_Icon_QingBao.png'
const OFFICIAL_SKILL_ICON = characterAvatarUrl('阿德勒') ?? OFFICIAL_INTEL_ICON
const OFFICIAL_INSTRUMENT_ICON = instrumentIconUrlByName('微型鉴定仪器') ?? OFFICIAL_INTEL_ICON
function intelIconUrl(kind: 'clue' | 'skill' | 'instrument'): string {
  if (kind === 'clue') return OFFICIAL_INTEL_ICON
  if (kind === 'skill') return characterAvatarUrl(mySeat.value?.characterName ?? '') ?? OFFICIAL_SKILL_ICON
  return OFFICIAL_INSTRUMENT_ICON
}
const currentValuation = computed(() => {
  const items = room.value?.items ?? []
  const doubling = room.value?.doubling ?? { purple: false, gold: false }
  return estimateCollectionValue(items, doubling, room.value?.boxRows ?? 1)
})
const ownedGroups = computed(() => new Set(multiplayer.ownedInstrumentGroups))
const instrumentInventory = computed(() => multiplayer.profile?.instrumentInventory ?? {})
type InstrumentGroupDef = (typeof INSTRUMENT_GROUPS)[number]
function remainingInstruments(groupName: string): string[] {
  return instrumentInventory.value[groupName] ?? []
}
function missingInstruments(group: InstrumentGroupDef): string[] {
  const remaining = new Set(remainingInstruments(group.name))
  return group.instruments.filter((name) => !remaining.has(name))
}
function refillCost(group: InstrumentGroupDef): number {
  const missing = missingInstruments(group).length
  if (!missing || group.instruments.length === 0) return 0
  return Math.ceil((group.price / group.instruments.length) * missing)
}
function selectGroup(group: InstrumentGroupDef): void {
  if (!ownedGroups.value.has(group.name) || remainingInstruments(group.name).length === 0) return
  multiplayer.selectInstrumentGroup(group.name)
}
const isReady = computed(() => multiplayer.isReady)

function toggleReady(): void {
  multiplayer.setReady(!isReady.value)
}

function confirmBid(): void {
  submitBid()
  bidModalOpen.value = false
}

function buyGroup(name: string): void {
  multiplayer.buyInstrumentGroup(name)
}

function useInstrument(name: string): void {
  if (instrumentPending.value) return
  instrumentPending.value = true
  multiplayer.useInstrument(name)
  instrumentModalOpen.value = false
  window.clearTimeout(instrumentTimer)
  instrumentTimer = window.setTimeout(() => {
    instrumentPending.value = false
  }, 3000)
}

watch(
  () => [room.value?.round, room.value?.usedInstrumentThisRound, multiplayer.availableInstruments.length] as const,
  () => {
    instrumentPending.value = false
  },
)
watch(
  () => multiplayer.error,
  () => {
    instrumentPending.value = false
  },
)

const secondsLeft = computed(() => {
  const deadline = room.value?.deadline
  if (!deadline) return null
  return Math.max(0, Math.ceil((deadline - now.value) / 1000))
})

const selectedItem = computed<SnapshotItem | null>(
  () => room.value?.items.find((item) => item.uid === selectedUid.value) ?? null,
)
const selectedItemDetail = computed(() => {
  const item = selectedItem.value
  if (!item) return null
  const knowledge = item.knowledge
  const qualityColor = item.color
    ?? (item.quality ? QUALITY_META[item.quality]?.color ?? null : null)
  const knowledgeText = knowledge.full
    ? '完整信息'
    : knowledge.quality && knowledge.outline
      ? '品质 + 轮廓'
      : knowledge.outline
        ? '仅轮廓'
        : knowledge.quality
          ? '仅品质'
          : '未知'
  return {
    uid: item.uid,
    full: knowledge.full,
    known: knowledge.quality || knowledge.outline || knowledge.full,
    qualityLabel: item.qualityLabel,
    qualityColor,
    name: knowledge.full ? item.name ?? '未知藏品' : null,
    price: knowledge.full ? item.price : null,
    category: knowledge.full ? item.category : null,
    shape: `${item.w}×${item.h}`,
    knowledgeText,
  }
})

const roundLabel = computed(() => {
  const snapshot = room.value
  if (!snapshot || snapshot.status === 'waiting') return '未开始'
  if (snapshot.status === 'finished') return '已结束'
  if (snapshot.round === 6) return '加赛回合'
  return `第 ${snapshot.round} / 5 回合`
})

const settlementTitle = computed(() => {
  const settlement = currentSettlement.value
  if (!settlement) return ''
  if (settlement.result === 'void' || settlement.finalPrice === null) return '本场流拍 · 作废'
  return `「${settlement.winnerName ?? '—'}」赢下本场`
})

/* ---------------- 结算弹窗 ---------------- */
const settlementDismissed = ref(false)
const settlementVisible = computed(() =>
  room.value?.status === 'finished'
  && !settlementDismissed.value
  && !room.value.myReturnedToRoom,
)
const returnedToRoomPending = computed(() =>
  room.value?.status === 'finished' && room.value.myReturnedToRoom,
)
watch(
  () => room.value?.status,
  (status) => {
    if (status !== 'finished') settlementDismissed.value = false
  },
)
const settlementMine = computed<MultiplayerSettlementResult | null>(
  () => myResult.value ?? currentSettlement.value?.results.find((result) => result.playerId === multiplayer.playerId) ?? null,
)
const settlementWinnerSeat = computed(() => {
  const settlement = currentSettlement.value
  if (!settlement?.winnerId) return null
  return room.value?.seats.find((seat) => seat.id === settlement.winnerId) ?? null
})
const settlementWinnerResult = computed(
  () => currentSettlement.value?.results.find((result) => result.isWinner) ?? null,
)
const settlementWinnerProfit = computed(
  () => settlementWinnerResult.value?.profit ?? currentSettlement.value?.winnerProfit ?? 0,
)
const settlementItems = computed(
  () => settlementWinnerResult.value?.items ?? currentSettlement.value?.winnerItems ?? [],
)
const isSettlementWinner = computed(() => Boolean(settlementMine.value?.isWinner))
const soldSettlementIndices = ref<number[]>([])
const selectedSettlementIndices = ref<number[]>([])
const settlementNotice = ref('')
const sellingSettlementItem = ref(false)

watch(
  () => [currentSettlement.value?.settlementId, settlementItems.value.length] as const,
  () => {
    soldSettlementIndices.value = []
    settlementNotice.value = ''
    // 默认选中除红色外的全部藏品
    selectedSettlementIndices.value = settlementItems.value
      .map((item, index) => ({ item, index }))
      .filter((entry) => entry.item.quality !== 'red' && entry.item.quality !== 'red_special')
      .map((entry) => entry.index)
  },
  { immediate: true },
)

const remainingSettlementEntries = computed(() =>
  settlementItems.value
    .map((item, index) => ({ item, index }))
    .filter((entry) => !soldSettlementIndices.value.includes(entry.index)),
)
const SETTLEMENT_QUALITY_KEYS: RealQuality[] = ['white', 'green', 'blue', 'purple', 'gold', 'red']
function matchesSettlementQuality(quality: RealQuality, filter: RealQuality): boolean {
  if (filter === 'red') return quality === 'red' || quality === 'red_special'
  return quality === filter
}
const settlementQualityOptions = computed(() => {
  return SETTLEMENT_QUALITY_KEYS
    .map((quality) => ({
      quality,
      count: remainingSettlementEntries.value.filter((entry) => matchesSettlementQuality(entry.item.quality, quality)).length,
      color: QUALITY_META[quality]?.color ?? '#888',
      label: QUALITY_META[quality]?.label ?? quality,
    }))
    .filter((option) => option.count > 0)
})
const selectedSettlementEntries = computed(() =>
  remainingSettlementEntries.value.filter((entry) => selectedSettlementIndices.value.includes(entry.index)),
)
const selectedSettlementValue = computed(() =>
  selectedSettlementEntries.value.reduce((sum, entry) => sum + entry.item.price, 0),
)

function isQualityFullySelected(quality: RealQuality): boolean {
  const entries = remainingSettlementEntries.value.filter((entry) => matchesSettlementQuality(entry.item.quality, quality))
  return entries.length > 0 && entries.every((entry) => selectedSettlementIndices.value.includes(entry.index))
}

function toggleSettlementQuality(quality: RealQuality): void {
  const indices = remainingSettlementEntries.value
    .filter((entry) => matchesSettlementQuality(entry.item.quality, quality))
    .map((entry) => entry.index)
  if (!indices.length) return
  const selected = new Set(selectedSettlementIndices.value)
  const allSelected = indices.every((index) => selected.has(index))
  for (const index of indices) {
    if (allSelected) selected.delete(index)
    else selected.add(index)
  }
  selectedSettlementIndices.value = [...selected]
}

function toggleSettlementSelection(index: number): void {
  if (!isSettlementWinner.value) return
  const selected = new Set(selectedSettlementIndices.value)
  if (selected.has(index)) selected.delete(index)
  else selected.add(index)
  selectedSettlementIndices.value = [...selected]
}

function returnToRoom(): void {
  multiplayer.returnToRoom()
}

type SettlementSaleEntry = {
  item: MultiplayerSettlementItem
  index: number
}

function sellSettlementEntries(entries: SettlementSaleEntry[]): void {
  const settlement = currentSettlement.value
  if (!settlement || !entries.length || !isSettlementWinner.value || sellingSettlementItem.value) return
  if (!multiplayer.settlementApplied) {
    settlementNotice.value = '结算数据同步后即可出售。'
    return
  }
  sellingSettlementItem.value = true
  let count = 0
  let amount = 0
  const sold: number[] = []
  for (const entry of entries) {
    const result = player.sellMultiplayerSettlementItem(settlement.settlementId, entry.index)
    if (result.ok) {
      count += 1
      amount += result.amount
      sold.push(entry.index)
    }
  }
  sellingSettlementItem.value = false
  if (!count) {
    settlementNotice.value = '所选藏品已出售或不在库存中。'
    return
  }
  soldSettlementIndices.value = [...soldSettlementIndices.value, ...sold]
  selectedSettlementIndices.value = selectedSettlementIndices.value.filter((index) => !sold.includes(index))
  settlementNotice.value = `已一键出售 ${count} 件，获得 ${formatMoney(amount)} 金贝铢。`
}

function sellSelectedSettlementItems(): void {
  sellSettlementEntries(selectedSettlementEntries.value)
}

const SETTLEMENT_COLS = 10
const SETTLEMENT_ITEM_BY_NAME = new Map(realGameData.ITEMS.map((item) => [item.name, item]))
const settlementBoard = computed(() => {
  const occupied = new Set<string>()
  const placed: Array<{ item: (typeof settlementItems.value)[number]; index: number; x: number; y: number; w: number; h: number }> = []
  let rows = 1
  for (const entry of remainingSettlementEntries.value) {
    const item = entry.item
    const def = SETTLEMENT_ITEM_BY_NAME.get(item.name)
    const w = Math.min(Math.max(1, def?.w ?? 1), SETTLEMENT_COLS)
    const h = Math.max(1, def?.h ?? 1)
    let found: { x: number; y: number } | null = null
    for (let y = 0; y < 100 && !found; y += 1) {
      for (let x = 0; x <= SETTLEMENT_COLS - w; x += 1) {
        let ok = true
        for (let dy = 0; dy < h && ok; dy += 1) {
          for (let dx = 0; dx < w; dx += 1) {
            if (occupied.has(`${x + dx},${y + dy}`)) { ok = false; break }
          }
        }
        if (ok) { found = { x, y }; break }
      }
    }
    if (!found) continue
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) occupied.add(`${found.x + dx},${found.y + dy}`)
    }
    placed.push({ item, index: entry.index, x: found.x, y: found.y, w, h })
    rows = Math.max(rows, found.y + h)
  }
  return { placed, rows, cells: Array.from({ length: SETTLEMENT_COLS * rows }, (_, index) => index) }
})
function settlementTileStyle(entry: { item: (typeof settlementItems.value)[number]; index: number; x: number; y: number; w: number; h: number }): Record<string, string> {
  return {
    left: `${(entry.x / SETTLEMENT_COLS) * 100}%`,
    top: `${(entry.y / settlementBoard.value.rows) * 100}%`,
    width: `${(entry.w / SETTLEMENT_COLS) * 100}%`,
    height: `${(entry.h / settlementBoard.value.rows) * 100}%`,
  }
}
const settlementGradeInfo = computed<{ grade: string; color: string; text: string } | null>(() => {
  const settlement = currentSettlement.value
  if (!settlement || settlement.result === 'void' || settlement.finalPrice === null) return null
  const profit = settlementWinnerProfit.value
  if (profit < 0) {
    return { grade: 'B', color: '#3581FF', text: '落槌无悔，血本无归。' }
  }
  if (profit <= 200_000) {
    return { grade: 'A', color: '#AF2CFF', text: '点到即止，小有斩获。' }
  }
  return { grade: 'S', color: '#EE8043', text: '慧眼识珍，满载而归。' }
})

/** 奖励金：仅当成交者亏损时，非成交者获得亏损额的 10% */
const settlementReward = computed(() => {
  const mine = settlementMine.value
  if (!mine || mine.isWinner) return 0
  if (settlementWinnerProfit.value >= 0) return 0
  return mine.dividend ?? 0
})

const bidDisabledReason = computed(() => {
  const snapshot = room.value
  if (!snapshot) return ''
  if (snapshot.status === 'finished') return '本局已结束'
  if (spectating.value) return '你在第 5 回合未并列领先，加赛只能观战'
  if (!multiplayer.mySeat?.active) return '你已弃权，本局观战中'
  if (multiplayer.mySeat?.submitted) return '本回合已提交，等待其他玩家'
  if (lobbyCurrency.value < minBid.value) return `可用金贝铢不足，最低出价 ${formatMoney(minBid.value)}`
  if (snapshot.phase && snapshot.phase !== 'accepting') return '回合结算中…'
  return ''
})
const bidAmountValid = computed(() => {
  const text = String(bidInput.value).trim()
  if (!text) return false
  const amount = Math.round(Number(text))
  return Number.isFinite(amount) && amount >= minBid.value && amount <= maxBid.value
})

/* ---------------- 时钟 / 生命周期 ---------------- */

onMounted(() => {
  multiplayer
    .connect()
    .then(() => multiplayer.refreshProfile())
    .catch(() => {})
  clockTimer = window.setInterval(() => {
    now.value = Date.now()
  }, 250)
})

/** 会场跳转：等路由 query 与连接就绪后自动建房（避免 onMounted 时 query 尚未就绪） */
watch(
  () => [route.query.venue, multiplayer.connected, multiplayer.room?.code] as const,
  () => {
    if (route.query.venue) void maybeAutoCreateFromVenue()
  },
  { immediate: true },
)

/** 从会场选择页跳转过来：直接以该会场创建房间 */
async function maybeAutoCreateFromVenue(): Promise<void> {
  if (autoCreateStarted) return
  const venueParam = typeof route.query.venue === 'string' ? route.query.venue : ''
  if (!venueParam) return
  autoCreateStarted = true
  if (multiplayer.room) {
    // 进行中的房间继续；已结束的房间先退出，再按新会场创建
    if (multiplayer.room.status === 'waiting' || multiplayer.room.status === 'playing') {
      router.replace({ name: 'rooms' })
      return
    }
    multiplayer.leaveRoom()
    await new Promise((resolve) => window.setTimeout(resolve, 120))
  }
  const venueId = (venueParam in REAL_VENUES ? venueParam : 'shell') as MultiplayerVenueId
  createVenueId.value = venueId
  const entryIssue = venueEntryIssue(REAL_VENUES[venueId])
  if (entryIssue) {
    multiplayer.error = entryIssue
    router.replace({ name: 'rooms' })
    return
  }
  await multiplayer.createRoom(roomPlayerName(), venueId).catch((error: Error) => {
    multiplayer.error = error.message
  })
  router.replace({ name: 'rooms' })
}

onBeforeUnmount(() => {
  window.clearInterval(clockTimer)
  window.clearTimeout(copiedTimer)
  window.clearTimeout(submittingTimer)
  window.clearTimeout(instrumentTimer)
})

watch(
  [() => room.value?.round, () => room.value?.status],
  () => {
    bidInput.value = ''
    bidEdited.value = false
    submitting.value = false
    selectedUid.value = null
    localNotice.value = ''
  },
  { immediate: true },
)
watch(bidModalOpen, (open) => {
  if (!open) return
  bidInput.value = ''
  bidEdited.value = false
  localNotice.value = ''
})
watch(minBid, () => {
  if (!multiplayer.mySeat?.submitted) bidInput.value = ''
})
watch(
  () => multiplayer.error,
  () => {
    submitting.value = false
  },
)
watch(
  () => multiplayer.mySeat?.submitted,
  (submitted) => {
    if (!submitted) submitting.value = false
  },
)

/* ---------------- 展示辅助 ---------------- */

function formatRecordTime(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (num: number) => String(num).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatSignedMoney(value: number): string {
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value)
}

function profitClass(value: number): string {
  if (value > 0) return 'pos'
  if (value < 0) return 'neg'
  return 'faint'
}

function qualityColor(quality: RealQuality | string): string {
  return QUALITY_META[quality as RealQuality]?.color ?? '#a7a2c4'
}

function formatCompactMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  const short = (number: number): string => (Math.round(number * 10) / 10).toFixed(1)
  if (abs >= 1_000_000_000) return `${sign}${short(abs / 1_000_000_000)}B`
  if (abs >= 1_000_000) return `${sign}${short(abs / 1_000_000)}M`
  if (abs >= 1_000) return `${sign}${short(abs / 1_000)}K`
  return `${sign}${Math.round(abs)}`
}

const roundNumbers = computed(() => {
  const maxRound = Math.max(5, room.value?.round ?? 5)
  return Array.from({ length: maxRound }, (_, index) => index + 1)
})
const isRevealing = computed(() => room.value?.status === 'playing' && room.value.phase === 'revealing')

function seatRound(seat: SnapshotSeat, round: number) {
  return seat.rounds?.find((entry) => entry.round === round) ?? null
}

function roundInstrument(seat: SnapshotSeat, round: number): string | null {
  return seatRound(seat, round)?.instrument ?? null
}

function roundRank(seat: SnapshotSeat, round: number): number | null {
  const entry = seatRound(seat, round)
  if (entry?.rank) return entry.rank
  if (room.value?.darkBids && round === room.value.round) return seat.bidRank ?? null
  return null
}

function roundBidText(seat: SnapshotSeat, round: number): string {
  const entry = seatRound(seat, round)
  if (!entry) return ''
  if (entry.pending) return '…'
  if (room.value?.darkBids) {
    const rank = roundRank(seat, round)
    if (rank) return `#${rank}`
    if (entry.passed) return '×'
    return ''
  }
  if (entry.bid !== null) return formatCompactMoney(entry.bid)
  if (entry.passed) return '×'
  return ''
}
function currentRoundFullBid(seat: SnapshotSeat): string {
  const entry = seatRound(seat, room.value?.round ?? 0)
  if (!entry) return '—'
  if (room.value?.darkBids) {
    const rank = roundRank(seat, room.value.round)
    if (rank) return `第 ${rank} 名`
    if (entry.passed) return '弃权'
    return '—'
  }
  if (entry.bid !== null) return formatMoney(entry.bid)
  if (entry.passed) return '弃权'
  return '—'
}

function seatRoundState(seat: SnapshotSeat, round: number): string {
  const entry = seatRound(seat, round)
  if (room.value?.status === 'playing' && room.value.round === round) return 'current'
  if (!entry) return ''
  return entry.pending ? 'pending' : 'done'
}

/* ---------------- 大厅 actions ---------------- */

function roomPlayerName(): string {
  const name = multiplayer.playerName.trim()
  if (name) return name
  const accountName = multiplayer.account?.username?.trim()
  const fallback = accountName || `玩家${multiplayer.playerId.slice(-4)}`
  multiplayer.setPlayerName(fallback)
  return fallback
}

async function createRoom(venueId: MultiplayerVenueId = createVenueId.value): Promise<void> {
  createVenueId.value = venueId
  const entryIssue = venueEntryIssue(REAL_VENUES[venueId])
  if (entryIssue) {
    multiplayer.error = entryIssue
    return
  }
  await multiplayer.createRoom(roomPlayerName(), venueId).catch((error: Error) => {
    multiplayer.error = error.message
  })
}

async function joinRoom(code: string, venueId?: MultiplayerVenueId): Promise<void> {
  if (!code.trim()) {
    multiplayer.error = '请输入房间码。'
    return
  }
  if (venueId) {
    const entryIssue = venueEntryIssue(REAL_VENUES[venueId])
    if (entryIssue) {
      multiplayer.error = entryIssue
      return
    }
  }
  await multiplayer.joinRoom(code, roomPlayerName()).catch((error: Error) => {
    multiplayer.error = error.message
  })
}

async function copyCode(): Promise<void> {
  if (!room.value) return
  try {
    await navigator.clipboard.writeText(room.value.code)
    copied.value = true
    window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copied.value = false
    }, 1600)
  } catch {
    multiplayer.error = '复制失败，请手动记录房间码。'
  }
}

/* ---------------- 对局 actions ---------------- */

function selectItem(uid: string): void {
  selectedUid.value = selectedUid.value === uid ? null : uid
}

function appendBidDigits(digits: string): void {
  if (!bidEdited.value) {
    bidInput.value = ''
    bidEdited.value = true
  }
  const current = String(bidInput.value).trim()
  const raw = `${current}${digits}`
  const value = Number(raw)
  bidInput.value = Number.isFinite(value) ? Math.min(maxBid.value, value) : 0
  localNotice.value = ''
}

function backspaceBid(): void {
  bidEdited.value = true
  const raw = String(bidInput.value).trim()
  bidInput.value = raw.length > 1 ? Number(raw.slice(0, -1)) : ''
  localNotice.value = ''
}

function clearBid(): void {
  bidEdited.value = true
  bidInput.value = ''
  localNotice.value = ''
}

function useLastBid(): void {
  const value = myLastBid.value ?? lastRoundTop.value
  if (value === null) return
  bidInput.value = Math.min(maxBid.value, Math.max(0, Math.round(value)))
  bidEdited.value = true
  localNotice.value = ''
}

function applyBuyoutMultiplier(): void {
  const multiplier = currentBuyoutMultiplier.value
  if (!multiplier) return
  const current = Math.max(0, Math.round(Number(bidInput.value) || 0))
  bidInput.value = Math.min(maxBid.value, Math.round(current * multiplier))
  bidEdited.value = true
  localNotice.value = ''
}

function submitBid(): void {
  if (!canAct.value || submitting.value) return
  const text = String(bidInput.value).trim()
  const value = text ? Math.round(Number(text)) : Number.NaN
  if (!text || !Number.isFinite(value) || value < minBid.value) {
    localNotice.value = `出价不得低于最低出价 ${formatMoney(minBid.value)}。`
    return
  }
  if (value > maxBid.value) {
    localNotice.value = `可用金贝铢不足，当前余额 ${formatMoney(maxBid.value)}。`
    return
  }
  if (!Number.isInteger(value)) {
    localNotice.value = '出价必须是整数。'
    return
  }
  localNotice.value = ''
  submitting.value = true
  multiplayer.placeBid(value)
  window.clearTimeout(submittingTimer)
  submittingTimer = window.setTimeout(() => {
    submitting.value = false
  }, 4000)
}

function passRound(): void {
  if (!canAct.value || submitting.value) return
  localNotice.value = ''
  submitting.value = true
  multiplayer.passRound()
  window.clearTimeout(submittingTimer)
  submittingTimer = window.setTimeout(() => {
    submitting.value = false
  }, 4000)
}

function startRoom(): void {
  multiplayer.startRoom()
}

function backToLobby(): void {
  multiplayer.leaveRoom()
  void multiplayer.refreshProfile()
  selectedUid.value = null
  localNotice.value = ''
}
</script>

<template>
  <div
    class="fadein hud-page room-page"
    :class="{ 'settlement-page-mode': room?.status === 'finished' && !settlementDismissed }"
  >
    <div v-if="multiplayer.error" class="error-banner">
      <span>{{ multiplayer.error }}</span>
      <button class="mini" @click="multiplayer.clearError()">关闭</button>
    </div>

    <!-- ==================== 大厅：会场选择 + 创建/加入 ==================== -->
    <template v-if="!room">
      <div class="lobby-venue-grid">
        <section v-for="(venueOption, index) in VENUES" :key="venueOption.id" class="card venue-create-card">
          <div
            class="venue-create-art"
            :style="{ backgroundImage: `linear-gradient(180deg, rgba(10,9,14,0.02), rgba(10,9,14,0.9)), url(${venueArtUrl(venueOption.id)})` }"
          >
            <span class="venue-index">0{{ index + 1 }}</span>
            <span v-if="venueOption.specialRuleHint && venueOption.specialRuleHint !== '无特殊规则'" class="venue-rule-copy">
              {{ venueOption.specialRuleHint }}
            </span>
          </div>
          <div class="venue-create-body">
            <div class="venue-title-row">
              <b>{{ venueOption.name }}</b>
              <span>{{ venueOption.tier }} · 4 席</span>
            </div>
            <div class="venue-info-row">
              <span>资产门槛</span>
              <b>{{ venueOption.assetRequirement ? formatMoney(venueOption.assetRequirement) : '无资产要求' }}</b>
            </div>
            <div class="venue-info-row">
              <span>入场费用</span>
              <b>{{ venueOption.entryFee ? formatMoney(venueOption.entryFee) : '免费' }}</b>
            </div>
            <button
              class="btn btn-primary btn-block venue-create-btn"
              :disabled="multiplayer.connecting || !canEnterVenue(venueOption)"
              @click="createRoom(venueOption.id)"
            >
              <Gavel />
              创建房间
            </button>
            <div class="venue-code-row">
              <span class="venue-code-icon"><KeyRound /></span>
              <input
                v-model="venueJoinCodes[venueOption.id]"
                maxlength="6"
                class="venue-code-input"
                placeholder="输入房间码"
                @keyup.enter="joinRoom(venueJoinCodes[venueOption.id], venueOption.id)"
              />
              <button
                class="btn btn-gold venue-join-btn"
                :disabled="multiplayer.connecting || !canEnterVenue(venueOption)"
                @click="joinRoom(venueJoinCodes[venueOption.id], venueOption.id)"
              >入席</button>
            </div>
          </div>
        </section>
      </div>
    </template>

    <!-- ==================== 房间内 ==================== -->
    <template v-else>
      <div v-if="room.status === 'waiting'" class="room-toolbar card" :class="{ compact: room.status !== 'waiting' }">
        <button class="room-exit" title="离开房间" aria-label="离开房间" @click="backToLobby">
          <ArrowLeft />
          <span>离开</span>
        </button>
        <div class="room-code-block">
          <button class="room-code" title="复制房间码" @click="copyCode">{{ room.code }}</button>
          <button class="mini room-copy-btn" @click="copyCode">{{ copied ? '已复制' : '复制' }}</button>
        </div>
        <div class="room-meta">
          <b>{{ room.venueName }}</b>
        </div>
        <div class="room-toolbar-actions">
          <template v-if="multiplayer.isHost">
            <button
              class="btn btn-primary"
              :disabled="!canStart"
              :title="!multiplayer.meetsVenueRequirement ? '当前额度不满足该会场门槛' : ''"
              @click="startRoom"
            >
              <Gavel />
              {{ !multiplayer.meetsVenueRequirement ? '额度不足' : emptySeats ? '补位 AI 并开始' : '开始竞拍' }}
            </button>
          </template>
          <template v-else>
            <button
              class="btn"
              :class="isReady ? 'btn-ghost' : 'btn-primary'"
              :disabled="!isReady && !multiplayer.canReady"
              :title="!multiplayer.meetsVenueRequirement ? '当前额度不满足该会场门槛' : ''"
              @click="toggleReady"
            >{{ !multiplayer.meetsVenueRequirement ? '额度不足' : isReady ? '取消准备' : '准备' }}</button>
          </template>
        </div>
      </div>

      <!-- 等待房 -->
      <section v-if="room.status === 'waiting'" class="waiting-layout">
        <section class="card waiting-players">
          <div class="waiting-card-head">
            <h2>席位</h2>
            <b>{{ room.seats.length }} / 4</b>
          </div>
          <div class="waiting-player-list">
            <article v-for="(seat, index) in room.seats" :key="seat.id" class="waiting-seat">
              <span class="wait-index">0{{ index + 1 }}</span>
              <div class="wait-avatar">
                <img
                  v-if="characterAvatarUrl(seat.characterName)"
                  :src="characterAvatarUrl(seat.characterName) ?? undefined"
                  :alt="seat.characterName ?? ''"
                  loading="lazy"
                  draggable="false"
                />
                <template v-else>{{ seat.name.slice(0, 1) }}</template>
              </div>
              <div class="wait-info">
                <div class="wait-top">
                  <b class="wait-name">{{ seat.name }}</b>
                </div>
                <span class="wait-loadout">{{ seat.characterName || '角色未选' }} · {{ seat.instrumentGroup || '未携带仪器' }}</span>
              </div>
              <span class="wait-ready" :class="{ ready: seat.ready || seat.isHost }">
                {{ seat.isHost ? '房主' : seat.ready ? '已准备' : seat.connected ? '未准备' : '断线' }}
              </span>
            </article>
            <article v-for="index in emptySeats" :key="`empty-${index}`" class="waiting-seat empty">
              <span class="wait-index">0{{ room.seats.length + index }}</span>
              <div class="wait-avatar"><Users /></div>
              <div class="wait-info">
                <b class="wait-name">等待玩家</b>
                <span class="wait-loadout">输入房间码即可入席</span>
              </div>
            </article>
          </div>
        </section>

        <section class="card waiting-character">
          <div class="waiting-card-head">
            <h2>竞拍助手</h2>
            <span class="waiting-card-count">{{ CHARACTERS.length }}</span>
          </div>
          <div class="character-grid">
            <button
              v-for="character in CHARACTERS"
              :key="character.index"
              class="character-card"
              :class="{ selected: mySeat?.characterIndex === character.index }"
              :title="`${character.name} · ${character.skill}`"
              @click="multiplayer.selectCharacter(character.index)"
            >
              <img
                v-if="characterAvatarUrl(character.name)"
                class="character-portrait"
                :src="characterAvatarUrl(character.name) ?? undefined"
                :alt="character.name"
                loading="lazy"
                draggable="false"
              />
              <span class="character-text">
                <span class="character-title-row">
                  <b class="character-name">{{ character.name }}</b>
                  <em class="character-skill">{{ character.skill }}</em>
                </span>
                <small class="character-skill-desc">{{ character.effect }}</small>
              </span>
            </button>
          </div>
        </section>

        <section class="card waiting-instrument">
          <div class="waiting-card-head">
            <h2>仪器组</h2>
            <span class="waiting-card-count">{{ INSTRUMENT_GROUPS.length }}</span>
          </div>
          <div class="instrument-list">
            <div
              v-for="group in INSTRUMENT_GROUPS"
              :key="group.name"
              class="instrument-row"
              :class="{ selected: mySeat?.instrumentGroup === group.name, locked: !ownedGroups.has(group.name) }"
              :title="`${group.name} · ${group.tier} · ${group.instruments.join('、')}`"
              @click="selectGroup(group)"
            >
              <img
                v-if="instrumentIconUrlByName(group.instruments[0])"
                class="instrument-row-icon"
                :src="instrumentIconUrlByName(group.instruments[0]) ?? undefined"
                alt=""
                loading="lazy"
                draggable="false"
              />
              <div class="instrument-row-info">
                <b>{{ group.name }}</b>
                <span class="faint">
                  {{ group.tier }}
                  <template v-if="ownedGroups.has(group.name)"> · 剩余 {{ remainingInstruments(group.name).length }}/{{ group.instruments.length }}</template>
                  <template v-else> · 未拥有</template>
                </span>
              </div>
              <button
                v-if="!ownedGroups.has(group.name)"
                class="btn btn-xs instrument-row-action"
                :disabled="multiplayer.profileCurrency < group.price"
                @click.stop="buyGroup(group.name)"
              >购买 {{ formatMoney(group.price) }}</button>
              <button
                v-else-if="missingInstruments(group).length"
                class="btn btn-xs instrument-row-action"
                :disabled="multiplayer.profileCurrency < refillCost(group)"
                :title="`补全 ${missingInstruments(group).length} 件`"
                @click.stop="buyGroup(group.name)"
              >补全 {{ formatMoney(refillCost(group)) }}</button>
              <span v-else class="instrument-row-status">可用</span>
            </div>
          </div>
          <p v-if="multiplayer.notice" class="faint setup-hint">{{ multiplayer.notice }}</p>
        </section>
      </section>

      <!-- 对局 / 结束 -->
      <template v-else>
        <div v-if="room.status !== 'finished'" class="official-play">
          <!-- 左：席位与回合出价 -->
          <aside class="card official-seats">
            <div class="official-seat-list">
              <article
                v-for="seat in room.seats"
                :key="seat.id"
                class="official-seat"
                :class="{ you: seat.isYou, inactive: !seat.active }"
              >
                <div class="official-seat-player">
                  <div class="official-avatar">
                    <img
                      v-if="characterAvatarUrl(seat.characterName)"
                      :src="characterAvatarUrl(seat.characterName) ?? undefined"
                      :alt="seat.characterName ?? ''"
                      loading="lazy"
                      draggable="false"
                    />
                    <template v-else>{{ seat.name.slice(0, 1) }}</template>
                  </div>
                  <b class="official-nick">{{ seat.name }}</b>
                </div>
                <div
                  class="official-seat-rounds"
                  :style="{ gridTemplateColumns: `repeat(${roundNumbers.length}, minmax(0, 1fr))` }"
                >
                  <div
                    v-for="round in roundNumbers"
                    :key="`${seat.id}-round-${round}`"
                    class="official-seat-round"
                    :class="seatRoundState(seat, round)"
                  >
                    <button
                      v-if="roundInstrument(seat, round)"
                      class="official-seat-round-use has-instrument"
                      :title="`查看「${roundInstrument(seat, round)}」效果`"
                      :aria-label="`查看「${roundInstrument(seat, round)}」效果`"
                      @click.stop="seatInstrumentDetailName = roundInstrument(seat, round)"
                    >
                      <img
                        v-if="instrumentIconUrlByName(roundInstrument(seat, round) ?? '')"
                        :src="instrumentIconUrlByName(roundInstrument(seat, round) ?? '') ?? undefined"
                        :alt="roundInstrument(seat, round) ?? ''"
                        loading="lazy"
                        draggable="false"
                      />
                      <span v-else class="official-seat-round-empty">{{ (roundInstrument(seat, round) ?? '?').slice(0, 1) }}</span>
                    </button>
                    <span v-else class="official-seat-round-use">
                      <span class="official-seat-round-empty">·</span>
                    </span>
                    <span
                      class="official-seat-round-bid"
                      :class="{ 'masked-rank': room.darkBids && roundRank(seat, round) }"
                    >{{ roundBidText(seat, round) }}</span>
                  </div>
                  <div
                    v-if="isRevealing"
                    class="official-seat-bids-cover"
                  >
                    <span>{{ currentRoundFullBid(seat) }}</span>
                  </div>
                </div>
              </article>
            </div>
          </aside>

          <!-- 中：信息区 + 出价操作 -->
          <section class="official-info">
            <div class="official-head card">
              <div class="official-head-round">
                <b>{{ roundLabel }}</b>
              </div>
              <div
                class="official-head-timer"
                :class="{ urgent: secondsLeft !== null && secondsLeft <= 8 && room.status === 'playing' }"
              >
                <Clock3 />
                <span>{{ room.status === 'playing' ? (secondsLeft !== null ? secondsLeft : '—') : '—' }}</span>
                <small>SEC</small>
              </div>
            </div>

            <div ref="infoScrollRef" class="official-info-scroll">
              <div v-if="infoFeed.length === 0" class="faint official-empty-tip">暂无情报。</div>
              <div
                v-for="entry in infoFeed"
                :key="entry.id"
                class="official-feed-row"
                :class="entry.kind"
                :data-at="entry.at"
              >
                <img class="official-feed-icon" :src="intelIconUrl(entry.kind)" alt="" draggable="false">
                <div class="official-feed-body">
                  <b class="official-feed-title">{{ entry.title }}</b>
                  <span class="official-feed-text">{{ entry.text }}</span>
                </div>
              </div>
            </div>
          </section>
          <!-- 右：藏品库（固定最大展示高度，不随箱子行数变化） -->
          <aside class="card official-library">
            <div class="official-library-top">
              <span><span class="faint">当前估价</span> <b class="gold">{{ formatMoney(currentValuation) }}</b></span>
              <span class="official-box-type">{{ room.boxType || '未知箱型' }}</span>
            </div>
            <div class="official-library-board">
              <ItemGrid
                :items="boardItems"
                :rows="room.boxRows ?? 25"
                :selected-uid="selectedUid"
                :dark="room.specialRule === '天黑了'"
                known-flow
                icon-only
                @select="selectItem"
              />
            </div>
            <div v-if="selectedItemDetail" class="official-item-detail">
              <div class="item-detail-head">
                <b>{{ selectedItemDetail.full ? selectedItemDetail.name : selectedItemDetail.known ? '已知情报' : '未知藏品' }}</b>
                <span
                  v-if="selectedItemDetail.qualityLabel"
                  class="quality-pill"
                  :style="{ color: selectedItemDetail.qualityColor || undefined, borderColor: selectedItemDetail.qualityColor || undefined }"
                >{{ selectedItemDetail.qualityLabel }}</span>
              </div>
              <div class="item-detail-body">
                <span v-if="selectedItemDetail.full && selectedItemDetail.price !== null">
                  价格：<b class="gold">{{ formatMoney(selectedItemDetail.price) }}</b>
                </span>
                <span v-if="selectedItemDetail.full">品类：{{ selectedItemDetail.category }}</span>
                <span>尺寸：{{ selectedItemDetail.shape }}</span>
              </div>
            </div>
          </aside>

          <div v-if="room.status === 'playing'" class="official-bottom">
            <button class="official-tool-btn" :disabled="myInstrumentInfos.length === 0" @click="instrumentModalOpen = true">仪器</button>
            <div class="official-bottom-right">
              <button class="btn btn-danger" :disabled="submitting || !canAct" @click="passRound">放弃</button>
              <button
                class="btn btn-primary"
                :disabled="submitting || !canAct || Boolean(bidDisabledReason)"
                @click="bidModalOpen = true"
              >
                <Gavel />
                出价
              </button>
            </div>
          </div>

          <div v-if="seatInstrumentDetail" class="official-modal-mask" @click.self="seatInstrumentDetailName = null">
            <div class="official-modal instrument-detail-modal">
              <div class="official-modal-head">
                <b>{{ seatInstrumentDetail.name }}</b>
                <button class="modal-close" @click="seatInstrumentDetailName = null">×</button>
              </div>
              <div class="official-modal-body">
                <div class="instrument-detail-card">
                  <img
                    v-if="seatInstrumentDetail.icon"
                    :src="seatInstrumentDetail.icon ?? undefined"
                    :alt="seatInstrumentDetail.name"
                    draggable="false"
                  />
                  <p>{{ seatInstrumentDetail.effect }}</p>
                </div>
              </div>
            </div>
          </div>

          <div v-if="instrumentModalOpen" class="official-modal-mask" @click.self="instrumentModalOpen = false">
            <div class="official-modal">
              <div class="official-modal-head">
                <b>仪器</b>
                <button class="modal-close" @click="instrumentModalOpen = false">×</button>
              </div>
              <div class="official-modal-body">
                <div v-if="myInstrumentInfos.length" class="official-modal-instruments">
                  <button
                    v-for="instrument in myInstrumentInfos"
                    :key="instrument.name"
                    class="instrument-item"
                    :class="{ used: instrument.used, 'round-blocked': !instrument.used && !instrument.usable }"
                    :disabled="!instrument.usable || instrumentPending"
                    @click="useInstrument(instrument.name)"
                  >
                    <span class="instrument-main">
                      <span class="instrument-name-row">
                        <img
                          v-if="instrumentIconUrlByName(instrument.name)"
                          class="instrument-item-icon"
                          :src="instrumentIconUrlByName(instrument.name) ?? undefined"
                          alt=""
                          loading="lazy"
                          draggable="false"
                        />
                        <span class="instrument-name">{{ instrument.name }}</span>
                      </span>
                      <span class="instrument-effect">{{ instrument.effect }}</span>
                    </span>
                    <span class="instrument-state">{{ instrument.state }}</span>
                  </button>
                </div>
                <p v-else class="faint">未携带仪器组。</p>
                <p v-if="usedInstrumentThisRound" class="faint instrument-tip">本回合已使用过仪器，下回合重置。</p>
                <p v-else-if="!canUseInstrument" class="faint instrument-tip">当前阶段不能使用仪器。</p>
              </div>
            </div>
          </div>

          <div v-if="bidModalOpen" class="official-modal-mask" @click.self="bidModalOpen = false">
            <div class="official-modal bid-modal">
              <div class="official-modal-head">
                <b>出价</b>
                <button class="modal-close" @click="bidModalOpen = false">×</button>
              </div>
              <div class="official-modal-body">
                <div v-if="spectating" class="spectate-box">
                  你在第 5 回合未并列领先，第 6 回合加赛只能观战。
                </div>
                <div v-else-if="bidDisabledReason" class="submitted-state">
                  <span class="pulse-dot"></span>
                  <b>{{ bidDisabledReason }}</b>
                </div>
                <template v-else>
                  <div class="bid-pad-layout">
                    <div class="bid-keypad">
                      <div class="bid-keypad-digits">
                        <button
                          v-for="digit in ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '00', '0000']"
                          :key="`bid-key-${digit}`"
                          class="bid-key"
                          @click="appendBidDigits(digit)"
                        >{{ digit }}</button>
                      </div>
                      <div class="bid-keypad-actions">
                        <button class="bid-key bid-key-action" @click="backspaceBid">⌫</button>
                        <button
                          class="bid-key bid-key-action bid-multiplier"
                          :disabled="currentBuyoutMultiplier === null"
                          :title="currentBuyoutMultiplier === null ? '本回合无倍率' : `当前金额乘以 ${currentBuyoutMultiplier}x，可连续点击`"
                          @click="applyBuyoutMultiplier"
                        >{{ currentBuyoutMultiplier ? `${currentBuyoutMultiplier.toFixed(1)}x` : '—' }}</button>
                        <button class="bid-key bid-key-action" @click="useLastBid">上轮出价</button>
                        <button class="bid-key bid-key-action" @click="clearBid">清空</button>
                      </div>
                    </div>
                    <div class="bid-pad-info">
                      <h3>请输入你愿意出的价格</h3>
                      <p class="faint">推荐出价参考: {{ formatMoney(recommendedBid) }}</p>
                      <p class="bid-range">可输入范围 {{ formatMoney(minBid) }} ~ {{ formatMoney(maxBid) }}</p>
                      <div class="bid-amount">{{ formatMoney(bidInput === '' ? 0 : Number(bidInput)) }}</div>
                      <p v-if="room.round === 6" class="faint tie-hint">加赛下限：你第 5 回合的出价 {{ formatMoney(minBid) }}</p>
                      <p v-if="localNotice" class="local-error">{{ localNotice }}</p>
                      <button
                        class="btn btn-primary bid-confirm"
                        :disabled="submitting || !canAct || !bidAmountValid"
                        @click="confirmBid"
                      >确认出价</button>
                    </div>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>
        <!-- 结算 -->
        <div v-if="settlementVisible" class="settlement-overlay">
          <div class="settlement-modal">
            <div class="settlement-main">
              <div class="settlement-head">
                <h2>竞拍结束</h2>
                <span v-if="currentSettlement" class="faint">
                  {{ currentSettlement.roomCode }} · {{ formatRecordTime(currentSettlement.finishedAt) }}
                </span>
              </div>

              <div v-if="currentSettlement" class="settlement-winner">
                <div class="settlement-avatar">
                  <img
                    v-if="characterAvatarUrl(settlementWinnerSeat?.characterName)"
                    :src="characterAvatarUrl(settlementWinnerSeat?.characterName) ?? undefined"
                    :alt="settlementWinnerSeat?.characterName ?? ''"
                    loading="lazy"
                    draggable="false"
                  />
                  <template v-else>{{ (currentSettlement.winnerName ?? '—').slice(0, 1) }}</template>
                </div>
                <div class="settlement-winner-text">
                  <b>{{ settlementTitle }}</b>
                  <span class="faint">{{ settlementWinnerSeat?.characterName ?? '竞拍助手' }} · {{ settlementWinnerSeat?.instrumentGroup ?? '仪器组' }}</span>
                </div>
              </div>

              <template v-if="currentSettlement">
                <div class="settlement-stat-grid">
                  <div class="settlement-stat">
                    <span class="faint">最终成交价</span>
                    <b>{{ currentSettlement.finalPrice !== null ? formatMoney(currentSettlement.finalPrice) : '—' }}</b>
                  </div>
                  <div class="settlement-stat">
                    <span class="faint">实际价值</span>
                    <b>{{ formatMoney(currentSettlement.realTotal) }}</b>
                  </div>
                  <div class="settlement-stat">
                    <span class="faint">收益</span>
                    <b :class="profitClass(settlementWinnerProfit)">{{ formatSignedMoney(settlementWinnerProfit) }}</b>
                  </div>
                </div>

                <div v-if="settlementGradeInfo" class="settlement-performance">
                  <span class="faint">竞拍表现</span>
                  <div class="settlement-grade-row">
                    <b class="settlement-grade" :style="{ color: settlementGradeInfo.color, textShadow: `0 0 24px ${settlementGradeInfo.color}66` }">{{ settlementGradeInfo.grade }}</b>
                    <span class="settlement-grade-text">{{ settlementGradeInfo.text }}</span>
                  </div>
                </div>
              </template>
              <div v-else class="settlement-waiting">
                <span class="pulse-dot"></span>
                <b>等待服务器推送本局结算数据…</b>
              </div>
            </div>

            <aside class="settlement-side">
              <div v-if="settlementBoard.placed.length" class="settlement-board-scroll">
                <div class="settlement-board" :style="{ aspectRatio: `10 / ${settlementBoard.rows}` }">
                  <div class="settlement-board-cells">
                    <div v-for="cell in settlementBoard.cells" :key="`settle-cell-${cell}`" class="settlement-board-cell"></div>
                  </div>
                  <GridCollectionTile
                    v-for="(entry, index) in settlementBoard.placed"
                    :key="`settle-${index}`"
                    class="settlement-tile"
                    :class="{ selectable: isSettlementWinner }"
                    :style="settlementTileStyle(entry)"
                    :icon="itemGridIconUrlByName(entry.item.name)"
                    :alt="entry.item.name"
                    :color="qualityColor(entry.item.quality)"
                    :selected="isSettlementWinner && selectedSettlementIndices.includes(entry.index)"
                    :title="entry.item.name"
                    @click="toggleSettlementSelection(entry.index)"
                  />
                </div>
              </div>
              <p v-else class="faint settlement-empty">暂无藏品。</p>
            </aside>

            <div class="settlement-footer">
              <div class="settlement-footer-left">
                <span class="settlement-reward">
                  奖励金获取 <b>{{ formatMoney(settlementReward) }}</b>
                </span>
                <button class="btn" @click="backToLobby">退出房间</button>
                <button class="btn btn-primary" @click="returnToRoom">返回房间</button>
              </div>
              <div v-if="isSettlementWinner" class="settlement-footer-right">
                <div v-if="settlementQualityOptions.length" class="settlement-quality-row">
                  <span class="settlement-quality-label">品级筛选</span>
                  <div class="settlement-quality-filter">
                    <button
                      v-for="option in settlementQualityOptions"
                      :key="option.quality"
                      class="settlement-quality-dot"
                      :class="{ active: isQualityFullySelected(option.quality) }"
                      :data-quality="option.quality"
                      :style="{ '--dot': option.color }"
                      :title="`${option.label} · ${option.count} 件`"
                      @click="toggleSettlementQuality(option.quality)"
                    ><span></span></button>
                  </div>
                </div>
                <div class="settlement-sell-panel">
                  <span class="settlement-sell-total">
                    已选 {{ selectedSettlementEntries.length }} 件 · 出售价值
                    <b>{{ formatMoney(selectedSettlementValue) }}</b>
                  </span>
                  <div class="settlement-sell-actions">
                    <button
                      class="btn btn-primary settlement-sell-all"
                      :disabled="!selectedSettlementEntries.length || !multiplayer.settlementApplied || sellingSettlementItem"
                      title="出售当前选中的结算藏品"
                      @click="sellSelectedSettlementItems"
                    >一键出售</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-if="returnedToRoomPending" class="settlement-return-wait">
          <div class="settlement-return-card">
            <span class="pulse-dot"></span>
            <b>已返回房间</b>
            <span class="faint">等待其他玩家返回房间。</span>
            <button class="btn" @click="backToLobby">退出房间</button>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.room-page {
  padding-bottom: 6px;
  gap: 6px;
  overflow-x: hidden;
  overflow-y: auto;
}
.room-titlebar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
}
.room-titlebar.compact {
  align-items: center;
}
.room-titlebar.compact .page-title {
  font-size: 18px;
  margin: 0;
}
.room-titlebar.compact .page-sub {
  display: none;
}
.room-toolbar.compact {
  padding: 5px 10px;
  margin-bottom: 8px;
  gap: 10px;
  flex-wrap: nowrap;
}
.room-toolbar.compact .room-meta {
  display: none;
}
.room-toolbar.compact .room-code {
  font-size: 16px;
}
.connection-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--text-faint);
  font-size: 12px;
  white-space: nowrap;
}
.connection-pill.online {
  color: var(--green);
  border-color: rgba(70, 217, 160, 0.35);
}
.connection-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-faint);
}
.connection-pill.online .connection-dot {
  background: var(--green);
  box-shadow: 0 0 0 4px rgba(70, 217, 160, 0.1);
}
.error-banner {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  margin-bottom: 14px;
  border: 1px solid rgba(255, 95, 109, 0.4);
  border-radius: 10px;
  background: rgba(255, 95, 109, 0.08);
  color: #ff9aa3;
  font-size: 13px;
}
.lobby-grid {
  align-items: start;
}
.lobby-nick {
  margin-bottom: 10px;
  padding: 10px 12px;
}
.lobby-nick .field {
  margin-top: 0;
}
.lobby-venue-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  gap: 10px;
  margin-bottom: 0;
}
.venue-create-card {
  height: 100%;
  min-height: 0;
  padding: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.venue-create-art {
  flex: 1;
  min-height: 110px;
  height: auto;
  background-size: cover;
  background-position: center;
}
.venue-create-body {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px 12px;
}
.venue-name-row h2 {
  margin: 0;
  font-size: 16px;
}
.venue-info-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-dim);
  font-size: 11px;
}
.venue-info-row b {
  color: var(--text);
  font-size: 12px;
}
.venue-create-btn {
  margin-top: 2px;
}
.venue-code-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.venue-code-input {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text);
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-align: center;
  text-transform: uppercase;
  outline: none;
}
.venue-code-input:focus {
  border-color: var(--accent);
}
.venue-join-btn {
  flex: 0 0 auto;
  margin-top: 0 !important;
  padding: 8px 10px;
  white-space: nowrap;
}
.lobby-join {
  max-width: 720px;
}
.lobby-join-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.lobby-join-row .code-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 10px 12px;
}
.lobby-join-row .btn {
  flex: 0 0 auto;
  margin-top: 0;
  white-space: nowrap;
}
@media (max-width: 900px) {
  .lobby-venue-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.create-card,
.join-card {
  min-height: 440px;
}
.section-kicker {
  color: var(--accent);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.15em;
  margin-bottom: 8px;
}
.card h2 {
  margin: 0 0 8px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 16px;
  color: var(--text-dim);
  font-size: 12px;
}
.field input,
.field select {
  width: 100%;
  padding: 11px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg);
  color: var(--text);
  outline: none;
}
.field input:focus,
.field select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(180, 140, 255, 0.12);
}
.code-input {
  font-size: 20px !important;
  font-weight: 800;
  letter-spacing: 0.18em;
  text-align: center;
  text-transform: uppercase;
}
.venue-hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.6;
}
.create-card .btn,
.join-card .btn {
  margin-top: 16px;
}
.room-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 26px;
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.room-list-head h3 {
  margin: 0;
  font-size: 15px;
}
.empty-lobby {
  color: var(--text-faint);
  font-size: 13px;
  padding: 18px 0;
}
.open-room {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 12px;
  margin-top: 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.open-room:hover {
  border-color: var(--accent);
}
.open-room b {
  display: block;
  color: var(--gold);
  letter-spacing: 0.08em;
}
.open-room small {
  display: block;
  margin-top: 3px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.room-human-count {
  font-size: 12px;
  color: var(--text-dim);
  white-space: nowrap;
}
.my-record-card {
  margin-top: 16px;
}
.my-record-card h3 {
  margin: 0;
}
.record-hint {
  font-size: 11px;
}
.record-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.record-stat {
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
}
.record-stat span {
  display: block;
  color: var(--text-faint);
  font-size: 10px;
}
.record-stat strong {
  display: block;
  margin-top: 4px;
  font-size: 17px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.record-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}
.record-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12px;
  min-width: 0;
}
.record-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.record-room {
  color: var(--gold);
  letter-spacing: 0.08em;
}
.record-meta {
  color: var(--text-faint);
  font-size: 11px;
}
.record-result {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--bg-3);
  border: 1px solid var(--line);
  color: var(--text-dim);
  font-size: 10px;
  white-space: nowrap;
}
.record-result.winner {
  border-color: rgba(70, 217, 160, 0.4);
  background: rgba(70, 217, 160, 0.12);
  color: var(--green);
}
.record-profit {
  margin-left: auto;
  font-weight: 800;
  white-space: nowrap;
}
.room-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
  padding: 6px 10px;
  flex-wrap: wrap;
}
.room-code-block {
  display: flex;
  align-items: center;
  gap: 9px;
}
.room-code-block .faint {
  font-size: 12px;
}
.room-code {
  border: 0;
  background: transparent;
  color: var(--gold);
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 0.1em;
  cursor: pointer;
  padding: 0;
}
.copy-state {
  color: var(--text-faint);
  font-size: 11px;
}
.room-copy-btn {
  padding: 2px 7px;
  font-size: 10px;
}
.room-meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.room-meta span {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--bg-3);
  color: var(--text-dim);
  font-size: 10px;
  white-space: nowrap;
}
.room-toolbar .btn {
  padding: 5px 12px;
  font-size: 12px;
  border-radius: 8px;
}
.room-toolbar-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.waiting-layout {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  align-items: stretch;
  min-width: 0;
  overflow: hidden;
}
.waiting-layout > *,
.playing-layout > *,
.items-card,
.playing-side {
  min-width: 0;
}
.waiting-layout > .card {
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.waiting-layout h2 {
  margin: 0;
}
.waiting-player-list {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 7px;
  overflow: hidden;
}
.waiting-seat {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  gap: 10px;
  min-height: 0;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--bg-2);
}
.waiting-seat.empty {
  border-style: dashed;
  color: var(--text-faint);
}
.wait-index {
  flex: 0 0 auto;
  width: 18px;
  color: var(--text-faint);
  font-size: 10px;
}
.wait-avatar {
  flex: 0 0 auto;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent-2), var(--accent));
  color: #fff;
  font-size: 15px;
  font-weight: 800;
}
.wait-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
}
.wait-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.wait-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex-wrap: wrap;
}
.wait-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.wait-loadout {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-dim);
  font-size: 10px;
}
.wait-ready {
  flex: 0 0 auto;
  color: var(--text-faint);
  font-size: 10px;
  white-space: nowrap;
}
.wait-ready.ready {
  color: var(--green);
  font-weight: 700;
}
.character-grid,
.instrument-grid {
  display: grid;
  gap: 7px;
  min-height: 0;
  flex: 1;
  align-content: start;
  grid-auto-rows: max-content;
  overflow-y: auto;
}
.character-grid {
  display: flex;
  flex-direction: column;
  align-content: stretch;
  grid-auto-rows: auto;
  overflow-x: hidden;
  overflow-y: auto;
}
.instrument-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  flex: 0 1 190px;
}
@media (max-width: 1100px) {
  .character-text {
    padding: 8px 4px 3px;
  }
  .character-name {
    font-size: 10px;
  }
}
@media (max-height: 420px) {
  .waiting-player-list,
  .character-grid,
  .instrument-list {
    gap: 5px;
  }
  .waiting-seat {
    min-height: 0;
    padding: 6px 8px;
  }
  .wait-avatar {
    width: 34px;
    height: 34px;
  }
  .character-text {
    padding: 6px 3px 2px;
  }
  .character-name {
    font-size: 9px;
  }
  .instrument-row {
    padding: 5px 7px;
  }
  .instrument-row-icon {
    flex-basis: 26px;
    width: 26px;
    height: 26px;
  }
  .room-toolbar {
    margin-bottom: 2px;
  }
}
.buy-groups {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.buy-group-list {
  max-height: 150px;
  overflow-y: auto;
}
.character-card,
.instrument-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-2);
  color: var(--text);
  cursor: pointer;
  min-width: 0;
}
.character-card {
  position: relative;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
  height: auto;
  min-height: 56px;
  padding: 5px 6px;
  overflow: hidden;
}
.instrument-card {
  padding: 8px 6px;
}
.character-card:hover,
.instrument-card:hover {
  border-color: var(--line-2);
  background: var(--bg-3);
}
.character-card.selected,
.instrument-card.selected {
  border-color: var(--gold);
  box-shadow: 0 0 0 1px rgba(255, 201, 77, 0.45);
}
.instrument-card:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.character-portrait {
  position: static;
  flex: 0 0 38px;
  width: 38px;
  height: 38px;
  object-fit: cover;
  object-position: center 18%;
  border-radius: 4px;
}
.character-text,
.instrument-text {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}
.character-text {
  position: static;
  left: auto;
  right: auto;
  bottom: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 0;
  background: none;
}
.character-name,
.instrument-name {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  font-size: 10px;
}

.character-title-row {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  min-width: 0;
}

.character-name {
  flex: 0 0 auto;
  width: auto;
}

.character-skill {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--gold-2);
  font-size: 8px;
  font-style: normal;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.character-skill-desc {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text-dim);
  font-size: 8.5px;
  line-height: 1.35;
  text-align: left;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.character-name {
  color: #fff;
  text-align: center;
  font-size: 11px;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
}
.character-skill,
.instrument-tier {
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  color: var(--text-dim);
  font-size: 8px;
}
.instrument-list {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
}
.instrument-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-2);
  cursor: pointer;
  min-width: 0;
}
.instrument-row:hover {
  border-color: var(--line-2);
}
.instrument-row.selected {
  border-color: var(--gold);
  box-shadow: 0 0 0 1px rgba(255, 201, 77, 0.45);
}
.instrument-row.locked {
  opacity: 0.55;
}
.instrument-row-icon {
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  object-fit: contain;
}
.instrument-row-info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}
.instrument-row-info b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
.instrument-row-info span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 9px;
}
.instrument-row-action {
  flex: 0 0 auto;
  padding: 4px 8px;
  font-size: 10px;
}
.instrument-row-status {
  flex: 0 0 auto;
  color: var(--green);
  font-size: 10px;
}
.waiting-character h3,
.waiting-instrument h3 {
  margin: 0 0 8px;
}
.waiting-character .field,
.waiting-instrument .field {
  margin-top: 0;
}
.waiting-character,
.waiting-instrument {
  min-height: 100%;
}
.seat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 18px;
}
.seat-card {
  position: relative;
  min-height: 158px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg-2);
  min-width: 0;
}
.seat-card.empty {
  border-style: dashed;
  color: var(--text-faint);
}
.seat-card.occupied {
  border-color: rgba(180, 140, 255, 0.35);
}
.seat-index {
  position: absolute;
  top: 10px;
  left: 12px;
  color: var(--text-faint);
  font-size: 10px;
}
.seat-avatar {
  display: grid;
  width: 52px;
  height: 52px;
  place-items: center;
  border-radius: 50%;
  overflow: hidden;
  background: linear-gradient(135deg, var(--accent-2), var(--accent));
  color: #fff;
  font-size: 20px;
  font-weight: 800;
}

.seat-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
}
.seat-card.empty .seat-avatar {
  background: var(--bg-3);
  color: var(--text-faint);
  border: 1px dashed var(--line-2);
}
.seat-ready {
  color: var(--text-faint);
  font-size: 11px;
}
.seat-ready.ready {
  color: var(--green);
  font-weight: 700;
}

/* 席位卡改为横向排布：头像在左，信息在右，避免大字居中留空 */
.seat-card {
  min-height: 0;
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  text-align: left;
}
.seat-avatar {
  width: 48px;
  height: 48px;
  align-self: center;
}
.seat-index {
  left: auto;
  right: 12px;
  top: 8px;
}
.seat-info {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
}
.seat-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}
.seat-card .seat-loadout {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: flex-start;
  gap: 4px 8px;
  font-size: 11px;
}
.seat-ready {
  align-self: center;
  white-space: nowrap;
}
.seat-card.empty {
  min-height: 0;
}

.buy-groups {
  margin: 4px 0 8px;
  font-size: 12px;
  color: var(--text-dim);
}
.buy-groups summary {
  cursor: pointer;
  padding: 4px 0;
  color: var(--text-faint);
}
.buy-group-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 180px;
  overflow-y: auto;
  padding: 4px 0;
}
.buy-group-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.buy-group-name {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.buy-group-name small {
  color: var(--text-faint);
  font-size: 10px;
}
.start-card h3 {
  margin: 0 0 9px;
}
.ai-status {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 16px 0;
  padding: 11px;
  border-radius: 10px;
  background: var(--bg-2);
  color: var(--text-dim);
  font-size: 12px;
}
.ai-orb {
  width: 9px;
  height: 9px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--blue);
  box-shadow: 0 0 0 5px rgba(70, 182, 255, 0.1);
}
.host-hint {
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.6;
  margin-bottom: 14px;
}
.host-hint b {
  color: var(--gold);
}
.wait-host {
  font-size: 12px;
  line-height: 1.6;
}
.waiting-rules {
  margin-top: 16px;
  border-top: 1px solid var(--line);
  padding-top: 12px;
  color: var(--text-faint);
  font-size: 11px;
  line-height: 1.7;
}
.waiting-rules p {
  margin: 0;
}
.status-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}
.status-strip div {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--panel);
  min-width: 0;
}
.status-strip span {
  color: var(--text-faint);
  font-size: 10px;
}
.status-strip strong {
  font-size: 17px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gold {
  color: var(--gold) !important;
}
.urgent {
  color: var(--red);
}
.box-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  margin-bottom: 16px;
  padding: 12px 16px;
  font-size: 13px;
}
.box-banner-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.rule-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-left: auto;
}
.rule-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(240, 200, 103, 0.1);
  border: 1px solid rgba(240, 200, 103, 0.35);
  color: var(--gold);
  white-space: nowrap;
}
.playing-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(300px, 0.8fr);
  gap: 16px;
  align-items: start;
  min-width: 0;
}
.playing-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.items-card h3,
.bid-card h3,
.playing-side h3,
.log-card h3,
.clue-card h3 {
  margin-top: 0;
}
.dark-hint {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(70, 120, 200, 0.35);
  background: rgba(10, 14, 26, 0.6);
  color: #9fb6d8;
  font-size: 12px;
  line-height: 1.6;
}
.board-wrap {
  display: flex;
  justify-content: center;
  margin-top: 14px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: 12px;
  font-size: 11px;
  color: var(--text-faint);
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 4px;
}
.dot.outline {
  background: rgba(167, 162, 196, 0.2);
  border: 1px solid rgba(167, 162, 196, 0.5);
}
.dot.color {
  background: var(--accent);
  opacity: 0.85;
}
.dot.glow {
  background: rgba(180, 140, 255, 0.3);
  border: 1px solid var(--accent);
  box-shadow: 0 0 8px rgba(180, 140, 255, 0.4);
}
.dot.full {
  background: rgba(240, 200, 103, 0.5);
  border: 1px solid var(--gold);
  box-shadow: 0 0 8px rgba(240, 200, 103, 0.4);
}
.board-hint {
  margin: 12px 0 0;
  font-size: 12px;
}
.item-detail {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg-2);
  min-width: 0;
}
.item-detail-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.quality-pill {
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid currentColor;
  font-size: 11px;
  white-space: nowrap;
}
.detail-known {
  font-size: 11px;
}
.item-detail-body {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-dim);
}
.rule-text {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--text-faint);
  line-height: 1.6;
}
.bid-input-row {
  display: flex;
  gap: 7px;
  margin: 12px 0 8px;
  min-width: 0;
}
.bid-input {
  min-width: 0;
  flex: 1;
  padding: 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--bg);
  color: var(--text);
  text-align: center;
  font-size: 18px;
  font-weight: 800;
}
.mini {
  padding: 6px 9px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--bg-3);
  color: var(--text);
  cursor: pointer;
  font-size: 11px;
  white-space: nowrap;
}
.quick-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 4px;
}
.tie-hint {
  margin: 6px 0 0;
  font-size: 11px;
}
.local-error {
  margin: 8px 0 0;
  color: var(--red);
  font-size: 12px;
}
.submitted-state {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 88px;
  color: var(--text-dim);
  font-size: 13px;
}
.spectate-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 11px;
  border: 1px solid rgba(240, 200, 103, 0.35);
  border-radius: 10px;
  background: rgba(240, 200, 103, 0.07);
  color: var(--gold);
  font-size: 12px;
  line-height: 1.6;
}
.pulse-dot {
  width: 8px;
  height: 8px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--green);
  animation: pulse 1.4s ease infinite;
}
.clue-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 12px;
  max-height: 200px;
  overflow: auto;
}
.clue-row {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}
.clue-empty {
  margin: 12px 0 0;
  font-size: 12px;
}
.seat-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
}
.seat-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-radius: 9px;
  background: var(--bg-2);
  font-size: 12px;
  min-width: 0;
}
.seat-row.you {
  border: 1px solid rgba(180, 140, 255, 0.32);
}
.seat-row.inactive {
  opacity: 0.55;
}
.mini-avatar {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 50%;
  background: var(--bg-3);
  color: var(--accent);
  font-weight: 800;
}
.seat-name {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.seat-name small {
  color: var(--text-faint);
  font-size: 9px;
  white-space: nowrap;
}
.host-mark {
  color: var(--gold) !important;
}
.seat-state {
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-faint);
  white-space: nowrap;
}
.seat-state.active {
  color: var(--green);
}
.seat-bid {
  flex: 0 0 auto;
  margin-left: 2px;
  color: var(--gold);
  white-space: nowrap;
}
.log-card {
  margin-top: 16px;
}
.room-log {
  max-height: 220px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--text-dim);
}
.result-price {
  margin: 14px 0 4px;
  color: var(--gold);
  font-size: 32px;
  font-weight: 900;
}
.settlement-card {
  margin-top: 16px;
}
.settlement-card h3 {
  margin: 0;
}
.settlement-meta {
  font-size: 11px;
}
.settlement-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
  margin-top: 14px;
  font-size: 13px;
}
.settlement-title {
  font-size: 17px;
  font-weight: 800;
}
.settlement-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}
.settlement-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  font-size: 12px;
  min-width: 0;
}
.settlement-row.you {
  border-color: rgba(180, 140, 255, 0.32);
}
.settlement-who {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}
.settlement-name {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.settlement-role {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--bg-3);
  color: var(--text-faint);
  font-size: 10px;
  white-space: nowrap;
}
.settlement-role.winner {
  background: rgba(240, 200, 103, 0.13);
  color: var(--gold);
}
.settlement-you {
  color: var(--accent);
  font-size: 10px;
  white-space: nowrap;
}
.settlement-numbers {
  display: flex;
  gap: 14px;
  margin-left: auto;
  white-space: nowrap;
  color: var(--text-faint);
  font-size: 11px;
}
.settlement-numbers b {
  color: var(--text);
  font-size: 12px;
}
.settlement-items {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  width: 100%;
  font-size: 11px;
}
.settle-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-3);
  color: var(--text-dim);
  white-space: nowrap;
}

.settle-icon {
  width: 20px;
  height: 20px;
  object-fit: contain;
}
.my-items {
  margin-top: 16px;
  padding: 12px;
  border: 1px solid rgba(70, 217, 160, 0.25);
  border-radius: 10px;
  background: rgba(70, 217, 160, 0.06);
}
.my-items h4 {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--green);
}
.my-items-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}
.my-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
}
.my-item b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.settlement-note {
  margin: 14px 0 0;
  padding: 9px 11px;
  border: 1px solid rgba(70, 217, 160, 0.25);
  border-radius: 9px;
  background: rgba(70, 217, 160, 0.08);
  color: var(--green);
  font-size: 11px;
}
.settlement-note.pending {
  border-color: rgba(240, 200, 103, 0.3);
  background: rgba(240, 200, 103, 0.07);
  color: var(--gold);
}
.settlement-waiting {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 64px;
  color: var(--text-dim);
  font-size: 12px;
}

/* ---- 协议 C2：角色 / 仪器 ---- */
.waiting-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.setup-card h3 {
  margin: 0 0 4px;
}
.setup-card .field {
  margin-top: 14px;
}
.setup-card .field select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg);
  color: var(--text);
  outline: none;
}
.choice-detail {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  min-width: 0;
}
.choice-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-weight: 700;
  font-size: 13px;
}

.choice-avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  object-fit: cover;
  object-position: center 18%;
  border: 1px solid rgba(255, 159, 67, 0.45);
}
.choice-effect {
  margin: 7px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-dim);
  overflow-wrap: anywhere;
}
.tag {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(180, 140, 255, 0.14);
  border: 1px solid rgba(180, 140, 255, 0.32);
  color: var(--accent);
  font-weight: 500;
  white-space: nowrap;
}
.instrument-chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.instrument-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-3);
  border: 1px solid var(--line);
  color: var(--text-dim);
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.instrument-chip-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
}
.setup-hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.6;
}
.seat-loadout {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--text-dim);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.seat-loadout .faint {
  font-size: 10px;
}
.loadout-card h3 {
  margin: 0;
}
.role-summary {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  min-width: 0;
}
.instrument-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--bg-3);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
  min-width: 0;
}
.instrument-item:hover:not(:disabled) {
  border-color: var(--accent);
}
.instrument-item:disabled {
  cursor: not-allowed;
}
.instrument-item.used {
  opacity: 0.45;
}
.instrument-item.round-blocked {
  opacity: 0.78;
}
.instrument-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  text-align: left;
}

.instrument-name-row {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.instrument-item-icon {
  width: 20px;
  height: 20px;
  object-fit: contain;
  flex: 0 0 auto;
}
.instrument-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.instrument-effect {
  font-size: 10px;
  line-height: 1.45;
  color: var(--text-faint);
  overflow-wrap: anywhere;
}
.instrument-state {
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-faint);
  white-space: nowrap;
}
.instrument-item:not(:disabled) .instrument-state {
  color: var(--green);
}
.instrument-tip {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
}
.reveal-list {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  max-height: 220px;
  overflow-y: auto;
}
.reveal-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  margin-bottom: 8px;
}
.reveal-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-dim);
  min-width: 0;
}
.reveal-kind {
  flex: 0 0 auto;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  background: rgba(70, 182, 255, 0.12);
  border: 1px solid rgba(70, 182, 255, 0.35);
  color: var(--blue);
  white-space: nowrap;
}
.reveal-kind.skill {
  background: rgba(180, 140, 255, 0.12);
  border-color: rgba(180, 140, 255, 0.35);
  color: var(--accent);
}
.reveal-text {
  min-width: 0;
  overflow-wrap: anywhere;
}
@keyframes pulse {
  50% {
    opacity: 0.35;
    box-shadow: 0 0 0 6px rgba(70, 217, 160, 0.08);
  }
}
@media (max-width: 900px) and (orientation: portrait) {
  .room-titlebar {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }
  .waiting-layout,
  .playing-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .room-meta {
    margin-left: 0;
  }
  .record-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) and (orientation: portrait) {
  .status-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .status-strip div:last-child {
    grid-column: 1 / -1;
  }
  .seat-grid {
    grid-template-columns: 1fr;
  }
  .room-code {
    font-size: 20px;
  }
  .create-card,
  .join-card {
    min-height: 0;
  }
  .settlement-name {
    max-width: 110px;
  }
  .settlement-numbers {
    width: 100%;
    margin-left: 0;
    justify-content: space-between;
  }
  .record-stat {
    padding: 8px 9px;
  }
  .record-stat strong {
    font-size: 14px;
  }
}
/* ---- 官方三栏对局布局：左席位 / 中信息 / 右藏品库 ---- */
.official-play {
  height: calc(100dvh - 72px);
  min-height: 320px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 8px;
  padding-bottom: 0;
  overflow: hidden;
}
.official-seats,
.official-info,
.official-library {
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  grid-row: 1;
}
.official-bottom {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 2px 2px;
  position: relative;
  z-index: 2;
}
.official-tool-btn {
  height: 34px;
  padding: 0 24px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
  font-family: inherit;
  font-size: 14px;
  cursor: pointer;
}
.official-bottom-right {
  display: flex;
  gap: 8px;
}
.official-bottom-right .btn {
  min-width: 92px;
  padding: 7px 22px;
  border-radius: 999px;
}
.official-library-top {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
}
.official-info-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 2px 6px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.official-block-label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11px;
  font-weight: 800;
  color: var(--text-dim);
}
.official-block-sub {
  font-size: 9px;
  font-weight: 500;
  color: var(--text-faint);
}
.official-skill-desc {
  margin: 0;
  font-size: 10px;
  line-height: 1.4;
  color: var(--text-faint);
}
.official-effect-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.official-effect-row {
  display: flex;
  gap: 6px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-dim);
}
.official-effect-tag {
  flex: 0 0 auto;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(255, 159, 67, 0.15);
  color: var(--orange);
  font-size: 9px;
}
.official-effect-row.skill .official-effect-tag {
  background: rgba(180, 140, 255, 0.18);
  color: #c9a7ff;
}
.official-empty-tip {
  margin: 0;
  font-size: 10px;
}
.official-feed-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.035);
  font-size: 11px;
  line-height: 1.5;
}
.official-feed-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.official-feed-title {
  font-size: 12px;
  font-weight: 800;
  line-height: 1.35;
  color: var(--gold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.official-feed-icon {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  object-fit: contain;
}
.official-feed-tag {
  flex: 0 0 auto;
  padding: 0 4px;
  border-radius: 3px;
  font-size: 9px;
  line-height: 1.6;
  background: rgba(255, 255, 255, 0.09);
  color: var(--text-faint);
}
.official-feed-row.clue .official-feed-tag {
  color: #9fc4ff;
}
.official-feed-row.skill .official-feed-tag {
  color: #c9a7ff;
}
.official-feed-row.instrument .official-feed-tag {
  color: var(--orange);
}
.official-feed-text {
  min-width: 0;
  color: var(--text-dim);
}
.official-modal-mask {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: grid;
  place-items: center;
  padding:
    calc(20px + var(--safe-area-top))
    calc(20px + var(--safe-area-right))
    calc(20px + var(--safe-area-bottom))
    calc(20px + var(--safe-area-left));
  overflow: hidden;
  background: rgba(0, 0, 0, 0.65);
}
.official-modal {
  width: min(480px, 92vw);
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: var(--bg-2);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  overflow: hidden;
}
.bid-modal {
  width: min(860px, 94vw);
}
.bid-pad-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(230px, 0.9fr);
  gap: 14px;
  align-items: stretch;
  min-width: 0;
  max-width: 100%;
}
.bid-keypad {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(74px, 1fr);
  gap: 8px;
  min-width: 0;
}
.bid-keypad-digits {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.bid-keypad-actions {
  display: grid;
  grid-template-rows: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.bid-key {
  min-height: 58px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #3a3a3d;
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  cursor: pointer;
  transition: background 0.12s ease, transform 0.08s ease;
}
.bid-key:hover {
  background: #47474b;
}
.bid-key:active {
  transform: translateY(1px);
}
.bid-key-action {
  background: #cfcfd2;
  color: #222;
  font-size: 13px;
  font-weight: 800;
}
.bid-key-action:hover {
  background: #dedee1;
}
.bid-key-action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.bid-pad-info {
  display: flex;
  min-width: 0;
  overflow: hidden;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 6px;
  text-align: center;
}
.bid-pad-info h3 {
  margin: 0;
  font-size: 15px;
}
.bid-range {
  margin: 0;
  color: var(--text-dim);
  font-size: 11px;
}
.bid-amount {
  margin: 8px 0;
  color: var(--gold);
  font-size: 30px;
  font-weight: 900;
  line-height: 1.1;
  word-break: break-all;
}
.bid-confirm {
  width: 100%;
  max-width: 230px;
  padding: 10px 0;
  border-radius: 999px;
  font-size: 14px;
}
.official-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
}
.modal-close {
  border: 0;
  background: none;
  color: var(--text-dim);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.official-modal-body {
  padding: 10px 12px;
  overflow-y: auto;
  overflow-x: hidden;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.official-modal-instruments {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.official-modal-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.instrument-detail-modal {
  width: min(420px, 92vw);
}
.instrument-detail-card {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  align-items: center;
  gap: 14px;
}
.instrument-detail-card img {
  width: 72px;
  height: 72px;
  object-fit: contain;
  filter: drop-shadow(0 5px 12px rgba(0, 0, 0, 0.5));
}
.instrument-detail-card p {
  margin: 0;
  color: var(--text-dim);
  line-height: 1.55;
}

/* ---- 结算弹窗 ---- */
.settlement-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding:
    calc(18px + var(--safe-area-top))
    calc(18px + var(--safe-area-right))
    calc(18px + var(--safe-area-bottom))
    calc(18px + var(--safe-area-left));
  background: rgba(8, 7, 11, 0.78);
  backdrop-filter: blur(4px);
}
.settlement-return-wait {
  position: fixed;
  inset: 0;
  z-index: 1001;
  display: grid;
  place-items: center;
  padding:
    calc(18px + var(--safe-area-top))
    calc(18px + var(--safe-area-right))
    calc(18px + var(--safe-area-bottom))
    calc(18px + var(--safe-area-left));
  background: rgba(8, 7, 11, 0.78);
  backdrop-filter: blur(4px);
}
.settlement-return-card {
  width: min(360px, 92vw);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 24px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: linear-gradient(180deg, #1b1a20, #121116);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
}
.settlement-return-card b {
  font-size: 20px;
}
.settlement-return-card .btn {
  min-width: 100px;
  margin-top: 4px;
}
.settlement-modal {
  width: min(1040px, 94vw);
  max-height: 86vh;
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(280px, 0.92fr);
  grid-template-rows: minmax(0, 1fr) auto;
  border-radius: 14px;
  border: 1px solid var(--line-2);
  background:
    radial-gradient(700px 320px at 15% 0%, rgba(255, 130, 60, 0.12), transparent 65%),
    linear-gradient(180deg, #1b1a20, #121116);
  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}
.settlement-main {
  min-height: 0;
  overflow-y: auto;
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.settlement-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.settlement-head h2 {
  margin: 0;
  font-size: 30px;
  font-weight: 900;
  letter-spacing: 2px;
}
.settlement-winner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid var(--line);
}
.settlement-avatar {
  flex: 0 0 auto;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, var(--accent-2), var(--accent));
  color: #211306;
  font-weight: 900;
  font-size: 18px;
}
.settlement-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
}
.settlement-winner-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.settlement-winner-text b {
  font-size: 16px;
}
.settlement-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.settlement-stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid var(--line);
}
.settlement-stat b {
  font-size: 20px;
  font-weight: 900;
}
.settlement-performance {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid var(--line);
}
.settlement-grade-row {
  display: flex;
  align-items: center;
  gap: 18px;
}
.settlement-grade {
  font-size: 62px;
  line-height: 1;
  font-weight: 900;
  color: #4c8dff;
  text-shadow: 0 0 24px rgba(76, 141, 255, 0.45);
}
.settlement-grade-text {
  font-size: 14px;
  color: var(--text-dim);
}
.settlement-side {
  min-height: 0;
  overflow-y: auto;
  padding: 18px 16px;
  border-left: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.settlement-board-scroll {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: thin;
}
.settlement-board {
  position: relative;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  background:
    radial-gradient(70% 60% at 50% 20%, rgba(60, 52, 90, 0.35), transparent 70%),
    #121117;
}
.settlement-board-cells {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  grid-auto-rows: 1fr;
}
.settlement-board-cell {
  border: 1px solid rgba(255, 255, 255, 0.04);
  background: rgba(255, 255, 255, 0.012);
}
.settlement-tile {
  position: absolute;
  min-width: 0;
  min-height: 0;
}
.settlement-tile.selectable {
  cursor: pointer;
}
.settlement-tile.selectable:hover {
  filter: brightness(1.16);
}
.settlement-quality-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.settlement-quality-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.settlement-quality-label {
  flex: 0 0 auto;
  color: var(--text-dim);
  font-size: 10px;
  font-weight: 800;
}
.settlement-quality-dot {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.05);
  cursor: pointer;
}
.settlement-quality-dot span {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--dot, #fff);
}
.settlement-quality-dot.active {
  border-color: var(--gold);
  box-shadow: 0 0 0 1px rgba(255, 201, 77, 0.5);
}
.settlement-sell-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  padding-top: 4px;
  border-top: 1px solid var(--line);
}
.settlement-sell-total {
  min-width: 0;
  font-size: 9px;
  color: var(--text-faint);
  white-space: nowrap;
}
.settlement-sell-total b {
  color: var(--gold);
  font-size: 10px;
}
.settlement-sell-actions {
  display: flex;
}
.settlement-sell-actions .btn {
  min-height: 38px;
  margin: 0;
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 12px;
}
.settlement-sell-all {
  min-width: 88px;
}
.settlement-sell-notice {
  margin: 0;
  color: var(--green);
  font-size: 11px;
}
.settlement-tile-size {
  position: absolute;
  right: 1px;
  bottom: 1px;
  padding: 0 2px;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.42);
  color: rgba(255, 255, 255, 0.7);
  font-size: 7.5px;
  line-height: 1.5;
}
.settlement-empty {
  margin: 0;
  font-size: 12px;
}
.settlement-footer {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.9fr);
  gap: 0;
  padding: 0;
  border-top: 1px solid var(--line);
  background: rgba(0, 0, 0, 0.2);
}
.settlement-footer-left {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-width: 0;
  padding: 10px 14px;
}
.settlement-footer-right {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  padding: 6px 10px;
  border-left: 1px solid var(--line);
}
.settlement-footer-left .btn,
.settlement-footer-right .btn {
  min-width: 130px;
  padding: 8px 20px;
  border-radius: 999px;
}
.settlement-reward {
  font-size: 12px;
  color: var(--text-dim);
}
.settlement-reward b {
  color: var(--gold);
}
.settlement-waiting {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  font-size: 13px;
  color: var(--text-dim);
}
@media (max-width: 820px) {
  .settlement-modal {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto auto;
    max-height: 90vh;
    overflow: hidden;
  }
  .settlement-main {
    overflow-y: auto;
  }
  .settlement-side {
    max-height: 120px;
    overflow-y: auto;
    border-left: 0;
    border-top: 1px solid var(--line);
  }
  .settlement-footer {
    grid-template-columns: minmax(0, 1.08fr) minmax(280px, 0.92fr);
    padding: 0;
  }
  .settlement-stat b {
    font-size: 16px;
  }
  .settlement-grade {
    font-size: 46px;
  }
}
.room-code-mini {
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.05);
  color: var(--gold);
  border-radius: 5px;
  padding: 1px 5px;
  font-family: inherit;
  font-size: 10px;
  font-weight: 800;
  cursor: pointer;
}
.official-info .card {
  padding: 4px 6px;
  background: transparent;
  border: none;
  box-shadow: none;
}
.official-seat-list {
  padding: 4px;
  gap: 4px;
}
.official-library-board {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px;
  border-bottom: 1px solid var(--line);
}
.official-seat-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
}
.official-seat {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: stretch;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 4px 8px;
  background: rgba(255, 255, 255, 0.03);
  gap: 5px;
}
.official-seat.you {
  border-color: rgba(255, 159, 67, 0.55);
}
.official-seat.inactive {
  opacity: 0.45;
}
.official-seat-player {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
}
.official-seat .official-avatar {
  width: 28px;
  height: 28px;
}
.official-nick {
  display: block;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  font-size: 9px;
  font-weight: 700;
  color: var(--text-dim);
}
.official-seat.you .official-nick {
  color: var(--gold);
}
.official-seat-rounds {
  position: relative;
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
}
.official-seat-round {
  display: grid;
  grid-template-rows: minmax(18px, 1fr) auto;
  min-width: 0;
  gap: 0;
  padding: 0;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.03);
  overflow: hidden;
}
.official-seat-round.current {
  box-shadow: inset 0 0 0 1px rgba(255, 201, 77, 0.5);
}
.official-seat-round.done {
  background: rgba(255, 255, 255, 0.07);
}
.official-seat-round-use {
  position: relative;
  min-width: 0;
  min-height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.035);
}
.official-seat-round-use.has-instrument {
  cursor: pointer;
}
.official-seat-round-use.has-instrument:hover {
  background: rgba(255, 201, 77, 0.12);
}
.official-seat-round-use img {
  width: 30px;
  height: 30px;
  object-fit: contain;
  transition: transform 0.12s ease, filter 0.12s ease;
}
.official-seat-round-use.has-instrument:hover img {
  transform: scale(1.08);
  filter: brightness(1.15);
}
.official-seat-round-empty {
  color: var(--text-faint);
  font-size: 10px;
  line-height: 16px;
}
.official-seat-round-bid {
  display: flex;
  min-height: 12px;
  align-items: center;
  justify-content: center;
  padding: 1px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-dim);
  background: rgba(0, 0, 0, 0.24);
  border-top: 1px solid rgba(255, 255, 255, 0.055);
  font-size: 8px;
  line-height: 1.1;
}
.official-seat-round-bid.masked-rank {
  color: var(--gold);
  font-weight: 900;
}
.official-seat-bids-cover {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(10, 9, 14, 0.94);
  box-shadow: inset 0 0 0 1px rgba(255, 201, 77, 0.35);
}
.official-seat-bids-cover span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  color: var(--gold);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.02em;
}
.official-seat.inactive {
  opacity: 0.55;
}
.official-seat-main {
  display: flex;
  align-items: center;
  gap: 7px;
}
.official-avatar {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, var(--accent-2), var(--accent));
  color: #211306;
  font-weight: 900;
  font-size: 12px;
}
.official-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
}
.official-seat-name {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.official-seat-name b {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.official-seat-name span {
  font-size: 9px;
  color: var(--text-faint);
}
.official-seat-price {
  flex: 0 0 auto;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  font-weight: 900;
  color: var(--gold);
  white-space: nowrap;
}
.official-seat-price.rank {
  font-size: 10px;
  font-weight: 700;
  color: var(--text-dim);
}
.official-rounds {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 3px;
  margin-top: 6px;
}
.official-round {
  position: relative;
  min-height: 34px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: rgba(0, 0, 0, 0.28);
}
.official-round.current {
  border-color: var(--gold);
  box-shadow: inset 0 0 0 1px rgba(255, 201, 77, 0.3);
}
.official-round.done {
  background: rgba(255, 255, 255, 0.06);
}
.official-round-no {
  position: absolute;
  top: 1px;
  left: 3px;
  font-size: 8px;
  color: var(--text-faint);
}
.official-round-inst {
  width: 18px;
  height: 18px;
  object-fit: contain;
}
.official-round-value {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 8.5px;
  color: var(--text-dim);
}
.official-round.current .official-round-value {
  color: var(--gold);
}
.official-info {
  gap: 8px;
}
.official-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 8px;
}
.official-head-round {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11px;
}
.official-head-round b {
  font-size: 15px;
}
.official-head-timer {
  font-size: 16px;
  font-weight: 900;
  color: var(--gold);
}
.official-head-timer.urgent {
  color: var(--red);
}
.official-head-asset {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 10px;
}
.official-head-sub {
  font-size: 9px;
}
.official-rule-text {
  margin: 0;
  font-size: 10px;
  line-height: 1.4;
}
.official-info-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.official-card-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
  font-size: 11px;
  font-weight: 800;
}
.official-clue-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.official-clue {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(80, 130, 200, 0.35);
  background: linear-gradient(90deg, rgba(40, 70, 130, 0.45), rgba(20, 28, 48, 0.55));
  font-size: 12px;
  line-height: 1.5;
}
.official-clue-round {
  flex: 0 0 auto;
  color: var(--gold);
  font-weight: 800;
}
.official-role-line {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  font-size: 11px;
}
.official-role-avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  object-fit: cover;
  object-position: center 18%;
}
.official-instrument-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  max-height: 170px;
  overflow-y: auto;
}
.official-instrument-list .instrument-item {
  padding: 5px 7px;
}
.official-reveal-list {
  max-height: 140px;
  overflow-y: auto;
}
.official-actions {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
}
.official-bid-row {
  display: flex;
  align-items: center;
  gap: 5px;
}
.official-bid-row .bid-input {
  flex: 1;
  min-width: 0;
}
.official-bid-quick {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 10px;
}
.official-action-buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.official-action-buttons .btn {
  padding: 8px;
  font-size: 14px;
}
.official-library-board {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px;
  border-bottom: 1px solid var(--line);
}
.official-library-foot {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
}
.official-item-detail {
  flex: 0 0 auto;
  max-height: 108px;
  overflow-y: auto;
  padding: 6px 8px;
  border-top: 1px solid var(--line);
  font-size: 11px;
}
.official-legend {
  flex: 0 0 auto;
  padding: 4px 8px 6px;
  font-size: 9px;
}

@media (max-width: 1100px) {
  .official-play {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
}
@media (orientation: landscape) and (max-height: 520px) {
  .room-page {
    padding-bottom: 0;
  }
  .official-play {
    height: calc(100dvh - 34px);
    min-height: 240px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .official-modal-mask {
    padding:
      calc(6px + var(--safe-area-top))
      calc(6px + var(--safe-area-right))
      calc(6px + var(--safe-area-bottom))
      calc(6px + var(--safe-area-left));
  }
  .bid-modal {
    width: min(760px, 100%);
    max-width: 100%;
    max-height: calc(100dvh - 12px);
    overflow: hidden;
  }
  .official-modal-head {
    padding: 5px 10px;
  }
  .official-modal-body {
    gap: 5px;
    padding: 6px 10px;
  }
  .bid-key {
    min-height: 44px;
    font-size: 18px;
  }
  .bid-pad-info {
    gap: 4px;
    padding: 2px;
  }
  .bid-pad-info h3 {
    font-size: 13px;
  }
  .bid-range,
  .bid-pad-info .faint {
    font-size: 10px;
  }
  .bid-amount {
    margin: 4px 0;
    font-size: 24px;
  }
  .bid-confirm {
    padding: 7px 0;
  }
}
@media (orientation: landscape) and (max-height: 520px) and (min-width: 640px) {
  .room-page.settlement-page-mode {
    overflow: hidden;
  }
  .settlement-overlay {
    position: relative;
    inset: auto;
    z-index: auto;
    display: block;
    height: 100%;
    min-height: 0;
    padding: 0;
    background: transparent;
    backdrop-filter: none;
  }
  .settlement-modal {
    width: 100%;
    height: 100%;
    max-height: none;
    min-height: 0;
    grid-template-columns: minmax(0, 1.08fr) minmax(280px, 0.92fr);
    grid-template-rows: minmax(0, 1fr) auto;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    overflow: visible;
  }
  .settlement-main {
    gap: 6px;
    overflow-y: auto;
    padding: 0 0 8px;
  }
  .settlement-head h2 {
    font-size: 22px;
    letter-spacing: 1px;
  }
  .settlement-head .faint {
    font-size: 10px;
  }
  .settlement-winner {
    gap: 8px;
    padding: 6px 8px;
  }
  .settlement-avatar {
    width: 40px;
    height: 40px;
  }
  .settlement-winner-text {
    gap: 1px;
  }
  .settlement-winner-text b {
    font-size: 14px;
  }
  .settlement-winner-text .faint {
    font-size: 10px;
  }
  .settlement-stat-grid {
    gap: 5px;
  }
  .settlement-stat {
    gap: 2px;
    padding: 6px 8px;
  }
  .settlement-stat .faint {
    font-size: 9px;
  }
  .settlement-stat b {
    font-size: 15px;
  }
  .settlement-performance {
    gap: 2px;
    padding: 6px 10px;
  }
  .settlement-grade-row {
    gap: 10px;
  }
  .settlement-grade {
    font-size: 36px;
  }
  .settlement-grade-text {
    font-size: 11px;
  }
  .settlement-side {
    gap: 5px;
    min-height: 0;
    max-height: none;
    overflow: hidden;
    padding: 8px 0 0;
    border-top: 1px solid var(--line);
    border-left: 0;
  }
  .settlement-quality-dot {
    width: 18px;
    height: 18px;
  }
  .settlement-board {
    flex: 0 0 auto;
    width: 100%;
    height: auto;
    max-width: none;
    align-self: stretch;
  }
  .settlement-board-scroll {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
  }
  .settlement-sell-panel {
    gap: 4px;
    padding-top: 3px;
  }
  .settlement-sell-total,
  .settlement-sell-total b {
    font-size: 8px;
  }
  .settlement-sell-actions .btn {
    min-height: 38px;
    padding: 5px 10px;
    font-size: 11px;
  }
  .settlement-footer {
    position: relative;
    z-index: 5;
    gap: 0;
    padding: 0;
    background: rgba(16, 15, 20, 0.96);
  }
  .settlement-footer-left {
    gap: 8px;
    padding: 5px 8px;
  }
  .settlement-footer-right {
    gap: 3px;
    padding: 4px 8px;
  }
  .settlement-footer .btn {
    min-width: 105px;
    padding: 6px 18px;
    font-size: 13px;
  }
  .settlement-reward {
    font-size: 10px;
  }
}

@media (min-width: 1600px) and (min-height: 900px) {
  .official-seat-list {
    gap: 8px;
    padding: 8px;
  }

  .official-seat {
    min-height: clamp(82px, 8.2vh, 112px);
    grid-template-columns: 52px minmax(0, 1fr);
    gap: 8px;
    padding: 8px 12px;
  }

  .official-seat .official-avatar {
    width: 40px;
    height: 40px;
  }

  .official-nick {
    font-size: 11px;
  }

  .official-seat-round {
    grid-template-rows: minmax(34px, 1fr) auto;
  }

  .official-seat-round-use {
    min-height: 34px;
  }

  .official-seat-round-use img {
    width: 34px;
    height: 34px;
  }

  .official-seat-round-bid {
    min-height: 18px;
    font-size: 10px;
  }
}

@media (min-width: 2200px) and (min-height: 1200px) {
  .official-seat {
    grid-template-columns: 60px minmax(0, 1fr);
    min-height: 112px;
    padding: 10px 14px;
  }

  .official-seat .official-avatar {
    width: 48px;
    height: 48px;
  }

  .official-seat-round-use img {
    width: 38px;
    height: 38px;
  }

  .official-seat-round-bid {
    min-height: 20px;
    font-size: 11px;
  }
}

/* ---------- Redesigned auction floor ---------- */

.room-page {
  padding-bottom: 0;
}

.lobby-hero {
  flex: 0 0 auto;
  min-height: 108px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 17px 22px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background:
    linear-gradient(100deg, rgba(228, 179, 101, 0.1), transparent 42%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.96), rgba(10, 10, 13, 0.98));
  position: relative;
  overflow: hidden;
}

.lobby-hero::after {
  content: "";
  position: absolute;
  right: 0;
  top: 0;
  width: 38%;
  height: 100%;
  opacity: 0.2;
  background-image:
    linear-gradient(135deg, transparent 45%, rgba(228, 179, 101, 0.32) 45.5%, transparent 46%),
    linear-gradient(45deg, transparent 45%, rgba(228, 179, 101, 0.2) 45.5%, transparent 46%);
  background-size: 28px 28px;
  pointer-events: none;
}

.lobby-hero-copy {
  position: relative;
  z-index: 1;
}

.lobby-hero h1 {
  margin: 5px 0 5px;
  font-family: var(--serif);
  font-size: clamp(25px, 3.2vw, 40px);
  font-weight: 500;
  line-height: 1.06;
  letter-spacing: 0.05em;
}

.lobby-hero h1 em {
  color: var(--gold-2);
  font-style: normal;
}

.lobby-hero p {
  margin: 0;
  color: var(--text-faint);
  font-size: 10px;
  line-height: 1.55;
}

.lobby-hero-ledger {
  position: relative;
  z-index: 1;
  flex: 0 0 auto;
  min-width: 205px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding-left: 22px;
  border-left: 1px solid var(--line);
}

.lobby-hero-ledger > span {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
  letter-spacing: 0.15em;
}

.lobby-hero-ledger b {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 5px;
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 24px;
}

.lobby-hero-ledger b svg {
  width: 17px;
  height: 17px;
}

.lobby-hero-ledger small {
  margin-top: 3px;
  color: var(--text-faint);
  font-size: 8px;
}

.lobby-venue-grid {
  gap: 12px;
  padding-bottom: 2px;
}

.venue-create-card {
  position: relative;
  border-color: var(--line);
  background: #0d0d10;
  transition: border-color 0.18s ease, transform 0.18s ease;
}

.venue-create-card:hover {
  border-color: var(--line-gold);
  transform: translateY(-2px);
}

.venue-create-art {
  position: relative;
  min-height: 100px;
  background-position: center;
}

.venue-create-art::after {
  content: "";
  position: absolute;
  inset: auto 0 0;
  height: 55%;
  background: linear-gradient(0deg, rgba(10, 10, 13, 0.95), transparent);
}

.venue-index {
  position: absolute;
  top: 10px;
  left: 11px;
  z-index: 2;
  color: rgba(255, 245, 226, 0.62);
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: 0.12em;
}

.venue-art-caption {
  position: absolute;
  left: 13px;
  right: 13px;
  bottom: 13px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 3px;
  pointer-events: none;
}

.venue-art-caption span {
  color: var(--gold);
  font-family: var(--mono);
  font-size: 8px;
  letter-spacing: 0.14em;
}

.venue-art-caption b {
  font-family: var(--serif);
  color: #fff8e9;
  font-size: 24px;
  font-weight: 500;
  letter-spacing: 0.08em;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.7);
}

.venue-create-body {
  padding: 9px 11px 10px;
  gap: 5px;
  border-top: 1px solid var(--line);
  background: rgba(10, 10, 13, 0.88);
}

.venue-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.venue-title-row b {
  color: var(--text);
  font-family: var(--serif);
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.venue-title-row span {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
  white-space: nowrap;
}

.venue-name-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.venue-name-kicker {
  display: block;
  color: var(--gold);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.13em;
}

.venue-name-row h2 {
  margin: 2px 0 0;
  font-family: var(--serif);
  font-size: 17px;
  font-weight: 500;
  letter-spacing: 0.07em;
}

.venue-capacity {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-faint);
  font-size: 8px;
}

.venue-capacity svg {
  width: 11px;
  height: 11px;
}

.venue-rule-copy {
  position: absolute;
  right: 10px;
  bottom: 9px;
  max-width: calc(100% - 20px);
  padding: 3px 7px;
  border: 1px solid rgba(228, 179, 101, 0.22);
  border-radius: 4px;
  background: rgba(7, 7, 9, 0.72);
  color: var(--gold-2);
  font-size: 8px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.venue-info-row {
  padding-top: 4px;
  border-top: 1px dashed rgba(226, 218, 201, 0.07);
  color: var(--text-faint);
  font-size: 9px;
}

.venue-info-row b {
  color: var(--text-dim);
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
}

.venue-create-btn {
  margin-top: 3px;
}

.venue-code-row {
  position: relative;
  gap: 5px;
}

.venue-code-icon {
  position: absolute;
  left: 8px;
  z-index: 1;
  color: var(--text-faint);
  pointer-events: none;
}

.venue-code-icon svg {
  width: 13px;
  height: 13px;
}

.venue-code-input {
  padding-left: 28px;
  font-family: var(--mono);
  letter-spacing: 0.1em;
}

.venue-join-btn {
  min-width: 55px;
  padding: 8px 11px;
}

.room-toolbar {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 9px 11px;
  margin-bottom: 0;
}

.room-exit {
  width: auto;
  height: 34px;
  min-width: 62px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex: 0 0 auto;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  color: var(--text-faint);
  font-size: 11px;
  font-weight: 700;
}

.room-exit:hover {
  color: var(--text);
  border-color: var(--line-2);
}

.room-exit svg {
  width: 14px;
  height: 14px;
}

.room-code-block {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-right: 13px;
  border-right: 1px solid var(--line);
}

.room-code-label {
  grid-column: 1 / -1;
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.15em;
}

.room-code {
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.room-copy-btn {
  min-height: 21px;
  padding: 2px 6px;
}

.room-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.room-meta-kicker {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.13em;
}

.room-meta b {
  color: var(--text-dim);
  font-family: var(--serif);
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.waiting-layout {
  gap: 10px;
}

.waiting-layout > .card {
  padding: 11px;
}

.waiting-card-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 5px;
  margin-bottom: 5px;
  border-bottom: 1px solid var(--line);
}

.waiting-card-head .waiting-card-count {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 9px;
}

.waiting-card-head h2 {
  margin: 0;
  font-family: var(--serif);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.07em;
}

.waiting-card-head > b {
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 10px;
}

.waiting-card-head > svg {
  width: 15px;
  height: 15px;
  color: var(--text-faint);
  stroke-width: 1.3;
}

.waiting-seat {
  padding: 8px 9px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.022);
}

.waiting-seat.empty .wait-avatar {
  color: var(--text-faint);
  background: transparent;
  border: 1px dashed var(--line-2);
}

.wait-avatar {
  width: 36px;
  height: 36px;
  background: rgba(228, 179, 101, 0.1);
  border: 1px solid var(--line-gold);
  color: var(--gold);
}

.wait-avatar svg {
  width: 15px;
  height: 15px;
}

.character-grid {
  gap: 5px;
}

.character-card {
  border-radius: 5px;
}

.character-card.selected {
  border-color: var(--gold);
  box-shadow: 0 0 0 1px rgba(228, 179, 101, 0.38);
}

.character-text {
  padding: 0;
  background: none;
}

.instrument-row {
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.022);
}

.instrument-row.selected {
  border-color: var(--line-gold);
  background: rgba(228, 179, 101, 0.055);
  box-shadow: inset 2px 0 0 var(--gold);
}

.official-play {
  height: calc(100dvh - 102px);
  gap: 4px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.official-seats,
.official-library {
  padding: 0;
}

.official-seat-list {
  gap: 3px;
  padding: 3px;
  overflow: hidden;
}

.official-seat {
  flex: 1 1 0;
  min-height: 0;
  padding: 3px 7px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.022);
}

.official-seat.you {
  border-color: var(--line-gold);
  background:
    linear-gradient(90deg, rgba(228, 179, 101, 0.08), transparent 44%),
    rgba(255, 255, 255, 0.022);
}

.official-info {
  gap: 3px;
}

.official-info .card {
  padding: 0;
}

.official-head {
  min-height: 46px;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background:
    linear-gradient(120deg, rgba(228, 179, 101, 0.08), transparent 55%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.97), rgba(10, 10, 13, 0.98));
}

.official-head-round {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
}

.official-head-kicker {
  color: var(--gold);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.15em;
}

.official-head-round b {
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.official-head-timer {
  display: flex;
  align-items: baseline;
  gap: 2px;
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 21px;
  font-weight: 700;
}

.official-head-timer svg {
  width: 13px;
  height: 13px;
  align-self: center;
  stroke-width: 1.5;
}

.official-head-timer small {
  color: var(--text-faint);
  font-size: 6px;
}

.official-head-timer.urgent {
  color: var(--red);
}

.official-info-scroll {
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: rgba(10, 10, 13, 0.84);
}

.official-feed-row {
  gap: 7px;
  padding: 6px 8px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.02);
}

.official-feed-row.clue {
  background: rgba(126, 166, 200, 0.035);
}

.official-feed-title {
  color: var(--gold-2);
}

.official-library-top {
  padding: 4px 6px;
  border-top: 0;
  border-bottom: 1px solid var(--line);
  color: var(--text-faint);
}

.official-library-top .official-box-type {
  min-width: 0;
  overflow: hidden;
  color: var(--text-dim);
  font-size: 10px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.official-library-board {
  padding: 0;
  border-bottom: 0;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.018), transparent 30%),
    #09090b;
}

.official-library-board :deep(.board) {
  width: 100%;
  max-width: none;
  border-radius: 0;
  border-left: 0;
  border-right: 0;
  border-color: var(--line-2);
  box-shadow:
    inset 0 0 50px rgba(0, 0, 0, 0.58),
    0 14px 30px rgba(0, 0, 0, 0.28);
}

.official-library-board :deep(.cell.alt) {
  background: rgba(228, 179, 101, 0.045);
}

.official-bottom {
  padding: 2px 0;
}

.official-tool-btn {
  height: 36px;
  border-radius: 7px;
  color: var(--text-dim);
  background: rgba(255, 255, 255, 0.03);
}

.official-tool-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: var(--line-gold);
}

.official-bottom-right .btn {
  min-width: 96px;
  border-radius: 7px;
}

@media (orientation: portrait) {
  .lobby-hero {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
  }

  .lobby-hero-ledger {
    align-items: flex-start;
    padding-left: 0;
    border-left: 0;
  }

  .lobby-venue-grid {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: minmax(265px, auto);
  }

  .venue-create-art {
    min-height: 118px;
  }

  .venue-art-caption {
    bottom: 13px;
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .lobby-hero {
    min-height: 76px;
    padding: 9px 13px;
  }

  .lobby-hero h1 {
    margin: 3px 0;
    font-size: 23px;
  }

  .lobby-hero p,
  .lobby-hero-leadger small {
    display: none;
  }

  .lobby-hero-ledger b {
    font-size: 18px;
  }

  .venue-create-body {
    padding: 7px 8px 8px;
    gap: 4px;
  }

  .venue-name-row h2 {
    font-size: 14px;
  }

  .venue-art-caption {
    display: none;
  }

  .venue-index {
    top: 6px;
    left: 7px;
  }

  .venue-create-art {
    min-height: 52px;
  }

  .venue-info-row {
    padding-top: 3px;
  }

  .venue-create-btn {
    min-height: 30px;
    padding: 5px 8px;
  }

  .venue-code-row input {
    min-height: 29px;
    padding-top: 4px;
    padding-bottom: 4px;
  }

  .venue-join-btn {
    min-height: 29px;
    padding: 4px 8px;
  }

  .room-toolbar {
    padding: 5px 7px;
  }

  .room-exit {
    width: auto;
    height: 28px;
    min-width: 58px;
    padding: 0 8px;
    font-size: 10px;
  }

  .room-code {
    font-size: 14px;
  }

  .waiting-card-head {
    padding-bottom: 4px;
    margin-bottom: 4px;
  }

  .waiting-card-head h2 {
    font-size: 12px;
  }

  .waiting-card-head span {
    display: none;
  }

  .official-play {
    height: calc(100dvh - 58px);
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .official-head {
    min-height: 32px;
    padding: 2px 6px;
  }

  .official-head-kicker {
    display: none;
  }

  .official-head-round b {
    font-size: 13px;
  }

  .official-head-timer {
    font-size: 16px;
  }

  .official-info {
    gap: 2px;
  }

  .official-info-scroll {
    padding: 6px;
  }

}
</style>
