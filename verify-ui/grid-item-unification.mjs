// 验证图鉴使用 book 图，箱子/仓库/结算格子统一使用 Grids 组件。
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9370
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const PROFILE = `${OUT}profile-grid-unification-${Date.now()}`
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

async function waitVersion() {
  for (let index = 0; index < 80; index += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (response.ok) return await response.json()
    } catch { /* wait */ }
    await delay(200)
  }
  throw new Error('Chrome DevTools did not start')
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
      this.ws.addEventListener('open', resolve)
      this.ws.addEventListener('error', () => reject(new Error('CDP socket error')))
    })
  }
  send(method, params = {}) {
    const id = ++this.seq
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.ws.send(JSON.stringify({ id, method, params }))
    return promise
  }
  async evaluate(expression) {
    const { result } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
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
    } catch { /* navigation */ }
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

async function navigate(cdp, hash, ready, label) {
  await cdp.send('Page.navigate', { url: `${BASE}?audit=${Date.now()}${hash}` })
  await waitFor(cdp, ready, 20000, label)
}

const save = {
  version: 2,
  player: {
    currency: 10_000_000,
    totalProfit: 0,
    bestSingleProfit: 0,
    inventory: [
      { uid: 'grid-inv-1', itemId: 'item-052', name: '断落的剑刃', quality: 'red', category: '古董', price: 3665, shape: '1x3', w: 1, h: 3, cells: 3, obtainedAt: Date.now(), source: 'single' },
      { uid: 'grid-inv-2', itemId: 'item-085', name: '涂鸦板', quality: 'blue', category: '异象', price: 3502, shape: '4x1', w: 4, h: 1, cells: 4, obtainedAt: Date.now(), source: 'single' },
    ],
    exhibition: [
      { uid: 'grid-case-1', itemId: 'item-192', name: '古旧手提箱', quality: 'red', category: '古董', price: 577777, shape: '3x2', w: 3, h: 2, cells: 6, x: 0, y: 0, obtainedAt: Date.now(), source: 'single' },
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
  season: { cycleDays: 60, startAt: '2026-11-05', profitRank: [] },
}

async function main() {
  await waitVersion()
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = pages.find((entry) => entry.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await navigate(cdp, '#/', `Boolean(document.querySelector('.auth-gate'))`, 'auth gate')
  await cdp.evaluate(`localStorage.setItem('gavel-real-save-v1', ${JSON.stringify(JSON.stringify(save))})`)
  await cdp.send('Page.reload', { ignoreCache: true })
  await waitFor(cdp, `Boolean(document.querySelector('.auth-gate'))`, 20000, 'reloaded save')
  await ensureLoggedIn(cdp, 'gridunify')

  await navigate(
    cdp,
    '#/book',
    `Boolean(document.querySelector('.book-item img')?.complete && document.querySelector('.book-item img')?.naturalWidth > 0)`,
    'collection book',
  )
  const book = await cdp.evaluate(`(() => {
    const image = document.querySelector('.book-item img')
    return { src: image?.getAttribute('src') || '', naturalWidth: image?.naturalWidth || 0 }
  })()`)
  check('collection book keeps original 256 artwork', book.src.includes('_book.webp') && book.naturalWidth > 0, JSON.stringify(book))

  await navigate(cdp, '#/demo/grid', `Boolean(document.querySelector('.item-grid .grid-collection-art'))`, 'auction grid demo')
  const board = await cdp.evaluate(`(() => {
    const tile = document.querySelector('.item-grid .tile.state-full')
    const image = tile?.querySelector('.grid-collection-art')
    const tileRect = tile?.getBoundingClientRect()
    const imageRect = image?.getBoundingClientRect()
    return {
      src: image?.getAttribute('src') || '',
      common: tile?.classList.contains('grid-collection-tile') || false,
      fill: tileRect && imageRect ? imageRect.width / tileRect.width : 0,
    }
  })()`)
  check('auction box uses the shared Grids tile', board.src.includes('_grid_v4.webp') && board.common, JSON.stringify(board))
  check('auction Grids artwork keeps 10% padding', board.fill >= 0.78 && board.fill <= 0.82, String(board.fill))
  const knownFlow = await cdp.evaluate(`(() => {
    const known = [...document.querySelectorAll('.item-grid .tile.state-glow, .item-grid .tile.state-full')]
    const tile = known.find((entry) => entry.classList.contains('known-flow'))
    const pseudo = tile ? getComputedStyle(tile, '::after') : null
    return {
      known: known.length,
      animated: known.filter((entry) => entry.classList.contains('known-flow')).length,
      animation: pseudo?.animationName || '',
      background: pseudo?.backgroundImage || '',
    }
  })()`)
  check(
    'outline+quality and full tiles use the white flowing border',
    knownFlow.known > 0
      && knownFlow.known === knownFlow.animated
      && knownFlow.animation.includes('known-border-flow')
      && knownFlow.background.includes('conic-gradient'),
    JSON.stringify(knownFlow),
  )

  await navigate(cdp, '#/warehouse', `Boolean(document.querySelector('.warehouse-page'))`, 'warehouse')
  await delay(600)
  const warehouse = await cdp.evaluate(`(() => {
    const counts = {
      inv: document.querySelectorAll('.inv-tile').length,
      cases: document.querySelectorAll('.case-item').length,
      body: document.body.innerText.slice(0, 180),
    }
    const inv = document.querySelector('.inv-tile')
    const caseTile = document.querySelector('.case-item')
    const invImage = inv?.querySelector('.grid-collection-art')
    const caseImage = caseTile?.querySelector('.grid-collection-art')
    const invRect = inv?.getBoundingClientRect()
    const invImageRect = invImage?.getBoundingClientRect()
    inv?.click()
    return {
      invSrc: invImage?.getAttribute('src') || '',
      caseSrc: caseImage?.getAttribute('src') || '',
      invCommon: inv?.classList.contains('grid-collection-tile') || false,
      caseCommon: caseTile?.classList.contains('grid-collection-tile') || false,
      fill: invRect && invImageRect ? invImageRect.width / invRect.width : 0,
      counts,
    }
  })()`)
  const graffiti = await cdp.evaluate(`(() => {
    const tile = [...document.querySelectorAll('.inv-tile')].find((entry) => (entry.getAttribute('title') || '').includes('涂鸦板'))
    const image = tile?.querySelector('.grid-collection-art')
    const tileRect = tile?.getBoundingClientRect()
    const imageRect = image?.getBoundingClientRect()
    return {
      src: image?.getAttribute('src') || '',
      objectFit: image ? getComputedStyle(image).objectFit : '',
      widthFill: tileRect && imageRect ? imageRect.width / tileRect.width : 0,
      heightFill: tileRect && imageRect ? imageRect.height / tileRect.height : 0,
    }
  })()`)
  await delay(200)
  const selection = await cdp.evaluate(`(() => {
    const tile = document.querySelector('.inv-tile.selected')
    const mask = tile?.querySelector('.grid-collection-mask')
    const check = tile?.querySelector('.grid-collection-check')
    const style = tile ? getComputedStyle(tile) : null
    const diamond = tile ? getComputedStyle(tile, '::before') : null
    return {
      visible: Boolean(check),
      mask: mask ? getComputedStyle(mask).backgroundColor : '',
      checkColor: check ? getComputedStyle(check).color : '',
      borderWidth: style?.borderTopWidth || '',
      borderColor: style?.borderTopColor || '',
      boxShadow: style?.boxShadow || '',
      background: diamond?.backgroundImage || '',
      clipPath: diamond?.clipPath || '',
    }
  })()`)
  check('warehouse inventory and exhibition share the Grids tile', warehouse.invSrc.includes('_grid_v4.webp') && warehouse.caseSrc.includes('_grid_v4.webp') && warehouse.invCommon && warehouse.caseCommon, JSON.stringify(warehouse))
  check('warehouse Grids artwork keeps 10% padding', warehouse.fill >= 0.74 && warehouse.fill <= 0.82, String(warehouse.fill))
  check(
    '4x1 graffiti board keeps 10% padding without stretching',
    graffiti.src.includes('_grid_v4.webp')
      && graffiti.objectFit === 'contain'
      && graffiti.widthFill >= 0.74 && graffiti.widthFill <= 0.82
      && graffiti.heightFill >= 0.74 && graffiti.heightFill <= 0.82,
    JSON.stringify(graffiti),
  )
  check(
    'warehouse item uses quality gradient, solid border and no glow',
    selection.borderWidth === '1px'
      && selection.borderColor === 'rgb(255, 52, 51)'
      && selection.boxShadow === 'none'
      && selection.background.includes('radial-gradient')
      && selection.background.includes('rgba(255, 52, 51, 0.3)')
      && selection.background.includes('rgba(255, 52, 51, 0.55)')
      && selection.clipPath === 'none',
    JSON.stringify(selection),
  )
  check(
    'warehouse selection has no mask and uses a pink check',
    selection.visible
      && selection.mask === 'rgba(0, 0, 0, 0)'
      && selection.checkColor === 'rgb(255, 95, 162)',
    JSON.stringify(selection),
  )

  cdp.close()
}

main().catch((error) => {
  console.error('GRID UNIFICATION ERROR:', error)
  process.exitCode = 1
}).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
