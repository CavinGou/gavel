// 完整对局集成测试：生成箱子 → 角色/情报 → 仪器 → 出价 → 结算 → 存档
import { createPinia, setActivePinia } from 'pinia'
import { useRealPlayerStore } from '../src/stores/realPlayerStore'
import { useRealAuctionStore } from '../src/stores/realAuctionStore'
import { REAL_VENUES } from '../src/data/realConfig'
import realGameData from '../src/data/realGameData'

// 简单 localStorage mock（必须在 store 初始化前注入）
const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { memory.set(key, value) },
  removeItem: (key: string) => { memory.delete(key) },
  clear: () => memory.clear(),
  key: (index: number) => [...memory.keys()][index] ?? null,
  get length() { return memory.size },
} as Storage

const results: Array<{ id: string; ok: boolean; detail?: string }> = []
function check(id: string, ok: boolean, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

setActivePinia(createPinia())
const player = useRealPlayerStore()
const auction = useRealAuctionStore()

// 初始状态
check('initial currency = 10,000,000', player.currency === 10_000_000, String(player.currency))
check('free instrument groups owned', player.ownedInstrumentGroups.length >= 1, String(player.ownedInstrumentGroups.length))

// 海贝场（无入场费）
const shell = REAL_VENUES.shell
check('enter shell venue', player.enterVenue(shell) === true)
check('shell entry fee 0', player.currency === 10_000_000)
const started = auction.startGame('shell', 1, '初级泛用仪器组')
check('startGame ok', started === true)
const state = auction.state
check('box generated', Boolean(state && state.box.items.length > 0), `items=${state?.box.items.length}, rows=${state?.box.rows}, cells=${state?.box.totalCells}`)
check('box rows <= 25', (state?.box.rows ?? 99) <= 25)
check('round 1 clue drawn', state?.clues.length === 1, state?.clues[0]?.text)
check('character skill applied at start', (state?.logs ?? []).some((line) => line.includes('技能') || line.includes('展示')), '')
check('bots created', auction.state?.bots.length === 3)

// 仪器：本回合用一次，第二次拒绝
const firstInstrument = auction.availableInstruments[0]
if (firstInstrument) {
  check('use instrument ok', auction.useInstrument(firstInstrument) === true)
  check('second instrument same round rejected', auction.useInstrument(auction.availableInstruments[0] ?? firstInstrument) === false)
} else {
  check('instrument group has instruments', false, 'empty group')
}

// 回合推进：每回合出价，直到出现结算
let guard = 0
while (!auction.outcome && guard < 12) {
  guard += 1
  const round = auction.round
  const amount = Math.max(1000, 60000 * Math.max(1, round))
  const ok = auction.placePlayerBid(amount)
  check(`round ${round} bid accepted`, ok, auction.error)
  if (!auction.outcome && auction.round === round) {
    check(`round ${round} advanced or resolved`, Boolean(auction.outcome), `still round ${auction.round}`)
    break
  }
}
check('game finished with outcome', Boolean(auction.outcome), `result=${auction.outcome?.result}, winner=${auction.outcome?.winnerName}`)
const outcome = auction.outcome!

// 结算
const sellFlags = outcome.items.map(() => true)
const currencyBefore = player.currency
auction.confirmSettlement(sellFlags)
check('settled flag set', auction.settled === true)
check('games incremented', player.player.games === 1, String(player.player.games))
check('history appended', player.history.length === 1, JSON.stringify(player.history[0]?.result))
const uniqueIds = new Set(outcome.box.items.map((item) => item.def.id)).size
check('collection unlocked (unique item ids)', Object.keys(player.collectionBook).length === uniqueIds, `unlocked=${Object.keys(player.collectionBook).length}/${uniqueIds}`)
if (outcome.winnerIsPlayer) {
  check('player win profit applied', player.currency === currencyBefore - (outcome.finalPrice ?? 0) + outcome.items.reduce((sum, item) => sum + item.def.price, 0), `currency=${player.currency}`)
  check('winner items sold -> no inventory', player.inventory.length === 0, `inventory=${player.inventory.length}`)
} else {
  check('non-winner currency = before + dividend', player.currency === currencyBefore + outcome.dividend, `${player.currency} vs ${currencyBefore + outcome.dividend}`)
}
check('save persisted to localStorage', (memory.get('gavel-real-save-v1') ?? '').includes('"games":1'))
check('box item names from real dataset', outcome.box.items.every((item) => realGameData.ITEMS.some((def) => def.id === item.def.id)), '')

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
