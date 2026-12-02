// 仓库多选出售验收：灌入 5 件测试藏品，勾选 2 件后出售，其余 3 件必须保留。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9362
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-warehouse-sell-${Date.now()}`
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
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (response.ok) return await response.json()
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
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (!message.id || !this.pending.has(message.id)) return
      const { resolve, reject } = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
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

const seed = {
  version: 2,
  player: {
    currency: 10_000_000,
    totalProfit: 0,
    bestSingleProfit: 0,
    inventory: [
      { uid: 'warehouse-test-1', itemId: 'item-001', name: '艺术画花原', quality: 'white', category: '古董', price: 241, shape: '1x2', w: 1, h: 2, cells: 2, obtainedAt: Date.now(), source: 'multiplayer' },
      { uid: 'warehouse-test-2', itemId: 'item-004', name: '澄蓝之贝', quality: 'white', category: '宝石', price: 356, shape: '2x2', w: 2, h: 2, cells: 4, obtainedAt: Date.now(), source: 'multiplayer' },
      { uid: 'warehouse-test-3', itemId: 'item-064', name: '手机', quality: 'blue', category: '科技', price: 8848, shape: '2x2', w: 2, h: 2, cells: 4, obtainedAt: Date.now(), source: 'multiplayer' },
      { uid: 'warehouse-test-4', itemId: 'item-091', name: '拈花小像', quality: 'purple', category: '古董', price: 18075, shape: '3x2', w: 3, h: 2, cells: 6, obtainedAt: Date.now(), source: 'multiplayer' },
      { uid: 'warehouse-test-5', itemId: 'item-141', name: '乔望尼金雕像', quality: 'gold', category: '古董', price: 100000, shape: '1x1', w: 1, h: 1, cells: 1, obtainedAt: Date.now(), source: 'multiplayer' },
      { uid: 'warehouse-test-6', itemId: 'item-196', name: '摇星', quality: 'red', category: '古董', price: 31618, shape: '2x2', w: 2, h: 2, cells: 4, obtainedAt: Date.now(), source: 'multiplayer' },
    ],
    exhibition: [
      { uid: 'warehouse-case-1', itemId: 'item-192', name: '古旧手提箱', quality: 'red', category: '古董', price: 577777, shape: '3x2', w: 3, h: 2, cells: 6, x: 0, y: 0, obtainedAt: Date.now(), source: 'single' },
      { uid: 'warehouse-case-2', itemId: 'item-196', name: '摇星', quality: 'red', category: '古董', price: 31618, shape: '2x2', w: 2, h: 2, cells: 4, x: 3, y: 0, obtainedAt: Date.now(), source: 'single' },
    ],
    wins: 0,
    games: 0,
    lowDailyCount: 0,
    lastLowDate: '',
    shells: 0,
    exhibitionClaimedAt: Date.now(),
    ownedInstrumentGroups: ['初级泛用仪器组'],
    lastCharacterIndex: null,
  },
  history: [],
  collectionBook: {},
  season: { cycleDays: 60, startAt: '2026-11-04', profitRank: [] },
}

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

  await cdp.send('Page.navigate', { url: `${BASE}?seed=${Date.now()}#/warehouse` })
  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.auth-gate') || document.querySelector('.warehouse-page'))`),
    30000,
    'warehouse entry',
  )
  await cdp.evaluate(`localStorage.setItem('gavel-real-save-v1', ${JSON.stringify(JSON.stringify(seed))})`)
  await cdp.send('Page.reload', { ignoreCache: true })
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.auth-gate'))`), 20000, 'warehouse authentication')
  await ensureLoggedIn(cdp, 'warehouse')
  await waitFor(() => cdp.evaluate(`document.querySelectorAll('.inv-tile').length === 6`), 20000, 'seeded inventory')
  await waitFor(() => cdp.evaluate(`document.querySelectorAll('.case-item').length === 2`), 10000, 'seeded exhibition')
  const zoomGuard = await cdp.evaluate(`({
    viewport: document.querySelector('meta[name="viewport"]')?.content || '',
    touchAction: getComputedStyle(document.documentElement).touchAction,
  })`)
  check(
    'mobile pinch zoom is globally disabled',
    zoomGuard.viewport.includes('user-scalable=no') && zoomGuard.viewport.includes('maximum-scale=1.0') && zoomGuard.touchAction.includes('pan-x'),
    JSON.stringify(zoomGuard),
  )
  const caseContent = await cdp.evaluate(`(() => {
    const item = document.querySelector('.case-item')
    return {
      hasName: Boolean(item.querySelector('.case-name')),
      hasPrice: Boolean(item.querySelector('.case-price')),
      hasSelected: Boolean(item.classList.contains('selected')),
      hasTakeButton: Boolean(item.querySelector('.case-take')),
    }
  })()`)
  check(
    'exhibition is icon-only, unselectable and has no take button',
    !caseContent.hasName && !caseContent.hasPrice && !caseContent.hasSelected && !caseContent.hasTakeButton,
    JSON.stringify(caseContent),
  )
  const layout = await cdp.evaluate(`(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width }
    }
    return {
      qualityDots: document.querySelectorAll('.warehouse-quality-chip').length,
      casePanel: box('.case-panel'),
      inventoryPanel: box('.inventory-panel'),
      sellPanel: box('.warehouse-sell-panel'),
    }
  })()`)
  check('sell panel has six quality dots', layout.qualityDots === 6, String(layout.qualityDots))
  check(
    'sell panel sits only under inventory',
    layout.sellPanel.left >= layout.inventoryPanel.left - 1
      && layout.sellPanel.right <= layout.inventoryPanel.right + 1
      && layout.casePanel.bottom >= layout.inventoryPanel.bottom,
    JSON.stringify(layout),
  )
  const pointerDrag = await cdp.evaluate(`(() => {
    const tile = document.querySelector('.inv-tile.touch-draggable')
    const grid = document.querySelector('.case-grid')
    if (!tile || !grid) return { ok: false }
    const tileRect = tile.getBoundingClientRect()
    const gridRect = grid.getBoundingClientRect()
    const startX = tileRect.left + tileRect.width / 2
    const startY = tileRect.top + tileRect.height / 2
    const endX = gridRect.left + gridRect.width * 0.6
    const endY = gridRect.top + gridRect.height * 0.25
    const base = { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true }
    tile.dispatchEvent(new PointerEvent('pointerdown', { ...base, clientX: startX, clientY: startY }))
    tile.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: endX, clientY: endY }))
    tile.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: endX, clientY: endY }))
    return { ok: true, beforeInventory: document.querySelectorAll('.inv-tile').length, beforeCase: document.querySelectorAll('.case-item').length }
  })()`)
  await delay(250)
  const pointerResult = await cdp.evaluate(`({
    inventory: document.querySelectorAll('.inv-tile').length,
    exhibition: document.querySelectorAll('.case-item').length,
  })`)
  check(
    'mobile pointer drag moves red inventory item into exhibition',
    pointerDrag.ok && pointerResult.inventory === pointerDrag.beforeInventory - 1 && pointerResult.exhibition === pointerDrag.beforeCase + 1,
    JSON.stringify({ pointerDrag, pointerResult }),
  )
  const returnDrag = await cdp.evaluate(`(async () => {
    const tile = document.querySelector('.case-item')
    const panel = document.querySelector('.inventory-panel')
    if (!tile || !panel) return { ok: false }
    const tileRect = tile.getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const startX = tileRect.left + tileRect.width / 2
    const startY = tileRect.top + tileRect.height / 2
    const endX = panelRect.left + panelRect.width / 2
    const endY = panelRect.top + panelRect.height / 2
    const base = { bubbles: true, cancelable: true, pointerId: 78, pointerType: 'touch', isPrimary: true }
    const beforeInventory = document.querySelectorAll('.inv-tile').length
    const beforeCase = document.querySelectorAll('.case-item').length
    tile.dispatchEvent(new PointerEvent('pointerdown', { ...base, clientX: startX, clientY: startY }))
    tile.dispatchEvent(new PointerEvent('pointermove', { ...base, clientX: endX, clientY: endY }))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const highlighted = panel.classList.contains('drop-target')
    tile.dispatchEvent(new PointerEvent('pointerup', { ...base, clientX: endX, clientY: endY }))
    return { ok: true, beforeInventory, beforeCase, highlighted }
  })()`)
  await delay(250)
  const returnResult = await cdp.evaluate(`({
    inventory: document.querySelectorAll('.inv-tile').length,
    exhibition: document.querySelectorAll('.case-item').length,
    highlighted: document.querySelector('.inventory-panel')?.classList.contains('drop-target') || false,
  })`)
  check(
    'dragging an exhibition item back to warehouse returns it to inventory',
    returnDrag.ok
      && returnDrag.highlighted
      && returnResult.inventory === returnDrag.beforeInventory + 1
      && returnResult.exhibition === returnDrag.beforeCase - 1
      && !returnResult.highlighted,
    JSON.stringify({ returnDrag, returnResult }),
  )

  await cdp.evaluate(`document.querySelector('.warehouse-quality-chip[data-quality="white"]').click()`)
  await delay(150)
  const clicked = await cdp.evaluate(`document.querySelectorAll('.inv-tile.selected').length`)
  check('warehouse supports multi-select', clicked === 2, `selected=${clicked}`)
  check('quality filter selects whole quality group', await cdp.evaluate(`Boolean(document.querySelector('.warehouse-quality-chip[data-quality="white"].active'))`))
  const selectedStyle = await cdp.evaluate(`(() => {
    const tile = document.querySelector('.inv-tile.selected')
    const mask = tile?.querySelector('.grid-collection-mask')
    const check = tile?.querySelector('.grid-collection-check')
    const tileRect = tile?.getBoundingClientRect()
    const checkRect = check?.getBoundingClientRect()
    return {
      check: check?.textContent || '',
      mask: mask ? getComputedStyle(mask).backgroundColor : '',
      checkColor: check ? getComputedStyle(check).color : '',
      centered: Boolean(tileRect && checkRect
        && Math.abs((tileRect.left + tileRect.width / 2) - (checkRect.left + checkRect.width / 2)) < 1
        && Math.abs((tileRect.top + tileRect.height / 2) - (checkRect.top + checkRect.height / 2)) < 1),
    }
  })()`)
  check(
    'warehouse selection uses centered check',
    selectedStyle.check.includes('✓')
      && selectedStyle.mask === 'rgba(0, 0, 0, 0)'
      && selectedStyle.checkColor === 'rgb(255, 95, 162)'
      && selectedStyle.centered,
    JSON.stringify(selectedStyle),
  )
  const action = await cdp.evaluate(`(() => {
    const button = document.querySelector('.warehouse-sell-btn')
    const rect = button.getBoundingClientRect()
    return {
      text: button.textContent.trim(),
      width: rect.width,
      height: rect.height,
      body: document.body.innerText,
      hasExhibitButton: [...document.querySelectorAll('button')].some((item) => item.textContent.trim() === '入展'),
    }
  })()`)
  check('selected summary is visible', action.body.includes('已选 2 件') && action.body.includes('总价值'))
  check('warehouse notice area is removed', !action.body.includes('可使用下方「出售」') && !action.body.includes('该品质不可入展'))
  check('warehouse has no exhibit button', action.hasExhibitButton === false)
  check(
    'warehouse sell button has large touch target',
    action.text === '出售' && action.width >= 71.5 && action.height >= 37.5,
    JSON.stringify(action),
  )

  const before = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-sell-current.png`, Buffer.from(before.data, 'base64'))
  await cdp.evaluate(`document.querySelector('.warehouse-sell-btn').click()`)
  await delay(400)
  const after = await cdp.evaluate(`document.querySelectorAll('.inv-tile').length`)
  check('warehouse sells only selected items', after === 4, `remaining=${after}`)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-sell-after.png`, Buffer.from(shot.data, 'base64'))
  cdp.close()
}

main().catch((error) => { console.error('WAREHOUSE SELL ERROR:', error); process.exitCode = 1 }).finally(() => {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
