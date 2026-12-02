import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './style.css'
import { ITEM_ICON_FILES } from './data/itemIcons'
import { setupIconCache } from './data/iconCache'

function disablePinchZoom(): void {
  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false })
  document.addEventListener('gesturechange', (event) => event.preventDefault(), { passive: false })
  document.addEventListener('gestureend', (event) => event.preventDefault(), { passive: false })
  document.addEventListener('touchmove', (event) => {
    if (event.touches.length > 1) event.preventDefault()
  }, { passive: false })
}

disablePinchZoom()

async function bootstrap(): Promise<void> {
  try {
    const response = await fetch('/public-api/content', { cache: 'no-store' })
    if (response.ok) {
      const payload = await response.json() as { content?: Record<string, unknown> }
      if (payload.content) {
        const { applyPublishedContent } = await import('./data/realConfig')
        applyPublishedContent(payload.content as Parameters<typeof applyPublishedContent>[0])
      }
    }
  } catch {
    // Static content remains the safe fallback when the content service is unavailable.
  }
  const [{ default: App }, { router }] = await Promise.all([
    import('./App.vue'),
    import('./router'),
  ])
  createApp(App).use(createPinia()).use(router).mount('#app')
  setupIconCache(ITEM_ICON_FILES)
}

void bootstrap()
