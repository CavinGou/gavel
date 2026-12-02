// 真实数据版回合引擎（纯函数，不依赖 Vue/Pinia）
// 规则：5 回合每回合独立出价；1-4 回合买断；第 5 回合价高者得；并列进第 6 回合（仅并列者、下限=各自第 5 回合出价）；仍并列流拍。
import type { AuctionState, BidTable, BotState, BoxState, SettlementOutcome } from '../types-game'
import type { RealQuality } from '../types-real'
import { GAME_RULES, MIN_BID } from '../data/realConfig'

export type RoundKind = 'continue' | 'buyout' | 'winner' | 'overtime' | 'void'

export interface RoundResolution {
  kind: RoundKind
  winnerId: string | null
  finalPrice: number | null
  message: string
  overtimeEligible?: string[]
}

/** 机器人每回合的信心曲线（相对私人估值） */
const CONVICTION = [0.52, 0.66, 0.78, 0.9, 1.0]

function randomBetween(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min)
}

export function boxActualValue(box: BoxState): number {
  return box.items.reduce((sum, item) => {
    if (box.doubling.purple && item.def.quality === 'purple') return sum + item.def.price * 2
    if (box.doubling.gold && item.def.quality === 'gold') return sum + item.def.price * 2
    return sum + item.def.price
  }, 0)
}

export function createBots(realTotal: number, rng: () => number = Math.random): BotState[] {
  const names = ['临川', '栖夏', '白砾']
  return names.map((name, index) => ({
    id: `bot-${index}`,
    name: `AI·${name}`,
    characterIndex: 0,
    valuation: Math.round(realTotal * randomBetween(rng, 0.84, 1.18)),
    aggression: randomBetween(rng, 0.86, 1.14),
    lastBid: null,
    active: true,
  }))
}

/** 单个机器人本回合出价；null 表示弃权 */
export function decideBotBid(
  bot: BotState,
  round: number,
  options: { overtimeFloor?: number | null; rng?: () => number } = {},
): number | null {
  const rng = options.rng ?? Math.random
  if (!bot.active) return null
  const conviction = CONVICTION[Math.min(round, CONVICTION.length) - 1] ?? 1
  const target = bot.valuation * conviction * bot.aggression

  if (round === GAME_RULES.overtimeRound) {
    const floor = options.overtimeFloor ?? bot.lastBid ?? 0
    if (floor <= 0) return null
    if (target < floor * 0.98) return floor // 不能加价时保留第 5 回合出价（允许同价 → 可能流拍）
    return Math.round(Math.max(floor, floor * randomBetween(rng, 1.0, 1.12)) / 1000) * 1000
  }

  // 前期更保守：第 1 回合只出估值的 55%~75%
  const roundFactor = round === 1 ? randomBetween(rng, 0.55, 0.75) : 1
  const passChance = round === 1 ? 0.08 : 0.03
  if (rng() < passChance) return null
  const bid = target * roundFactor * randomBetween(rng, 0.96, 1.04)
  if (bid < MIN_BID) return null
  return Math.max(MIN_BID, Math.round(bid / 1000) * 1000)
}

/** 校验玩家出价；返回错误文案或 null */
export function validatePlayerBid(
  state: Pick<AuctionState, 'round' | 'rounds' | 'overtimeEligible'>,
  amount: number,
): string | null {
  if (!Number.isFinite(amount) || amount < MIN_BID) return `最低出价 ${MIN_BID.toLocaleString('en-US')}。`
  if (!Number.isInteger(Math.round(amount))) return '出价必须是整数。'
  if (state.round === GAME_RULES.overtimeRound) {
    if (state.overtimeEligible && !state.overtimeEligible.includes('player')) return '第 6 回合加赛仅限第 5 回合并列领先者。'
    const round5 = state.rounds.find((record) => record.round === 5)
    const floor = round5?.bids?.player ?? 0
    if (amount < floor) return `加赛出价不得低于你第 5 回合的出价 ${floor.toLocaleString('en-US')}。`
  }
  return null
}

/** 解析本回合结果 */
export function resolveRound(
  round: number,
  bids: BidTable,
  options: { overtimeEligible?: string[] | null } = {},
): RoundResolution {
  const eligible = round === GAME_RULES.overtimeRound ? options.overtimeEligible ?? null : null
  const entries = Object.entries(bids)
    .filter(([seatId, amount]) => amount !== null && amount !== undefined && amount > 0 && (!eligible || eligible.includes(seatId)))
    .map(([seatId, amount]) => ({ seatId, amount: amount as number }))
    .sort((a, b) => b.amount - a.amount)

  if (!entries.length) {
    return {
      kind: 'void',
      winnerId: null,
      finalPrice: null,
      message: round === GAME_RULES.overtimeRound ? '第 6 回合无人出价，本场作废。' : '无人出价，本场流拍。',
    }
  }

  const max = entries[0].amount
  const leaders = entries.filter((entry) => entry.amount === max).map((entry) => entry.seatId)
  const second = entries.find((entry) => entry.amount < max)?.amount ?? 0

  if (round <= 4) {
    const multiplier = GAME_RULES.buyoutMultipliers[round]
    const bought = entries.length === 1 || (second > 0 && max > second * multiplier)
    if (bought && leaders.length === 1) {
      return {
        kind: 'buyout',
        winnerId: leaders[0],
        finalPrice: max,
        message: `第 ${round} 回合达到买断阈值（${multiplier} 倍），直接成交！`,
      }
    }
    return { kind: 'continue', winnerId: null, finalPrice: null, message: `第 ${round} 回合结束，最高价 ${max.toLocaleString('en-US')}。` }
  }

  if (round === 5) {
    if (leaders.length === 1) {
      return { kind: 'winner', winnerId: leaders[0], finalPrice: max, message: '第 5 回合价高者得，成交！' }
    }
    return {
      kind: 'overtime',
      winnerId: null,
      finalPrice: null,
      message: `第 5 回合最高价 ${max.toLocaleString('en-US')} 出现 ${leaders.length} 人并列，进入第 6 回合加赛。`,
      overtimeEligible: leaders,
    }
  }

  // 第 6 回合
  if (leaders.length === 1) {
    return { kind: 'winner', winnerId: leaders[0], finalPrice: max, message: '第 6 回合加赛成交！' }
  }
  return { kind: 'void', winnerId: null, finalPrice: null, message: '第 6 回合加赛仍然并列，本场作废，无人获得藏品。' }
}

export interface SettlementOptions {
  winnerId: string | null
  finalPrice: number | null
  result: 'sold' | 'void'
  entryFee: number
  playerName: string
  botNames: Record<string, string>
}

export function buildSettlement(state: AuctionState, options: SettlementOptions): SettlementOutcome {
  const realTotal = boxActualValue(state.box)
  const winnerIsPlayer = options.winnerId === 'player'
  const winnerBotId = options.winnerId && options.winnerId !== 'player' ? options.winnerId : null
  const winnerName = winnerIsPlayer ? options.playerName : winnerBotId ? options.botNames[winnerBotId] ?? '机器人' : '—'

  const dividend = (() => {
    if (!winnerBotId || options.finalPrice === null) return 0
    const botProfit = realTotal - options.finalPrice
    if (botProfit >= 0) return 0
    return Math.round(Math.abs(botProfit) * GAME_RULES.dividendRate)
  })()

  let playerProfit: number
  if (options.result === 'void') playerProfit = -options.entryFee
  else if (winnerIsPlayer) playerProfit = realTotal - (options.finalPrice ?? 0) - options.entryFee
  else playerProfit = dividend - options.entryFee

  return {
    venue: state.venue,
    box: state.box,
    realTotal,
    finalPrice: options.finalPrice,
    winnerId: options.winnerId,
    winnerName,
    winnerIsPlayer,
    result: options.result,
    playerProfit,
    dividend,
    entryFee: options.entryFee,
    items: winnerIsPlayer ? state.box.items : [],
  }
}

/** 质量统计（用于情报/UI） */
export function countByQuality(box: BoxState, quality: RealQuality): number {
  return box.items.filter((item) => item.def.quality === quality).length
}

export function cellsByQuality(box: BoxState, quality: RealQuality): number {
  return box.items.filter((item) => item.def.quality === quality).reduce((sum, item) => sum + item.def.cells, 0)
}
