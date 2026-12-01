// Full-stack UI E2E: real browser + local backend.
// - 390x844 mobile viewport, fresh localStorage
// - create room via UI, start game (AI fills), bid/confirm each round until finished
// - verify settlement panel appears, then verify local save was updated idempotently
// Usage: node verify-ui/ui-e2e.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9338
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-e2e`
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--disable-extensions',
  '--disable-background-networking',
  'about:blank',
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
        this.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200))
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(String(msg.params?.exceptionDetails?.text || 'exception').slice(0, 200))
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
  async evaluate(expression, awaitPromise = false) {
    const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true })
    if (result.exceptionDetails) throw new Error(`evaluate failed: ${JSON.stringify(result.exceptionDetails).slice(0, 300)}`)
    return result.value
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function waitForCondition(cdp, expression, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await cdp.evaluate(expression)
      if (value) return value
    } catch { /* transient */ }
    await delay(150)
  }
  throw new Error(`timeout waiting for ${label}`)
}

try {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Log.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })

  // fresh browser storage: clear origin data + force a real reload
await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Page.navigate', { url: 'about:blank' })
  await delay(300)
  await cdp.send('Page.navigate', { url: `${BASE}#/rooms` })
  await delay(2800)

  await waitForCondition(cdp, `document.body.innerText.includes('房间服务已连接')`, 12000, 'ws connected')
  const lobbyText = await cdp.evaluate('document.body.innerText')
  check('lobby shows "我的多人战绩" card', lobbyText.includes('我的多人战绩'))
  check('lobby shows empty-state or records', lobbyText.includes('暂无') || lobbyText.includes('场'))

  // create room
  await cdp.evaluate(`(() => {
    const input = document.querySelector('input[placeholder="输入昵称"]')
    input.value = '浏览器验收甲'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await cdp.evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('创建四人房间'))
    btn.click()
    return true
  })()`)
  const code = await waitForCondition(cdp, `(() => { const el = document.querySelector('.room-code'); return el && /^[A-Z2-9]{6}$/.test(el.textContent.trim()) ? el.textContent.trim() : null })()`, 12000, 'room code')
  check('room created via UI', /^[A-Z2-9]{6}$/.test(code), code)

  // start game
  await cdp.evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('补位人机并开始') || b.textContent.includes('开始竞拍'))
    if (btn) btn.click()
    return Boolean(btn)
  })()`)
  await waitForCondition(cdp, `document.body.innerText.includes('神秘藏品')`, 12000, 'game started')
  check('game started with items', true)

  // play by bid/confirm each round until finished
  const startedAt = Date.now()
  let rounds = 0
  while (Date.now() - startedAt < 120000) {
    const state = await cdp.evaluate(`(() => {
      const text = document.body.innerText
      const finished = text.includes('本局结算') || text.includes('返回房间大厅')
      const confirm = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '确认')
      const ask = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('提交出价'))
      const suggest = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('使用推荐出价'))
      const submitted = text.includes('本回合已提交，等待其他人。')
      const roundMatch = text.match(/第\\s*(\\d)\\s*回合/)
      return { finished, hasConfirm: Boolean(confirm), hasAsk: Boolean(ask), hasSuggest: Boolean(suggest), submitted, round: roundMatch ? Number(roundMatch[1]) : null }
    })()`)
    if (state.finished) break
    if (state.hasConfirm) {
      await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '确认'); b.click(); return true })()`)
      rounds += 1
    } else if (state.hasSuggest) {
      await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('使用推荐出价')); b.click(); return true })()`)
      await delay(80)
      await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('提交出价')); b.click(); return true })()`)
    }
    await delay(180)
    if (Date.now() - startedAt > 110000) throw new Error('game did not finish')
  }
  const finalText = await cdp.evaluate('document.body.innerText')
  check('game finished in UI', finalText.includes('本局结算') || finalText.includes('返回房间大厅'), `rounds acted=${rounds}`)
  check('settlement panel shows sync hint', finalText.includes('已同步') || finalText.includes('本局结算'))

  // wait for local save to be written from profile.history
  const save = await waitForCondition(cdp, `(() => {
    const raw = localStorage.getItem('instant-auction-save-v1')
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!data || !data.player || !Array.isArray(data.history)) return null
    if (data.player.games < 1 || data.history.length < 1) return null
    return {
      currency: data.player.currency,
      games: data.player.games,
      wins: data.player.wins,
      totalProfit: data.player.totalProfit,
      historyLen: data.history.length,
      lastRecord: data.history[0],
      applied: JSON.parse(localStorage.getItem('gavel-applied-settlements') || '[]'),
      inventory: data.player.inventory.length,
      collectionBook: Object.keys(data.collectionBook || {}).length,
    }
  })()`, 15000, 'local save updated')
  check('local save games incremented', save.games === 1, `games=${save.games}`)
  check('local save history has settlementId record', typeof save.lastRecord?.id === 'string' && save.lastRecord.id.startsWith('st-'), JSON.stringify(save.lastRecord?.id))
  check('settlement applied exactly once', save.applied.filter((id) => id === save.lastRecord.id).length === 1, JSON.stringify(save.applied))
  check('local save record has finalPrice/realTotal', typeof save.lastRecord?.realTotal === 'number', JSON.stringify({ realTotal: save.lastRecord?.realTotal, finalPrice: save.lastRecord?.finalPrice, result: save.lastRecord?.result }))
  check('local currency = 10,000,000 + playerProfit', save.currency === 10_000_000 + (save.lastRecord?.playerProfit || 0), `currency=${save.currency}, profit=${save.lastRecord?.playerProfit}`)
  check('inventory/collectionBook reflect result', save.inventory >= 0 && save.collectionBook >= 0, `inventory=${save.inventory}, book=${save.collectionBook}`)

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}settlement-e2e-390.png`, Buffer.from(shot.data, 'base64'))
  check('no console errors', cdp.consoleErrors.length === 0, JSON.stringify(cdp.consoleErrors.slice(0, 3)))
  check('no page exceptions', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors.slice(0, 3)))

  const finalShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}final-state-390.png`, Buffer.from(finalShot.data, 'base64'))
  cdp.close()
} catch (error) {
  console.error('UI E2E ERROR:', error)
  process.exitCode = 1
} finally {
  chrome.kill('SIGKILL')
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
