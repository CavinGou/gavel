// 成交者结算验收：1 个浏览器玩家 + 3 个弃权真人，确保点击一键出售可见可用。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9361
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const WS_URL = `${ORIGIN.replace(/^http/, 'ws')}/gavel-ws`
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-settlement-winner-${Date.now()}`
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
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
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
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (!msg.id || !this.pending.has(msg.id)) return
      const { resolve, reject } = this.pending.get(msg.id)
      this.pending.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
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
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

async function connectGuest(index) {
  const ws = new WebSocket(WS_URL)
  const ctx = { ws, messages: [], name: `验收陪跑${index}` }
  ws.addEventListener('message', (ev) => ctx.messages.push(JSON.parse(ev.data)))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`guest ${index} ws error`)), { once: true })
  })
  ws.send(JSON.stringify({
    type: 'hello',
    playerId: `winner-guest-${index}-${Date.now()}`,
    name: ctx.name,
    currency: 10_000_000,
  }))
  await waitFor(() => ctx.messages.find((message) => message.type === 'welcome'), 8000, `guest ${index} welcome`)
  const username = `wg${Date.now().toString(36)}${index}`.slice(0, 16)
  ws.send(JSON.stringify({
    type: 'register_account',
    username,
    password: 'audit123456',
    nickname: ctx.name,
  }))
  const account = await waitFor(
    () => ctx.messages.find((message) => message.type === 'account')?.account,
    8000,
    `guest ${index} registration`,
  )
  ctx.name = account.nickname
  return ctx
}

const latestRoom = (ctx) => [...ctx.messages].reverse().find((message) => message.type === 'room_state')?.room ?? null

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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 817, height: 375, deviceScaleFactor: 1, mobile: false })

  await cdp.send('Page.navigate', { url: `${BASE}?fresh=${Date.now()}#/rooms` })
  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.auth-gate') || document.querySelector('.venue-create-btn'))`),
    30000,
    'lobby entry',
  )
  await ensureLoggedIn(cdp, 'winner')
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`), 20000, 'lobby')
  await cdp.evaluate(`document.querySelector('.venue-create-btn').click()`)
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.waiting-layout'))`), 20000, 'waiting room')
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.room-code'))`), 10000, 'room code')
  const roomCode = await cdp.evaluate(`document.querySelector('.room-code').textContent.trim()`)

  const guests = []
  for (let i = 1; i <= 3; i += 1) {
    const guest = await connectGuest(i)
    guest.ws.send(JSON.stringify({ type: 'join_room', code: roomCode, name: guest.name }))
    await waitFor(() => {
      const room = latestRoom(guest)
      return room?.seats.filter((seat) => !seat.isAI).length === i + 1 ? room : null
    }, 10000, `guest ${i} joined`)
    guests.push(guest)
  }

  for (const [index, guest] of guests.entries()) {
    guest.ws.send(JSON.stringify({ type: 'select_character', index: index + 2 }))
    guest.ws.send(JSON.stringify({ type: 'select_instrument_group', name: '初级泛用仪器组' }))
    await delay(120)
    guest.ws.send(JSON.stringify({ type: 'set_ready', ready: true }))
  }

  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.room-toolbar .btn-primary:not([disabled])'))`),
    20000,
    'host start enabled',
  )
  await cdp.evaluate(`document.querySelector('.room-toolbar .btn-primary:not([disabled])').click()`)
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.official-play'))`), 20000, 'playing')

  for (let round = 1; round <= 6; round += 1) {
    await waitFor(
      () => cdp.evaluate(`Boolean(
        document.querySelector('.settlement-overlay')
        || [...document.querySelectorAll('.official-bottom-right button')].some((button) => !button.disabled && button.textContent.trim() === '出价')
      )`),
      20000,
      `round ${round}`,
    )
    if (await cdp.evaluate(`Boolean(document.querySelector('.settlement-overlay'))`)) break
    await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('.official-bottom-right button')]
        .find((item) => !item.disabled && item.textContent.trim() === '出价')
      if (!button) return false
      button.click()
      return true
    })()`)
    await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.official-modal .bid-multiplier'))`), 8000, 'bid modal')
    await cdp.evaluate(`(() => {
      const keys = [...document.querySelectorAll('.official-modal .bid-key')]
      for (const digit of ['1', '0000']) {
        const key = keys.find((item) => item.textContent.trim() === digit)
        if (!key) return false
        key.click()
      }
      return true
    })()`)
    await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.bid-confirm:not([disabled])'))`), 8000, 'bid confirm')
    await cdp.evaluate(`document.querySelector('.bid-confirm').click()`)
    for (const guest of guests) guest.ws.send(JSON.stringify({ type: 'pass_round' }))
    await delay(900)
  }

  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.settlement-sell-panel'))`), 60000, 'winner sell panel')
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.settlement-sell-all:not([disabled])'))`), 12000, 'one-click sell enabled')
  const qualityOrder = await cdp.evaluate(`[...document.querySelectorAll('.settlement-quality-dot')].map((button) => button.dataset.quality)`)
  const qualityRank = { white: 0, green: 1, blue: 2, purple: 3, gold: 4, red: 5 }
  check(
    'settlement quality filters use six fixed qualities',
    qualityOrder.length > 1
      && !qualityOrder.includes('red_special')
      && qualityOrder.every((quality, index) => index === 0 || qualityRank[qualityOrder[index - 1]] <= qualityRank[quality]),
    JSON.stringify(qualityOrder),
  )
  const boardLayout = await cdp.evaluate(`(() => {
    const board = document.querySelector('.settlement-board')
    const overlay = document.querySelector('.settlement-overlay')
    const boardScroll = document.querySelector('.settlement-board-scroll')
    const main = document.querySelector('.settlement-main').getBoundingClientRect()
    const side = document.querySelector('.settlement-side').getBoundingClientRect()
    const footerLeft = document.querySelector('.settlement-footer-left').getBoundingClientRect()
    const footerRight = document.querySelector('.settlement-footer-right').getBoundingClientRect()
    return {
      mainLeft: main.left,
      mainTop: main.top,
      sideLeft: side.left,
      sideTop: side.top,
      sideWidth: side.width,
      boardWidth: board.getBoundingClientRect().width,
      overlayPosition: getComputedStyle(overlay).position,
      pageOverflowY: getComputedStyle(document.querySelector('.room-page')).overflowY,
      boardOverflowY: getComputedStyle(boardScroll).overflowY,
      footerLeftRight: footerLeft.right,
      footerRightLeft: footerRight.left,
      footerLeftTop: footerLeft.top,
      footerRightTop: footerRight.top,
    }
  })()`)
  check(
    'mobile settlement uses fixed two-column layout with board scrolling',
    boardLayout.sideLeft > boardLayout.mainLeft
      && Math.abs(boardLayout.sideTop - boardLayout.mainTop) <= 2
      && Math.abs(boardLayout.sideWidth - boardLayout.boardWidth) <= 1
      && boardLayout.overlayPosition === 'relative'
      && boardLayout.pageOverflowY === 'hidden'
      && boardLayout.boardOverflowY === 'auto',
    JSON.stringify(boardLayout),
  )
  check(
    'settlement footer is split by column',
    boardLayout.footerLeftRight <= boardLayout.footerRightLeft + 1
      && Math.abs(boardLayout.footerLeftTop - boardLayout.footerRightTop) <= 1,
    JSON.stringify(boardLayout),
  )
  await cdp.evaluate(`(() => {
    const tile = document.querySelector('.settlement-tile.selected')
    if (!tile) return false
    tile.click()
    return true
  })()`)
  await delay(200)
  const selectedStyle = await cdp.evaluate(`(() => {
    const tile = document.querySelector('.settlement-tile.selected')
    const mask = tile?.querySelector('.grid-collection-mask')
    const check = tile?.querySelector('.grid-collection-check')
    return {
      check: check?.textContent || '',
      mask: mask ? getComputedStyle(mask).backgroundColor : '',
      checkColor: check ? getComputedStyle(check).color : '',
    }
  })()`)
  check(
    'settlement selection uses centered check',
    selectedStyle.check.includes('✓')
      && selectedStyle.mask === 'rgba(0, 0, 0, 0)'
      && selectedStyle.checkColor === 'rgb(255, 95, 162)',
    JSON.stringify(selectedStyle),
  )
  const sellButton = await cdp.evaluate(`(() => {
    const button = document.querySelector('.settlement-sell-all')
    const rect = button.getBoundingClientRect()
    return {
      text: button.textContent.trim(),
      width: rect.width,
      height: rect.height,
      total: document.querySelectorAll('.settlement-tile').length,
      selected: document.querySelectorAll('.settlement-tile.selected').length,
    }
  })()`)
  check('winner settlement shows one-click sell', sellButton.text === '一键出售')
  check('one-click sell has large touch target', sellButton.width >= 84 && sellButton.height >= 38, JSON.stringify(sellButton))

  const before = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}settlement-winner-current.png`, Buffer.from(before.data, 'base64'))
  await cdp.evaluate(`document.querySelector('.settlement-sell-all').click()`)
  await delay(500)
  const remainingTiles = await cdp.evaluate(`document.querySelectorAll('.settlement-tile').length`)
  check(
    'one-click sell only removes selected tiles',
    remainingTiles === sellButton.total - sellButton.selected,
    `${sellButton.total} - ${sellButton.selected} = ${remainingTiles}`,
  )
  const after = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}settlement-winner-sold.png`, Buffer.from(after.data, 'base64'))

  await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.settlement-footer button')]
      .find((item) => item.textContent.trim() === '返回房间')
    if (!button) return false
    button.click()
    return true
  })()`)
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.settlement-return-wait'))`), 10000, 'host return acknowledgement')
  const guestsStillSeeSettlement = guests.every((guest) => latestRoom(guest)?.status === 'finished')
  check('one player return keeps other settlement screens open', guestsStillSeeSettlement)

  for (const guest of guests) guest.ws.send(JSON.stringify({ type: 'return_to_room' }))
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.waiting-layout'))`), 10000, 'room reset after all returns')
  check('room resets after every connected human returns', true)

  for (const guest of guests) guest.ws.close()
  cdp.close()
}

main().catch((error) => { console.error('SETTLEMENT WINNER ERROR:', error); process.exitCode = 1 }).finally(() => {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
