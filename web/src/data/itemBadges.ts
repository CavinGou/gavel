const BADGE_BASE = `${import.meta.env.BASE_URL}images/`

const CATEGORY_ICON: Record<string, string> = {
  古董: 'item-category/gudong.png',
  宝石: 'item-category/baoshi.png',
  科技: 'item-category/keji.png',
  日用: 'item-category/riyong.png',
  食品: 'item-category/shipin.png',
  异象: 'item-category/yineng.png',
}

export function itemCategoryIconUrl(category: string | null | undefined): string | null {
  if (!category) return null
  const file = CATEGORY_ICON[category] ?? CATEGORY_ICON[category.trim()]
  return file ? `${BADGE_BASE}${file}` : null
}

/**
 * Official grid icon file names use row then column: {height}{width}.
 * Item data exposes width and height, so translate the order explicitly.
 */
export function itemSizeIconUrl(
  width: number | null | undefined,
  height: number | null | undefined,
): string | null {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 5 || h > 5) {
    return null
  }
  return `${BADGE_BASE}item-size/geziicon${h}${w}.png`
}
