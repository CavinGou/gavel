// 仓库 15×8 展柜 UI 验收：预置存档 → 截图 → 点击入展 → 特殊红标记
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9349
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-wh`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
function check(id, ok, detail = '') {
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
  throw new Error('no devtools')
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
    if (result.exceptionDetails) throw new Error(`evaluate failed: ${JSON.stringify(result.exceptionDetails).slice(0, 300)}`)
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

function makeItem(uid, name, quality, price, w, h, extra = {}) {
  return {
    uid, itemId: uid, name, quality, category: '古董', price, shape: `${w}x${h}`, w, h, cells: w * h,
    obtainedAt: Date.now(), source: 'single', ...extra,
  }
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 589, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(1500)

  const save = {
    version: 2,
    player: {
      currency: 10_000_000,
      totalProfit: 0,
      bestSingleProfit: 0,
      inventory: [
        makeItem('inv-red', '青花瓷瓶', 'red', 8_000_000, 2, 2),
        makeItem('inv-special', '永恒之心', 'red_special', 12_000_000, 1, 1),
        makeItem('inv-gold', '金面具', 'gold', 2_000_000, 1, 1),
      ],
      exhibition: [
        makeItem('case-red', '赤玉雕龙', 'red', 6_000_000, 2, 2, { x: 1, y: 1 }),
        makeItem('case-special', '特殊红宝石', 'red_special', 20_000_000, 1, 1, { x: 6, y: 0 }),
      ],
      wins: 1,
      games: 1,
      lowDailyCount: 0,
      lastLowDate: '',
      ownedInstrumentGroups: ['初级泛用仪器组'],
      lastCharacterIndex: 1,
    },
    history: [],
    collectionBook: {},
    season: { cycleDays: 60, startAt: '2026-11-03', profitRank: [] },
  }
  await cdp.evaluate(`(() => { localStorage.setItem('gavel-real-save-v1', ${JSON.stringify(JSON.stringify(save))}); return true })()`)
  await cdp.send('Page.navigate', { url: `${BASE}?wh=${Date.now()}#/warehouse` })
  await delay(1800)

  await waitFor(cdp, `document.querySelector('.case-grid') !== null`, 10000, 'case grid')
  const info = await cdp.evaluate(`(() => ({
    cells: document.querySelectorAll('.case-cell').length,
    caseItems: document.querySelectorAll('.case-item').length,
    inventoryItems: document.querySelectorAll('.inv-item').length,
    specialMarks: document.querySelectorAll('.special-star').length,
    caseSize: (() => { const g = document.querySelector('.case-grid'); const r = g.getBoundingClientRect(); return { w: r.width, h: r.height } })(),
    text: document.body.innerText.slice(0, 400),
  }))()`)
  check('case has 15x8 = 120 cells', info.cells === 120, String(info.cells))
  check('case ratio 15:8', Math.abs(info.caseSize.w / info.caseSize.h - 15 / 8) < 0.05, JSON.stringify(info.caseSize))
  check('case shows 2 placed items', info.caseItems === 2, String(info.caseItems))
  check('special red marked in case', info.specialMarks >= 1, String(info.specialMarks))
  check('inventory shows 3 items', info.inventoryItems === 3, String(info.inventoryItems))
  check('special red label visible', info.text.includes('特殊红色') || info.text.includes('特殊红'))

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-grid-1280.png`, Buffer.from(shot.data, 'base64'))

  // 点击库存红色藏品 → 点击展柜空位入展
  const placed = await cdp.evaluate(`(() => {
    const inv = [...document.querySelectorAll('.inv-item')].find((el) => el.textContent.includes('青花瓷瓶'))
    if (!inv) return 'no-item'
    inv.click()
    const grid = document.querySelector('.case-grid')
    const rect = grid.getBoundingClientRect()
    const cellW = rect.width / 15
    const cellH = rect.height / 8
    const ev = new MouseEvent('click', { bubbles: true, clientX: rect.left + cellW * 10.5, clientY: rect.top + cellH * 4.5 })
    grid.dispatchEvent(ev)
    return 'ok'
  })()`)
  check('click-to-place executed', placed === 'ok', placed)
  await delay(500)
  const after = await cdp.evaluate(`(() => ({
    caseItems: document.querySelectorAll('.case-item').length,
    inventoryItems: document.querySelectorAll('.inv-item').length,
    notice: document.querySelector('.warehouse-notice')?.textContent ?? '',
  }))()`)
  check('placed red item moved to case', after.caseItems === 3 && after.inventoryItems === 2, JSON.stringify(after))

  // 金品质不可入展：按钮禁用
  const goldDisabled = await cdp.evaluate(`(() => {
    const item = [...document.querySelectorAll('.inv-item')].find((el) => el.textContent.includes('金面具'))
    if (!item) return null
    const exhibitBtn = [...item.querySelectorAll('button')].find((b) => b.textContent.includes('入展'))
    return exhibitBtn ? exhibitBtn.disabled : null
  })()`)
  check('non-red exhibit button disabled', goldDisabled === true, String(goldDisabled))
  check('no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))

  const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-grid-after-place-1280.png`, Buffer.from(shot2.data, 'base64'))
  cdp.close()
}

main()
  .catch((error) => {
    console.error('WAREHOUSE E2E ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
    const failed = results.filter((result) => !result.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    if (failed.length) process.exitCode = 1
  })
