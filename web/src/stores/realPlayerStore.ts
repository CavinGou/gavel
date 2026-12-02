// 真实数据版玩家存档 store（单人 + 多人结算写回）
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { SettlementOutcome } from '../types-game'
import type {
  CollectionEntry,
  MultiplayerSettleRecord,
  OwnedItem,
  RealSaveData,
  WarehouseCloudState,
} from '../types-save'
import { realSaveService } from '../services/realSaveService'
import realGameData from '../data/realGameData'
import {
  CATEGORY_LABEL,
  EXHIBITION_COLS,
  EXHIBITION_ROWS,
  INSTRUMENT_GROUPS,
  REAL_VENUES,
  canExhibitQuality,
  getInstrumentGroupByName,
} from '../data/realConfig'
import type { RealVenueConfig } from '../data/realConfig'
import { REAL_VENUES as VENUES_MAP } from '../data/realConfig'
import { today, uid } from '../utils/format'
import {
  EXHIBITION_CYCLE_MS,
  projectExhibitionIncome,
} from '../utils/exhibitionIncome'

const DAILY_ALLOWANCE = 200_000
const LOW_INCOME_THRESHOLD = 100_000
const LOW_INCOME_DAILY_LIMIT = 5
const ITEM_BY_NAME = new Map(realGameData.ITEMS.map((item) => [item.name, item]))
/** 官方「每格贝壳/h」表（按藏品名覆盖；未列出的按品质/价格估算） */
const SHELL_PER_CELL_OVERRIDES: Record<string, number> = {
  永恒之心: 1314,
  烟云盏: 1000,
  翠刃: 599,
  碧波天垂: 561.75,
  超级存储盘: 512,
  夜光杯: 373.33,
  金锦鲤雕像: 283.31,
  古旧手提箱: 192.5,
  'Pendragon模型': 161.36,
  他山之石: 150,
  白龙王: 150,
  酷辣辣辣条: 140,
  几何摆件: 123,
  混沌谜核: 123,
  未知门禁卡: 122,
  曜日权柄: 115.4,
  永生花环: 100,
  泪滴: 100,
  便携式折叠屏: 79.67,
  鸣佩: 78.5,
  图特U盘: 76,
  细颈莲纹瓶: 67.67,
  一簇幽火: 57.78,
  九格小食: 53.33,
  崭新限量排球: 44.25,
  储钱小呼: 40,
  古旧摆钟: 30.1,
  酥酥麻天井: 29.5,
  霜铁交响: 26.83,
  吨吨锤: 22.22,
  莹碧翡翠: 20.25,
  家用游戏机: 19.83,
  最爱的披萨: 19.67,
  摇星: 15.75,
  K01模型: 7.38,
  鲸歌: 6.5,
}

function ownedFromMultiplayerItem(
  item: MultiplayerSettleRecord['items'][number],
  settlementId?: string,
  sourceItemIndex?: number,
): OwnedItem {
  const def = ITEM_BY_NAME.get(item.name)
  return {
    uid: uid('own-'),
    itemId: def?.id ?? `mp-${item.name}`,
    name: item.name,
    quality: item.quality,
    category: def ? (CATEGORY_LABEL[def.category] ?? def.category) : '未知',
    price: item.price,
    shape: def?.shape ?? '1x1',
    w: def?.w ?? 1,
    h: def?.h ?? 1,
    cells: def?.cells ?? 1,
    obtainedAt: Date.now(),
    source: 'multiplayer',
    sourceSettlementId: settlementId,
    sourceItemIndex,
  }
}

function toOwnedItem(
  item: { def: { id: string; name: string; quality: OwnedItem['quality']; category: string; price: number; shape: string; w: number; h: number; cells: number } },
  boxDoubling: { purple: boolean; gold: boolean },
  source: OwnedItem['source'],
): OwnedItem {
  const def = item.def
  let price = def.price
  if (boxDoubling.purple && def.quality === 'purple') price *= 2
  if (boxDoubling.gold && def.quality === 'gold') price *= 2
  return {
    uid: uid('own-'),
    itemId: def.id,
    name: def.name,
    quality: def.quality,
    category: CATEGORY_LABEL[def.category] ?? def.category,
    price,
    shape: def.shape,
    w: def.w,
    h: def.h,
    cells: def.cells,
    obtainedAt: Date.now(),
    source,
  }
}

export const useRealPlayerStore = defineStore('realPlayer', () => {
  const data = ref<RealSaveData>(realSaveService.load())
  let persistListener: (() => void) | null = null
  ensureExhibitionLayout()
  initializeExhibitionIncome()

  const player = computed(() => data.value.player)
  const currency = computed(() => data.value.player.currency)
  const inventory = computed(() => data.value.player.inventory)
  const exhibition = computed(() => data.value.player.exhibition)
  const history = computed(() => data.value.history)
  const collectionBook = computed(() => data.value.collectionBook)
  const ownedInstrumentGroups = computed(() => data.value.player.ownedInstrumentGroups)

  function persist(): void {
    realSaveService.save(data.value)
    persistListener?.()
  }

  function setPersistListener(listener: (() => void) | null): void {
    persistListener = listener
  }

  function cloudWarehouseSnapshot(revision: number): WarehouseCloudState {
    const now = Date.now()
    applyExhibitionIncomeProjection(now)
    realSaveService.save(data.value)
    const p = data.value.player
    return {
      initialized: true,
      revision: Math.max(0, Math.floor(revision)),
      updatedAt: now,
      inventory: p.inventory.map((item) => ({ ...item })),
      exhibition: p.exhibition.map((item) => ({ ...item })),
      collectionBook: Object.fromEntries(
        Object.entries(data.value.collectionBook).map(([key, entry]) => [key, { ...entry }]),
      ),
      exhibitionPendingShells: p.exhibitionPendingShells,
      exhibitionCycleStartedAt: p.exhibitionCycleStartedAt,
      exhibitionCycleRatePerHour: p.exhibitionCycleRatePerHour,
      exhibitionNextRatePerHour: p.exhibitionNextRatePerHour,
    }
  }

  function prepareCloudWarehouseOwner(playerId: string): boolean {
    if (!playerId) return false
    if (data.value.accountPlayerId && data.value.accountPlayerId !== playerId) {
      const now = Date.now()
      data.value.player.inventory = []
      data.value.player.exhibition = []
      data.value.collectionBook = {}
      data.value.player.exhibitionPendingShells = 0
      data.value.player.exhibitionCycleStartedAt = now
      data.value.player.exhibitionCycleRatePerHour = 0
      data.value.player.exhibitionNextRatePerHour = null
    }
    const firstClaim = data.value.accountPlayerId !== playerId
    data.value.accountPlayerId = playerId
    if (firstClaim) persist()
    return data.value.accountPlayerId === playerId
  }

  function applyCloudWarehouse(state: WarehouseCloudState, playerId: string): void {
    const p = data.value.player
    data.value.accountPlayerId = playerId
    p.inventory = Array.isArray(state.inventory) ? state.inventory.map((item) => ({ ...item })) : []
    p.exhibition = Array.isArray(state.exhibition) ? state.exhibition.map((item) => ({ ...item })) : []
    data.value.collectionBook = state.collectionBook && typeof state.collectionBook === 'object'
      ? Object.fromEntries(Object.entries(state.collectionBook).map(([key, entry]) => [key, { ...entry }]))
      : {}
    p.exhibitionPendingShells = Math.max(0, Number(state.exhibitionPendingShells) || 0)
    p.exhibitionCycleStartedAt = Math.max(0, Number(state.exhibitionCycleStartedAt) || 0)
    p.exhibitionCycleRatePerHour = Math.max(0, Number(state.exhibitionCycleRatePerHour) || 0)
    p.exhibitionNextRatePerHour = state.exhibitionNextRatePerHour === null
      ? null
      : Math.max(0, Number(state.exhibitionNextRatePerHour) || 0)
    persist()
  }

  function setCurrency(value: number): void {
    const amount = Math.max(0, Math.round(Number(value) || 0))
    if (data.value.player.currency === amount) return
    data.value.player.currency = amount
    persist()
  }

  function claimDaily(): { success: boolean; amount: number; message: string } {
    const p = data.value.player
    const now = today()
    if (p.lastLowDate !== now) {
      p.lastLowDate = now
      p.lowDailyCount = 0
    }
    if (p.currency >= LOW_INCOME_THRESHOLD) {
      return { success: false, amount: 0, message: '当前额度不低于 10 万，不能领取低保金。' }
    }
    if (p.lowDailyCount >= LOW_INCOME_DAILY_LIMIT) {
      return { success: false, amount: 0, message: '今日低保金已领取 5 次。' }
    }
    p.lowDailyCount += 1
    p.currency += DAILY_ALLOWANCE
    persist()
    return { success: true, amount: DAILY_ALLOWANCE, message: `领取低保金 ${DAILY_ALLOWANCE.toLocaleString('en-US')} 金贝铢。` }
  }

  const lowIncomeClaimsToday = computed(
    () => (data.value.player.lastLowDate === today() ? data.value.player.lowDailyCount : 0),
  )
  const canClaimLowIncome = computed(
    () => data.value.player.currency < LOW_INCOME_THRESHOLD && lowIncomeClaimsToday.value < LOW_INCOME_DAILY_LIMIT,
  )

  /* ---------------- 展览柜收益（5 分钟周期，变更从下一周期生效） ---------------- */
  const shells = computed(() => data.value.player.exhibitionPendingShells)

  function shellPerCellOf(item: OwnedItem): number {
    const cells = Math.max(1, item.w * item.h)
    const override = SHELL_PER_CELL_OVERRIDES[item.name]
    if (typeof override === 'number') return override
    const divisor = item.quality === 'red_special'
      ? (cells === 1 ? 1000 : 5000)
      : item.quality === 'red'
        ? 500
        : 1000
    return Math.max(0.01, Math.round((item.price / (cells * divisor)) * 100) / 100)
  }

  function exhibitionShellsPerHourOf(items: OwnedItem[] = data.value.player.exhibition): number {
    let total = 0
    for (const item of items) {
      const cells = Math.max(1, item.w * item.h)
      total += shellPerCellOf(item) * cells
    }
    return Math.round(total * 100) / 100
  }

  const exhibitionShellsPerHour = computed(() => exhibitionShellsPerHourOf())

  function exhibitionIncomeState() {
    const p = data.value.player
    return {
      pendingShells: p.exhibitionPendingShells,
      cycleStartedAt: p.exhibitionCycleStartedAt,
      ratePerHour: p.exhibitionCycleRatePerHour,
      nextRatePerHour: p.exhibitionNextRatePerHour,
    }
  }

  function applyExhibitionIncomeProjection(now: number = Date.now()) {
    const projection = projectExhibitionIncome(exhibitionIncomeState(), now)
    const p = data.value.player
    p.exhibitionPendingShells = projection.pendingShells
    p.exhibitionCycleStartedAt = projection.cycleStartedAt
    p.exhibitionCycleRatePerHour = projection.ratePerHour
    p.exhibitionNextRatePerHour = projection.nextRatePerHour
    return projection
  }

  function initializeExhibitionIncome(now: number = Date.now()): void {
    const p = data.value.player
    let changed = false
    if (!Number.isFinite(p.exhibitionPendingShells) || p.exhibitionPendingShells < 0) {
      p.exhibitionPendingShells = 0
      changed = true
    }
    if (!Number.isFinite(p.exhibitionCycleStartedAt) || p.exhibitionCycleStartedAt <= 0) {
      p.exhibitionCycleStartedAt = now
      p.exhibitionCycleRatePerHour = 0
      p.exhibitionNextRatePerHour = exhibitionShellsPerHourOf()
      changed = true
    }
    if (p.exhibitionNextRatePerHour !== null && !Number.isFinite(p.exhibitionNextRatePerHour)) {
      p.exhibitionNextRatePerHour = null
      changed = true
    }
    if (changed) {
      scheduleExhibitionRateChange()
      persist()
    }
  }

  function scheduleExhibitionRateChange(): void {
    data.value.player.exhibitionNextRatePerHour = exhibitionShellsPerHourOf()
  }

  function exhibitionPending(now: number = Date.now()) {
    const projection = projectExhibitionIncome(exhibitionIncomeState(), now)
    return {
      shells: projection.pendingShells,
      rate: projection.ratePerHour,
      cycleIncome: projection.cycleIncome,
      nextRate: projection.nextRatePerHour,
      nextCycleIncome: projection.nextCycleIncome,
      completedCycles: projection.completedCycles,
      nextCycleAt: projection.nextCycleAt,
      cycleMs: EXHIBITION_CYCLE_MS,
    }
  }

  function claimExhibitionIncome(): { ok: boolean; shells: number; message: string } {
    const pending = applyExhibitionIncomeProjection()
    const amount = Math.floor(pending.pendingShells)
    if (amount < 1) {
      return {
        ok: false,
        shells: 0,
        message: pending.ratePerHour > 0
          ? `本周期尚未结束，完整周期为 5 分钟。`
          : `展柜变更将在下一周期生效，完整周期为 5 分钟。`,
      }
    }
    data.value.player.exhibitionPendingShells = Math.round((pending.pendingShells - amount) * 100) / 100
    data.value.player.currency += amount
    persist()
    return { ok: true, shells: amount, message: `领取展览收益 ${amount.toLocaleString('en-US')} 金贝铢。` }
  }

  function getVenue(id: 'shell' | 'coral' | 'pearl'): RealVenueConfig {
    return REAL_VENUES[id] ?? VENUES_MAP.shell
  }

  function canEnter(venue: RealVenueConfig): boolean {
    return data.value.player.currency >= venue.assetRequirement && data.value.player.currency >= venue.entryFee
  }

  function enterVenue(venue: RealVenueConfig): boolean {
    if (!canEnter(venue)) return false
    data.value.player.currency -= venue.entryFee
    persist()
    return true
  }

  function ownsInstrumentGroup(name: string): boolean {
    return data.value.player.ownedInstrumentGroups.includes(name)
  }

  function buyInstrumentGroup(name: string): boolean {
    if (ownsInstrumentGroup(name)) return true
    const group = getInstrumentGroupByName(name)
    if (!group) return false
    if (data.value.player.currency < group.price) return false
    data.value.player.currency -= group.price
    data.value.player.ownedInstrumentGroups.push(name)
    persist()
    return true
  }

  function rememberCharacter(index: number | null): void {
    data.value.player.lastCharacterIndex = index
    persist()
  }

  function unlockCollection(items: Array<{ def: { id: string; name: string; quality: string; category: string; price: number } }>): void {
    for (const item of items) {
      const def = item.def
      const entry: CollectionEntry = data.value.collectionBook[def.id] ?? {
        itemId: def.id,
        name: def.name,
        quality: def.quality as CollectionEntry['quality'],
        category: CATEGORY_LABEL[def.category] ?? def.category,
        price: def.price,
        unlockedAt: Date.now(),
        count: 0,
      }
      entry.count += 1
      data.value.collectionBook[def.id] = entry
    }
  }

  /**
   * 单人对局结算：sellFlags 与 outcome.items 对齐（true=出售，false=入展）
   * 注意：入场费已在 enterVenue 扣除；playerProfit 仅用于战绩统计。
   */
  function settleAuction(outcome: SettlementOutcome, sellFlags: boolean[] = []): void {
    const p = data.value.player
    const venueId = outcome.venue
    const venue = REAL_VENUES[venueId]

    if (outcome.result === 'sold' && outcome.winnerIsPlayer && outcome.finalPrice !== null) {
      p.currency -= outcome.finalPrice
      outcome.items.forEach((item, index) => {
        const owned = toOwnedItem(item, outcome.box.doubling, 'single')
        if (sellFlags[index]) {
          p.currency += owned.price
          return
        }
        // 入展仅限红色品质；非红色自动进入库存，展柜空间不足也回库存
        if (canExhibitQuality(owned.quality)) {
          const position = firstFitFor(owned)
          if (position) {
            p.exhibition.push({ ...owned, x: position.x, y: position.y })
            return
          }
        }
        p.inventory.push(owned)
      })
    }
    if (outcome.dividend > 0) p.currency += outcome.dividend

    unlockCollection(outcome.box.items)

    p.totalProfit += outcome.playerProfit
    if (outcome.playerProfit > p.bestSingleProfit) p.bestSingleProfit = outcome.playerProfit
    if (outcome.winnerIsPlayer) p.wins += 1
    p.games += 1

    data.value.history.unshift({
      id: uid('rec-'),
      venueId,
      venueName: venue?.name ?? venueId,
      date: new Date().toISOString(),
      result: outcome.result === 'void' ? 'void' : outcome.winnerIsPlayer ? 'win' : 'botWin',
      boxType: outcome.box.boxType,
      itemsCount: outcome.box.items.length,
      realTotal: outcome.realTotal,
      finalPrice: outcome.finalPrice ?? 0,
      playerProfit: outcome.playerProfit,
      dividend: outcome.dividend,
      entryFee: outcome.entryFee,
      winnerName: outcome.winnerName,
    })
    if (data.value.history.length > 60) data.value.history.length = 60

    persist()
  }

  function sellOwned(id: string): boolean {
    const index = data.value.player.inventory.findIndex((item) => item.uid === id)
    if (index < 0) return false
    const [item] = data.value.player.inventory.splice(index, 1)
    data.value.player.currency += item.price
    persist()
    return true
  }

  /* ---------------- 展柜（15×8 格子，仅红色可入展，自由摆放） ---------------- */

  function exhibitionRects(excludeUid?: string): Array<{ uid: string; x: number; y: number; w: number; h: number }> {
    return data.value.player.exhibition
      .filter((item) => item.uid !== excludeUid)
      .map((item) => ({
        uid: item.uid,
        x: typeof item.x === 'number' ? item.x : -999,
        y: typeof item.y === 'number' ? item.y : -999,
        w: Math.max(1, item.w),
        h: Math.max(1, item.h),
      }))
  }

  function canPlace(item: OwnedItem, x: number, y: number, excludeUid?: string): boolean {
    if (!canExhibitQuality(item.quality)) return false
    const w = Math.max(1, item.w)
    const h = Math.max(1, item.h)
    if (x < 0 || y < 0 || x + w > EXHIBITION_COLS || y + h > EXHIBITION_ROWS) return false
    for (const rect of exhibitionRects(excludeUid)) {
      if (rect.x < 0 || rect.y < 0) continue
      const overlap = x < rect.x + rect.w && x + w > rect.x && y < rect.y + rect.h && y + h > rect.y
      if (overlap) return false
    }
    return true
  }

  function firstFitFor(item: OwnedItem, excludeUid?: string): { x: number; y: number } | null {
    const w = Math.max(1, item.w)
    const h = Math.max(1, item.h)
    for (let y = 0; y <= EXHIBITION_ROWS - h; y += 1) {
      for (let x = 0; x <= EXHIBITION_COLS - w; x += 1) {
        if (canPlace(item, x, y, excludeUid)) return { x, y }
      }
    }
    return null
  }

  /** 迁移/修复：给老存档中没有坐标的展品自动排布；放不下的留在展柜外（后续可手动拖入） */
  function ensureExhibitionLayout(): void {
    let changed = false
    for (const item of data.value.player.exhibition) {
      if (!canExhibitQuality(item.quality)) {
        // 历史存档中非红色展品移回库存
        const index = data.value.player.exhibition.indexOf(item)
        if (index >= 0) {
          data.value.player.exhibition.splice(index, 1)
          data.value.player.inventory.push(item)
          changed = true
        }
        continue
      }
      const valid = typeof item.x === 'number' && typeof item.y === 'number' && canPlace(item, item.x, item.y, item.uid)
      if (valid) continue
      const position = firstFitFor(item, item.uid)
      if (position) {
        item.x = position.x
        item.y = position.y
        changed = true
      }
    }
    if (changed) persist()
  }

  /** 把库存红色藏品按自由位置放入展柜 */
  function exhibitItemAt(id: string, x: number, y: number): { ok: boolean; message: string } {
    const index = data.value.player.inventory.findIndex((item) => item.uid === id)
    if (index < 0) return { ok: false, message: '该藏品不在库存中。' }
    const item = data.value.player.inventory[index]
    if (!canExhibitQuality(item.quality)) return { ok: false, message: '只有红色品质藏品可以放入展柜。' }
    if (!canPlace(item, x, y)) return { ok: false, message: '该位置放不下（超出边界或与已有展品重叠）。' }
    applyExhibitionIncomeProjection()
    data.value.player.inventory.splice(index, 1)
    item.x = x
    item.y = y
    data.value.player.exhibition.push(item)
    scheduleExhibitionRateChange()
    persist()
    return { ok: true, message: `「${item.name}」已放入展柜。` }
  }

  /** 自动寻找空位入展（结算/一键入展） */
  function exhibitItem(id: string): { ok: boolean; message: string } {
    const item = data.value.player.inventory.find((entry) => entry.uid === id)
    if (!item) return { ok: false, message: '该藏品不在库存中。' }
    if (!canExhibitQuality(item.quality)) return { ok: false, message: '只有红色品质藏品可以放入展柜。' }
    const position = firstFitFor(item)
    if (!position) return { ok: false, message: '展柜已满，无法放入。' }
    return exhibitItemAt(id, position.x, position.y)
  }

  /** 展柜内移动（自由摆放） */
  function moveExhibitionItem(id: string, x: number, y: number): { ok: boolean; message: string } {
    const item = data.value.player.exhibition.find((entry) => entry.uid === id)
    if (!item) return { ok: false, message: '该展品不在展柜中。' }
    if (!canPlace(item, x, y, id)) return { ok: false, message: '该位置放不下（超出边界或与已有展品重叠）。' }
    item.x = x
    item.y = y
    persist()
    return { ok: true, message: '展品位置已更新。' }
  }

  function moveToExhibition(id: string): boolean {
    return exhibitItem(id).ok
  }

  function takeFromExhibition(id: string): boolean {
    const index = data.value.player.exhibition.findIndex((item) => item.uid === id)
    if (index < 0) return false
    applyExhibitionIncomeProjection()
    const [item] = data.value.player.exhibition.splice(index, 1)
    delete item.x
    delete item.y
    data.value.player.inventory.push(item)
    scheduleExhibitionRateChange()
    persist()
    return true
  }

  function resetSave(): void {
    data.value = realSaveService.reset()
  }

  /** 供多人模式写回（Phase C）：按 settlementId 幂等写入 */
  function applyMultiplayerRecord(record: MultiplayerSettleRecord): boolean {
    if (!record || !record.settlementId) return false
    if (data.value.history.some((entry) => entry.id === record.settlementId)) return true
    const p = data.value.player

    if (record.isWinner) {
      record.items.forEach((item, index) => {
        p.inventory.push(ownedFromMultiplayerItem(item, record.settlementId, index))
        const def = ITEM_BY_NAME.get(item.name)
        const key = def?.id ?? `mp-${item.name}`
        const existing = data.value.collectionBook[key]
        const entry: CollectionEntry = existing ?? {
          itemId: key,
          name: item.name,
          quality: item.quality,
          category: def ? (CATEGORY_LABEL[def.category] ?? def.category) : '未知',
          price: item.price,
          unlockedAt: Date.now(),
          count: 0,
        }
        entry.count += 1
        data.value.collectionBook[key] = entry
      })
    }

    const result = record.result === 'void' ? 'void' : record.isWinner ? 'win' : 'botWin'
    data.value.history.unshift({
      id: record.settlementId,
      venueId: record.venueId,
      venueName: record.venueName,
      date: new Date(record.finishedAt || Date.now()).toISOString(),
      result,
      boxType: record.boxType,
      itemsCount: record.items.length,
      realTotal: record.realTotal,
      finalPrice: record.finalPrice ?? 0,
      playerProfit: record.profit,
      dividend: record.dividend,
      entryFee: 0,
      winnerName: record.winnerName,
    })
    if (data.value.history.length > 60) data.value.history.length = 60

    p.totalProfit += record.profit
    if (record.profit > p.bestSingleProfit) p.bestSingleProfit = record.profit
    if (record.isWinner) p.wins += 1
    p.games += 1

    persist()
    return true
  }

  /** 结算弹窗：成交者按件出售（从多人结算入库的指定藏品） */
  function sellMultiplayerSettlementItem(settlementId: string, itemIndex: number): { ok: boolean; amount: number; name: string } {
    const p = data.value.player
    const index = p.inventory.findIndex(
      (item) => item.sourceSettlementId === settlementId && item.sourceItemIndex === itemIndex,
    )
    if (index < 0) return { ok: false, amount: 0, name: '' }
    const [owned] = p.inventory.splice(index, 1)
    p.currency += owned.price
    persist()
    return { ok: true, amount: owned.price, name: owned.name }
  }

  /** 供多人模式写回（Phase C） */
  function addMultiplayerItems(items: OwnedItem[]): void {
    data.value.player.inventory.push(...items)
    persist()
  }

  return {
    data,
    player,
    currency,
    inventory,
    exhibition,
    history,
    collectionBook,
    ownedInstrumentGroups,
    setPersistListener,
    cloudWarehouseSnapshot,
    prepareCloudWarehouseOwner,
    applyCloudWarehouse,
    claimDaily,
    setCurrency,
    lowIncomeClaimsToday,
    canClaimLowIncome,
    shells,
    exhibitionShellsPerHour,
    exhibitionPending,
    claimExhibitionIncome,
    getVenue,
    canEnter,
    enterVenue,
    ownsInstrumentGroup,
    buyInstrumentGroup,
    rememberCharacter,
    unlockCollection,
    settleAuction,
    sellOwned,
    moveToExhibition,
    exhibitItem,
    exhibitItemAt,
    moveExhibitionItem,
    canPlaceExhibitionItem: canPlace,
    ensureExhibitionLayout,
    takeFromExhibition,
    applyMultiplayerRecord,
    sellMultiplayerSettlementItem,
    addMultiplayerItems,
    resetSave,
  }
})

export type { RealSaveData }
export { INSTRUMENT_GROUPS }
