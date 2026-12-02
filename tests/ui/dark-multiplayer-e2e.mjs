// 「天黑了」多人浏览器验收：循环开真珠房直到遇到天黑了，验证席位只显示名次、不显示他人金额。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9345
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const WS_URL = `${ORIGIN.replace(/^http/, 'ws')}/gavel-ws`
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-dark-mp`
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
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
  throw new Error('chrome devtools endpoint did not start')
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.seq = 0
    this.pending = new Map()
    this.consoleErrors = []
    this.pageErrors = []
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300))
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(String(msg.params?.exceptionDetails?.text || 'exception').slice(0, 300))
      }
    })
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', () => reject(new Error('ws error')))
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
    if (result.exceptionDetails) throw new Error(`evaluate failed: ${JSON.stringify(result.exceptionDetails).slice(0, 400)}`)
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

async function connectGuest(index) {
  const ws = new WebSocket(WS_URL)
  const ctx = { ws, messages: [], name: `暗夜陪跑${index}` }
  ws.addEventListener('message', (event) => {
    try { ctx.messages.push(JSON.parse(String(event.data))) } catch { /* ignore */ }
  })
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`guest ${index} ws error`)), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: `dark-guest-${index}-${Date.now()}`, name: ctx.name, currency: 10_000_000 }))
  await waitFor({ evaluate: async () => ctx.messages.find((message) => message.type === 'welcome') }, '', 8000, `guest ${index} welcome`)
  const username = `dg${Date.now().toString(36)}${index}`.slice(0, 16)
  ws.send(JSON.stringify({ type: 'register_account', username, password: 'audit123456', nickname: ctx.name }))
  const account = await waitFor(
    { evaluate: async () => ctx.messages.find((message) => message.type === 'account')?.account },
    '',
    8000,
    `guest ${index} registration`,
  )
  ctx.name = account.nickname
  return ctx
}

const latestRoom = (ctx) => [...ctx.messages].reverse().find((message) => message.type === 'room_state')?.room ?? null
const send = (ctx, payload) => ctx.ws.send(JSON.stringify(payload))

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 817, height: 375, deviceScaleFactor: 1, mobile: true })
  await cdp.send('Page.navigate', { url: `${BASE}#/rooms` })
  await waitFor(cdp, `Boolean(document.querySelector('.auth-gate') || document.querySelector('.venue-create-card'))`, 20000, 'lobby')
  await ensureLoggedIn(cdp, 'dark')
  await waitFor(cdp, `document.querySelectorAll('.venue-create-card').length >= 3`, 15000, 'venue cards')

  let darkFound = false
  let analyzed = false
  let attempts = 0
  let guests = []
  for (attempts = 1; attempts <= 40; attempts += 1) {
    guests = []
    await waitFor(cdp, `document.querySelectorAll('.venue-create-card').length >= 3`, 10000, 'lobby back')
    const created = await cdp.evaluate(`(() => {
      const card = [...document.querySelectorAll('.venue-create-card')].find((item) => item.textContent.includes('真珠场'))
      const button = card?.querySelector('.venue-create-btn')
      if (!button || button.disabled) return false
      button.click()
      return true
    })()`)
    if (!created) {
      await delay(300)
      continue
    }
    await waitFor(cdp, `document.querySelector('.room-code') !== null`, 12000, 'waiting room')
    const roomCode = await cdp.evaluate(`document.querySelector('.room-code').textContent.trim()`)

    for (let index = 1; index <= 3; index += 1) {
      const guest = await connectGuest(index)
      guests.push(guest)
      send(guest, { type: 'join_room', code: roomCode, name: guest.name })
      await waitFor(
        { evaluate: async () => latestRoom(guest)?.seats.filter((seat) => !seat.isAI).length === index + 1 },
        '',
        10000,
        `guest ${index} joined`,
      )
    }
    for (const [index, guest] of guests.entries()) {
      send(guest, { type: 'select_character', index: index + 2 })
      send(guest, { type: 'select_instrument_group', name: '初级泛用仪器组' })
      await delay(100)
      send(guest, { type: 'set_ready', ready: true })
    }
    await waitFor(cdp, `Boolean(document.querySelector('.room-toolbar .btn-primary:not([disabled])'))`, 15000, 'start enabled')
    await cdp.evaluate(`document.querySelector('.room-toolbar .btn-primary:not([disabled])')?.click()`)
    await waitFor(cdp, `Boolean(document.querySelector('.official-play'))`, 15000, 'playing')
    await delay(500)
    const darkVisible = await cdp.evaluate(`Boolean(document.querySelector('.item-grid.is-dark'))`)
    if (!darkVisible) {
      for (const guest of guests) guest.ws.close()
      break
    }
    darkFound = true
    await cdp.evaluate(clickButton('出价'))
    await waitFor(cdp, `Boolean(document.querySelector('.official-modal .bid-multiplier'))`, 8000, 'bid modal')
    await cdp.evaluate(`(() => {
      const keys = [...document.querySelectorAll('.official-modal .bid-key')]
      for (const digit of ['5', '0000', '0']) {
        const key = keys.find((item) => item.textContent.trim() === digit)
        if (!key) return false
        key.click()
      }
      return true
    })()`)
    await waitFor(cdp, `Boolean(document.querySelector('.bid-confirm:not([disabled])'))`, 8000, 'bid ready')
    await cdp.evaluate(`document.querySelector('.bid-confirm').click()`)
    send(guests[0], { type: 'place_bid', amount: 300_000 })
    send(guests[1], { type: 'place_bid', amount: 200_000 })
    send(guests[2], { type: 'pass_round' })

    const revealRank = await waitFor(cdp, `(() => {
      const cover = document.querySelector('.official-seat-bids-cover span')
      const text = cover?.textContent.trim() || ''
      return text.includes('第') ? text : ''
    })()`, 10000, 'dark reveal rank')
    check('dark reveal shows rank instead of amount', /^第 \d 名$/.test(revealRank) && !/500|300|200/.test(revealRank), revealRank)
    await waitFor(cdp, `document.querySelector('.official-head-round')?.textContent.includes('第 2 / 5 回合')`, 12000, 'round 2')
    const masked = await cdp.evaluate(`(() => {
      const cells = [...document.querySelectorAll('.official-seat-round-bid')]
      return {
        texts: cells.map((cell) => cell.textContent.trim()).filter(Boolean),
        amountText: cells.filter((cell) => /(?:K|M|B|\\d{1,3}(?:,\\d{3})+)/.test(cell.textContent)).map((cell) => cell.textContent.trim()),
      }
    })()`)
    check('dark seat rounds display ranks', masked.texts.filter((text) => /^#\d+$/.test(text)).length >= 3, JSON.stringify(masked))
    check('dark seat rounds show no exact amounts', masked.amountText.length === 0, JSON.stringify(masked.amountText))
    check('multiplayer dark no overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}mp-dark-817.png`, Buffer.from(shot.data, 'base64'))
    analyzed = true
    break
  }
  for (const guest of guests) guest.ws.close()
  check('found 天黑了 multiplayer room', darkFound, `attempts=${attempts}`)
  check('verified multiplayer dark masking', analyzed, '')
  check('no console errors', cdp.consoleErrors.filter((line) => !line.includes('favicon')).length === 0, JSON.stringify(cdp.consoleErrors.slice(0, 2)))
  check('no page exceptions', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors.slice(0, 2)))
  cdp.close()
}

main()
  .catch((error) => {
    console.error('DARK MP E2E ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
    const failed = results.filter((result) => !result.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    if (failed.length) process.exitCode = 1
  })
