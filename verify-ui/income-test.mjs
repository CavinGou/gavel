// 展览柜贝壳收益验收：2 小时累计 → 领取 → 贝壳增加、待领取归零。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9353
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-income`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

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
  open() { return new Promise((resolve, reject) => { this.ws.addEventListener('open', () => resolve()); this.ws.addEventListener('error', () => reject(new Error('ws'))) }) }
  send(method, params = {}) { const id = ++this.seq; const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); this.ws.send(JSON.stringify({ id, method, params })); return p }
  async evaluate(expression) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.value
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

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
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(1500)
  const seeded = await cdp.evaluate(`(() => {
    const exhibition = [
      { uid:'exh-1', itemId:'item-212', name:'储钱小呼', quality:'red', category:'日用', price:500001, shape:'5x5', w:5,h:5,cells:25, obtainedAt: Date.now(), x:0, y:0 },
      { uid:'exh-2', itemId:'item-192', name:'古老手提箱', quality:'red', category:'古董', price:577777, shape:'3x2', w:3,h:2,cells:6, obtainedAt: Date.now(), x:5, y:0 },
      { uid:'exh-3', itemId:'item-223', name:'超级储存盘', quality:'red_special', category:'科技', price:5121024, shape:'2x1', w:2,h:1,cells:2, obtainedAt: Date.now(), x:5, y:2 }
    ]
    const raw = localStorage.getItem('gavel-real-save-v1')
    const data = raw ? JSON.parse(raw) : { player: {} }
    data.player = { ...(data.player || {}), exhibition, inventory: [], shells: 0, exhibitionClaimedAt: Date.now() - 2 * 3600 * 1000 }
    localStorage.setItem('gavel-real-save-v1', JSON.stringify(data))
    return true
  })()`)
  check('seed save with 2h income', seeded === true)
  await cdp.send('Page.reload')
  await delay(700)
  await cdp.send('Page.navigate', { url: `${BASE}#/warehouse` })
  await delay(1800)
  const textBefore = await cdp.evaluate('document.body.innerText')
  const hasIncome = await cdp.evaluate("Boolean(document.querySelector('.case-head-income'))")
  check('income header visible', hasIncome)
  const rateText = textBefore.match(/([\d,]+)\/小时/)?.[1] ?? ''
  check('hourly rate shown', rateText.length > 0, rateText)
  const pendingBefore = await cdp.evaluate(`(() => { const el = document.querySelector('.case-head-income b'); return Number(((el && el.textContent) || '').replace(/,/g, '')) })()`)
  check('pending shells accrued for 2h', pendingBefore > 0, String(pendingBefore))
  const shotBefore = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-income-before.png`, Buffer.from(shotBefore.data, 'base64'))

  await cdp.evaluate(`(() => {
    const btns = [...document.querySelectorAll('button')]
    const btn = document.querySelector('.case-head-income button:not([disabled])')
    if (btn) btn.click()
    return Boolean(btn)
  })()`)
  await delay(900)
  const textAfter = await cdp.evaluate('document.body.innerText')
  const save = await cdp.evaluate(`(() => { const d = JSON.parse(localStorage.getItem('gavel-real-save-v1') || '{}'); return { shells: d.player?.shells, claimedAt: d.player?.exhibitionClaimedAt } })()`)
  const shellsPill = Number(save.shells ?? 0)
  check('claim adds shells to balance', shellsPill >= pendingBefore, `before=${pendingBefore}, shells=${shellsPill}`)
  check('shells persisted', (save.shells ?? 0) >= pendingBefore, JSON.stringify(save))
  const pendingAfter = await cdp.evaluate(`(() => { const el = document.querySelector('.case-head-income b'); return Number(((el && el.textContent) || '').replace(/,/g, '')) })()`)
  check('pending resets after claim', pendingAfter < pendingBefore, `${pendingBefore} -> ${pendingAfter}`)
  const shotAfter = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-income-after.png`, Buffer.from(shotAfter.data, 'base64'))
  cdp.close()
}

main().catch((error) => { console.error('INCOME TEST ERROR:', error); process.exitCode = 1 }).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
