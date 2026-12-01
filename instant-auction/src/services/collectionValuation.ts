import { realGameData } from '../data/realGameData'
import { itemActualValue } from '../data/realConfig'
import type { SnapshotDoubling, SnapshotItem } from '../types-multiplayer-real'

export type ValuationBasis = 'exact' | 'minimum' | 'unknown'

export interface CollectionItemValuation {
  value: number
  basis: ValuationBasis
  candidateCount: number
}

const CATALOG = realGameData.ITEMS
const COLS = 10

function knownOccupiedCells(items: SnapshotItem[], currentUid: string): Set<string> {
  const cells = new Set<string>()
  for (const item of items) {
    if (item.uid === currentUid) continue
    if (item.knowledge.outline || item.knowledge.full) {
      for (let y = item.y; y < item.y + item.h; y += 1) {
        for (let x = item.x; x < item.x + item.w; x += 1) cells.add(`${x},${y}`)
      }
      continue
    }
    if (item.knowledge.quality && Number.isInteger(item.knowledge.markerX) && Number.isInteger(item.knowledge.markerY)) {
      cells.add(`${item.knowledge.markerX},${item.knowledge.markerY}`)
    }
  }
  return cells
}

export function getQualityOnlyShapes(
  item: SnapshotItem,
  items: SnapshotItem[],
  rows: number,
): Set<string> {
  const markerX = item.knowledge.markerX ?? item.x
  const markerY = item.knowledge.markerY ?? item.y
  if (markerX < 0 || markerX >= COLS || markerY < 0 || markerY >= rows) {
    return new Set(['1x1'])
  }

  const blocked = knownOccupiedCells(items, item.uid)
  const prefix = Array.from({ length: rows + 1 }, () => Array<number>(COLS + 1).fill(0))
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      prefix[y + 1][x + 1] = (blocked.has(`${x},${y}`) ? 1 : 0)
        + prefix[y][x + 1]
        + prefix[y + 1][x]
        - prefix[y][x]
    }
  }

  const blockedIn = (top: number, left: number, bottom: number, right: number): number =>
    prefix[bottom + 1][right + 1]
    - prefix[top][right + 1]
    - prefix[bottom + 1][left]
    + prefix[top][left]

  let bestArea = 0
  let bestRects: Array<{ w: number; h: number }> = []
  for (let top = 0; top <= markerY; top += 1) {
    for (let bottom = markerY; bottom < rows; bottom += 1) {
      for (let left = 0; left <= markerX; left += 1) {
        for (let right = markerX; right < COLS; right += 1) {
          if (blockedIn(top, left, bottom, right) > 0) continue
          const area = (bottom - top + 1) * (right - left + 1)
          const rect = { w: right - left + 1, h: bottom - top + 1 }
          if (area > bestArea) {
            bestArea = area
            bestRects = [rect]
          } else if (area === bestArea) {
            bestRects.push(rect)
          }
        }
      }
    }
  }

  const shapes = new Set<string>()
  for (const rect of bestRects) {
    for (let w = 1; w <= rect.w; w += 1) {
      for (let h = 1; h <= rect.h; h += 1) shapes.add(`${w}x${h}`)
    }
  }
  if (!shapes.size) shapes.add('1x1')
  return shapes
}

/**
 * Lower-bound valuation from the dimensions currently known for one item.
 * Quality-only estimation is intentionally deferred until its rule is defined.
 */
export function estimateCollectionItem(
  item: SnapshotItem,
  doubling: SnapshotDoubling,
  boardItems: SnapshotItem[] = [item],
  boardRows = 1,
): CollectionItemValuation {
  if (item.knowledge.full && typeof item.price === 'number') {
    return { value: item.price, basis: 'exact', candidateCount: 1 }
  }

  const useQuality = item.knowledge.quality && item.quality !== null
  const useCategory = item.knowledge.category && Boolean(item.category)
  const useOutline = item.knowledge.outline

  const possibleShapes = !useOutline && useQuality
    ? getQualityOnlyShapes(item, boardItems, Math.max(1, boardRows))
    : null

  const candidates = CATALOG.filter((candidate) => {
    if (useQuality && candidate.quality !== item.quality) return false
    if (useCategory && candidate.category !== item.category) return false
    if (useOutline && (candidate.w !== item.w || candidate.h !== item.h)) return false
    if (possibleShapes && !possibleShapes.has(`${candidate.w}x${candidate.h}`)) return false
    if (!useQuality && !useCategory && !useOutline) return false
    return true
  })

  if (!candidates.length) {
    return { value: 0, basis: 'unknown', candidateCount: 0 }
  }

  const value = Math.min(...candidates.map((candidate) => itemActualValue(candidate, doubling)))
  return { value, basis: 'minimum', candidateCount: candidates.length }
}

export function estimateCollectionValue(
  items: SnapshotItem[],
  doubling: SnapshotDoubling,
  rows: number,
): number {
  return items.reduce(
    (sum, item) => sum + estimateCollectionItem(item, doubling, items, rows).value,
    0,
  )
}
