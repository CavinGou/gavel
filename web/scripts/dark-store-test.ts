// 「天黑了」单人对局状态机：darkBids 标记、回合记录完整、结算日志不泄露他人金额
import { createPinia, setActivePinia } from 'pinia'
import { useRealPlayerStore } from '../src/stores/realPlayerStore'
import { useRealAuctionStore } from '../src/stores/realAuctionStore'
import { computeBidRanks } from '../src/services/darkRule'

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
useRealPlayerStore()
const auction = useRealAuctionStore()

let attempts = 0
let darkGames = 0
let maskedLog: string | null = null
let recordBids: Record<string, number | null> | null = null
let sawDarkBids = false

while (attempts < 400 && maskedLog === null) {
  attempts += 1
  if (!auction.startGame('pearl', 1, '初级泛用仪器组')) continue
  if (auction.state?.box.specialRule !== '天黑了') continue
  darkGames += 1
  if (auction.darkBids) sawDarkBids = true
  const round = auction.round
  if (!auction.placePlayerBid(500_000)) continue
  const record = auction.state?.rounds.find((entry) => entry.round === round)
  if (record && record.bids.player === 500_000 && Object.keys(record.bids).length === 4) {
    recordBids = record.bids
  }
  if (!auction.outcome && auction.round === round + 1) {
    const logs = auction.state?.logs ?? []
    const masked = logs.find((line) => line.includes('仅显示出价名次'))
    if (masked) maskedLog = masked
  }
}

check('found dark game(s) and masked continue log', Boolean(maskedLog), `attempts=${attempts}, darkGames=${darkGames}, log=${maskedLog}`)
check('store exposes darkBids', sawDarkBids === true)
check('internal round record keeps all bids for logic', Boolean(recordBids), JSON.stringify(recordBids))

if (recordBids) {
  const ranks = computeBidRanks(recordBids)
  const playerRank = ranks.player
  const botRanks = Object.entries(ranks).filter(([id]) => id !== 'player')
  check('ranks computed for all bidders', typeof playerRank === 'number' && botRanks.length >= 1, JSON.stringify(ranks))
  const maxRank = Math.max(...Object.values(ranks))
  check('rank range valid', maxRank <= 4)
}

check('masked log has no max price phrase', maskedLog !== null && !maskedLog.includes('最高价') && !maskedLog.includes('成交'), maskedLog ?? '')

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
