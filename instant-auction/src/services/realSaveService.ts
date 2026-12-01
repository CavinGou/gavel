// 真实数据版存档读写（与旧版 instant-auction-save-v1 隔离，key：gavel-real-save-v1）
import type { RealSaveData } from '../types-save'
import {
  DEFAULT_OWNED_INSTRUMENT_GROUPS,
  INITIAL_CURRENCY,
} from '../data/realConfig'
import { today } from '../utils/format'

const KEY = 'gavel-real-save-v1'

export function defaultRealSave(): RealSaveData {
  return {
    version: 2,
    player: {
      currency: INITIAL_CURRENCY,
      totalProfit: 0,
      bestSingleProfit: 0,
      inventory: [],
      exhibition: [],
      wins: 0,
      games: 0,
      lowDailyCount: 0,
      lastLowDate: '',
      shells: 0,
      exhibitionPendingShells: 0,
      exhibitionCycleStartedAt: 0,
      exhibitionCycleRatePerHour: 0,
      exhibitionNextRatePerHour: null,
      exhibitionClaimedAt: 0,
      ownedInstrumentGroups: [...DEFAULT_OWNED_INSTRUMENT_GROUPS],
      lastCharacterIndex: null,
    },
    history: [],
    collectionBook: {},
    season: { cycleDays: 60, startAt: today(), profitRank: [] },
  }
}

function normalize(raw: unknown): RealSaveData {
  const base = defaultRealSave()
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Partial<RealSaveData>
  return {
    version: 2,
    accountPlayerId: typeof data.accountPlayerId === 'string' ? data.accountPlayerId : undefined,
    player: { ...base.player, ...(data.player ?? {}) },
    history: Array.isArray(data.history) ? data.history.slice(0, 60) : [],
    collectionBook: data.collectionBook && typeof data.collectionBook === 'object' ? data.collectionBook : {},
    season: { ...base.season, ...(data.season ?? {}) },
  }
}

export const realSaveService = {
  load(): RealSaveData {
    try {
      const raw = localStorage.getItem(KEY)
      if (!raw) return defaultRealSave()
      const data = normalize(JSON.parse(raw))
      // 旧存档：贝壳已并入金贝铢
      if (data.player.shells > 0) {
        data.player.currency += data.player.shells
        data.player.shells = 0
        realSaveService.save(data)
      }
      return data
    } catch {
      return defaultRealSave()
    }
  },
  save(data: RealSaveData): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(data))
    } catch {
      // storage unavailable
    }
  },
  reset(): RealSaveData {
    const fresh = defaultRealSave()
    fresh.player.lastLowDate = today()
    realSaveService.save(fresh)
    return fresh
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY)
    } catch {
      // ignore
    }
  },
}
