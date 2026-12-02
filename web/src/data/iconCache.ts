// 藏品图标持久缓存：Service Worker 运行时缓存 + 首屏后台预缓存全部图标。
// 图标文件按内容哈希/固定版本命名；更新图标资源时同步提升 CACHE_VERSION。
export const ICON_CACHE_NAME = 'gavel-item-icons-v2'

function iconBase(): string {
  return `${import.meta.env.BASE_URL}icons/items/`
}

/** 从 itemIcons 映射中收集所有图标 URL（由 setupIconCache 传入，避免重复解析） */
export async function preloadItemIcons(files: string[]): Promise<void> {
  if (!('caches' in window) || files.length === 0) return
  const cache = await caches.open(ICON_CACHE_NAME)
  const base = iconBase()
  const urls = [...new Set(files)].map((file) => `${base}${file}.webp`)
  const cached = new Set((await cache.keys()).map((request) => request.url))

  const queue = urls.filter((url) => !cached.has(url))
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < queue.length) {
      const url = queue[cursor]
      cursor += 1
      try {
        const response = await fetch(url, { cache: 'force-cache' })
        if (response.ok) await cache.put(url, response.clone())
      } catch {
        // 单个图标失败不影响其它图标；下次进入再补
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, () => worker()))
}

/** 注册 Service Worker 并后台补齐全部图标缓存（不阻塞首屏） */
export function setupIconCache(files: string[]): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  const base = import.meta.env.BASE_URL
  navigator.serviceWorker
    .register(`${base}sw.js`, { scope: base })
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      const run = (): void => { void preloadItemIcons(files) }
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(run, { timeout: 5000 })
      } else {
        setTimeout(run, 3000)
      }
    })
    .catch(() => {
      // Service Worker 不可用（隐私模式等）时退化为浏览器 HTTP 缓存
    })
}
