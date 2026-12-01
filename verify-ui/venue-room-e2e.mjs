// 会场 → 直接创建真人房间；房间内选角色/购买仪器组；房主开始。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9357
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-venueroom`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`) }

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
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try { const value = await cdp.evaluate(expression); if (value) return value } catch { /* transient */ }
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

const clickButton = (text) => `(() => {
  const target = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().includes(${JSON.stringify(text)}) && !b.disabled)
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
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable')
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: Number(process.env.VIEW_W || 1280), height: Number(process.env.VIEW_H || 589), deviceScaleFactor: 1, mobile: false })

  await cdp.send('Page.navigate', { url: `${BASE}#/rooms` })
  await delay(1800)
  await waitFor(
    cdp,
    `Boolean(document.querySelector('.auth-gate') || document.querySelector('.venue-create-btn'))`,
    20000,
    'authentication or lobby',
  )
  await ensureLoggedIn(cdp, 'venue')
  await waitFor(cdp, `Boolean(document.querySelector('.venue-create-btn'))`, 20000, 'merged room page loaded')
  const lobbyShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}lobby-merged.png`, Buffer.from(lobbyShot.data, 'base64'))
  const venueText = await cdp.evaluate('document.body.innerText')
  check('venue page shows asset requirement and fee rows', venueText.includes('资产需求') && venueText.includes('入场费用'))
  check('venue page has create room CTA', venueText.includes('创建房间') && venueText.includes('加入房间'))
  await cdp.evaluate(`(() => {
    const input = document.querySelector('.lobby-nick input')
    if (!input) return false
    input.value = 'E2E-会场'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`, 20000, 'create room enabled')
  const clicked = await cdp.evaluate(`(() => {
    const btn = document.querySelector('.venue-create-btn')
    if (!btn) return false
    btn.click()
    return true
  })()`)
  check('venue create button enters room', clicked === true)
  try {
    await waitFor(cdp, `document.querySelector('.room-code') !== null`, 15000, 'room created from venue')
  } catch (error) {
    const debug = await cdp.evaluate(`(() => ({
      hash: location.hash,
      text: document.body.innerText.slice(0, 600),
      buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).slice(0, 20),
    }))()`)
    console.log('VENUE DEBUG', JSON.stringify(debug))
    throw error
  }
  const hash = await cdp.evaluate('location.hash')
  check('route is rooms after venue', hash.includes('/rooms'), hash)
  const waiting = await cdp.evaluate('document.body.innerText')
  check('room has code + host seat', /[A-Z2-9]{6}/.test(await cdp.evaluate(`document.querySelector('.room-code')?.textContent?.trim() || ''`)) && waiting.includes('房主'))
  check('waiting room shows currency', waiting.includes('金贝铢'))

  // 选角色（平铺卡片）
  const selectedChar = await cdp.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.character-card')]
    if (cards.length === 0) return false
    cards[Math.min(1, cards.length - 1)].click()
    return true
  })()`)
  await delay(300)
  check('character selected in room', selectedChar === true && (await cdp.evaluate(`Boolean(document.querySelector('.character-card.selected'))`)))

  // 购买一个未拥有的仪器组（灰行右侧购买按钮）
  const before = await cdp.evaluate(`(() => {
    const btn = document.querySelector('.instrument-row.locked .instrument-row-action:not([disabled])')
    if (!btn) return { ok: false }
    const row = btn.closest('.instrument-row')
    const name = row?.querySelector('.instrument-row-info b')?.textContent?.trim() || ''
    btn.click()
    return { ok: true, name }
  })()`)
  check('instrument purchase button available', before.ok === true)
  await delay(1200)
  const after = await cdp.evaluate(`(() => {
    const selected = document.querySelector('.instrument-row.selected')
    return { selected: selected?.textContent?.trim() ?? '' }
  })()`)
  check('purchase selects instrument group', Boolean(after.selected), JSON.stringify(after))

  await delay(1600)
  const waitingShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}venue-room-waiting.png`, Buffer.from(waitingShot.data, 'base64'))

  await waitFor(cdp, `[...document.querySelectorAll('button')].some((b) => !b.disabled && (b.textContent.includes('补位 AI 并开始') || b.textContent.includes('开始竞拍')))`, 10000, 'host can start')
  const started = await cdp.evaluate(clickButton('补位 AI 并开始') || clickButton('开始竞拍'))
  check('host starts after loadout', started === true)
  await waitFor(cdp, `document.querySelector('.item-grid') !== null`, 15000, 'playing')
  check('playing board visible after venue flow', true)
  const playShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}playing-current.png`, Buffer.from(playShot.data, 'base64'))
  const instrumentOpened = await cdp.evaluate(`(() => { const b = document.querySelector('.official-bottom .official-tool-btn'); if (!b) return false; b.click(); return true })()`)
  await delay(400)
  check('instrument modal opens', instrumentOpened && (await cdp.evaluate(`Boolean(document.querySelector('.official-modal'))`)))
  const instrumentShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}playing-instrument-modal.png`, Buffer.from(instrumentShot.data, 'base64'))
  await cdp.evaluate(`(() => { const b = document.querySelector('.official-modal .modal-close'); if (b) b.click(); return true })()`)
  await delay(200)
  const bidOpened = await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.official-bottom-right button')].find((x) => x.textContent.trim() === '出价'); if (!b) return false; b.click(); return true })()`)
  await delay(400)
  check('bid modal opens', bidOpened && (await cdp.evaluate(`Boolean(document.querySelector('.official-modal'))`)))
  const bidShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}playing-bid-modal.png`, Buffer.from(bidShot.data, 'base64'))
  cdp.close()
}

main().catch((error) => { console.error('VENUE ROOM TEST ERROR:', error); process.exitCode = 1 }).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
