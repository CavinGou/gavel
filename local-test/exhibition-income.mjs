import {
  EXHIBITION_CYCLE_MS,
  exhibitionCycleIncome,
  projectExhibitionIncome,
} from '../instant-auction/src/utils/exhibitionIncome.ts'

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

const start = 1_000_000
const state = {
  pendingShells: 0,
  cycleStartedAt: start,
  ratePerHour: 600,
  nextRatePerHour: null,
}

check('5-minute cycle income uses the hourly rate proportionally', exhibitionCycleIncome(600) === 50, `${exhibitionCycleIncome(600)}`)
check(
  'no income is credited before a full cycle completes',
  projectExhibitionIncome(state, start + EXHIBITION_CYCLE_MS - 1).pendingShells === 0,
)
check(
  'the locked rate is credited when the first cycle completes',
  (() => {
    const projected = projectExhibitionIncome(state, start + EXHIBITION_CYCLE_MS)
    return projected.pendingShells === 50 && projected.ratePerHour === 600 && projected.completedCycles === 1
  })(),
)
check(
  'layout changes do not rewrite the cycle already in progress',
  (() => {
    const changed = { ...state, nextRatePerHour: 1200 }
    const firstBoundary = projectExhibitionIncome(changed, start + EXHIBITION_CYCLE_MS)
    const secondBoundary = projectExhibitionIncome(changed, start + EXHIBITION_CYCLE_MS * 2)
    return firstBoundary.pendingShells === 50
      && firstBoundary.ratePerHour === 1200
      && secondBoundary.pendingShells === 150
  })(),
)
check(
  'removing exhibits lowers the rate from the next cycle only',
  (() => {
    const active = {
      pendingShells: 0,
      cycleStartedAt: start,
      ratePerHour: 1200,
      nextRatePerHour: 0,
    }
    const firstBoundary = projectExhibitionIncome(active, start + EXHIBITION_CYCLE_MS)
    const twoBoundaries = projectExhibitionIncome(active, start + EXHIBITION_CYCLE_MS * 2)
    return firstBoundary.pendingShells === 100
      && firstBoundary.ratePerHour === 0
      && twoBoundaries.pendingShells === 100
  })(),
)
check(
  'offline catch-up applies a pending layout once and keeps later cycles stable',
  (() => {
    const scheduled = {
      pendingShells: 0,
      cycleStartedAt: start,
      ratePerHour: 0,
      nextRatePerHour: 600,
    }
    const projected = projectExhibitionIncome(scheduled, start + EXHIBITION_CYCLE_MS * 4)
    return projected.pendingShells === 150
      && projected.ratePerHour === 600
      && projected.nextRatePerHour === null
      && projected.completedCycles === 4
  })(),
)

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
