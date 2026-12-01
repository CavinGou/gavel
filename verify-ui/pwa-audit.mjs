// PWA 安装性与离线 App Shell 验收。
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9363
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-pwa-${Date.now()}`
const SW_SOURCE = readFileSync(new URL('../instant-auction/public/sw.js', import.meta.url), 'utf8')
const APP_VERSION = SW_SOURCE.match(/const APP_VERSION = '([^']+)'/)?.[1]
if (!APP_VERSION) throw new Error('cannot read APP_VERSION from sw.js')
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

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
    await delay(200)
  }
  throw new Error(`timeout: ${label}`)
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
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 817, height: 375, deviceScaleFactor: 1, mobile: false })

  await cdp.send('Page.navigate', { url: `${BASE}?pwa=${Date.now()}` })
  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.auth-gate') || document.querySelector('.home-page'))`),
    30000,
    'home or authentication',
  )
  await ensureLoggedIn(cdp, 'pwa')
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.home-page'))`), 30000, 'home')
  await waitFor(() => cdp.evaluate(`navigator.serviceWorker.ready.then(() => true)`), 20000, 'service worker ready')
  await cdp.send('Page.reload', { ignoreCache: false })
  await waitFor(() => cdp.evaluate(`Boolean(navigator.serviceWorker.controller && document.querySelector('.home-page'))`), 20000, 'service worker control')

  const appManifest = await cdp.send('Page.getAppManifest')
  const manifest = JSON.parse(appManifest.data || '{}')
  check('manifest is valid', appManifest.errors.length === 0, JSON.stringify(appManifest.errors))
  check(
    'manifest install metadata',
    manifest.name === '即刻落槌'
      && manifest.display === 'standalone'
      && manifest.orientation === 'landscape',
    JSON.stringify(manifest),
  )
  check(
    'manifest has install icons',
    Array.isArray(manifest.icons)
      && manifest.icons.some((icon) => icon.sizes === '192x192')
      && manifest.icons.some((icon) => icon.sizes === '512x512'),
    JSON.stringify(manifest.icons),
  )

  const installability = await cdp.send('Page.getInstallabilityErrors')
  check('PWA is installable', installability.installabilityErrors.length === 0, JSON.stringify(installability.installabilityErrors))

  const cacheKeys = await cdp.evaluate(`caches.keys()`)
  check(
    'app shell cache exists',
    cacheKeys.includes(`gavel-app-${APP_VERSION}`)
      && cacheKeys.includes(`gavel-runtime-${APP_VERSION}`),
    JSON.stringify(cacheKeys),
  )

  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
    connectionType: 'none',
  })
  await cdp.send('Page.navigate', { url: `${BASE}?offline=${Date.now()}` })
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.home-page'))`), 30000, 'offline app shell')
  check('offline app shell opens', true)
  const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}pwa-offline.png`, Buffer.from(screenshot.data, 'base64'))
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
    connectionType: 'none',
  })
  cdp.close()
}

main().catch((error) => { console.error('PWA AUDIT ERROR:', error); process.exitCode = 1 }).finally(() => {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
