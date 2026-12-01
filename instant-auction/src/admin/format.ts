export function money(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

export function compactNumber(value: number | null | undefined): string {
  return new Intl.NumberFormat('zh-CN', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

export function dateTime(value: number | string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function relativeTime(value: number | null | undefined): string {
  if (!value) return '—'
  const diff = Date.now() - Number(value)
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return `${Math.floor(diff / 86_400_000)} 天前`
}

export function qualityLabel(quality: string): string {
  const labels: Record<string, string> = {
    white: '白色',
    green: '绿色',
    blue: '蓝色',
    purple: '紫色',
    gold: '金色',
    red: '红色',
    red_special: '红色',
  }
  return labels[quality] || quality
}
