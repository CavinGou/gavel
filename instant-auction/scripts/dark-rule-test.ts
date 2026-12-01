// 「天黑了」名次/掩码逻辑单测（单人前端共享工具）
import { computeBidRanks, formatMaskedBid, isDarkRule } from '../src/services/darkRule'

const results: Array<{ id: string; ok: boolean; detail?: string }> = []
function check(id: string, ok: boolean, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

check('isDarkRule matches 天黑了', isDarkRule('天黑了') === true && isDarkRule(null) === false && isDarkRule('') === false)

const ranks = computeBidRanks({ a: 500_000, b: 300_000, c: 300_000, d: null })
check('ranks: distinct + tie competition ranking', ranks.a === 1 && ranks.b === 2 && ranks.c === 2 && ranks.d === undefined, JSON.stringify(ranks))

const allTie = computeBidRanks({ a: 100, b: 100, c: 100 })
check('ranks: all tie = all 1', allTie.a === 1 && allTie.b === 1 && allTie.c === 1, JSON.stringify(allTie))

const gaps = computeBidRanks({ a: 900, b: 500, c: 400, d: 100 })
check('ranks: sequential 1,2,3,4', gaps.a === 1 && gaps.b === 2 && gaps.c === 3 && gaps.d === 4)
check('ranks: empty bids', Object.keys(computeBidRanks({})).length === 0)

check('formatMaskedBid rank', formatMaskedBid(2, true, true) === '第 2 高')
check('formatMaskedBid no bid', formatMaskedBid(null, false, true) === '未出价')
check('formatMaskedBid inactive', formatMaskedBid(null, false, false) === '已弃权')
check('formatMaskedBid bid without rank', formatMaskedBid(null, true, true) === '已出价')

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
