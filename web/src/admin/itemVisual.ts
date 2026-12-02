import { itemGridIconUrl, itemGridIconUrlByName } from '../data/itemIcons'

const QUALITY_COLORS: Record<string, string> = {
  white: '#a5a5a5',
  green: '#42d7ae',
  blue: '#3f99ff',
  purple: '#9041fe',
  gold: '#fe6f37',
  red: '#ff3433',
  red_special: '#ff3433',
}

export interface AdminVisualItem {
  itemId?: string | null
  name?: string | null
  image?: string | null
  quality?: string | null
}

export function qualityColor(quality: string | null | undefined): string {
  return QUALITY_COLORS[quality || ''] || '#8a8f98'
}

function adminAssetUrl(url: string): string {
  if (!url) return ''
  if (/^(?:https?:|data:|blob:)/i.test(url)) return url
  if (url.startsWith('/admin/')) return url.slice('/admin'.length)
  if (url.startsWith('/')) return url
  return `/icons/items/${url}`
}

export function adminItemImage(item: AdminVisualItem): string {
  const custom = String(item.image || '').trim()
  if (custom) return adminAssetUrl(custom)
  return adminAssetUrl(
    itemGridIconUrl(item.itemId)
    || itemGridIconUrlByName(item.name)
    || '',
  )
}
