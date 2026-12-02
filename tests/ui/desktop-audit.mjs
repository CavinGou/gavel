// 桌面端 1080p / 1440p 页面布局审计。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9365
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-desktop-${Date.now()}`
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

async function waitVersion() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (response.ok) return await response.json()
    } catch { /* wait */ }
    await delay(250)
  }
  throw new Error('chrome devtools endpoint did not start')
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.seq = 0
    this.pending = new Map()
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (!message.id || !this.pending.has(message.id)) return
      const { resolve, reject } = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
    })
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', () => reject(new Error('ws')))
    })
  }
  send(method, params = {}) {
    const id = ++this.seq
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.ws.send(JSON.stringify({ id, method, params }))
    return promise
  }
  async evaluate(expression) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.value
  }
  close() {
    try { this.ws.close() } catch { /* ignore */ }
  }
}

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn()
      if (value) return value
    } catch { /* transient */ }
    await delay(180)
  }
  throw new Error(`timeout: ${label}`)
}

async function shot(cdp, name) {
  await delay(1400)
  const data = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}${name}.png`, Buffer.from(data.data, 'base64'))
}

async function navigate(cdp, hash, ready, label) {
  await cdp.send('Page.navigate', { url: `${BASE}?desktop=${Date.now()}${hash}` })
  await waitFor(() => cdp.evaluate(ready), 30000, label)
}

async function main() {
  await waitVersion()
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = pages.find((item) => item.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })

  for (const viewport of [
    { width: 1920, height: 1080, label: '1080p' },
    { width: 2560, height: 1440, label: '1440p' },
  ]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await navigate(cdp, '#/', `Boolean(document.querySelector('.auth-gate') || document.querySelector('.home-page'))`, `${viewport.label} home`)
    await ensureLoggedIn(cdp, `desktop${viewport.width}`)
    await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.home-page'))`), 15000, `${viewport.label} authenticated home`)
    await shot(cdp, `desktop-home-${viewport.width}x${viewport.height}`)

    await navigate(cdp, '#/book', `Boolean(document.querySelector('.book-page'))`, `${viewport.label} book`)
    await shot(cdp, `desktop-book-${viewport.width}x${viewport.height}`)

    await navigate(cdp, '#/warehouse', `Boolean(document.querySelector('.warehouse-page'))`, `${viewport.label} warehouse`)
    await shot(cdp, `desktop-warehouse-${viewport.width}x${viewport.height}`)

    await navigate(cdp, '#/rooms', `Boolean(document.querySelector('.venue-create-btn'))`, `${viewport.label} rooms`)
    await shot(cdp, `desktop-venues-${viewport.width}x${viewport.height}`)

    const metrics = await cdp.evaluate(`(() => {
      const shell = document.querySelector('.app-shell').getBoundingClientRect()
      const grid = document.querySelector('.lobby-venue-grid')?.getBoundingClientRect()
      return {
        viewport: [innerWidth, innerHeight],
        documentWidth: document.documentElement.scrollWidth,
        shell: { left: shell.left, width: shell.width, height: shell.height },
        lobby: grid ? { left: grid.left, width: grid.width, height: grid.height } : null,
      }
    })()`)
    console.log('METRICS', viewport.label, JSON.stringify(metrics))
    if (metrics.documentWidth > viewport.width + 1) {
      throw new Error(`${viewport.label} horizontal overflow: ${JSON.stringify(metrics)}`)
    }
  }

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await navigate(cdp, '#/rooms', `Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`, 'desktop playing room')
  await cdp.evaluate(`document.querySelector('.venue-create-btn:not([disabled])').click()`)
  try {
    await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.waiting-layout'))`), 20000, 'desktop waiting room')
  } catch (error) {
    const debug = await cdp.evaluate(`(() => ({
      hash: location.hash,
      error: document.querySelector('.error-banner')?.textContent?.trim() || '',
      buttons: [...document.querySelectorAll('.venue-create-btn')].map((button) => ({ text: button.textContent.trim(), disabled: button.disabled })),
      body: document.body.innerText.slice(0, 500),
    }))()`)
    console.error('DESKTOP ROOM DEBUG', JSON.stringify(debug))
    throw error
  }
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.room-toolbar .btn-primary:not([disabled])'))`), 20000, 'desktop start')
  await cdp.evaluate(`document.querySelector('.room-toolbar .btn-primary:not([disabled])').click()`)
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.official-play'))`), 20000, 'desktop playing')
  await shot(cdp, 'desktop-playing-1920x1080')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 2560,
    height: 1440,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await shot(cdp, 'desktop-playing-2560x1440')

  cdp.close()
}

main().catch((error) => { console.error('DESKTOP AUDIT ERROR:', error); process.exitCode = 1 }).finally(() => {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
})
