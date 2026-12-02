// 手机横屏 817x375 全页面 + 弹窗审计截图
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9371
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const VIEWPORT_WIDTH = Number(process.env.VIEWPORT_WIDTH || 817)
const VIEWPORT_HEIGHT = Number(process.env.VIEWPORT_HEIGHT || 375)
const SAFE_INSETS = {
  top: Number(process.env.SAFE_INSET_TOP || 0),
  right: Number(process.env.SAFE_INSET_RIGHT || 0),
  bottom: Number(process.env.SAFE_INSET_BOTTOM || 0),
  left: Number(process.env.SAFE_INSET_LEFT || 0),
}
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-mobile-audit-${Date.now()}`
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
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 400))
    return result.value
  }
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try { if (await cdp.evaluate(expression)) return } catch { /* navigation */ }
    await delay(180)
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
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT_WIDTH,
    height: VIEWPORT_HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  })

  async function shot(name) {
    await delay(900)
    const data = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}${name}.png`, Buffer.from(data.data, 'base64'))
    console.log('SHOT', name)
  }
  async function goto(hash, readyExpression, label) {
    await cdp.send('Page.navigate', { url: `${BASE}?fresh=${Date.now()}${hash}` })
    await waitFor(cdp, readyExpression, 30000, label)
    await cdp.evaluate(`(() => {
      const root = document.documentElement
      root.style.setProperty('--safe-area-top', '${SAFE_INSETS.top}px')
      root.style.setProperty('--safe-area-right', '${SAFE_INSETS.right}px')
      root.style.setProperty('--safe-area-bottom', '${SAFE_INSETS.bottom}px')
      root.style.setProperty('--safe-area-left', '${SAFE_INSETS.left}px')
    })()`)
    if (Object.values(SAFE_INSETS).some((value) => value > 0)) {
      const frame = await cdp.evaluate(`(() => {
        const shell = document.querySelector('.app-shell')?.getBoundingClientRect()
        return shell ? { left: shell.left, top: shell.top, right: shell.right, bottom: shell.bottom } : null
      })()`)
      if (
        !frame
        || Math.abs(frame.left - SAFE_INSETS.left) > 1
        || Math.abs(frame.top - SAFE_INSETS.top) > 1
        || Math.abs(frame.right - (VIEWPORT_WIDTH - SAFE_INSETS.right)) > 1
        || Math.abs(frame.bottom - (VIEWPORT_HEIGHT - SAFE_INSETS.bottom)) > 1
      ) {
        throw new Error(`safe-area layout mismatch: ${JSON.stringify(frame)}`)
      }
    }
  }
  async function click(expression, label) {
    const ok = await cdp.evaluate(expression)
    if (!ok) throw new Error(`click failed: ${label}`)
  }

  // 1 主页
  await goto('#/', `Boolean(document.querySelector('.auth-gate') || document.querySelector('.home-page'))`, 'home')
  if (await cdp.evaluate(`Boolean(document.querySelector('.auth-gate'))`)) {
    await shot('mobile-auth')
    if (process.env.AUTH_ONLY === '1') {
      cdp.ws.close()
      return
    }
    await ensureLoggedIn(cdp, 'mobile')
  }
  await waitFor(cdp, `Boolean(document.querySelector('.home-page'))`, 15000, 'authenticated home')
  await shot('mobile-home')

  // 2 藏品图鉴
  await goto('#/book', `Boolean(document.querySelector('.book-page'))`, 'book')
  await shot('mobile-book')

  // 3 藏品仓库
  await goto('#/warehouse', `Boolean(document.querySelector('.warehouse-page'))`, 'warehouse')
  await shot('mobile-warehouse')

  // 4 会场大厅
  await goto('#/rooms', `Boolean(document.querySelector('.venue-create-btn:not([disabled])'))`, 'venues')
  await shot('mobile-venues')

  // 5 等待房
  await click(`(() => { const btn = document.querySelector('.venue-create-btn:not([disabled])'); if (!btn) return false; btn.click(); return true })()`, 'create room')
  await waitFor(cdp, `Boolean(document.querySelector('.waiting-layout'))`, 30000, 'waiting room')
  await waitFor(cdp, `document.querySelectorAll('.character-card').length > 0 && document.querySelectorAll('.instrument-row').length > 0`, 15000, 'waiting content')
  await shot('mobile-waiting')

  // 6 对局页
  await waitFor(cdp, `Boolean(document.querySelector('.room-toolbar .btn-primary:not([disabled])'))`, 15000, 'start enabled')
  await click(`(() => { const btn = document.querySelector('.room-toolbar .btn-primary:not([disabled])'); if (!btn) return false; btn.click(); return true })()`, 'start')
  await waitFor(cdp, `Boolean(document.querySelector('.official-play'))`, 30000, 'playing')
  await shot('mobile-playing')

  // 7 仪器弹窗
  await click(`(() => { const btn = [...document.querySelectorAll('.official-bottom .official-tool-btn')].find((el) => el.textContent.includes('仪器')); if (!btn || btn.disabled) return false; btn.click(); return true })()`, 'open instrument')
  await waitFor(cdp, `Boolean(document.querySelector('.official-modal-mask'))`, 10000, 'instrument modal')
  await shot('mobile-instrument-modal')
  await click(`(() => { const btn = [...document.querySelectorAll('.official-modal-mask .instrument-item')].find((el) => !el.disabled); if (!btn) return false; btn.click(); return true })()`, 'use instrument')
  await waitFor(cdp, `!document.querySelector('.official-modal-mask')`, 10000, 'instrument modal closes after use')
  await delay(400)
  await shot('mobile-playing-instrument')

  // 8 出价弹窗
  await click(`(() => { const btn = [...document.querySelectorAll('.official-bottom .btn-primary')].find((el) => el.textContent.includes('出价')); if (!btn || btn.disabled) return false; btn.click(); return true })()`, 'open bid')
  await waitFor(cdp, `Boolean(document.querySelector('.bid-modal'))`, 10000, 'bid modal')
  const bidLayout = await cdp.evaluate(`(() => {
    const modal = document.querySelector('.bid-modal').getBoundingClientRect()
    return {
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      modalLeft: modal.left,
      modalRight: modal.right,
      initialAmount: document.querySelector('.bid-modal .bid-amount')?.textContent?.trim() || '',
      confirmDisabled: Boolean(document.querySelector('.bid-modal .bid-confirm')?.disabled),
    }
  })()`)
  if (bidLayout.documentWidth > bidLayout.viewportWidth + 1 || bidLayout.modalLeft < 0 || bidLayout.modalRight > bidLayout.viewportWidth + 1) {
    throw new Error(`bid modal horizontal overflow: ${JSON.stringify(bidLayout)}`)
  }
  if (bidLayout.initialAmount !== '0' || !bidLayout.confirmDisabled) {
    throw new Error(`bid modal should start empty and disabled: ${JSON.stringify(bidLayout)}`)
  }
  await shot('mobile-bid-modal')

  // 9 打满 5 回合拿结算弹窗
  async function confirmBidIfOpen() {
    const hasModal = await cdp.evaluate(`Boolean(document.querySelector('.bid-modal'))`)
    if (!hasModal) return false
    const blocked = await cdp.evaluate(`Boolean(document.querySelector('.bid-modal .submitted-state, .bid-modal .spectate-box'))`)
    if (blocked) {
      await click(`(() => { const btn = document.querySelector('.bid-modal .modal-close'); if (btn) btn.click(); return true })()`, 'close blocked bid')
      return false
    }
    await click(`(() => { const btn = [...document.querySelectorAll('.bid-key')].find((el) => el.textContent.trim() === '1'); if (!btn) return false; btn.click(); return true })()`, 'digit 1')
    await click(`(() => { const btn = [...document.querySelectorAll('.bid-key')].find((el) => el.textContent.trim() === '0000'); if (!btn) return false; btn.click(); return true })()`, 'digit 0000')
    await click(`(() => { const btn = document.querySelector('.bid-modal .bid-confirm'); if (!btn || btn.disabled) return false; btn.click(); return true })()`, 'confirm bid')
    await delay(700)
    return true
  }

  await confirmBidIfOpen() // 第 1 回合：刚才打开的弹窗
  await waitFor(cdp, `Boolean(document.querySelector('.official-seat-bids-cover'))`, 12000, 'round reveal overlay')
  await shot('mobile-round-reveal')
  await waitFor(
    cdp,
    `!document.querySelector('.official-seat-bids-cover') || Boolean(document.querySelector('.settlement-overlay'))`,
    12000,
    'round reveal complete',
  )
  if (!await cdp.evaluate(`Boolean(document.querySelector('.settlement-overlay'))`)) {
    await waitFor(cdp, `Boolean(document.querySelector('.official-seat-round-use.has-instrument'))`, 8000, 'seat instrument icon')
    await click(`(() => { const btn = document.querySelector('.official-seat-round-use.has-instrument'); if (!btn) return false; btn.click(); return true })()`, 'open seat instrument effect')
    await waitFor(cdp, `Boolean(document.querySelector('.instrument-detail-modal'))`, 8000, 'instrument effect modal')
    const instrumentDetail = await cdp.evaluate(`(() => {
      const image = document.querySelector('.instrument-detail-card img')
      return {
        effect: document.querySelector('.instrument-detail-card p')?.textContent?.trim() || '',
        iconWidth: image?.getBoundingClientRect().width || 0,
        roundNumbers: document.querySelectorAll('.official-seat-round-no').length,
      }
    })()`)
    if (!instrumentDetail.effect || instrumentDetail.iconWidth < 30 || instrumentDetail.roundNumbers !== 0) {
      throw new Error(`instrument detail regression: ${JSON.stringify(instrumentDetail)}`)
    }
    await shot('mobile-instrument-detail')
    await click(`(() => { const btn = document.querySelector('.instrument-detail-modal .modal-close'); if (btn) btn.click(); return true })()`, 'close instrument effect')
  }
  for (let i = 0; i < 9; i += 1) {
    const finished = await cdp.evaluate(`Boolean(document.querySelector('.settlement-overlay'))`)
    if (finished) break
    const opened = await cdp.evaluate(`(() => { const btn = [...document.querySelectorAll('.official-bottom .btn-primary')].find((el) => el.textContent.includes('出价') && !el.disabled); if (!btn) return false; btn.click(); return true })()`)
    if (opened) {
      await waitFor(cdp, `Boolean(document.querySelector('.bid-modal'))`, 8000, 'bid modal next round')
      await confirmBidIfOpen()
    }
    await delay(900)
  }
  await waitFor(cdp, `Boolean(document.querySelector('.settlement-overlay'))`, 60000, 'settlement')
  await delay(1200)
  await shot('mobile-settlement')

  cdp.ws.close()
}

main().catch((error) => { console.error('MOBILE AUDIT ERROR:', error); process.exitCode = 1 }).finally(() => { try { chrome.kill() } catch { /* ignore */ } })
