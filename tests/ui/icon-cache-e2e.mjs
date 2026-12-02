// 验证藏品图标写入 CacheStorage，并在刷新后保留
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9362
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-iconcache`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (res.ok) return await res.json() } catch { /* wait */ }
    await delay(250)
  }
  throw new Error('chrome devtools endpoint did not start')
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl); this.seq = 0; this.pending = new Map()
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id); this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result)
      }
    })
  }
  open() { return new Promise((resolve, reject) => { this.ws.addEventListener('open', () => resolve()); this.ws.addEventListener('error', () => reject(new Error('ws'))) }) }
  send(method, params = {}) { const id = ++this.seq; const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); this.ws.send(JSON.stringify({ id, method, params })); return p }
  async evaluate(expression) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.value
  }
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((item) => item.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(4000)
  let first = { scope: '', count: 0 }
  for (let i = 0; i < 24; i += 1) {
    first = await cdp.evaluate(`(async () => {
      const reg = await navigator.serviceWorker.ready
      const cache = await caches.open('gavel-item-icons-v1')
      return { scope: reg.scope, count: (await cache.keys()).length }
    })()`)
    if (first.count > 0) break
    await delay(1500)
  }
  console.log('CACHE FIRST', JSON.stringify(first))
  await cdp.send('Page.reload', { ignoreCache: false })
  await delay(4000)
  const second = await cdp.evaluate(`(async () => {
    const cache = await caches.open('gavel-item-icons-v1')
    return { count: (await cache.keys()).length }
  })()`)
  console.log('CACHE SECOND', JSON.stringify(second))
  const ok = first.count > 0 && second.count >= first.count
  console.log(ok ? 'PASS | icon cache persists' : 'FAIL | icon cache')
  cdp.ws.close()
  process.exitCode = ok ? 0 : 1
}

main().catch((error) => { console.error('ICON CACHE ERROR:', error); process.exitCode = 1 }).finally(() => { try { chrome.kill() } catch { /* ignore */ } })
