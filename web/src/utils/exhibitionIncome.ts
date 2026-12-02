export const EXHIBITION_CYCLE_MS = 5 * 60 * 1000
const CYCLE_HOURS = EXHIBITION_CYCLE_MS / 3_600_000

export interface ExhibitionIncomeState {
  pendingShells: number
  cycleStartedAt: number
  ratePerHour: number
  nextRatePerHour: number | null
}

export interface ExhibitionIncomeProjection extends ExhibitionIncomeState {
  completedCycles: number
  cycleIncome: number
  nextCycleIncome: number | null
  nextCycleAt: number
}

export function exhibitionCycleIncome(ratePerHour: number): number {
  const rate = Number.isFinite(ratePerHour) ? Math.max(0, ratePerHour) : 0
  return Math.round(rate * CYCLE_HOURS * 100) / 100
}

export function projectExhibitionIncome(
  state: ExhibitionIncomeState,
  now = Date.now(),
): ExhibitionIncomeProjection {
  const safeNow = Number.isFinite(now) ? now : Date.now()
  const rawStartedAt = Number(state.cycleStartedAt)
  const cycleStartedAt = Number.isFinite(rawStartedAt) && rawStartedAt > 0 && rawStartedAt <= safeNow
    ? rawStartedAt
    : safeNow
  const completedCycles = Math.max(0, Math.floor((safeNow - cycleStartedAt) / EXHIBITION_CYCLE_MS))
  let pendingShells = Number.isFinite(state.pendingShells) ? Math.max(0, state.pendingShells) : 0
  let ratePerHour = Number.isFinite(state.ratePerHour) ? Math.max(0, state.ratePerHour) : 0
  let nextRatePerHour = state.nextRatePerHour === null || !Number.isFinite(state.nextRatePerHour)
    ? null
    : Math.max(0, state.nextRatePerHour)

  let remainingCycles = completedCycles
  if (nextRatePerHour !== null && remainingCycles > 0) {
    pendingShells += exhibitionCycleIncome(ratePerHour)
    ratePerHour = nextRatePerHour
    nextRatePerHour = null
    remainingCycles -= 1
  }
  pendingShells += exhibitionCycleIncome(ratePerHour) * remainingCycles
  pendingShells = Math.round(pendingShells * 100) / 100

  return {
    pendingShells,
    cycleStartedAt: cycleStartedAt + completedCycles * EXHIBITION_CYCLE_MS,
    ratePerHour,
    nextRatePerHour,
    completedCycles,
    cycleIncome: exhibitionCycleIncome(ratePerHour),
    nextCycleIncome: nextRatePerHour === null ? null : exhibitionCycleIncome(nextRatePerHour),
    nextCycleAt: cycleStartedAt + (completedCycles + 1) * EXHIBITION_CYCLE_MS,
  }
}
