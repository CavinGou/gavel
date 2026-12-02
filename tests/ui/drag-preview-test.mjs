// 拖拽占位验收：拖动库存藏品到展柜时，高亮应按 w×h 显示占位格。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9354
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-drag`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`) }

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (res.ok) return await res.json() } catch { /* not up */ }
    await delay(250)
  }
  throw new Error('devtools not up')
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
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function mouseDrag(cdp, start, end, hold = false) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y })
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: start.x,
    y: start.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  for (let step = 1; step <= 12; step += 1) {
    const progress = step / 12
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: start.x + (end.x - start.x) * progress,
      y: start.y + (end.y - start.y) * progress,
      button: 'left',
      buttons: 1,
    })
    await delay(20)
  }
  await delay(120)
  if (hold) return
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: end.x,
    y: end.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  })
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open(); await cdp.send('Page.enable'); await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 589, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(1500)
  await ensureLoggedIn(cdp, 'drag')
  await cdp.evaluate(`(() => {
    const inventory = [
      { uid:'inv-1', itemId:'item-001', name:'艺术画花原', quality:'white', category:'古董', price:241, shape:'1x2', w:1,h:2,cells:2, obtainedAt: Date.now() },
      { uid:'inv-2', itemId:'item-192', name:'古老手提箱', quality:'red', category:'古董', price:577777, shape:'3x2', w:3,h:2,cells:6, obtainedAt: Date.now() },
      { uid:'inv-3', itemId:'item-193', name:'旧式怀表', quality:'red', category:'古董', price:188888, shape:'1x1', w:1,h:1,cells:1, obtainedAt: Date.now() }
    ]
    const raw = localStorage.getItem('gavel-real-save-v1')
    const data = raw ? JSON.parse(raw) : { player: {} }
    data.player = { ...(data.player || {}), inventory, exhibition: [] }
    localStorage.setItem('gavel-real-save-v1', JSON.stringify(data))
    return true
  })()`)
  await cdp.send('Page.reload'); await delay(700)
  await cdp.send('Page.navigate', { url: `${BASE}#/warehouse` })
  await delay(1800)
  const startState = await cdp.evaluate(`(() => {
    const tile = [...document.querySelectorAll('.inv-tile')].find((el) => (el.getAttribute('title') || '').includes('3×2'))
    if (!tile) return { ok: false }
    const tileRect = tile.getBoundingClientRect()
    const grid = document.querySelector('.case-grid')
    const rect = grid.getBoundingClientRect()
    return {
      ok: true,
      title: tile.getAttribute('title'),
      start: { x: tileRect.left + tileRect.width / 2, y: tileRect.top + tileRect.height / 2 },
      end: {
        x: rect.left + (rect.width / 15) * 2 + rect.width / 30,
        y: rect.top + (rect.height / 8) * 1 + rect.height / 16,
      },
    }
  })()`)
  check('PC mouse drag starts on 3x2 inventory tile', startState.ok === true, startState.title ?? '')
  await mouseDrag(cdp, startState.start, startState.end, true)
  const state = await cdp.evaluate(`(() => ({
    hot: document.querySelectorAll('.case-cell.cell-hot').length,
    valid: document.querySelectorAll('.case-cell.cell-hot:not(.cell-invalid)').length,
    ghost: document.querySelectorAll('.warehouse-drag-ghost').length,
  }))()`)
  check('hover preview shows 6 cells (3x2)', state.hot === 6, JSON.stringify(state))
  check('hover preview marks placement as valid', state.valid === 6, JSON.stringify(state))
  check('dragged item follows the pointer preview', state.ghost === 1, JSON.stringify(state))
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-drag-preview.png`, Buffer.from(shot.data, 'base64'))
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: startState.end.x,
    y: startState.end.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  })
  await delay(250)
  const dropped = await cdp.evaluate(`document.querySelectorAll('.case-item').length`)
  check('PC mouse drop places the dragged item into exhibition', dropped === 1, String(dropped))

  const moveState = await cdp.evaluate(`(() => {
    const caseItem = document.querySelector('.case-item')
    const grid = document.querySelector('.case-grid')
    if (!caseItem || !grid) return { ok: false }
    const itemRect = caseItem.getBoundingClientRect()
    const gridRect = grid.getBoundingClientRect()
    return {
      ok: true,
      start: { x: itemRect.left + itemRect.width / 2, y: itemRect.top + itemRect.height / 2 },
      end: {
        x: gridRect.left + (gridRect.width / 15) * 9.5,
        y: gridRect.top + (gridRect.height / 8) * 3.5,
      },
    }
  })()`)
  await mouseDrag(cdp, moveState.start, moveState.end)
  await delay(250)
  const moved = await cdp.evaluate(`(() => {
    const item = document.querySelector('.case-item')
    const grid = document.querySelector('.case-grid')
    if (!item || !grid) return null
    const itemRect = item.getBoundingClientRect()
    const gridRect = grid.getBoundingClientRect()
    return {
      x: Math.round(((itemRect.left - gridRect.left) / gridRect.width) * 15),
      y: Math.round(((itemRect.top - gridRect.top) / gridRect.height) * 8),
    }
  })()`)
  check('PC mouse drag moves an exhibited item', moveState.ok && moved?.x === 9 && moved?.y === 3, JSON.stringify(moved))

  await cdp.evaluate(`(() => {
    const tile = [...document.querySelectorAll('.inv-tile')].find((el) => (el.getAttribute('title') || '').includes('1×1'))
    const grid = document.querySelector('.case-grid')
    if (!tile || !grid) return false
    const tileRect = tile.getBoundingClientRect()
    const gridRect = grid.getBoundingClientRect()
    const startX = tileRect.left + tileRect.width / 2
    const startY = tileRect.top + tileRect.height / 2
    const endX = gridRect.left + (gridRect.width / 15) * 14.5
    const endY = gridRect.top + (gridRect.height / 8) * 7.5
    const options = { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 17, isPrimary: true }
    tile.dispatchEvent(new PointerEvent('pointerdown', { ...options, clientX: startX, clientY: startY }))
    tile.dispatchEvent(new PointerEvent('pointermove', { ...options, clientX: endX, clientY: endY }))
    return true
  })()`)
  await delay(250)
  const touchHover = await cdp.evaluate(`(() => ({
    ghost: document.querySelectorAll('.warehouse-drag-ghost').length,
    hot: document.querySelectorAll('.case-cell.cell-hot').length,
    valid: document.querySelectorAll('.case-cell.cell-hot:not(.cell-invalid)').length,
  }))()`)
  check('touch drag shows follower and highlighted target', touchHover.ghost === 1 && touchHover.hot === 1 && touchHover.valid === 1, JSON.stringify(touchHover))
  await cdp.evaluate(`(() => {
    const tile = [...document.querySelectorAll('.inv-tile')].find((el) => (el.getAttribute('title') || '').includes('1×1'))
    const grid = document.querySelector('.case-grid')
    if (!tile || !grid) return false
    const gridRect = grid.getBoundingClientRect()
    tile.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      pointerId: 17,
      isPrimary: true,
      clientX: gridRect.left + (gridRect.width / 15) * 14.5,
      clientY: gridRect.top + (gridRect.height / 8) * 7.5,
    }))
    return true
  })()`)
  await delay(250)
  const touchDropped = await cdp.evaluate(`document.querySelectorAll('.case-item').length`)
  check('touch drop places item in exhibition', touchDropped === 2, String(touchDropped))
  cdp.close()
}

main().catch((error) => { console.error('DRAG TEST ERROR:', error); process.exitCode = 1 }).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
