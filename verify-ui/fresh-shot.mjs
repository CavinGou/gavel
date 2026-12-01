// 强制清缓存 + 刷新后再截图，避免给出旧版界面
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9367
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-freshshot-${Date.now()}`
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

async function waitVersion() {
  for (let i = 0; i < 80; i += 1) {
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

async function waitFor(cdp, expression, timeoutMs, label) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      if (await cdp.evaluate(expression)) return
    } catch {
      // 页面正在导航，执行上下文可能被销毁，继续等下一轮
    }
    await delay(200)
  }
  throw new Error(`timeout: ${label}`)
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((item) => item.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable')
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.clearBrowserCache')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 817, height: 375, deviceScaleFactor: 1, mobile: false })

  const url = `${BASE}?fresh=${Date.now()}#/rooms`
  await cdp.send('Page.navigate', { url })
  await waitFor(
    cdp,
    `Boolean(document.querySelector('.auth-gate') || document.querySelector('.venue-create-btn:not([disabled])'))`,
    30000,
    'authentication or rooms ready',
  )
  await ensureLoggedIn(cdp, 'fresh')
  await waitFor(cdp, `Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`, 30000, 'rooms page ready')
  await cdp.evaluate(`document.querySelector('.venue-create-btn').click()`)
  await waitFor(cdp, `Boolean(document.querySelector('.waiting-layout'))`, 30000, 'waiting room')
  await waitFor(cdp, `document.querySelectorAll('.character-card').length > 0 && document.querySelectorAll('.instrument-row').length > 0`, 15000, 'new selection UI')

  // 明确重新加载一次，并等待新文档真正接管（性能时间原点变化 + readyState=complete）
  const beforeOrigin = await cdp.evaluate('performance.timeOrigin')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Page.reload', { ignoreCache: true })
  await waitFor(
    cdp,
    `performance.timeOrigin !== ${beforeOrigin} && document.readyState === 'complete'`,
    30000,
    'document actually reloaded',
  )
  await waitFor(cdp, `Boolean(document.querySelector('.waiting-layout'))`, 30000, 'waiting after reload')
  await waitFor(cdp, `document.querySelectorAll('.instrument-row').length > 0`, 15000, 'instrument rows after reload')
  await delay(1800)

  const info = await cdp.evaluate(`(() => ({
    href: location.href,
    entry: document.querySelector('script[src*="assets/index-"]')?.src || '',
    navType: performance.getEntriesByType('navigation')[0]?.type || '',
    timeOrigin: performance.timeOrigin,
    readyState: document.readyState,
    instrumentRows: document.querySelectorAll('.instrument-row').length,
    characterCards: document.querySelectorAll('.character-card').length,
    body: document.body.innerText.slice(0, 80),
  }))()`)

  // 截图角落盖一个“已刷新”时间戳，证明不是旧页面
  const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false })
  await cdp.evaluate(`(() => {
    document.getElementById('__fresh_badge')?.remove()
    const el = document.createElement('div')
    el.id = '__fresh_badge'
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.82);border:1px solid #ffc94d;color:#ffc94d;font:11px/1.4 ui-monospace,monospace;pointer-events:none'
    el.textContent = '页面已刷新 ${stamp} · ' + (${JSON.stringify(info.entry.split('/').pop())}) + ' · ' + location.href
    document.body.appendChild(el)
  })()`)

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}current-waiting.png`, Buffer.from(shot.data, 'base64'))
  console.log(JSON.stringify(info))
  cdp.ws.close()
}

main().catch((error) => { console.error('FRESH SHOT ERROR:', error); process.exitCode = 1 }).finally(() => { try { chrome.kill() } catch { /* ignore */ } })
