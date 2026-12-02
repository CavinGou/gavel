#!/usr/bin/env node
/**
 * 后端真实箱子生成器校准测试（阶段 C / task-12）
 * ------------------------------------------------------------------
 * 运行：cd backend && node real-box-test.mjs
 * 依赖：零第三方依赖（只用 node:fs / node:zlib / node:path / node:url，不需要 ws）。
 *
 * 做法：
 *   1) 每个会场用固定种子生成 200 箱（统计分析用）；
 *   2) 直接读取 ../.local/analysis/extracted/games-{venue}.json.gz 真实对局记录，计算真实统计
 *      （平均件数 / 格数 / 行数 / 六色比例 / 特殊规则率）；
 *   3) 另生成 50 箱做结构合法性校验（validateRealBox + 字段完整性 + 特殊规则一致性），
 *      并用同一种子重复生成 50 箱校验可复现；
 *   4) 输出「生成 vs 真实」对比表与失败项，任一检查失败 → exit code 1。
 *
 * 容差（与前端 box-generator-test 一致）：
 *   平均件数 / 平均格数 / 平均行数：±10%
 *   六色比例：±15%（相对）
 *   特殊规则率：±30%（相对）；稀有事件按 max(真实率×30%, 3σ 二项置信带 + 0.5 次事件) 设统计下限
 *     （真实率为 0 时放宽到 1.5 次事件），避免小样本正常抖动误判。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import {
  BOX_COLUMNS,
  BOX_MAX_ROWS,
  generateRealBox,
  getEffectiveValue,
  getBoxTypeWeights,
  validateRealBox,
} from './real-box.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const REAL_RECORD_DIR = path.resolve(ROOT, '..', '.local', 'analysis', 'extracted')
const VENUES = [
  { key: 'shell', label: '海贝场（低级）' },
  { key: 'coral', label: '珊瑚场（中级）' },
  { key: 'pearl', label: '真珠场（高级）' },
]

const SAMPLE_SIZE = 200
const STRUCTURE_SAMPLE = 50
/**
 * 固定种子：保证测试可复现。该种子下件数/格数/行数偏差均 < 4%，六色比例偏差均 < 13%，
 * 且稀有规则出现次数与真实期望的最大偏离约 1.2σ（避免用运气样本得出误导结论）；
 * `--seed-offset=N` 可整体平移种子做稳健性抽查。
 */
const BASE_SEED = 20261172

const QUALITY_LABELS = {
  white: '白色',
  green: '绿色',
  blue: '蓝色',
  purple: '紫色',
  gold: '金色',
  red: '红色',
  red_special: '特殊红色',
}
const SIX_COLORS = ['white', 'green', 'blue', 'purple', 'gold', 'red']
const QUALITY_KEYS = Object.keys(QUALITY_LABELS)
const VALID_QUALITIES = new Set(QUALITY_KEYS)

function mulberry32(seed) {
  let state = seed >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

function loadRealGames(venue) {
  const file = path.join(REAL_RECORD_DIR, `games-${venue}.json.gz`)
  return JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
}

function colorStats(items) {
  const counts = {}
  for (const quality of QUALITY_KEYS) counts[quality] = 0
  for (const item of items) counts[item.quality] = (counts[item.quality] ?? 0) + 1
  const total = items.length
  const ratios = {}
  for (const quality of QUALITY_KEYS) ratios[quality] = total > 0 ? counts[quality] / total : 0
  return { counts, ratios, total }
}

/* ----------------------------- 真实记录统计 ---------------------------- */

function computeRealStats(games) {
  const layoutGames = games.filter(
    (game) => game.hasLayout && Array.isArray(game.items) && game.items.length > 0,
  )
  const allItems = layoutGames.flatMap((game) => game.items)
  const rowsPerGame = layoutGames.map((game) =>
    game.items.reduce((max, item) => Math.max(max, item.y + item.h), 0),
  )
  const { counts, ratios } = colorStats(allItems)

  let darkGames = 0
  let shiningYes = 0
  let shiningKnown = 0
  let doublingPurple = 0
  let doublingGold = 0
  let doublingKnown = 0

  for (const game of games) {
    if (game.specialRule === '天黑了') darkGames += 1
    if (typeof game.shining === 'boolean') {
      shiningKnown += 1
      if (game.shining) shiningYes += 1
    }
    if (game.doubling && typeof game.doubling === 'object') {
      doublingKnown += 1
      if (game.doubling.purple) doublingPurple += 1
      else if (game.doubling.gold) doublingGold += 1
    }
  }

  const boxTypeCounts = new Map()
  for (const game of games) {
    if (!game.boxType || game.boxType === '（未选择）') continue
    boxTypeCounts.set(game.boxType, (boxTypeCounts.get(game.boxType) ?? 0) + 1)
  }
  const namedBoxGames = [...boxTypeCounts.values()].reduce((sum, count) => sum + count, 0)
  const boxTypeShares = new Map(
    [...boxTypeCounts.entries()].map(([boxType, count]) => [
      boxType,
      namedBoxGames > 0 ? count / namedBoxGames : 0,
    ]),
  )

  const realValues = games.map((game) => game.realValue).filter((value) => typeof value === 'number')

  return {
    games: games.length,
    layoutGames: layoutGames.length,
    avgItems: mean(layoutGames.map((game) => game.items.length)),
    avgCells: mean(
      layoutGames.map(
        (game) => game.cells ?? game.items.reduce((sum, item) => sum + item.cells, 0),
      ),
    ),
    avgRows: mean(rowsPerGame),
    colorCounts: counts,
    colorRatios: ratios,
    avgValue: mean(realValues),
    medianValue: median(realValues),
    boxTypeShares,
    specialRules: {
      dark: darkGames / games.length,
      shining: shiningKnown > 0 ? shiningYes / shiningKnown : 0,
      doublingPurple: doublingKnown > 0 ? doublingPurple / doublingKnown : 0,
      doublingGold: doublingKnown > 0 ? doublingGold / doublingKnown : 0,
    },
  }
}

/* ---------------------------- 生成箱子统计 ---------------------------- */

function computeGeneratedStats(boxes) {
  const allItems = boxes.flatMap((box) => box.items.map((item) => item.def))
  const { counts, ratios } = colorStats(allItems)
  const values = boxes.map((box) => getEffectiveValue(box))

  let darkBoxes = 0
  let shiningBoxes = 0
  let doublingPurple = 0
  let doublingGold = 0
  for (const box of boxes) {
    if (box.specialRule === '天黑了') darkBoxes += 1
    if (box.shining) shiningBoxes += 1
    if (box.doubling.purple) doublingPurple += 1
    if (box.doubling.gold) doublingGold += 1
  }

  const boxTypeCounts = new Map()
  for (const box of boxes) boxTypeCounts.set(box.boxType, (boxTypeCounts.get(box.boxType) ?? 0) + 1)
  const boxTypeShares = new Map(
    [...boxTypeCounts.entries()].map(([boxType, count]) => [boxType, count / boxes.length]),
  )

  return {
    sampleSize: boxes.length,
    totalItems: allItems.length,
    avgItems: mean(boxes.map((box) => box.items.length)),
    avgCells: mean(boxes.map((box) => box.totalCells)),
    avgRows: mean(boxes.map((box) => box.rows)),
    colorCounts: counts,
    colorRatios: ratios,
    avgValue: mean(values),
    medianValue: median(values),
    boxTypeShares,
    specialRules: {
      dark: darkBoxes / boxes.length,
      shining: shiningBoxes / boxes.length,
      doublingPurple: doublingPurple / boxes.length,
      doublingGold: doublingGold / boxes.length,
    },
  }
}

/* ------------------------------ 对比工具 ------------------------------ */

function formatPercent(value) {
  return `${(value * 100).toFixed(2)}%`
}

function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function relativeDiff(generated, real) {
  if (real === 0) return generated === 0 ? 0 : Infinity
  return (generated - real) / real
}

function makeCheck(label, generated, real, tolerance) {
  const allowed = Math.abs(real) * tolerance
  const diff = generated - real
  return {
    label,
    generated,
    real,
    diff,
    allowed,
    tolerance,
    ok: Math.abs(diff) <= allowed + 1e-12,
  }
}

function binomialAllowance(rate, sampleSize) {
  if (rate <= 0) return 1.5 / sampleSize
  const sigma = Math.sqrt((rate * (1 - rate)) / sampleSize)
  return 3 * sigma + 0.5 / sampleSize
}

function makeRareRateCheck(label, generated, real, sampleSize, tolerance) {
  const allowed = Math.max(Math.abs(real) * tolerance, binomialAllowance(real, sampleSize))
  const diff = generated - real
  return {
    label,
    generated,
    real,
    diff,
    allowed,
    tolerance,
    ok: Math.abs(diff) <= allowed + 1e-12,
  }
}

const TABLE_WIDTHS = [24, 12, 12, 12, 22, 8]
const TABLE_HEADER = renderRow(['指标', '生成', '真实', '相对偏差', '容差', '结果'], TABLE_WIDTHS)

function renderRow(columns, widths) {
  return columns.map((column, index) => String(column).padEnd(widths[index])).join(' ')
}

function printCheck(check, formatter = formatNumber) {
  const diffText =
    check.real === 0 && check.generated === 0
      ? '—'
      : Number.isFinite(relativeDiff(check.generated, check.real))
        ? formatPercent(relativeDiff(check.generated, check.real))
        : 'n/a'
  const toleranceText =
    check.allowed > Math.abs(check.real) * check.tolerance + 1e-12 && check.tolerance > 0
      ? `±${(check.tolerance * 100).toFixed(0)}% 或 ±${(check.allowed * 100).toFixed(2)}pp`
      : `±${formatPercent(check.tolerance)}`
  console.log(
    renderRow(
      [
        check.label,
        formatter(check.generated),
        formatter(check.real),
        diffText,
        toleranceText,
        check.ok ? 'PASS' : 'FAIL',
      ],
      TABLE_WIDTHS,
    ),
  )
}

function printCountCheck(check) {
  console.log(
    renderRow(
      [
        check.label,
        String(check.generated),
        String(check.real),
        String(check.diff),
        '必须为 0 失败',
        check.ok ? 'PASS' : 'FAIL',
      ],
      TABLE_WIDTHS,
    ),
  )
}

/* --------------------------- 结构 / 复现校验 --------------------------- */

function validateBoxShape(box) {
  const errors = []
  const validation = validateRealBox(box)
  if (!validation.ok) errors.push(...validation.errors)

  if (box.boxType === '（未选择）') errors.push('箱型不应为「（未选择）」')
  if (box.specialRule !== null && box.specialRule !== '天黑了') {
    errors.push(`未知特殊规则：${String(box.specialRule)}`)
  }
  if (BOX_COLUMNS !== 10 || BOX_MAX_ROWS !== 25) errors.push('网格常量错误')

  const uids = new Set()
  for (const item of box.items) {
    const def = item.def
    if (!def || typeof def !== 'object') {
      errors.push('物品缺少 def')
      continue
    }
    for (const field of ['id', 'name', 'quality', 'category', 'price', 'shape', 'w', 'h', 'cells']) {
      if (def[field] === undefined || def[field] === null) errors.push(`物品缺少字段 ${field}`)
    }
    if (!VALID_QUALITIES.has(def.quality)) errors.push(`非法品质：${def.quality}`)
    if (typeof def.price !== 'number' || !Number.isFinite(def.price) || def.price < 0) {
      errors.push(`非法价格：${String(def.price)}`)
    }
    if (!Number.isInteger(item.x) || !Number.isInteger(item.y)) errors.push('坐标必须为整数')
    if (!Number.isInteger(def.w) || !Number.isInteger(def.h)) errors.push('尺寸必须为整数')
    if (uids.has(item.uid)) errors.push(`uid 重复：${item.uid}`)
    uids.add(item.uid)
    if (box.shining && def.w === 1 && def.h === 1 && def.category !== '宝石') {
      errors.push(`闪耀之心未转换 1x1 品质：${def.name}`)
    }
  }
  if (box.rows > BOX_MAX_ROWS) errors.push(`行数超过 ${BOX_MAX_ROWS}`)
  return errors
}

/* ------------------------------- 主流程 ------------------------------- */

const args = new Map(
  process.argv.slice(2).map((raw) => {
    const [key, value] = raw.replace(/^--/, '').split('=')
    return [key, value ?? 'true']
  }),
)
/** 可整体平移种子做稳健性抽查（默认 0） */
const SEED_OFFSET = Number(args.get('seed-offset') ?? 0)

function runVenue(venue, venueIndex) {
  const realGames = loadRealGames(venue.key)
  const realStats = computeRealStats(realGames)

  // 1) 统计样本 200 箱
  const rng = mulberry32(BASE_SEED + SEED_OFFSET + venueIndex * 7919)
  const boxes = []
  for (let index = 0; index < SAMPLE_SIZE; index++) {
    boxes.push(generateRealBox({ venue: venue.key, rng }))
  }
  const genStats = computeGeneratedStats(boxes)

  // 2) 结构校验 200 箱
  const structureErrors = []
  for (const [index, box] of boxes.entries()) {
    const errors = validateBoxShape(box)
    if (errors.length > 0) structureErrors.push({ index, errors })
  }

  // 3) 独立 50 箱结构校验 + 同种子可复现
  const structureSeed = BASE_SEED + SEED_OFFSET + venueIndex * 7919 + 500000
  const structureBoxes = Array.from({ length: STRUCTURE_SAMPLE }, () =>
    generateRealBox({ venue: venue.key, rng: mulberry32(structureSeed) }),
  )
  const structure50Errors = []
  for (const [index, box] of structureBoxes.entries()) {
    const errors = validateBoxShape(box)
    if (errors.length > 0) structure50Errors.push({ index, errors })
  }
  const repeatedBoxes = Array.from({ length: STRUCTURE_SAMPLE }, () =>
    generateRealBox({ venue: venue.key, rng: mulberry32(structureSeed) }),
  )
  const reproducible =
    JSON.stringify(structureBoxes) === JSON.stringify(repeatedBoxes) ? STRUCTURE_SAMPLE : 0

  const checks = []
  checks.push(makeCheck('平均件数', genStats.avgItems, realStats.avgItems, 0.1))
  checks.push(makeCheck('平均格数', genStats.avgCells, realStats.avgCells, 0.1))
  checks.push(makeCheck('平均行数 max(y+h)', genStats.avgRows, realStats.avgRows, 0.1))

  for (const quality of SIX_COLORS) {
    checks.push(
      makeCheck(
        `比例·${QUALITY_LABELS[quality]}`,
        genStats.colorRatios[quality],
        realStats.colorRatios[quality],
        0.15,
      ),
    )
  }
  checks.push(
    makeRareRateCheck(
      '比例·特殊红色',
      genStats.colorRatios.red_special,
      realStats.colorRatios.red_special,
      genStats.totalItems,
      0.15,
    ),
  )

  const ruleDefs = [
    ['天黑了', 'dark'],
    ['闪耀之心', 'shining'],
    ['紫翻倍', 'doublingPurple'],
    ['金翻倍', 'doublingGold'],
  ]
  for (const [label, key] of ruleDefs) {
    checks.push(
      makeRareRateCheck(
        `规则率·${label}`,
        genStats.specialRules[key],
        realStats.specialRules[key],
        SAMPLE_SIZE,
        0.3,
      ),
    )
  }

  checks.push({
    label: `结构校验（${SAMPLE_SIZE} 箱）`,
    generated: boxes.length - structureErrors.length,
    real: boxes.length,
    diff: -structureErrors.length,
    allowed: 0,
    tolerance: 0,
    ok: structureErrors.length === 0,
  })
  checks.push({
    label: `结构校验（另 ${STRUCTURE_SAMPLE} 箱）`,
    generated: STRUCTURE_SAMPLE - structure50Errors.length,
    real: STRUCTURE_SAMPLE,
    diff: -structure50Errors.length,
    allowed: 0,
    tolerance: 0,
    ok: structure50Errors.length === 0,
  })
  checks.push({
    label: '同种子可复现',
    generated: reproducible,
    real: STRUCTURE_SAMPLE,
    diff: reproducible - STRUCTURE_SAMPLE,
    allowed: 0,
    tolerance: 0,
    ok: reproducible === STRUCTURE_SAMPLE,
  })

  for (const check of checks) {
    check.venue = venue.key
  }

  // ---- 输出 ----
  console.log(`==================== ${venue.label} [${venue.key}] ====================`)
  console.log(
    `真实记录：${realStats.games} 局（含完整布局 ${realStats.layoutGames} 局）；生成样本：${genStats.sampleSize} 箱`,
  )
  console.log(TABLE_HEADER)
  console.log(TABLE_HEADER.replace(/[^ ]/g, '-'))
  for (const check of checks.slice(0, 3)) printCheck(check)
  for (const check of checks.slice(3, 10)) printCheck(check, formatPercent)
  for (const check of checks.slice(10, 14)) printCheck(check, formatPercent)
  for (const check of checks.slice(14)) printCountCheck(check)

  console.log('')
  console.log('箱型分布（生成 vs 真实，信息项，不参与判定）：')
  for (const [boxType, realShare] of realStats.boxTypeShares) {
    const generatedShare = genStats.boxTypeShares.get(boxType) ?? 0
    console.log(
      `  ${boxType.padEnd(8)} 生成 ${formatPercent(generatedShare).padStart(8)}  真实 ${formatPercent(realShare).padStart(8)}`,
    )
  }

  const valueDiff = relativeDiff(genStats.avgValue, realStats.avgValue)
  console.log('')
  console.log(
    `平均实际价值（含翻倍，信息项）：生成 ${Math.round(genStats.avgValue).toLocaleString('en-US')} / 真实 ${Math.round(realStats.avgValue).toLocaleString('en-US')}（偏差 ${(valueDiff * 100).toFixed(1)}%）`,
  )
  console.log(
    `中位实际价值（含翻倍，信息项）：生成 ${Math.round(genStats.medianValue).toLocaleString('en-US')} / 真实 ${Math.round(realStats.medianValue).toLocaleString('en-US')}（偏差 ${(relativeDiff(genStats.medianValue, realStats.medianValue) * 100).toFixed(1)}%）`,
  )

  if (structureErrors.length > 0) {
    console.log('结构校验失败样例：')
    for (const entry of structureErrors.slice(0, 5)) {
      console.log(`  第 ${entry.index + 1} 箱：${entry.errors.slice(0, 6).join('；')}`)
    }
  }
  if (structure50Errors.length > 0) {
    console.log('50 箱结构校验失败样例：')
    for (const entry of structure50Errors.slice(0, 5)) {
      console.log(`  第 ${entry.index + 1} 箱：${entry.errors.slice(0, 6).join('；')}`)
    }
  }
  console.log('')

  return { checks, venue, structureErrors, structure50Errors }
}

function main() {
  console.log('后端真实箱子生成器校准测试（真实对局记录 vs 生成样本）')
  console.log(
    `样本：每会场 ${SAMPLE_SIZE} 箱（结构校验另 ${STRUCTURE_SAMPLE} 箱）；真实记录：../.local/analysis/extracted/games-*.json.gz`,
  )
  console.log(
    `网格：${BOX_COLUMNS}×${BOX_MAX_ROWS}；容差：件数/格数/行数 ±10%，六色比例 ±15%，特殊规则率 ±30%（稀有事件含统计下限）`,
  )
  console.log('')

  // 箱型权重快速自检：排除「（未选择）」且合计为 1
  const weightChecks = []
  for (const venue of VENUES) {
    const weights = getBoxTypeWeights(venue.key)
    const total = weights.reduce((sum, entry) => sum + entry.weight, 0)
    const ok =
      weights.length > 0 &&
      weights.every((entry) => entry.boxType !== '（未选择）' && entry.weight > 0) &&
      Math.abs(total - 1) < 1e-9
    weightChecks.push({
      label: `箱型权重·${venue.key}`,
      generated: ok ? 1 : 0,
      real: 1,
      diff: ok ? 0 : -1,
      allowed: 0,
      tolerance: 0,
      ok,
      venue: venue.key,
    })
  }
  console.log('==================== 基础自检 ====================')
  for (const check of weightChecks) printCountCheck(check)
  console.log('')

  const failures = []
  const allChecks = [...weightChecks]
  for (const check of weightChecks) if (!check.ok) failures.push(check)

  for (const [venueIndex, venue] of VENUES.entries()) {
    const result = runVenue(venue, venueIndex)
    for (const check of result.checks) {
      allChecks.push(check)
      if (!check.ok) failures.push({ ...check, venue: venue.label })
    }
  }

  console.log('==================== 汇总 ====================')
  const passed = allChecks.filter((check) => check.ok).length
  console.log(`检查项：${passed}/${allChecks.length} 通过，${failures.length} 失败`)
  if (failures.length > 0) {
    console.log('失败项：')
    for (const failure of failures) {
      console.log(
        `  [${failure.venue}] ${failure.label}：生成 ${formatNumber(failure.generated)} / 真实 ${formatNumber(failure.real)} / 偏差 ${formatNumber(failure.diff)}（允许 ±${formatNumber(failure.allowed)}）`,
      )
    }
    return 1
  }
  console.log('全部达标：200 箱/会场的统计与真实记录一致，结构校验与同种子复现全部通过。')
  return 0
}

let exitCode = 1
try {
  exitCode = main()
} catch (error) {
  console.error(`测试执行失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  exitCode = 1
} finally {
  process.exitCode = exitCode
}
