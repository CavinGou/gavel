// 真实数据版回合引擎测试（bundle 后由 node 运行）
import {
  buildSettlement, boxActualValue, createBots, decideBotBid, resolveRound, validatePlayerBid,
} from '../src/services/realAuctionEngine'
import type { AuctionState, BoxState, PlacedItem } from '../src/types-game'
import type { RealItem } from '../src/types-real'

const results: Array<{ id: string; ok: boolean; detail: string }> = []
function check(id: string, ok: boolean, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function item(id: string, quality: RealItem['quality'], price: number, w = 1, h = 1): PlacedItem {
  return {
    uid: id,
    def: { id, name: id, quality, category: '古董', price, shape: `${w}x${h}`, w, h, cells: w * h },
    x: 0, y: 0,
    knowledge: { quality: false, outline: false, full: false },
  }
}

function makeBox(items: PlacedItem[], doubling = { purple: false, gold: false }): BoxState {
  return {
    venue: 'shell', boxType: '测试箱', rows: 5, items,
    totalCells: items.reduce((sum, it) => sum + it.def.cells, 0),
    realTotal: items.reduce((sum, it) => sum + it.def.price, 0),
    doubling, specialRule: null, shining: false,
  }
}

function makeState(box: BoxState): AuctionState {
  return {
    venue: box.venue, box, characterIndex: 0, instrumentGroup: null, availableInstruments: [], usedInstruments: [],
    playerName: '玩家', bots: createBots(box.realTotal, () => 0.5), round: 1, currentBids: {},
    overtimeEligible: null, rounds: [], clues: [], logs: [], result: 'pending', winnerId: null, finalPrice: null,
    buyoutTriggered: false,
  }
}

// 1. 第 1 回合买断（严格大于 2 倍）
check('R1 buyout when max > second*2', resolveRound(1, { player: 200000, 'bot-0': 90000 }).kind === 'buyout')
check('R1 no buyout when equal to 2x', resolveRound(1, { player: 180000, 'bot-0': 90000 }).kind === 'continue')
check('R1 buyout when single bidder', resolveRound(1, { player: 50000 }).kind === 'buyout')
// 2. 第 2/3/4 回合倍数
check('R2 buyout at 1.6x', resolveRound(2, { player: 170000, 'bot-0': 100000 }).kind === 'buyout')
check('R3 buyout at 1.3x', resolveRound(3, { player: 140000, 'bot-0': 100000 }).kind === 'buyout')
check('R4 buyout at 1.1x', resolveRound(4, { player: 120000, 'bot-0': 100000 }).kind === 'buyout')
// 3. 第 5 回合价高者得
const r5 = resolveRound(5, { player: 500000, 'bot-0': 300000 })
check('R5 unique max wins', r5.kind === 'winner' && r5.winnerId === 'player')
// 4. 第 5 回合并列 -> 加赛资格
const r5tie = resolveRound(5, { player: 500000, 'bot-0': 500000, 'bot-1': 300000 })
check('R5 tie -> overtime with leaders', r5tie.kind === 'overtime' && (r5tie.overtimeEligible ?? []).join(',') === 'player,bot-0')
// 5. 第 6 回合仅并列者、仍并列流拍
const r6ignored = resolveRound(6, { player: 500000, 'bot-0': 600000, 'bot-1': 900000 }, { overtimeEligible: ['player', 'bot-0'] })
check('R6 ignores non-eligible bids', r6ignored.kind === 'winner' && r6ignored.winnerId === 'bot-0' && r6ignored.finalPrice === 600000)
const r6void = resolveRound(6, { player: 600000, 'bot-0': 600000 }, { overtimeEligible: ['player', 'bot-0'] })
check('R6 tie -> void', r6void.kind === 'void')
const r6none = resolveRound(6, {}, { overtimeEligible: ['player', 'bot-0'] })
check('R6 no bids -> void', r6none.kind === 'void')
// 6. 无人出价
check('no bids -> void', resolveRound(1, {}).kind === 'void')

// 7. 玩家出价校验（第 6 回合下限=自己第 5 回合出价）
const state = makeState(makeBox([item('a', 'white', 100), item('b', 'blue', 3000)]))
state.round = 6
state.overtimeEligible = ['player']
state.rounds = [{ round: 5, bids: { player: 123000, 'bot-0': 123000 }, clue: null }]
check('R6 player bid below floor rejected', (validatePlayerBid(state, 100000) ?? '').includes('不得低于'))
check('R6 player bid at floor accepted', validatePlayerBid(state, 123000) === null)
check('R6 non-eligible rejected', (validatePlayerBid({ ...state, overtimeEligible: ['bot-0'] }, 200000) ?? '').includes('仅限'))

// 8. 机器人出价
const box = makeBox([item('g1', 'gold', 50000), item('g2', 'gold', 80000)])
const bots = createBots(boxActualValue(box), () => 0.5)
check('bots created with valuations', bots.length === 3 && bots.every((bot) => bot.valuation > 0))
const r1bid = decideBotBid(bots[0], 1, { rng: () => 0.5 })
check('bot R1 bid positive & <= valuation', r1bid !== null && r1bid! > 0 && r1bid! <= bots[0].valuation)
const r6bid = decideBotBid({ ...bots[0], lastBid: 100000 }, 6, { overtimeFloor: 100000, rng: () => 0.5 })
check('bot R6 bid >= floor', r6bid !== null && r6bid! >= 100000, String(r6bid))

// 9. 结算
const priceBox = makeBox([item('p1', 'purple', 10000), item('p2', 'gold', 20000), item('p3', 'white', 200)])
const st = makeState(priceBox)
const playerWin = buildSettlement(st, {
  winnerId: 'player', finalPrice: 25000, result: 'sold', entryFee: 1000,
  playerName: '玩家', botNames: {},
})
check('settlement player win profit', playerWin.playerProfit === 30200 - 25000 - 1000, `profit=${playerWin.playerProfit}`)
check('settlement player win items', playerWin.items.length === 3)
const botWinLoss = buildSettlement(st, {
  winnerId: 'bot-0', finalPrice: 40000, result: 'sold', entryFee: 1000,
  playerName: '玩家', botNames: { 'bot-0': 'AI·临川' },
})
check('settlement bot loss -> 10% dividend', botWinLoss.dividend === Math.round((40000 - 30200) * 0.1), `dividend=${botWinLoss.dividend}`)
check('settlement bot win -> player profit = dividend - fee', botWinLoss.playerProfit === botWinLoss.dividend - 1000)
const voidSettle = buildSettlement(st, { winnerId: null, finalPrice: null, result: 'void', entryFee: 1000, playerName: '玩家', botNames: {} })
check('settlement void -> -entryFee', voidSettle.playerProfit === -1000 && voidSettle.items.length === 0)

// 10. 翻倍规则
const doubled = makeBox([item('d1', 'purple', 10000), item('d2', 'gold', 20000), item('d3', 'blue', 5000)], { purple: true, gold: true })
check('doubling: purple & gold x2', boxActualValue(doubled) === 10000 * 2 + 20000 * 2 + 5000, String(boxActualValue(doubled)))

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
