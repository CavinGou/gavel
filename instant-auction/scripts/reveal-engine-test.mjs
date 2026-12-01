#!/usr/bin/env node
/**
 * 揭示引擎测试（拍卖师情报 / 42 件仪器 / 9 个角色技能）
 * ==========================================================================
 * 用项目 node_modules 里的 rolldown（vite 8 的打包器）把
 * `src/services/revealEngine.ts` 与 `src/data/realGameData.ts` 打包为临时 ESM，
 * 然后跑全量用例：
 *   1) 辅助统计函数（getColorStats / getCountsByCategory / getTotalStats ...）；
 *   2) 拍卖师 9 种情报：真实频率抽取、官方文案格式、knowledge 变更、降级；
 *   3) 42 件仪器：逐件执行，按类别/展示维度断言 knowledge 与统计数值；
 *   4) 9 个角色：全部结构化技能行按回合触发，含小吱跨回合记忆、黑羽随机启言；
 *   5) 边界：没有未知物品、没有目标物品、统计类只出文字、空箱子、大箱子。
 *
 * 运行（在 instant-auction/ 下或任意目录均可）：
 *   node scripts/reveal-engine-test.mjs
 * 失败时 exit code 非 0，并输出失败原因与覆盖矩阵。
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const TMP = path.join(ROOT, 'scripts', '.tmp-reveal-engine')

/* -------------------------------- 断言工具 -------------------------------- */
const results = []
const coverage = { clues: new Set(), instruments: new Set(), characters: new Set() }

function record(group, name, fn) {
  try {
    fn()
    results.push({ group, name, ok: true })
    console.log(`  ✅ [${group}] ${name}`)
  } catch (error) {
    results.push({ group, name, ok: false, error })
    console.log(`  ❌ [${group}] ${name}`)
    console.log(`     失败原因：${error instanceof Error ? error.message : String(error)}`)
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

function matches(text, regexp, label) {
  assert(regexp.test(text), `${label}：期望匹配 ${regexp}，实得「${text}」`)
}

/* -------------------------------- 打包工具 -------------------------------- */
async function bundle(entry) {
  const build = await rolldown({
    input: path.join(ROOT, entry),
    platform: 'node',
    logLevel: 'silent',
  })
  try {
    const { output } = await build.generate({ format: 'esm' })
    const chunk = output.find((part) => part.type === 'chunk')
    if (!chunk) throw new Error(`打包 ${entry} 未产出代码块`)
    return chunk.code
  } finally {
    await build.close()
  }
}

let loadSeq = 0
async function loadBundled(entry, fileName) {
  const code = await bundle(entry)
  const file = path.join(TMP, fileName)
  await writeFile(file, code)
  loadSeq += 1
  return import(`${pathToFileURL(file).href}?t=${loadSeq}`)
}

/* ------------------------------ 测试数据构造 ------------------------------ */
const QUALITY_LABELS = {
  white: '白色',
  green: '绿色',
  blue: '蓝色',
  purple: '紫色',
  gold: '金色',
  red: '红色',
  red_special: '特殊红色',
}
const QUALITY_ORDER = {
  white: 0,
  green: 1,
  blue: 2,
  purple: 3,
  gold: 4,
  red: 5,
  red_special: 6,
}
const CATEGORIES = ['古董', '宝石', '科技', '日用', '食品', '异象']
const ALL_QUALITIES = ['white', 'green', 'blue', 'purple', 'gold', 'red', 'red_special']

let uidCounter = 0
function makeItem(over = {}) {
  uidCounter += 1
  const { knowledge, uid, ...defOver } = over
  const def = {
    id: `def-${uidCounter}`,
    name: `藏品${uidCounter}`,
    quality: 'purple',
    category: '古董',
    price: 1000,
    shape: '1x1',
    w: 1,
    h: 1,
    cells: 1,
    ...defOver,
  }
  return {
    uid: uid ?? `uid-${uidCounter}`,
    def,
    x: 0,
    y: 0,
    knowledge: { quality: false, outline: false, full: false, ...(knowledge ?? {}) },
  }
}

/** 24 件覆盖 7 品质、6 品类、1/2/3/4/9 格的测试箱 */
function richBox(prefix = 'r', overrides = {}) {
  const cellCycle = [1, 2, 3, 4, 9, 2, 4, 9, 1, 3]
  return Array.from({ length: 24 }, (_, index) =>
    makeItem({
      uid: `${prefix}-${index}`,
      name: `${prefix}藏品${index + 1}`,
      category: overrides.category ?? CATEGORIES[index % CATEGORIES.length],
      quality: overrides.quality ?? ALL_QUALITIES[index % ALL_QUALITIES.length],
      cells: cellCycle[index % cellCycle.length],
      price: 500 + (index + 1) * 1500,
    }),
  )
}

function mulberry32(seed) {
  let state = seed >>> 0
  return function next() {
    state += 0x6d2b79f5
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const snapshot = (items) => JSON.stringify(items)
const countKnown = (items, field) => items.filter((item) => item.knowledge[field]).length
const countFull = (items) => countKnown(items, 'full')

function assertFullInvariant(items, label) {
  for (const item of items) {
    if (!item.knowledge.full) continue
    assert(
      item.knowledge.quality && item.knowledge.outline,
      `${label}：${item.uid} 的 full 未隐含 quality/outline`,
    )
  }
}

function expectColorStat(items, quality, stat) {
  const pool = items.filter((item) => item.def.quality === quality)
  if (stat === 'count') return pool.length
  if (stat === 'cells') return pool.reduce((sum, item) => sum + item.def.cells, 0)
  const total = pool.reduce((sum, item) => sum + item.def.price, 0)
  if (stat === 'total') return total
  return pool.length > 0 ? Math.round(total / pool.length) : 0
}

function expectSizeStat(items, sizeCells, stat) {
  const pool = items.filter((item) => item.def.cells === sizeCells)
  if (stat === 'count') return pool.length
  if (stat === 'cells') return pool.reduce((sum, item) => sum + item.def.cells, 0)
  const total = pool.reduce((sum, item) => sum + item.def.price, 0)
  if (stat === 'total') return total
  return pool.length > 0 ? Math.round(total / pool.length) : 0
}

function countPurpleGoldRed(items) {
  return items.filter((item) => ['purple', 'gold', 'red', 'red_special'].includes(item.def.quality))
    .length
}

/* ---------------------------------- 主流程 ---------------------------------- */
async function main() {
  await rm(TMP, { recursive: true, force: true })
  await mkdir(TMP, { recursive: true })

  console.log('打包 revealEngine.ts 与 realGameData.ts ...')
  const engine = await loadBundled('src/services/revealEngine.ts', 'revealEngine.mjs')
  const data = await loadBundled('src/data/realGameData.ts', 'realGameData.mjs')
  const game = data.default ?? data.realGameData
  const instruments = game.INSTRUMENTS
  const characters = game.CHARACTERS
  assert(Array.isArray(instruments) && instruments.length === 42, `仪器应为 42 件，实得 ${instruments?.length}`)
  assert(Array.isArray(characters) && characters.length === 10, `角色应为 10 个，实得 ${characters?.length}`)

  /* ======================= 1. 辅助统计函数 ======================= */
  console.log('\n== 1. 辅助统计（UI 复用接口） ==')
  record('统计', 'getColorStats：件数/格数/总价值/均价', () => {
    const items = [
      makeItem({ quality: 'gold', cells: 2, price: 10000 }),
      makeItem({ quality: 'gold', cells: 3, price: 20000 }),
      makeItem({ quality: 'blue', cells: 1, price: 500 }),
    ]
    const stats = engine.getColorStats(items, 'gold')
    eq(stats.count, 2, 'gold 件数')
    eq(stats.cells, 5, 'gold 格数')
    eq(stats.totalValue, 30000, 'gold 总价值')
    eq(stats.avgValue, 15000, 'gold 平均价值')
    eq(engine.getColorStats(items, 'red').avgValue, 0, '空品质均价为 0')
  })
  record('统计', 'getCountsByCategory / getCategoryStats / getTotalStats', () => {
    const items = [
      makeItem({ category: '古董', cells: 2, price: 100 }),
      makeItem({ category: '古董', cells: 3, price: 200 }),
      makeItem({ category: '宝石', cells: 1, price: 300 }),
    ]
    eq(engine.getCountsByCategory(items)['古董'], 2, '古董件数')
    eq(engine.getCountsByCategory(items)['宝石'], 1, '宝石件数')
    eq(engine.getCountsByCategory(items)['食品'], 0, '食品件数')
    const categoryStats = engine.getCategoryStats(items)
    eq(categoryStats.length, 6, '6 个品类')
    eq(categoryStats.find((row) => row.category === '古董').totalValue, 300, '古董总价值')
    const totals = engine.getTotalStats(items)
    eq([totals.count, totals.cells, totals.totalValue], [3, 6, 600], '总计')
    eq(engine.getCellSizeStats(items, 2).count, 1, '二格件数')
  })
  record('统计', 'formatThousands / getQualityLabel / 最高品质与最大格数', () => {
    eq(engine.formatThousands(51613), '51,613', '千分位')
    eq(engine.formatThousands(0), '0', '零')
    eq(engine.getQualityLabel('purple'), '紫色', '品质标签')
    const items = [
      makeItem({ quality: 'blue', cells: 1 }),
      makeItem({ quality: 'red', cells: 9 }),
      makeItem({ quality: 'red', cells: 4 }),
    ]
    eq(
      engine.getHighestQualityItems(items).map((item) => item.uid).length,
      2,
      '最高品质件数',
    )
    eq(engine.getLargestCellItems(items)[0].def.cells, 9, '最大格数')
    eq(engine.countPurpleGoldRed(items), 2, '紫金红件数')
  })

  /* ======================= 2. 拍卖师情报 ======================= */
  console.log('\n== 2. 拍卖师情报（9 种类型） ==')
  const CLUE_TYPES = [
    'random_quality',
    'random_outline',
    'random_full',
    'color_count',
    'color_cells',
    'color_avg_value',
    'purple_gold_red_count',
    'total_count',
    'total_cells',
  ]
  record('情报', 'applyClueToItems：random_quality 只设置品质', () => {
    const items = [makeItem({ uid: 'c-q-1' }), makeItem({ uid: 'c-q-2' })]
    const before = snapshot(items)
    const clue = {
      id: 'manual-q',
      type: 'random_quality',
      round: 1,
      text: '随机展示2件藏品的品质。',
      count: 2,
      targetUids: ['c-q-1', 'c-q-2'],
    }
    const next = engine.applyClueToItems(items, clue)
    eq(snapshot(items), before, '不得修改入参')
    for (const item of next) {
      eq([item.knowledge.quality, item.knowledge.outline, item.knowledge.full], [true, false, false], '品质状态')
    }
  })
  record('情报', 'applyClueToItems：random_outline 只设置轮廓', () => {
    const items = [makeItem({ uid: 'c-o-1' })]
    const next = engine.applyClueToItems(items, {
      id: 'manual-o',
      type: 'random_outline',
      round: 1,
      text: '随机展示1件藏品的轮廓。',
      targetUids: ['c-o-1'],
    })
    eq(
      [next[0].knowledge.quality, next[0].knowledge.outline, next[0].knowledge.full],
      [false, true, false],
      '轮廓状态',
    )
  })
  record('情报', 'applyClueToItems：random_full 隐含品质+轮廓', () => {
    const items = [makeItem({ uid: 'c-f-1' })]
    const next = engine.applyClueToItems(items, {
      id: 'manual-f',
      type: 'random_full',
      round: 3,
      text: '随机展示1件藏品。',
      targetUids: ['c-f-1'],
    })
    eq(
      [next[0].knowledge.quality, next[0].knowledge.outline, next[0].knowledge.full],
      [true, true, true],
      '完整信息状态',
    )
    assertFullInvariant(next, 'full 隐含')
  })
  record('情报', 'applyClueToItems：纯文字情报不改 knowledge', () => {
    const items = richBox('c-stat')
    const before = snapshot(items)
    for (const type of [
      'color_count',
      'color_cells',
      'color_avg_value',
      'purple_gold_red_count',
      'total_count',
      'total_cells',
    ]) {
      engine.applyClueToItems(items, { id: `manual-${type}`, type, round: 1, text: '文字情报' })
      eq(snapshot(items), before, `${type} 不应改 knowledge`)
    }
    // total_count / total_cells 不在真实会场 clueKinds 中（记录里归入 other），
    // 作为引擎兜底类型单独覆盖
    coverage.clues.add('total_count')
    coverage.clues.add('total_cells')
  })
  record('情报', 'applyClueToItems：targetUids 缺失/无效 uid 时安全忽略', () => {
    const items = [makeItem({ uid: 'c-miss-1' })]
    const before = snapshot(items)
    const next = engine.applyClueToItems(items, {
      id: 'manual-miss',
      type: 'random_quality',
      round: 1,
      text: '随机展示1件藏品的品质。',
      targetUids: ['not-exist'],
    })
    eq(snapshot(next), before, '无效 uid 应无变化')
    const noTarget = engine.applyClueToItems(items, {
      id: 'manual-none',
      type: 'random_full',
      round: 1,
      text: '随机展示1件藏品。',
    })
    eq(snapshot(noTarget), before, '无 targetUids 应无变化')
  })

  const REAL_CLUE_KINDS = [
    'color_count',
    'color_cells',
    'color_avg_value',
    'random_quality',
    'random_outline',
    'random_full',
    'purple_gold_red_count',
  ]

  function validateDrawnClue(clue, referenceItems) {
    assert(CLUE_TYPES.includes(clue.type), `未知情报类型 ${clue.type}`)
    assert(typeof clue.text === 'string' && clue.text.length > 0, '情报文案为空')
    assert(clue.round >= 1, 'round 非法')
    if (clue.type.startsWith('random_')) {
      const targetUids = clue.targetUids ?? []
      assert(targetUids.length > 0, `${clue.type} 应返回 targetUids`)
      eq(clue.count, targetUids.length, 'count 与 targetUids 数量')
      eq(new Set(targetUids).size, targetUids.length, 'targetUids 不应重复')
      const suffix =
        clue.type === 'random_quality' ? '品质' : clue.type === 'random_outline' ? '轮廓' : '藏品'
      eq(
        clue.text,
        clue.type === 'random_full'
          ? `随机展示${targetUids.length}件藏品。`
          : `随机展示${targetUids.length}件藏品的${suffix}。`,
        'random 文案格式',
      )
      for (const uid of targetUids) {
        const item = referenceItems.find((entry) => entry.uid === uid)
        assert(item, `targetUids 含不存在的 uid ${uid}`)
        if (clue.type === 'random_quality') assert(!item.knowledge.quality, `已掌握品质仍被选中 ${uid}`)
        if (clue.type === 'random_outline') assert(!item.knowledge.outline, `已掌握轮廓仍被选中 ${uid}`)
        if (clue.type === 'random_full') assert(!item.knowledge.full, `已掌握完整信息仍被选中 ${uid}`)
      }
    } else if (clue.type === 'color_count' || clue.type === 'color_cells' || clue.type === 'color_avg_value') {
      const stats = engine.getColorStats(referenceItems, clue.quality)
      if (clue.type === 'color_count') {
        eq(clue.text, `${stats.label} 总数量 ${stats.count}`, 'color_count 文案')
        eq(clue.value, stats.count, 'color_count value')
      } else if (clue.type === 'color_cells') {
        eq(clue.text, `${stats.label} 所占格数 ${stats.cells}`, 'color_cells 文案')
        eq(clue.value, stats.cells, 'color_cells value')
      } else {
        eq(clue.text, `${stats.label} 平均价值 ${engine.formatThousands(stats.avgValue)}`, 'color_avg_value 文案')
        eq(clue.value, stats.avgValue, 'color_avg_value value')
        matches(clue.text, /平均价值 [\d,]+$/, '平均价值千分位')
      }
    } else if (clue.type === 'purple_gold_red_count') {
      eq(clue.text, `紫金红 总件数 ${countPurpleGoldRed(referenceItems)}`, '紫金红文案')
    } else if (clue.type === 'total_count') {
      eq(clue.text, `总件数 ${referenceItems.length}`, '总件数文案')
    } else if (clue.type === 'total_cells') {
      const cells = referenceItems.reduce((sum, item) => sum + item.def.cells, 0)
      eq(clue.text, `总格数 ${cells}`, '总格数文案')
    }
  }

  for (const [venueName, seed] of [
    ['shell', 20261103],
    ['coral', 20261104],
    ['pearl', 20261105],
  ]) {
    record('情报', `按真实 clueKinds 频率抽取：${venueName} 稳定覆盖 7 种真实情报`, () => {
      const items = richBox(`clue-${venueName}`)
      const rng = mulberry32(seed)
      const seen = new Set()
      let draws = 0
      for (let i = 0; i < 8000 && seen.size < REAL_CLUE_KINDS.length; i += 1) {
        const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), venueName, rng)
        validateDrawnClue(clue, items)
        seen.add(clue.type)
        draws += 1
      }
      eq(
        [...seen].sort(),
        [...REAL_CLUE_KINDS].sort(),
        `${venueName} 覆盖类型（实际抽取 ${draws} 次）`,
      )
      for (const kind of seen) coverage.clues.add(kind)
    })
  }
  record('情报', '抽取频率与 venue.clueKinds 真实频率一致（真珠场，3000 次）', () => {
    const items = richBox('clue-freq')
    const rng = mulberry32(20261106)
    const venue = game.VENUES.pearl
    const expectedRaw = Object.fromEntries(
      Object.entries(venue.clueKinds).filter(([kind]) => kind !== 'other'),
    )
    const total = Object.values(expectedRaw).reduce((sum, count) => sum + count, 0)
    const draws = 3000
    const counts = new Map()
    for (let i = 0; i < draws; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'pearl', rng)
      counts.set(clue.type, (counts.get(clue.type) ?? 0) + 1)
    }
    for (const [kind, rawCount] of Object.entries(expectedRaw)) {
      const expectedShare = rawCount / total
      const observedShare = (counts.get(kind) ?? 0) / draws
      if (expectedShare < 0.05) continue
      const relativeError = Math.abs(observedShare - expectedShare) / expectedShare
      assert(
        relativeError <= 0.25,
        `类型 ${kind} 频率偏差 ${(relativeError * 100).toFixed(1)}% > 25%（期望 ${(expectedShare * 100).toFixed(1)}%，实测 ${(observedShare * 100).toFixed(1)}%）`,
      )
    }
  })
  record('情报', 'shell 的 random_outline 展示件数固定为 4（真实记录）', () => {
    const items = richBox('clue-shell-outline')
    const rng = mulberry32(7)
    let checked = 0
    for (let i = 0; i < 4000 && checked < 3; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'shell', rng)
      if (clue.type !== 'random_outline') continue
      eq((clue.targetUids ?? []).length, 4, 'shell 轮廓情报件数')
      checked += 1
    }
    eq(checked, 3, '应至少抽到 3 次轮廓情报')
  })
  record('情报', '第三回合同样可抽取出情报（round 透传）', () => {
    const items = richBox('clue-round3')
    const rng = mulberry32(11)
    for (let i = 0; i < 50; i += 1) {
      eq(engine.drawAuctioneerClue(items, 3, 'coral', rng).round, 3, 'round 字段')
    }
  })
  record('情报', '降级：全部物品信息已知时不再抽 random_*', () => {
    const items = richBox('clue-known').map((item) => ({
      ...item,
      knowledge: { quality: true, outline: true, full: true },
    }))
    const rng = mulberry32(20261107)
    const seen = new Set()
    for (let i = 0; i < 500; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'pearl', rng)
      assert(!clue.type.startsWith('random_'), `降级失败，仍抽到 ${clue.type}`)
      eq(clue.targetUids, undefined, '降级情报不应有 targetUids')
      seen.add(clue.type)
    }
    assert(seen.size > 0, '降级后应仍能产出统计类情报')
  })
  record('情报', '边界：空箱子不报错且返回文字情报', () => {
    const rng = mulberry32(3)
    const clue = engine.drawAuctioneerClue([], 1, 'pearl', rng)
    assert(CLUE_TYPES.includes(clue.type), '空箱子情报类型')
    assert(!clue.type.startsWith('random_'), '空箱子不抽 random_*')
    assert(typeof clue.text === 'string' && clue.text.length > 0, '空箱子文案')
    eq(engine.applyClueToItems([], clue), [], '空箱子 apply')
  })
  record('情报', '兼容 SPEC §3.3 旧签名：drawAuctioneerClue(items, round, rng)', () => {
    const items = richBox('clue-legacy')
    const clue = engine.drawAuctioneerClue(items, 1, mulberry32(5))
    validateDrawnClue(clue, items)
  })
  record('情报', '综合流程：draw → apply 直到全箱完整掌握，之后自动降级统计类', () => {
    let items = richBox('clue-flow')
    const rng = mulberry32(20261108)
    let applied = 0
    for (let i = 0; i < 4000 && countFull(items) < items.length; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'coral', rng)
      if (!clue.type.startsWith('random_')) continue
      items = engine.applyClueToItems(items, clue)
      applied += 1
      for (const uid of clue.targetUids ?? []) {
        const item = items.find((entry) => entry.uid === uid)
        if (clue.type === 'random_quality') assert(item.knowledge.quality, '品质未写入')
        if (clue.type === 'random_outline') assert(item.knowledge.outline, '轮廓未写入')
        if (clue.type === 'random_full') assert(item.knowledge.full, '完整信息未写入')
      }
    }
    eq(countFull(items), items.length, '最终应全箱掌握完整信息')
    assert(applied >= 5, `综合流程揭示次数过少（${applied}）`)
    assertFullInvariant(items, '综合流程')
    // 全掌握后必须自适应降级为统计类情报
    for (let i = 0; i < 100; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'coral', rng)
      assert(!clue.type.startsWith('random_'), `全掌握后仍抽到 ${clue.type}`)
    }
  })

  /* ======================= 3. 42 件仪器 ======================= */
  console.log('\n== 3. 仪器（42 件逐件执行） ==')
  const QUALITY_KEY_BY_LABEL = Object.fromEntries(
    Object.entries(QUALITY_LABELS).map(([key, label]) => [label, key]),
  )

  function expectedInstrumentStat(instrument, items) {
    if (instrument.stat === 'avg2' || instrument.stat === 'avg9') {
      const sizeCells = instrument.stat === 'avg2' ? 2 : 9
      return expectSizeStat(items, sizeCells, 'avg')
    }
    const qualityLabel = Object.keys(QUALITY_KEY_BY_LABEL).find((label) =>
      (instrument.target ?? '').includes(label),
    )
    const quality = qualityLabel ? QUALITY_KEY_BY_LABEL[qualityLabel] : undefined
    if (quality) return expectColorStat(items, quality, instrument.stat)
    const sizeCells = (instrument.target ?? '').includes('二格')
      ? 2
      : (instrument.target ?? '').includes('九格')
        ? 9
        : null
    if (sizeCells) return expectSizeStat(
      items,
      sizeCells,
      instrument.stat === 'avg' ? 'avg' : instrument.stat,
    )
    return null
  }

  for (const instrument of instruments) {
    record('仪器', `${instrument.name}（${instrument.category}/${instrument.display}）`, () => {
      engine.resetCharacterSkillMemory()
      const items = richBox(`inst-${instrument.name}`)
      const before = snapshot(items)
      const result = engine.applyInstrument(items, instrument, mulberry32(20261103))
      eq(snapshot(items), before, '不得修改入参 items')
      includes(result.message, `【${instrument.name}】`, '文案应带仪器名前缀')
      includes(result.message, instrument.effect.replace(/。$/, ''), '文案应含效果原文')
      assertFullInvariant(result.items, `${instrument.name} full 隐含`)

      const statCategory = instrument.category === '统计'
      if (statCategory) {
        eq(snapshot(result.items), before, '统计类仪器不得改 knowledge')
        const expected = expectedInstrumentStat(instrument, items)
        assert(expected !== null, '统计类期望值计算失败')
        const expectedText =
          instrument.stat === 'count' || instrument.stat === 'cells'
            ? String(expected)
            : engine.formatThousands(expected)
        includes(result.message, `：${expectedText}。`, '统计数值')
        coverage.instruments.add(instrument.name)
        return
      }

      const qualityBefore = countKnown(items, 'quality')
      const outlineBefore = countKnown(items, 'outline')
      const fullBefore = countFull(items)
      const qualityAfter = countKnown(result.items, 'quality')
      const outlineAfter = countKnown(result.items, 'outline')
      const fullAfter = countFull(result.items)
      const count = Number.parseInt(String(instrument.count).replace(/[^\d]/g, ''), 10) || 1

      if (instrument.display === '完整信息') {
        assert(fullAfter > fullBefore, '鉴定类应增加完整信息')
      } else if ((instrument.display ?? '').includes('轮廓')) {
        assert(outlineAfter > outlineBefore, '尺寸/特殊类应增加轮廓')
      } else if ((instrument.display ?? '').includes('品质')) {
        assert(qualityAfter > qualityBefore, '品鉴类应增加品质')
      } else if (instrument.display === '价值') {
        eq(snapshot(result.items), before, '特殊估值仪器只出文字，不改 knowledge')
        includes(result.message, '价值：', '特殊估值文案')
        matches(result.message, /价值：[\d,]+/, '特殊估值数值')
      }
      // 定向目标：品鉴类不会超出目标范围（古董/宝石等）
      if (instrument.category === '品鉴' && (instrument.target ?? '').includes('类藏品')) {
        const categoryLabel = (instrument.target ?? '').match(/(古董|宝石|科技|日用|食品|异象)类藏品/)
        if (categoryLabel) {
          for (const item of result.items) {
            if (!item.knowledge.quality) continue
            eq(item.def.category, categoryLabel[1], '定向品鉴只应揭示目标品类品质')
          }
          eq(qualityAfter - qualityBefore, Math.min(count, 4), '定向品鉴件数')
        }
      }
      if (instrument.category === '鉴定' || instrument.category === '尺寸') {
        eq(
          instrument.display === '完整信息' ? fullAfter - fullBefore : outlineAfter - outlineBefore,
          count,
          '随机鉴定/尺寸揭示件数',
        )
      }
      coverage.instruments.add(instrument.name)
    })
  }
  record('仪器', '特殊鉴定仪器：完整信息落在所占格数最多的藏品上', () => {
    const items = richBox('inst-special-full')
    const largestUids = new Set(engine.getLargestCellItems(items).map((item) => item.uid))
    const result = engine.applyInstrument(items, {
      name: '特殊鉴定仪器',
      category: '特殊',
      display: '完整信息',
      count: '1',
      target: '所占格数最多的藏品',
      stat: '—',
      effect: '随机显示所占格数最多的一件藏品。',
    })
    const fullItems = result.items.filter((item) => item.knowledge.full)
    eq(fullItems.length, 1, '只鉴定 1 件')
    assert(largestUids.has(fullItems[0].uid), '鉴定对象应为最大格数藏品')
  })
  record('仪器', '至尊鉴定仪器：优先信息完全未知且品质最高的藏品', () => {
    const items = richBox('inst-supreme')
    // 最高品质（特殊红色）共 3 件，全部先标记为已完全掌握
    const topUids = new Set(
      items.filter((item) => item.def.quality === 'red_special').map((item) => item.uid),
    )
    const prepared = items.map((item) =>
      topUids.has(item.uid) ? { ...item, knowledge: { quality: true, outline: true, full: true } } : item,
    )
    const instrument = {
      name: '至尊鉴定仪器',
      category: '鉴定',
      display: '完整信息',
      count: '1',
      target: '信息完全未知且品质最高的藏品',
      stat: '—',
      effect: '随机显示信息完全未知且品质最高的一件藏品。',
    }
    const result = engine.applyInstrument(prepared, instrument)
    const newlyFull = result.items.filter((item) => item.knowledge.full && !topUids.has(item.uid))
    eq(newlyFull.length, 1, '应新鉴定 1 件')
    eq(newlyFull[0].def.quality, 'red', '退化为次高（red）品质')
    const allFull = prepared.map((item) => ({
      ...item,
      knowledge: { quality: true, outline: true, full: true },
    }))
    const degraded = engine.applyInstrument(allFull, instrument)
    eq(snapshot(degraded.items), snapshot(allFull), '无目标时保持 items 不变')
    includes(degraded.message, '暂无可揭示目标', '无目标提示')
  })
  record('仪器', '按效果原文兜底解析：字段缺失时仍可执行', () => {
    const items = richBox('inst-fallback')
    const result = engine.applyInstrument(
      items,
      {
        name: '手写仪器',
        category: '品鉴',
        display: '',
        count: '',
        target: '',
        stat: '',
        effect: '随机展示2件藏品的品质。',
      },
      mulberry32(9),
    )
    eq(countKnown(result.items, 'quality'), 2, '兜底解析应揭示 2 件品质')
    includes(result.message, '随机展示2件藏品的品质', '兜底文案')
  })
  record('仪器', '统计类无对应藏品时输出 0 而不是报错', () => {
    const items = richBox('inst-empty-stat').filter((item) => item.def.quality !== 'gold')
    const result = engine.applyInstrument(items, {
      name: '金品计数仪器',
      category: '统计',
      display: '总数量',
      count: '—',
      target: '金色品质藏品',
      stat: 'count',
      effect: '显示所有金色品质藏品的总数量。',
    })
    includes(result.message, '：0。', '空品质统计为 0')
  })

  /* ======================= 4. 10 个角色技能 ======================= */
  console.log('\n== 4. 角色技能（10 个角色全部结构化行） ==')
  const findCharacter = (name) => {
    const character = characters.find((entry) => entry.name === name)
    assert(character, `角色数据缺失：${name}`)
    return character
  }
  function runRows(items, rows, round, rng) {
    let current = items
    const messages = []
    for (const row of rows) {
      const result = engine.applyCharacterSkill(current, row, round, rng)
      current = result.items
      messages.push(result.message)
    }
    return { items: current, messages }
  }

  record('角色', '阿德勒｜无鹿：1~4 回合分别展示白/绿/蓝/紫轮廓，第 5 回合不触发', () => {
    const character = findCharacter('阿德勒')
    let items = richBox('adler')
    const expectations = [
      [1, 'white'],
      [2, 'green'],
      [3, 'blue'],
      [4, 'purple'],
    ]
    for (const [round, quality] of expectations) {
      const before = countKnown(items, 'outline')
      const result = engine.applyCharacterSkill(items, character.skills[round - 1], round)
      includes(result.message || '', '轮廓', `第 ${round} 回合文案`)
      const expectedCount = items.filter((item) => item.def.quality === quality).length
      eq(countKnown(result.items, 'outline') - before, expectedCount, `第 ${round} 回合轮廓件数`)
      for (const item of result.items) {
        if (item.def.quality === quality) assert(item.knowledge.outline, '目标品质应已掌握轮廓')
      }
      items = result.items
    }
    eq(
      engine.applyCharacterSkill(items, character.skills[0], 5).message,
      '',
      '第 5 回合不应触发',
    )
    coverage.characters.add('阿德勒')
  })
  record('角色', '哈尼娅｜抽牌！：竞拍开始 5 件品质+轮廓，之后第2~5回合各2件完全未知品质', () => {
    const character = findCharacter('哈尼娅')
    let items = richBox('haniya')
    const startResult = engine.applyCharacterSkill(items, character.skills[0], 1)
    includes(startResult.message, '5件', '竞拍开始件数')
    eq(countKnown(startResult.items, 'quality'), 5, '开局面品质件数')
    eq(countKnown(startResult.items, 'outline'), 5, '开局面轮廓件数')
    items = startResult.items
    const sameRound = engine.applyCharacterSkill(items, character.skills[1], 1)
    eq(sameRound.message, '', '第 1 回合不触发之后每回合技能')
    const roundResult = engine.applyCharacterSkill(items, character.skills[1], 2)
    includes(roundResult.message, '2件', '第 2 回合件数')
    eq(countKnown(roundResult.items, 'quality'), 7, '第 2 回合再揭示 2 件品质')
    items = roundResult.items
    const round5 = engine.applyCharacterSkill(items, character.skills[1], 5)
    assert(round5.message.length > 0, '第 5 回合应触发（含第5回合）')
    const startRound5 = engine.applyCharacterSkill(items, character.skills[0], 5)
    eq(startRound5.message, '', '竞拍开始技能不应在第 5 回合触发')
    coverage.characters.add('哈尼娅')
  })
  record('角色', '九原｜玫约速递：开局最高品质轮廓，此后每回合 1 件品质+轮廓', () => {
    const character = findCharacter('九原')
    const items = richBox('jiuyuan')
    const start = engine.applyCharacterSkill(items, character.skills[0], 1)
    includes(start.message, '轮廓', '开局文案')
    eq(countKnown(start.items, 'outline'), 1, '开局展示 1 件轮廓')
    const topQuality = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]))
    const revealed = start.items.filter((item) => item.knowledge.outline)
    eq(QUALITY_ORDER[revealed[0].def.quality], topQuality, '开局展示最高品质藏品')
    eq(engine.applyCharacterSkill(start.items, character.skills[1], 1).message, '', '第 1 回合不触发此后每回合技能')
    const perRound = engine.applyCharacterSkill(start.items, character.skills[1], 2)
    eq(countKnown(perRound.items, 'quality'), 1, '第 2 回合展示 1 件品质')
    assert(countKnown(perRound.items, 'outline') >= 1, '第 2 回合应有轮廓')
    eq(
      perRound.items.filter((item) => item.knowledge.quality && item.knowledge.outline).length,
      1,
      '第 2 回合展示 1 件品质+轮廓',
    )
    eq(countKnown(perRound.items, 'full'), 0, '品质+轮廓不等于完整信息')
    coverage.characters.add('九原')
  })
  record('角色', '小吱｜下午茶：开局 8 件轮廓，第 3 回合完整展示同一批 8 件', () => {
    engine.resetCharacterSkillMemory()
    const character = findCharacter('小吱')
    const items = richBox('xiaozhi')
    const first = engine.applyCharacterSkill(items, character.skills[0], 1)
    includes(first.message, '8件', '开局件数')
    const firstUids = first.items.filter((item) => item.knowledge.outline).map((item) => item.uid)
    eq(firstUids.length, 8, '开局 8 件轮廓')
    eq(countFull(first.items), 0, '开局不应完整展示')
    const third = engine.applyCharacterSkill(first.items, character.skills[1], 3)
    includes(third.message, '已确认', '第 3 回合完整展示')
    const fullUids = third.items.filter((item) => item.knowledge.full).map((item) => item.uid).sort()
    eq(fullUids, [...firstUids].sort(), '第 3 回合应完整展示开局同一批 8 件')
    assertFullInvariant(third.items, '小吱第三回合')
    coverage.characters.add('小吱')
  })
  record('角色', '小吱｜下午茶：未记录首轮目标时第 3 回合降级随机 8 件', () => {
    engine.resetCharacterSkillMemory()
    const character = findCharacter('小吱')
    const items = richBox('xiaozhi-degrade')
    const third = engine.applyCharacterSkill(items, character.skills[1], 3)
    eq(countFull(third.items), 8, '降级后随机完整展示 8 件')
    includes(third.message, '未记录首轮展示', '降级提示')
    coverage.characters.add('小吱')
  })
  record('角色', '哈索尔｜上膛：仅第 5 回合展示全部藏品品质', () => {
    const character = findCharacter('哈索尔')
    const items = richBox('hathor')
    eq(engine.applyCharacterSkill(items, character.skills[0], 4).message, '', '第 4 回合不触发')
    const fifth = engine.applyCharacterSkill(items, character.skills[0], 5)
    eq(countKnown(fifth.items, 'quality'), items.length, '第 5 回合全部品质')
    includes(fifth.message, '全部藏品', '文案')
    coverage.characters.add('哈索尔')
  })
  record('角色', '埃德嘉｜图书馆守则：竞拍开始展示白/绿/蓝的品质和轮廓', () => {
    const character = findCharacter('埃德嘉')
    const items = richBox('edgar')
    const result = engine.applyCharacterSkill(items, character.skills[0], 1)
    for (const item of result.items) {
      const shouldKnow = ['white', 'green', 'blue'].includes(item.def.quality)
      eq(
        [item.knowledge.quality, item.knowledge.outline],
        [shouldKnow, shouldKnow],
        `${item.def.quality} 品质/轮廓状态`,
      )
    }
    includes(result.message, '品质和轮廓', '文案')
    eq(engine.applyCharacterSkill(items, character.skills[0], 2).message, '', '第 2 回合不触发')
    coverage.characters.add('埃德嘉')
  })
  record('角色', '达芙蒂尔｜千眼其一：竞拍开始只显示紫/金/红总件数（不改 knowledge）', () => {
    const character = findCharacter('达芙蒂尔')
    const items = richBox('daphne')
    const before = snapshot(items)
    const result = engine.applyCharacterSkill(items, character.skills[0], 1)
    eq(snapshot(result.items), before, '不改 knowledge')
    matches(result.message, /总件数：\d+。/, '总件数文案')
    const expected = countPurpleGoldRed(items)
    includes(result.message, `总件数：${expected}。`, '紫金红总件数数值')
    coverage.characters.add('达芙蒂尔')
  })
  record('角色', '浔｜时间长河：1~3 回合各展示 1 种未知类型轮廓，第 5 回合所有品质已知者轮廓', () => {
    const character = findCharacter('浔')
    let items = richBox('xun')
    const seenCategories = new Set()
    for (const round of [1, 2, 3]) {
      const before = countKnown(items, 'outline')
      const result = engine.applyCharacterSkill(items, character.skills[0], round)
      includes(result.message, '1种', `第 ${round} 回合文案`)
      const newlyOutlined = result.items.filter(
        (item) => item.knowledge.outline && !items.find((prev) => prev.uid === item.uid).knowledge.outline,
      )
      assert(newlyOutlined.length > 0, `第 ${round} 回合应揭示轮廓`)
      const categories = new Set(newlyOutlined.map((item) => item.def.category))
      eq(categories.size, 1, `第 ${round} 回合只揭示 1 种类型`)
      seenCategories.add([...categories][0])
      assert(countKnown(result.items, 'outline') > before, '轮廓数量应增加')
      items = result.items
    }
    eq(seenCategories.size, 3, '1~3 回合共 3 种不同类型')
    // 制造「品质已知」且轮廓尚不知道的藏品后再走第 5 回合
    const pending = items.filter((item) => !item.knowledge.outline).slice(0, 6)
    assert(pending.length > 0, '应仍有未掌握轮廓的藏品')
    const pendingUids = new Set(pending.map((item) => item.uid))
    const withQuality = items.map((item) =>
      pendingUids.has(item.uid)
        ? { ...item, knowledge: { ...item.knowledge, quality: true } }
        : item,
    )
    const fifth = engine.applyCharacterSkill(withQuality, character.skills[1], 5)
    for (const item of fifth.items) {
      if (item.knowledge.quality) assert(item.knowledge.outline, '品质已知藏品应展示轮廓')
    }
    includes(fifth.message, '已标记', '第 5 回合文案')
    eq(engine.applyCharacterSkill(items, character.skills[0], 4).message, '', '第 4 回合不触发')
    coverage.characters.add('浔')
  })
  record('角色', '浔｜时间长河：第 5 回合没有品质已知藏品时降级提示', () => {
    const character = findCharacter('浔')
    const items = richBox('xun-empty').map((item) => ({
      ...item,
      knowledge: { quality: false, outline: false, full: false },
    }))
    const fifth = engine.applyCharacterSkill(items, character.skills[1], 5)
    includes(fifth.message, '暂无可揭示目标', '降级提示')
    eq(snapshot(fifth.items), snapshot(items), '降级不改 knowledge')
    coverage.characters.add('浔')
  })
  record('角色', '黑羽｜未卜先知：1/3/5 回合随机揭示 6 条命运启言之一', () => {
    const character = findCharacter('黑羽')
    const seenFates = new Set()
    const rng = mulberry32(20261109)
    for (let attempt = 0; attempt < 60; attempt += 1) {
      engine.resetCharacterSkillMemory()
      const items = richBox(`heiyu-${attempt}`)
      const round = [1, 3, 5][attempt % 3]
      const row = character.skills[attempt % 6]
      const result = engine.applyCharacterSkillWithTrigger(items, row, round, rng)
      assert(result.triggered, '黑羽应在 1/3/5 回合触发')
      matches(result.message, /【未卜先知】命运的启言[1-6]：/, '启言文案')
      const index = Number(result.message.match(/命运的启言(\d+)/)[1])
      const before = snapshot(items)
      const qualityBefore = countKnown(items, 'quality')
      const outlineBefore = countKnown(items, 'outline')
      const fullBefore = countFull(items)
      const qualityAfter = countKnown(result.items, 'quality')
      const outlineAfter = countKnown(result.items, 'outline')
      const fullAfter = countFull(result.items)
      if (index === 1) {
        includes(result.message, `总件数：${items.length}`, '启言1 总件数')
        eq(snapshot(result.items), before, '启言1 不改 knowledge')
      } else if (index === 2) {
        eq(outlineAfter - outlineBefore, 1, '启言2 展示 1 件轮廓')
        const top = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]))
        const revealed = result.items.find(
          (item) => item.knowledge.outline && !items.find((prev) => prev.uid === item.uid).knowledge.outline,
        )
        eq(QUALITY_ORDER[revealed.def.quality], top, '启言2 最高品质')
      } else if (index === 3) {
        eq(fullAfter - fullBefore, 3, '启言3 完整展示 3 件')
      } else if (index === 4) {
        eq(qualityAfter - qualityBefore, 6, '启言4 展示 6 件品质')
      } else if (index === 5) {
        eq(outlineAfter - outlineBefore, 6, '启言5 展示 6 件轮廓')
      } else {
        matches(result.message, /价值：[\d,]+/, '启言6 价值')
        eq(snapshot(result.items), before, '启言6 不改 knowledge')
      }
      assertFullInvariant(result.items, '黑羽启言')
      seenFates.add(index)
    }
    eq(seenFates.size, 6, '60 次抽取应覆盖全部 6 条启言')
    for (const round of [2, 4]) {
      const items = richBox(`heiyu-${round}`)
      eq(
        engine.applyCharacterSkillWithTrigger(items, character.skills[0], round).triggered,
        false,
        `第 ${round} 回合不应触发`,
      )
    }
    coverage.characters.add('黑羽')
  })
  record('角色', '黑羽｜未卜先知：同一回合遍历 6 行只触发 1 条启言', () => {
    engine.resetCharacterSkillMemory()
    const character = findCharacter('黑羽')
    const items = richBox('heiyu-loop')
    const rng = mulberry32(123456)
    let triggered = 0
    let messages = 0
    for (const row of character.skills) {
      const result = engine.applyCharacterSkillWithTrigger(items, row, 1, rng)
      if (result.triggered) triggered += 1
      if (result.message.length > 0) {
        messages += 1
        matches(result.message, /命运的启言[1-6]/)
      }
    }
    eq(triggered, 1, '同一回合只应触发 1 次')
    eq(messages, 1, '同一回合只应产出 1 条启言文案')
    eq(
      engine.applyCharacterSkillWithTrigger(items, character.skills[0], 1, rng).triggered,
      false,
      '再次调用也不应重复触发',
    )
    coverage.characters.add('黑羽')
  })
  record('角色', '黑羽｜启言2不去重且启言6固定15%', () => {
    engine.resetCharacterSkillMemory()
    const character = findCharacter('黑羽')
    const items = richBox('heiyu-fate2-known')
    const topOrder = Math.max(...items.map((item) => QUALITY_ORDER[item.def.quality]))
    const topItems = items.map((item) => QUALITY_ORDER[item.def.quality] === topOrder
      ? { ...item, knowledge: { ...item.knowledge, outline: true } }
      : item)
    const fate2 = engine.applyCharacterSkillWithTrigger(
      topItems,
      character.skills[0],
      1,
      (() => {
        let first = true
        return () => {
          if (first) {
            first = false
            return 0.32
          }
          return 0.5
        }
      })(),
    )
    includes(fate2.message, '命运的启言2', '应抽到启言2')
    assert(!fate2.message.includes('暂无可揭示目标'), '最高品质轮廓已知也必须照常抽取')

    engine.resetCharacterSkillMemory()
    const fate6 = engine.applyCharacterSkillWithTrigger(
      items,
      character.skills[0],
      1,
      (() => {
        let first = true
        return () => {
          if (first) {
            first = false
            return 0.149
          }
          return 0.5
        }
      })(),
    )
    includes(fate6.message, '命运的启言6', '0~15% 区间命中启言6')
    coverage.characters.add('黑羽')
  })
  record('角色', '曳尔沐｜神秘来电：每回合展示4件完全未知藏品轮廓', () => {
    const character = findCharacter('曳尔沐')
    const items = richBox('yeermu-frontend')
    const before = countKnown(items, 'outline')
    const result = engine.applyCharacterSkill(items, character.skills[0], 1, mulberry32(77))
    includes(result.message, '4件', '每回合件数')
    eq(countKnown(result.items, 'outline') - before, 4, '应展示 4 件轮廓')
    coverage.characters.add('曳尔沐')
  })
  record('角色', '曳尔沐｜场外来电：弃权触发且只补自身缺失维度', () => {
    const character = findCharacter('曳尔沐')
    const fieldCall = character.skills[1]
    const items = richBox('yeermu-field')
    const knowledgeMap = (source) => Object.fromEntries(
      source.map((item) => [item.uid, { ...item.knowledge }]),
    )
    const selfKnowledge = knowledgeMap(items)
    const otherKnowledge = knowledgeMap(items)
    for (const item of items) otherKnowledge[item.uid].full = true

    const highest = engine.applyCharacterSkillWithTrigger(
      items,
      fieldCall,
      2,
      mulberry32(78),
      {
        previousBidRank: 1,
        previousBidWasHighest: true,
        otherKnowledge: { self: selfKnowledge, other: otherKnowledge },
        selfSeatId: 'self',
      },
    )
    eq(highest.triggered, false, '上回合最高价时不触发场外来电')

    const passed = engine.applyCharacterSkill(
      items,
      fieldCall,
      2,
      mulberry32(79),
      {
        previousBidRank: null,
        previousBidWasHighest: false,
        otherKnowledge: { self: selfKnowledge, other: otherKnowledge },
        selfSeatId: 'self',
      },
    )
    includes(passed.message, '3 件其他竞拍者掌握的缺失情报', '弃权触发场外来电')
    eq(countFull(passed.items) - countFull(items), 3, '最多补 3 件')

    const partialItems = richBox('yeermu-field-partial').slice(0, 4).map((item) => ({
      ...item,
      knowledge: { ...item.knowledge, quality: true },
    }))
    const partialSelfKnowledge = knowledgeMap(partialItems)
    const partialOtherKnowledge = knowledgeMap(partialItems)
    partialOtherKnowledge[partialItems[0].uid].outline = true
    partialOtherKnowledge[partialItems[1].uid].quality = true
    partialOtherKnowledge[partialItems[2].uid].full = true
    partialOtherKnowledge[partialItems[3].uid].category = true
    const partial = engine.applyCharacterSkill(
      partialItems,
      fieldCall,
      2,
      mulberry32(80),
      {
        previousBidWasHighest: false,
        otherKnowledge: { self: partialSelfKnowledge, other: partialOtherKnowledge },
        selfSeatId: 'self',
      },
    )
    eq(
      partial.items[0].knowledge,
      {
        quality: true,
        outline: true,
        full: false,
        markerX: partial.items[0].knowledge.markerX,
        markerY: partial.items[0].knowledge.markerY,
      },
      '自身已知品质、他人只知道轮廓时只补轮廓',
    )
    eq(partial.items[1].knowledge.outline, false, '重复维度不得补揭示')
    eq(partial.items[1].knowledge.full, false, '重复维度不得完整揭示')
    eq(partial.items[2].knowledge.full, true, '他人掌握完整信息时完整揭示')
    eq(
      [partial.items[3].knowledge.quality, partial.items[3].knowledge.outline, partial.items[3].knowledge.category],
      [true, false, true],
      '他人只知道类型时只补类型',
    )
  })
  record('角色', '回合过滤：applyCharacterSkillWithTrigger 未触发时返回原数组与空文案', () => {
    const character = findCharacter('哈索尔')
    const items = richBox('round-filter')
    const result = engine.applyCharacterSkillWithTrigger(items, character.skills[0], 1)
    eq(result.triggered, false, '第 1 回合不触发')
    eq(result.items, items, '未触发应返回原数组引用')
    eq(result.message, '', '未触发文案为空')
  })
  record('角色', '阿德勒未写未知时允许重复展示已掌握轮廓', () => {
    const character = findCharacter('阿德勒')
    const items = richBox('adler-degrade').map((item) =>
      item.def.quality === 'white'
        ? { ...item, knowledge: { ...item.knowledge, outline: true } }
        : item,
    )
    const result = engine.applyCharacterSkill(items, character.skills[0], 1)
    includes(result.message, '已标记', '仍应正常展示')
    assert(!result.message.includes('暂无可揭示目标'), '描述没有未知限制时不应降级')
    eq(snapshot(result.items), snapshot(items), '已掌握时重复揭示不改 knowledge')
    coverage.characters.add('阿德勒')
  })

  /* ======================= 5. 综合边界 ======================= */
  console.log('\n== 5. 综合边界 ==')
  record('边界', '空箱子：仪器 / 角色技能不报错', () => {
    const statInstrument = {
      name: '测试统计仪器',
      category: '统计',
      display: '总数量',
      count: '—',
      target: '金色品质藏品',
      stat: 'count',
      effect: '显示所有金色品质藏品的总数量。',
    }
    const statResult = engine.applyInstrument([], statInstrument)
    includes(statResult.message, '：0。', '空箱子统计')
    const revealResult = engine.applyInstrument([], {
      name: '测试鉴定仪器',
      category: '鉴定',
      display: '完整信息',
      count: '1',
      target: '随机藏品',
      stat: '—',
      effect: '随机展示1件藏品。',
    })
    includes(revealResult.message, '暂无可揭示目标', '空箱子鉴定降级')
    const characterResult = engine.applyCharacterSkill([], findCharacter('阿德勒').skills[0], 1)
    includes(characterResult.message, '暂无可揭示目标', '空箱子角色降级')
  })
  record('边界', '大箱子压力：300 件 / 800 次抽取，targetUids 始终有效且不重复', () => {
    const items = Array.from({ length: 300 }, (_, index) =>
      makeItem({
        uid: `stress-${index}`,
        quality: ALL_QUALITIES[index % 7],
        category: CATEGORIES[index % 6],
        cells: (index % 9) + 1,
        price: 100 + index * 37,
      }),
    )
    const rng = mulberry32(20261110)
    for (let i = 0; i < 800; i += 1) {
      const clue = engine.drawAuctioneerClue(items, 1 + (i % 5), 'pearl', rng)
      if (!clue.type.startsWith('random_')) continue
      assert(clue.targetUids.length <= 8, '单次揭示件数不应超过 8')
      eq(new Set(clue.targetUids).size, clue.targetUids.length, 'targetUids 去重')
      for (const uid of clue.targetUids) {
        assert(items.some((item) => item.uid === uid), 'targetUids 必须存在于箱子')
      }
    }
  })
  record('边界', '42 件仪器 / 10 个角色全部被测试覆盖', () => {
    eq(coverage.instruments.size, instruments.length, '仪器覆盖数')
    eq(coverage.characters.size, characters.length, '角色覆盖数')
    for (const character of characters) {
      assert(coverage.characters.has(character.name), `角色未覆盖：${character.name}`)
    }
    for (const instrument of instruments) {
      assert(coverage.instruments.has(instrument.name), `仪器未覆盖：${instrument.name}`)
    }
  })

  /* -------------------------------- 覆盖矩阵 -------------------------------- */
  const failed = results.filter((row) => !row.ok)
  console.log('\n============================== 覆盖矩阵 ==============================')
  console.log(
    `拍卖师情报：${coverage.clues.size}/${CLUE_TYPES.length} 种（${[...coverage.clues].sort().join('、')}）`,
  )
  console.log(`仪器：${coverage.instruments.size}/${instruments.length} 件`)
  console.log(
    `角色：${coverage.characters.size}/${characters.length} 个（${[...coverage.characters].join('、')}）`,
  )
  console.log(`用例：${results.length - failed.length}/${results.length} 通过`)
  console.log('======================================================================')
  if (failed.length > 0) {
    console.log('\n失败用例：')
    for (const row of failed) {
      console.log(`  - [${row.group}] ${row.name}`)
      console.log(`    ${row.error instanceof Error ? row.error.message : String(row.error)}`)
    }
    process.exitCode = 1
  } else {
    console.log('\n全部用例通过 ✅')
  }
}

main()
  .catch((error) => {
    console.error('\n测试运行失败：', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await rm(TMP, { recursive: true, force: true })
  })
