#!/usr/bin/env node
/**
 * 单人模式第 6 回合加赛规则验证
 * ------------------------------------------------------------------
 * 官方规则（用户提供）：
 *   1) 第 5 回合最高价并列 → 仅「并列领先者」可参加第 6 回合加赛；
 *   2) 第 6 回合出价不得低于各自第 5 回合出价；
 *   3) 第 6 回合仍并列 → 本局流拍。
 *
 * 本脚本用项目 node_modules 里的 rolldown（vite 8 的打包器，替代 esbuild）
 * 把 src/services/auctionEngine.ts 与 src/stores/auctionStore.ts 分别打包为
 * 临时 ESM 后导入，构造 AuctionState 直接断言纯逻辑与 store 行为。
 *
 * 运行：node scripts/round6-eligibility-test.mjs   （在 instant-auction/ 下或任意目录均可）
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createPinia, setActivePinia } from 'pinia'
import { rolldown } from 'rolldown'

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const TMP = path.join(ROOT, 'scripts', '.tmp-round6-eval')

/* ------------------------------- 断言工具 ------------------------------- */
const results = []
function record(name, fn) {
  try {
    fn()
    results.push({ name, ok: true })
    console.log(`  ✅ ${name}`)
  } catch (err) {
    results.push({ name, ok: false, error: err })
    console.log(`  ❌ ${name}`)
    console.log(`     失败原因：${err instanceof Error ? err.message : String(err)}`)
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message)
}
function eq(actual, expected, label) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${label}：期望 ${e}，实得 ${a}`)
}
function includes(haystack, needle, label) {
  assert(
    typeof haystack === 'string' && haystack.includes(needle),
    `${label}：期望包含「${needle}」，实得「${haystack}」`,
  )
}

/* ------------------------------- 打包工具 ------------------------------- */
async function bundle(entry, external = []) {
  const build = await rolldown({
    input: path.join(ROOT, entry),
    external,
    platform: 'node',
    logLevel: 'silent',
  })
  try {
    const { output } = await build.generate({ format: 'esm' })
    const chunk = output.find((o) => o.type === 'chunk')
    if (!chunk) throw new Error(`打包 ${entry} 未产出代码块`)
    return chunk.code
  } finally {
    await build.close()
  }
}

async function loadBundled(entry, fileName, external = []) {
  const code = await bundle(entry, external)
  const file = path.join(TMP, fileName)
  await writeFile(file, code)
  // 追加 query 防止同一进程内重复 import 命中缓存
  return import(`${pathToFileURL(file).href}?t=${Date.now()}-${Math.random()}`)
}

/* ------------------------------ 假数据构造 ------------------------------ */
function makeBot(id, over = {}) {
  return {
    id,
    name: `机器人-${id}`,
    personality: 'conservative',
    capital: 3000000,
    valuation: 2000000,
    lastBid: 0,
    active: true,
    dividendSkip: () => false,
    ...over,
  }
}

function makeRound(round) {
  return { round, bids: [], publicInfo: [] }
}

function makeState(over = {}) {
  return {
    venueId: 'shell',
    items: [],
    helper: null,
    instruments: [],
    activeInstrumentIds: [],
    rounds: [makeRound(6)],
    currentRound: 6,
    activePlayers: ['player'],
    standing: {},
    playerLastBid: 0,
    playerPassed: false,
    bots: [],
    winnerId: null,
    finalPrice: null,
    result: 'pending',
    buyoutTriggered: false,
    logs: [],
    entryFee: 0,
    ...over,
  }
}

/** 第 5 回合：玩家与 bot-a 并列 1,200,000，bot-b 早早离场（用于 store 流程用例） */
function makeRound5TieState() {
  return makeState({
    currentRound: 5,
    rounds: [makeRound(5)],
    bots: [
      makeBot('bot-a', { lastBid: 1200000, valuation: 2000000 }),
      makeBot('bot-b', { lastBid: 0, valuation: 100000, capital: 100000 }),
    ],
  })
}

/** 让一个 store 实例走到「第 5 回合并列 → 第 6 回合加赛」状态 */
function setupRound6(useAuctionStore, state) {
  setActivePinia(createPinia())
  const store = useAuctionStore()
  store.state = state
  return store
}

/**
 * 自然流程回归：用真实随机机器人跑完整局（startAuction → 玩家每回合追平领先价 → 终局）。
 * 重点校验：局必有终局与 outcome、第 6 回合资格名单/玩家资格标记自洽、
 * 进入第 6 回合时各并列者 standing 相等且等于玩家第 5 回合出价。
 */
function playOneNaturalGame(useAuctionStore) {
  setActivePinia(createPinia())
  const store = useAuctionStore()
  store.startAuction('shell', null, [])

  let steps = 0
  let checkedRound6Floor = false
  while (store.state.result === 'pending' && steps < 10) {
    const s = store.state
    if (s.currentRound === 6 && s.result === 'pending') {
      // 能停在这里说明玩家有加赛资格（无资格会被 store 自动推进结算）
      eq(s.playerOvertimeEligible, true, '第 6 回合等待出价时玩家应有资格')
      const eligible = s.overtimeEligible ?? []
      assert(eligible.length >= 2, `第 6 回合并列资格者应 ≥2 人，实得 ${eligible.length}`)
      assert(eligible.includes('player'), '玩家应在并列资格名单内')
      const prices = eligible.map((id) => s.standing[id])
      const maxPrice = Math.max(0, ...Object.values(s.standing))
      assert(
        prices.every((p) => p === prices[0] && p > 0 && p === maxPrice),
        `第 6 回合前并列者 standing 应相等且等于第 5 回合最高价，实得 ${JSON.stringify(prices)} / 最高 ${maxPrice}`,
      )
      eq(s.standing.player, s.playerLastBid, '玩家第 5 回合出价')
      checkedRound6Floor = true
    }
    const top = store.topBids
    const leaderPrice = Math.ceil(top.max / 50000) * 50000
    store.placeBid(Math.max(store.playerMinBid, leaderPrice, 1))
    steps++
  }

  const s = store.state
  assert(steps < 10, `自然流程未在 10 次操作内终局（currentRound=${s.currentRound}）`)
  assert(s.result === 'sold' || s.result === 'passed', `非法终局 result=${s.result}`)
  assert(store.outcome, '终局缺少 outcome')
  if (s.result === 'sold') {
    assert(s.winnerId !== null, '成交局缺少 winnerId')
    assert((s.finalPrice ?? 0) > 0, `成交价异常：${s.finalPrice}`)
  } else {
    eq(s.winnerId, null, '流拍局 winnerId')
    eq(s.finalPrice, null, '流拍局 finalPrice')
    eq(store.outcome.result, 'passed', '流拍局 outcome.result')
  }
  assert(s.logs.every((l) => typeof l === 'string' && !l.includes('undefined') && !l.includes('NaN')), '日志出现 undefined/NaN')
  const sawRound6 = s.rounds.some((r) => r.round === 6)
  if (sawRound6) {
    assert(Array.isArray(s.overtimeEligible) && s.overtimeEligible.length >= 2, '第 6 回合缺少并列资格名单')
    eq(typeof s.playerOvertimeEligible, 'boolean', '第 6 回合缺少 playerOvertimeEligible')
    eq(s.playerOvertimeEligible, s.overtimeEligible.includes('player'), 'playerOvertimeEligible 与资格名单不一致')
  }
  return { sawRound6, checkedRound6Floor, result: s.result }
}

/* -------------------------------- 主流程 -------------------------------- */
async function main() {
  await mkdir(TMP, { recursive: true })
  const engineModule = await loadBundled('src/services/auctionEngine.ts', 'auctionEngine.mjs')
  const storeModule = await loadBundled('src/stores/auctionStore.ts', 'auctionStore.mjs', ['vue', 'pinia'])
  const auctionEngine = engineModule.auctionEngine
  const useAuctionStore = storeModule.useAuctionStore
  assert(auctionEngine, 'auctionEngine 导出缺失')
  assert(typeof useAuctionStore === 'function', 'useAuctionStore 导出缺失')

  // store 中的机器人出价含 Math.random（跳跃出价 / 红利跳拍），固定为 0.5 保证用例确定性
  const originalRandom = Math.random
  Math.random = () => 0.5

  try {
    console.log('\n[引擎] auctionEngine.resolveRound / currentTopBids')

    record('① 第 5 回合最高价并列 → 进入第 6 回合并记录并列资格名单', () => {
      const state = makeState({
        currentRound: 5,
        rounds: [makeRound(5)],
        standing: { player: 1200000, 'bot-a': 1200000, 'bot-b': 800000 },
        bots: [makeBot('bot-a'), makeBot('bot-b')],
      })
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'overtime', '结算类型')
      eq(state.currentRound, 6, 'currentRound')
      eq([...state.overtimeEligible].sort(), ['bot-a', 'player'], 'overtimeEligible')
      eq(state.result, 'pending', 'result 应保持 pending')
    })

    record('② 第 5 回合唯一最高 → 价高者得（回归，不进入加赛）', () => {
      const state = makeState({
        currentRound: 5,
        rounds: [makeRound(5)],
        standing: { player: 1500000, 'bot-a': 1200000 },
        bots: [makeBot('bot-a')],
      })
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'winner', '结算类型')
      eq(res.winnerId, 'player', 'winnerId')
      eq(res.finalPrice, 1500000, 'finalPrice')
      eq(state.result, 'sold', 'result')
      includes(res.message, '价高者得', '文案')
    })

    record('③ 第 6 回合并列者唯一最高 → 成交（未被并列者的更高 standing 被忽略）', () => {
      const state = makeState({
        overtimeEligible: ['player', 'bot-a'],
        playerOvertimeEligible: true,
        standing: { player: 1300000, 'bot-a': 1200000, 'bot-b': 2000000 },
        bots: [makeBot('bot-a'), makeBot('bot-b')],
      })
      const top = auctionEngine.currentTopBids(state)
      eq(top.max, 1300000, '最高价（不统计 bot-b 的 2,000,000）')
      eq(top.second, 1200000, '第二名')
      eq(top.maxBidders, ['player'], 'maxBidders')
      eq(top.activeCount, 2, 'activeCount')
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'winner', '结算类型')
      eq(res.winnerId, 'player', 'winnerId')
      eq(res.finalPrice, 1300000, 'finalPrice')
      eq(state.result, 'sold', 'result')
    })

    record('④ 第 6 回合仍并列 → 流拍', () => {
      const state = makeState({
        overtimeEligible: ['player', 'bot-a'],
        playerOvertimeEligible: true,
        standing: { player: 1200000, 'bot-a': 1200000 },
        bots: [makeBot('bot-a')],
      })
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'passed', '结算类型')
      eq(state.result, 'passed', 'result')
      eq(state.winnerId, null, 'winnerId')
      eq(state.finalPrice, null, 'finalPrice')
      includes(res.message, '流拍', '文案')
    })

    record('⑤ 第 6 回合玩家未获资格（不在 overtimeEligible）→ 不参与统计', () => {
      const state = makeState({
        overtimeEligible: ['bot-a', 'bot-b'],
        playerOvertimeEligible: false,
        standing: { player: 5000000, 'bot-a': 1200000, 'bot-b': 1200000 },
        bots: [makeBot('bot-a'), makeBot('bot-b')],
      })
      const top = auctionEngine.currentTopBids(state)
      eq(top.max, 1200000, '最高价（玩家 5,000,000 被忽略）')
      eq(top.maxBidders, ['bot-a', 'bot-b'], 'maxBidders')
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'passed', '结算类型（机器人仍并列 → 流拍）')
      eq(state.winnerId, null, 'winnerId')
    })

    record('⑥ 第 6 回合并列者弃权 → 剩余唯一并列者成交', () => {
      const state = makeState({
        overtimeEligible: ['player', 'bot-a'],
        playerOvertimeEligible: true,
        playerPassed: true,
        standing: { player: 1200000, 'bot-a': 1200000 },
        bots: [makeBot('bot-a')],
      })
      const res = auctionEngine.resolveRound(state)
      eq(res.kind, 'winner', '结算类型')
      eq(res.winnerId, 'bot-a', 'winnerId')
      eq(state.result, 'sold', 'result')
    })

    console.log('\n[Store] auctionStore.playerMinBid / placeBid / 第 5→6 回合衔接')

    record('⑦ 第 6 回合最低出价 = 自己第 5 回合出价（不再取全局最高价）', () => {
      const store = setupRound6(
        useAuctionStore,
        makeState({
          overtimeEligible: ['player', 'bot-a'],
          playerOvertimeEligible: true,
          playerLastBid: 1200000,
          standing: { player: 1200000, 'bot-a': 1200000, 'bot-x': 9000000 },
          bots: [makeBot('bot-a')],
        }),
      )
      eq(store.playerMinBid, 1200000, 'playerMinBid')
    })

    record('⑧ 玩家未获加赛资格时 placeBid 被拒绝并给出提示', () => {
      const store = setupRound6(
        useAuctionStore,
        makeState({
          overtimeEligible: ['bot-a', 'bot-b'],
          playerOvertimeEligible: false,
          playerLastBid: 500000,
          standing: { player: 500000, 'bot-a': 1200000, 'bot-b': 1200000 },
          bots: [makeBot('bot-a', { lastBid: 1200000 }), makeBot('bot-b', { lastBid: 1200000 })],
        }),
      )
      const accepted = store.placeBid(5000000)
      eq(accepted, false, 'placeBid 返回值')
      eq(store.state.playerLastBid, 500000, 'playerLastBid 不应变化')
      eq(store.state.standing.player, 500000, 'player standing 不应变化')
      includes(store.state.logs.at(-1), '加赛仅限第 5 回合并列领先者', '拒绝提示日志')
    })

    record('⑨ 第 5 回合并列 → 记录资格、未并列机器人离场、进入第 6 回合', () => {
      const store = setupRound6(useAuctionStore, makeRound5TieState())
      store.placeBid(1200000)
      const s = store.state
      eq(s.currentRound, 6, 'currentRound')
      eq([...s.overtimeEligible].sort(), ['bot-a', 'player'], 'overtimeEligible')
      eq(s.playerOvertimeEligible, true, 'playerOvertimeEligible')
      eq(s.bots.find((b) => b.id === 'bot-a').active, true, '并列机器人仍在场')
      eq(s.bots.find((b) => b.id === 'bot-b').active, false, '未并列机器人已离场')
      eq(s.result, 'pending', '等待玩家加赛出价')
      includes(s.logs.join('\n'), '第 6 回合加赛开始', '加赛开始日志')
      includes(s.logs.join('\n'), '加赛出价不得低于你第 5 回合的出价', '加赛下限提示')
    })

    record('⑩ 第 6 回合出价低于第 5 回合出价被抬回下限；仍并列 → 流拍', () => {
      const store = setupRound6(useAuctionStore, makeRound5TieState())
      store.placeBid(1200000) // 第 5 回合并列，进入第 6 回合
      store.placeBid(1000000) // 低于自己第 5 回合出价，应被抬回 1,200,000
      const s = store.state
      eq(s.standing.player, 1200000, '第 6 回合玩家实际出价')
      eq(s.result, 'passed', 'result')
      eq(s.winnerId, null, 'winnerId')
      eq(s.finalPrice, null, 'finalPrice')
      includes(s.logs.join('\n'), '第 6 回合加赛仍然并列', '流拍日志')
    })

    record('⑪ 第 6 回合并列者加价 → 成交给玩家', () => {
      const store = setupRound6(useAuctionStore, makeRound5TieState())
      store.placeBid(1200000)
      store.placeBid(1350000)
      const s = store.state
      eq(s.result, 'sold', 'result')
      eq(s.winnerId, 'player', 'winnerId')
      eq(s.finalPrice, 1350000, 'finalPrice')
      eq(store.outcome?.winnerIsPlayer, true, 'outcome.winnerIsPlayer')
      eq(s.standing['bot-a'], 1200000, '并列机器人保留自己第 5 回合出价（不加价也不离场）')
    })

    record('⑫ 玩家未并列（未获资格）→ 自动推进机器人出价并结算，玩家观战', () => {
      const state = makeState({
        currentRound: 5,
        rounds: [makeRound(5)],
        bots: [
          makeBot('bot-a', { lastBid: 1300000, valuation: 3000000 }),
          makeBot('bot-b', { lastBid: 1300000, valuation: 2000000 }),
        ],
      })
      const store = setupRound6(useAuctionStore, state)
      store.placeBid(1200000) // 玩家只出 1,200,000，两个机器人并列 1,300,000
      const s = store.state
      eq(s.currentRound, 6, 'currentRound')
      eq([...s.overtimeEligible].sort(), ['bot-a', 'bot-b'], 'overtimeEligible')
      eq(s.playerOvertimeEligible, false, 'playerOvertimeEligible')
      eq(s.result, 'sold', '已自动结算')
      eq(s.winnerId, 'bot-a', 'unique 加价者成交')
      eq(s.finalPrice, 1450000, 'finalPrice')
      eq(store.outcome?.winnerIsPlayer, false, 'outcome.winnerIsPlayer')
      const logText = s.logs.join('\n')
      includes(logText, '加赛仅限第 5 回合并列领先者', '观战日志')
      includes(logText, '进入观战', '观战日志')
      const top = store.topBids
      eq(top.max, 1450000, '第 6 回合最高价（自动结算后）')
      eq(top.activeCount, 2, '仅并列机器人参与统计（玩家不在内）')
    })
  } finally {
    Math.random = originalRandom
  }

  console.log('\n[集成] startAuction 自然流程回归（真实随机机器人）')

  record('⑬ 自然流程回归 60 局：全部正常终局，第 6 回合资格规则自洽', () => {
    const stats = { games: 0, round6: 0, round6Checked: 0, passed: 0, sold: 0 }
    for (let i = 0; i < 60; i++) {
      const r = playOneNaturalGame(useAuctionStore)
      stats.games++
      if (r.sawRound6) stats.round6++
      if (r.checkedRound6Floor) stats.round6Checked++
      if (r.result === 'passed') stats.passed++
      else stats.sold++
    }
    console.log(
      `     自然流程统计：${stats.games} 局 / 进入第 6 回合 ${stats.round6} 局（其中玩家有资格并校验下限 ${stats.round6Checked} 局）/ 成交 ${stats.sold} 局 / 流拍 ${stats.passed} 局`,
    )
  })

  record('⑭ 弃权观战回归 100 局：玩家弃权后机器人自动推进，第 6 回合无资格自动结算', () => {
    const stats = { games: 0, round6: 0 }
    for (let i = 0; i < 100; i++) {
      setActivePinia(createPinia())
      const store = useAuctionStore()
      store.startAuction('shell', null, [])
      store.playerFold()
      const s = store.state
      assert(s.result === 'sold' || s.result === 'passed', `弃权后非法终局 result=${s.result}`)
      assert(store.outcome, '弃权终局缺少 outcome')
      eq(store.outcome.result, s.result === 'passed' ? 'passed' : 'sold', 'outcome.result')
      assert(s.logs.every((l) => typeof l === 'string' && !l.includes('undefined') && !l.includes('NaN')), '日志出现 undefined/NaN')
      if (s.rounds.some((r) => r.round === 6)) {
        stats.round6++
        assert(Array.isArray(s.overtimeEligible) && s.overtimeEligible.length >= 2, '第 6 回合缺少并列资格名单')
        assert(!s.overtimeEligible.includes('player'), '已弃权玩家不应出现在加赛资格名单')
        eq(s.playerOvertimeEligible, false, '已弃权玩家 playerOvertimeEligible 应为 false')
        assert(s.winnerId !== 'player', '已弃权玩家不应成交')
        includes(s.logs.join('\n'), '加赛仅限第 5 回合并列领先者', '玩家无资格观战日志')
      }
      stats.games++
    }
    console.log(`     弃权观战统计：${stats.games} 局 / 其中自然进入第 6 回合 ${stats.round6} 局（玩家均无资格、自动结算）`)
  })

  const failed = results.filter((r) => !r.ok)
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`)
  if (failed.length > 0) {
    console.log('失败项：')
    for (const f of failed) {
      console.log(`  - ${f.name}\n    ${f.error instanceof Error ? f.error.stack ?? f.error.message : String(f.error)}`)
    }
    process.exitCode = 1
  }
}

try {
  await main()
} finally {
  await rm(TMP, { recursive: true, force: true })
}
