// 生产多人完整流程验收：建房 → 选角/仪器 → 开始 → 仪器弹框 → 出价弹框 → 结算
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9358
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-mp`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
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
  close() {
    try { this.ws.close() } catch { /* ignore */ }
  }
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

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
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
  await ensureLoggedIn(cdp, 'multiplayer')
  const startingCurrency = await cdp.evaluate(`(() => {
    try {
      const save = JSON.parse(localStorage.getItem('gavel-real-save-v1') || '{}')
      const stored = Number(save.player?.currency)
      if (Number.isFinite(stored) && stored > 0) return stored
    } catch {
      // Fall back to the visible wallet below.
    }
    return Number((document.querySelector('.money-chip')?.textContent || '').replace(/\\D/g, '')) || 0
  })()`)
  await waitFor(
    cdp,
    `Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`,
    20000,
    'create button enabled',
  )
  check('lobby renders', await cdp.evaluate(`document.body.innerText.includes('创建房间')`))

  await cdp.evaluate(`(() => {
    const input = document.querySelector('.lobby-nick input')
    if (input) {
      input.value = 'E2E-玩家'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    return true
  })()`)
  await cdp.evaluate(`(() => { const b = document.querySelector('.venue-create-btn'); if (b) b.click(); return Boolean(b) })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.room-code'))`, 15000, 'waiting room')

  const daftielSelected = await cdp.evaluate(`(() => {
    const card = [...document.querySelectorAll('.character-card')]
      .find((item) => (item.getAttribute('title') || '').includes('达芙蒂尔'))
    if (!card) return false
    card.click()
    return true
  })()`)
  check('Daftiel character card can be selected', daftielSelected)
  await delay(300)
  const started = await waitFor(cdp, `(() => { const b = [...document.querySelectorAll('button')].find((x) => !x.disabled && (x.textContent.includes('补位 AI 并开始') || x.textContent.includes('开始竞拍'))); if (b) { b.click(); return true } return false })()`, 12000, 'start')
  check('room starts', started === true)
  await waitFor(cdp, `Boolean(document.querySelector('.item-grid'))`, 15000, 'playing')
  const daftielSkill = await waitFor(
    cdp,
    `[...document.querySelectorAll('.official-feed-row.skill')].find((row) => row.textContent.includes('总件数'))?.textContent || ''`,
    10000,
    'Daftiel skill feed',
  )
  check('Daftiel skill remains visible in the round info feed', daftielSkill.includes('千眼其一') && daftielSkill.includes('总件数'), daftielSkill)
  const feedOrder = await cdp.evaluate(`[...document.querySelectorAll('.official-feed-row')].map((row) => ({
    tag: row.querySelector('.official-feed-tag')?.textContent?.trim() || '',
    text: row.querySelector('.official-feed-text')?.textContent?.trim() || '',
    at: Number(row.getAttribute('data-at') || 0),
  }))`)
  check(
    'round info follows chronological appearance order',
    feedOrder.length >= 2 && feedOrder.every((entry, index) => index === 0 || entry.at >= feedOrder[index - 1].at),
    JSON.stringify(feedOrder),
  )
  await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.official-bottom-right button')]
      .find((entry) => !entry.disabled && entry.textContent.trim() === '出价')
    if (button) button.click()
    return Boolean(button)
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.bid-modal'))`, 5000, 'zero bid modal')
  const zeroBidClicked = await cdp.evaluate(`(() => {
    const zero = [...document.querySelectorAll('.bid-key')].find((entry) => entry.textContent.trim() === '0')
    if (!zero) return false
    zero.click()
    return true
  })()`)
  await delay(100)
  const zeroBidUsable = await cdp.evaluate(`(() => {
    const amount = document.querySelector('.bid-amount')?.textContent?.trim() || ''
    const confirm = document.querySelector('.bid-confirm')
    return amount === '0' && Boolean(confirm) && !confirm.disabled
  })()`)
  check('zero is a valid bid instead of pass', zeroBidClicked && zeroBidUsable)
  await cdp.evaluate(`document.querySelector('.official-modal .modal-close')?.click()`)
  const valuationBefore = await cdp.evaluate(`Number((document.querySelector('.official-library-top .gold')?.textContent || '').replace(/\\D/g, ''))`)

  await cdp.evaluate(`(() => {
    const scroll = document.querySelector('.official-info-scroll')
    if (!scroll) return false
    scroll.style.height = '52px'
    scroll.style.maxHeight = '52px'
    scroll.scrollTop = 0
    return true
  })()`)
  await cdp.evaluate(`(() => { const b = document.querySelector('.official-tool-btn'); if (b) b.click(); return true })()`)
  await delay(300)
  const usedInstrument = await cdp.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('.official-modal .instrument-item')].filter((x) => !x.disabled)
    const b = buttons.find((x) => x.textContent.includes('微型鉴定仪器')) ?? buttons[0]
    if (!b) return false
    b.click()
    return true
  })()`)
  await delay(500)
  check('instrument modal use', usedInstrument === true)
  const infoScrollState = await waitFor(cdp, `(() => {
    const scroll = document.querySelector('.official-info-scroll')
    if (!scroll) return false
    const state = {
      top: scroll.scrollTop,
      clientHeight: scroll.clientHeight,
      scrollHeight: scroll.scrollHeight,
    }
    return state.scrollHeight > state.clientHeight
      && state.top + state.clientHeight >= state.scrollHeight - 3
      ? state
      : false
  })()`, 5000, 'info feed scrolled to bottom')
  check(
    'round info scrolls to the newest entry',
    Boolean(infoScrollState),
    JSON.stringify(infoScrollState),
  )
  await cdp.evaluate(`(() => {
    const scroll = document.querySelector('.official-info-scroll')
    if (!scroll) return
    scroll.style.height = ''
    scroll.style.maxHeight = ''
  })()`)
  const itemImagesLoaded = await waitFor(cdp, `(() => {
    const images = [...document.querySelectorAll('.item-grid .tile.state-full img')]
    return images.length > 0 && images.some((image) => image.complete && image.naturalWidth > 0)
  })()`, 5000, 'full item image')
  check('auction full item shows official image', itemImagesLoaded === true)
  const valuationAfter = await cdp.evaluate(`Number((document.querySelector('.official-library-top .gold')?.textContent || '').replace(/\\D/g, ''))`)
  check('instrument reveal increases collection valuation', valuationAfter > valuationBefore, `${valuationBefore} -> ${valuationAfter}`)
  await cdp.evaluate(`(() => { const b = document.querySelector('.official-modal .modal-close'); if (b) b.click(); return true })()`)

  let rounds = 0
  let multiplierChecked = false
  for (let guard = 0; guard < 40; guard += 1) {
    const done = await cdp.evaluate(`document.body.innerText.includes('竞拍结束') || Boolean(document.querySelector('.settlement-overlay'))`)
    if (done) break
    const opened = await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('.official-bottom-right button')].find((x) => !x.disabled && x.textContent.trim() === '出价'); if (!b) return false; b.click(); return true })()`)
    if (!opened) { await delay(300); continue }
    await delay(250)
    if (!multiplierChecked) {
      const multiplierReady = await cdp.evaluate(`(() => {
        const keys = [...document.querySelectorAll('.official-modal .bid-key')]
        for (const digit of ['1', '0000']) {
          const key = keys.find((x) => x.textContent.trim() === digit)
          if (!key) return false
          key.click()
        }
        const multiply = document.querySelector('.official-modal .bid-multiplier')
        if (!multiply || multiply.disabled) return false
        multiply.click()
        multiply.click()
        return !multiply.disabled
      })()`)
      await delay(100)
      const afterTwoClicks = await cdp.evaluate(`Number((document.querySelector('.bid-amount')?.textContent || '').replace(/\\D/g, ''))`)
      await cdp.evaluate(`(() => { document.querySelector('.official-modal .bid-multiplier')?.click(); return true })()`)
      await delay(100)
      const afterThreeClicks = await cdp.evaluate(`Number((document.querySelector('.bid-amount')?.textContent || '').replace(/\\D/g, ''))`)
      const multiplierStillEnabled = await cdp.evaluate(`Boolean(document.querySelector('.official-modal .bid-multiplier:not([disabled])'))`)
      check(
        'multiplier applies to current amount repeatedly',
        multiplierReady && afterTwoClicks === 40_000 && afterThreeClicks === 80_000 && multiplierStillEnabled,
        JSON.stringify({ afterTwoClicks, afterThreeClicks, multiplierStillEnabled }),
      )
      multiplierChecked = true
      const confirmMultiplied = await cdp.evaluate(`(() => {
        const b = [...document.querySelectorAll('.official-modal button')].find((x) => !x.disabled && x.textContent.trim() === '确认出价')
        if (!b) return false
        b.click()
        return true
      })()`)
      if (confirmMultiplied) rounds += 1
      await delay(700)
      continue
    }
    const submitted = await cdp.evaluate(`(() => {
      const keys = [...document.querySelectorAll('.official-modal .bid-key')]
      for (const digit of ['1', '0000', '0']) {
        const key = keys.find((x) => x.textContent.trim() === digit)
        if (!key) return false
        key.click()
      }
      const b = [...document.querySelectorAll('.official-modal button')].find((x) => !x.disabled && x.textContent.trim() === '确认出价')
      if (!b) return false
      b.click()
      return true
    })()`)
    if (submitted) rounds += 1
    await delay(700)
  }
  check('bid via modal submitted', rounds > 0, `rounds=${rounds}`)
  await waitFor(cdp, `Boolean(document.querySelector('.settlement-overlay'))`, 60000, 'settlement')
  const settlement = await cdp.evaluate(`document.body.innerText`)
  check('settlement shows result', settlement.includes('本局结算') || settlement.includes('成交') || settlement.includes('流拍'))
  await waitFor(cdp, `Boolean(document.querySelector('.settlement-tile'))`, 10000, 'settlement items')
  const isSeller = await cdp.evaluate(`Boolean(document.querySelector('.settlement-sell-panel'))`)
  await delay(1200)
  const walletAfterSettlement = await cdp.evaluate(`(() => {
    const save = JSON.parse(localStorage.getItem('gavel-real-save-v1') || '{}')
    const finalPrice = Number((document.querySelectorAll('.settlement-stat b')[0]?.textContent || '').replace(/\\D/g, '')) || 0
    const reward = Number((document.querySelector('.settlement-reward b')?.textContent || '').replace(/\\D/g, '')) || 0
    return { currency: Number(save.player?.currency) || 0, finalPrice, reward }
  })()`)
  const expectedWallet = isSeller
    ? startingCurrency - walletAfterSettlement.finalPrice
    : startingCurrency + walletAfterSettlement.reward
  check(
    'settlement changes wallet by hammer payment or dividend, not profit',
    walletAfterSettlement.currency === expectedWallet,
    JSON.stringify({ startingCurrency, expectedWallet, ...walletAfterSettlement, isSeller }),
  )
  if (isSeller) {
    const selected = await cdp.evaluate(`(() => {
      const tile = document.querySelector('.settlement-tile.selectable')
      if (!tile) return false
      tile.click()
      return true
    })()`)
    await delay(250)
    check('winner can select settlement item', selected === true && (await cdp.evaluate(`Boolean(document.querySelector('.settlement-tile.selected'))`)))
    await waitFor(cdp, `Boolean(document.querySelector('.settlement-sell-actions button:not([disabled])'))`, 10000, 'settlement applied')
    const sellAllReady = await cdp.evaluate(`(() => {
      const btn = document.querySelector('.settlement-sell-all')
      return Boolean(btn && !btn.disabled && btn.getBoundingClientRect().height >= 32)
    })()`)
    check('winner sees large one-click sell button', sellAllReady)
    const sold = await cdp.evaluate(`(() => {
      const btn = document.querySelector('.settlement-sell-all')
      if (!btn || btn.disabled) return false
      btn.click()
      return true
    })()`)
    await delay(500)
    check('winner can sell selected settlement items', sold === true)
  } else {
    check('non-winner sees winner settlement collection', (await cdp.evaluate(`document.querySelectorAll('.settlement-tile').length`)) > 0)
    check('non-winner has no settlement selection', (await cdp.evaluate(`document.querySelectorAll('.settlement-tile.selected').length`)) === 0)
  }
  const returned = await cdp.evaluate(`(() => {
    const b = [...document.querySelectorAll('.settlement-footer button')].find((x) => x.textContent.trim() === '返回房间')
    if (!b) return false
    b.click()
    return true
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.waiting-layout'))`, 10000, 'back to room preparation')
  const backText = await cdp.evaluate('document.body.innerText')
  const backReady = await cdp.evaluate(`Boolean(document.querySelector('.room-code') && document.querySelector('.waiting-layout') && document.querySelectorAll('.character-card').length > 0 && document.querySelectorAll('.instrument-row').length > 0)`)
  check('return goes to room preparation (not create lobby)', returned === true && backReady)
  const refill = await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.instrument-row .instrument-row-action')]
      .find((item) => !item.disabled && item.textContent.includes('补全'))
    if (!button) return false
    button.click()
    return true
  })()`)
  if (refill) {
    await waitFor(cdp, `document.body.innerText.includes('已补全「')`, 10000, 'instrument refill')
  }
  check('owned instrument group can refill from preparation', refill === true)

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}mp-final.png`, Buffer.from(shot.data, 'base64'))
  cdp.close()
}

main().catch((error) => { console.error('MP E2E ERROR:', error); process.exitCode = 1 }).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
