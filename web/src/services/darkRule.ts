// 「天黑了」特殊规则：无法看到其他玩家的具体出价金额，只能看到出价高低的名次。
// 规则来源：用户提供的官方玩法说明（2026-11-03）。

export const DARK_RULE_NAME = '天黑了'

export function isDarkRule(specialRule: string | null | undefined): boolean {
  return specialRule === DARK_RULE_NAME
}

/**
 * 计算出价名次（1 为最高；同价并列，采用竞赛排名：1,1,3…）。
 * 只统计金额 > 0 的出价；未出价/弃权不在结果中。
 */
export function computeBidRanks(bids: Record<string, number | null | undefined>): Record<string, number> {
  const entries = Object.entries(bids)
    .filter(([, amount]) => typeof amount === 'number' && amount > 0)
    .sort((a, b) => (b[1] as number) - (a[1] as number))
  const ranks: Record<string, number> = {}
  let previousAmount: number | null = null
  let previousRank = 0
  entries.forEach(([seatId, amount], index) => {
    const value = amount as number
    if (previousAmount !== null && value === previousAmount) {
      ranks[seatId] = previousRank
    } else {
      ranks[seatId] = index + 1
      previousRank = index + 1
      previousAmount = value
    }
  })
  return ranks
}

/** 天黑了时给非本人座位展示的出价文案 */
export function formatMaskedBid(
  rank: number | null | undefined,
  hasBid: boolean,
  active: boolean,
): string {
  if (!active) return '已弃权'
  if (!hasBid) return '未出价'
  if (!rank) return '已出价'
  return `第 ${rank} 高`
}
