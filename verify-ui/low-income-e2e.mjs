// 低保金按钮：额度低于 10 万时可领 20 万，计入每日次数
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9363
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-lowincome`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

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

async function waitFor(cdp, expression, timeoutMs, label) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await cdp.evaluate(expression)) return
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((item) => item.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 700, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await waitFor(cdp, `Boolean(document.querySelector('.low-income-chip'))`, 20000, 'topbar chip')
  await cdp.evaluate(`(() => {
    localStorage.setItem('gavel-real-save-v1', JSON.stringify({
      version: 2,
      player: { currency: 50000, lastLowDate: '', lowDailyCount: 0 },
    }))
    return true
  })()`)
  await cdp.send('Page.reload')
  try {
    await waitFor(cdp, `Boolean(document.querySelector('.low-income-chip.available'))`, 15000, 'claim available')
  } catch (error) {
    const debug = await cdp.evaluate(`(() => ({
      save: localStorage.getItem('gavel-real-save-v1')?.slice(0, 300),
      chip: document.querySelector('.low-income-chip')?.outerHTML,
      money: document.querySelector('.money-chip')?.textContent,
    }))()`)
    console.log('LOW INCOME DEBUG', JSON.stringify(debug))
    throw error
  }
  await cdp.evaluate(`document.querySelector('.low-income-chip').click()`)
  await waitFor(cdp, `document.querySelector('.money-chip')?.textContent.includes('250,000')`, 10000, 'currency +200000')
  const text = await cdp.evaluate(`document.querySelector('.low-income-chip')?.textContent.replace(/\\s+/g, ' ').trim()`)
  const ok = text.includes('1/5')
  console.log(`PASS | low income claim | ${text}`)
  console.log(ok ? 'PASS | daily count incremented' : 'FAIL | daily count')
  cdp.ws.close()
  process.exitCode = ok ? 0 : 1
}

main().catch((error) => { console.error('LOW INCOME ERROR:', error); process.exitCode = 1 }).finally(() => { try { chrome.kill() } catch { /* ignore */ } })
