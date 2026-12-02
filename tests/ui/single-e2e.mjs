// 单人真实数据版端到端验收（本地 vite preview）：会场 → 准备 → 竞拍 → 结算 → 存档
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9341
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-single`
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

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })

  await cdp.send('Page.navigate', { url: 'about:blank' })
  await delay(200)
  await cdp.send('Page.navigate', { url: `${BASE}#/venue` })
  await delay(2500)
  await waitFor(cdp, `document.querySelectorAll('.venue-card').length >= 3`, 12000, 'venue cards')
  const venueText = await cdp.evaluate('document.body.innerText')
  check('venue page renders 3 real venues', venueText.includes('海贝场') && venueText.includes('珊瑚场') && venueText.includes('真珠场'))
  check('venue page shows real box types', venueText.includes('包裹') || venueText.includes('保险箱'))
  const overflowVenue = await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')
  check('venue page no horizontal overflow (390px)', overflowVenue)

  // 选择海贝场（第一张卡）
  await cdp.evaluate(`(() => { const card = document.querySelectorAll('.venue-card')[0]; card.querySelector('button').click(); return true })()`)
  await waitFor(cdp, `location.hash.includes('/prepare')`, 10000, 'navigate to prepare')
  await waitFor(cdp, `document.querySelectorAll('.character-card').length >= 9`, 12000, 'character cards')
  const prepareText = await cdp.evaluate('document.body.innerText')
  check('prepare shows 9 characters', (prepareText.match(/技能/g) || []).length >= 9, '')
  check('prepare shows instrument groups', /仪器组/.test(prepareText))
  check('prepare no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))

  await cdp.evaluate(`(() => { document.querySelectorAll('.character-card')[1].click(); return true })()`)
  await delay(300)
  await cdp.evaluate(`(() => {
    const group = document.querySelectorAll('.group-card')[0]
    const btn = [...group.querySelectorAll('button')].find((b) => b.textContent.includes('选择') && !b.disabled)
    if (btn) btn.click()
    return Boolean(btn)
  })()`)
  await delay(300)
  const started = await cdp.evaluate(clickButton('开始竞拍'))
  check('start button clicked', started === true)
  await waitFor(cdp, `location.hash.includes('/bidding')`, 12000, 'navigate to bidding')
  await waitFor(cdp, `document.querySelector('.bid-input') !== null || document.body.innerText.includes('查看结算')`, 15000, 'bidding UI')
  const biddingText = await cdp.evaluate('document.body.innerText')
  check('bidding page shows grid + clue', biddingText.includes('箱子') && biddingText.includes('拍卖师情报'))
  check('bidding no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))

  // 逐回合出价（高报价以快速买断），直到出现结算按钮
  let roundCount = 0
  for (let guard = 0; guard < 12; guard += 1) {
    const state = await cdp.evaluate(`(() => ({
      hasInput: Boolean(document.querySelector('.bid-input')),
      finished: document.body.innerText.includes('查看结算'),
      roundText: document.body.innerText.match(/第\\s*(\\d)\\s*(?:\\/ 5)?\\s*回合/)?.[1] ?? null,
    }))()`)
    if (state.finished) break
    if (!state.hasInput) { await delay(300); continue }
    await cdp.evaluate(`(() => {
      const input = document.querySelector('.bid-input')
      input.value = String(400000)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    const clicked = await cdp.evaluate(clickButton('提交出价'))
    if (!clicked) { await delay(300); continue }
    roundCount += 1
    await delay(400)
  }
  const finished = await cdp.evaluate(`document.body.innerText.includes('查看结算')`)
  check('game finished via UI', finished === true, `rounds acted=${roundCount}`)
  const biddingAfter = await cdp.evaluate('document.body.innerText')
  check('result shows winner or void', biddingAfter.includes('成交') || biddingAfter.includes('作废'))

  await cdp.evaluate(clickButton('查看结算'))
  await waitFor(cdp, `location.hash.includes('/settlement')`, 12000, 'navigate to settlement')
  await delay(600)
  const settlementText = await cdp.evaluate('document.body.innerText')
  check('settlement page shows outcome', settlementText.includes('真实') || settlementText.includes('成交'))
  check('settlement no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
  const shot1 = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}single-settlement-390.png`, Buffer.from(shot1.data, 'base64'))

  const confirmClicked = await cdp.evaluate(clickButton('确认结算并返回主页'))
  check('settlement confirm clicked', confirmClicked === true)
  await waitFor(cdp, `location.hash === '#/' || location.hash === ''`, 12000, 'navigate home')
  await delay(800)

  const save = await cdp.evaluate(`(() => {
    const raw = localStorage.getItem('gavel-real-save-v1')
    if (!raw) return null
    const data = JSON.parse(raw)
    return {
      games: data.player.games,
      wins: data.player.wins,
      history: data.history.length,
      collection: Object.keys(data.collectionBook || {}).length,
      currency: data.player.currency,
    }
  })()`)
  check('real save persisted', Boolean(save), JSON.stringify(save))
  check('save games = 1', save?.games === 1, JSON.stringify(save))
  check('save history length 1', save?.history === 1, '')
  check('collection book unlocked items', (save?.collection ?? 0) > 0, `unlocked=${save?.collection}`)

  const homeText = await cdp.evaluate('document.body.innerText')
  check('home page shows new stats', homeText.includes('累计') || homeText.includes('资产'))
  check('home no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))

  // 仓库独立路由：首页进入，不再在首页展开列表
  const warehouseLinkClicked = await cdp.evaluate(`(() => {
    const link = document.querySelector('.asset-link')
    if (!link) return false
    link.click()
    return true
  })()`)
  check('home warehouse entry clicked', warehouseLinkClicked === true)
  await waitFor(cdp, `location.hash.includes('/warehouse')`, 10000, 'warehouse route')
  await delay(800)
  const warehouseText = await cdp.evaluate('document.body.innerText')
  check('warehouse route renders standalone page', warehouseText.includes('藏品仓库') && warehouseText.includes('仓库价值'))
  check('warehouse no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
  const shotWarehouse = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}single-warehouse-390.png`, Buffer.from(shotWarehouse.data, 'base64'))

  await cdp.send('Page.navigate', { url: `${BASE}#/book` })
  await delay(1500)
  const bookText = await cdp.evaluate('document.body.innerText')
  check('collection book shows progress', /\d+\s*\/\s*227/.test(bookText), '')
  const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}single-book-390.png`, Buffer.from(shot2.data, 'base64'))

  const relevantErrors = cdp.consoleErrors.filter((line) => !line.includes('favicon'))
  check('no console errors', relevantErrors.length === 0, JSON.stringify(relevantErrors.slice(0, 3)))
  check('no page exceptions', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors.slice(0, 3)))
  cdp.close()
}

main()
  .catch((error) => {
    console.error('SINGLE E2E ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
    const failed = results.filter((result) => !result.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    if (failed.length) process.exitCode = 1
  })
