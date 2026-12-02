// 竞拍页截图：验证官方图标 + 角色头像 + 仪器图标在 HUD 主题下的效果
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9352
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-bidshot`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch { /* not up */ }
    await delay(250)
  }
  throw new Error('devtools not up')
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.seq = 0
    this.pending = new Map()
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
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
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.ws.send(JSON.stringify({ id, method, params }))
    return p
  }
  async evaluate(expression) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.value
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await cdp.evaluate(expression)
      if (value) return value
    } catch { /* transient */ }
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

const clickButton = (text) => `(() => {
  const btns = [...document.querySelectorAll('button')]
  const target = btns.find((b) => b.textContent.trim().includes(${JSON.stringify(text)}) && !b.disabled)
  if (!target) return false
  target.click()
  return true
})()`

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 589, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/venue` })
  await delay(1800)
  await cdp.evaluate(`(() => { document.querySelectorAll('.venue-card')[0].querySelector('button').click(); return true })()`)
  await waitFor(cdp, `location.hash.includes('/prepare')`, 10000, 'prepare')
  await waitFor(cdp, `document.querySelectorAll('.character-card').length >= 9`, 10000, 'characters')
  await cdp.evaluate(`(() => { document.querySelectorAll('.character-card')[4].click(); return true })()`)
  await cdp.evaluate(`(() => {
    const group = document.querySelectorAll('.group-card')[0]
    const btn = [...group.querySelectorAll('button')].find((b) => b.textContent.includes('选择') && !b.disabled)
    if (btn) btn.click()
    return true
  })()`)
  await delay(300)
  await cdp.evaluate(clickButton('开始竞拍'))
  await waitFor(cdp, `location.hash.includes('/bidding')`, 12000, 'bidding')
  await delay(1200)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}bidding-official-1280.png`, Buffer.from(shot.data, 'base64'))
  const info = await cdp.evaluate(`(() => ({
    imgs: document.querySelectorAll('img').length,
    grid: document.querySelectorAll('.item-grid img').length,
    instruments: document.querySelectorAll('.instrument-icon').length,
    avatar: document.querySelectorAll('.seat-char-avatar').length,
    scroll: document.documentElement.scrollHeight + '/' + document.documentElement.clientHeight,
  }))()`)
  console.log(JSON.stringify(info))
  cdp.close()
}

main().catch((error) => { console.error('BIDSHOT ERROR:', error); process.exitCode = 1 }).finally(() => chrome.kill('SIGKILL'))
