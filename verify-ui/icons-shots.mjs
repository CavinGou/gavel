// 藏品图标集成截图：图鉴 / 仓库 / ItemGrid 演示
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9350
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-icons`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-background-networking', 'about:blank',
], { stdio: 'ignore', windowsHide: true })

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch { /* not up */ }
    await delay(250)
  }
  throw new Error('devtools not up')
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
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: Number(process.env.SHOT_WIDTH || 1280), height: Number(process.env.SHOT_HEIGHT || 589), deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/book` })
  await delay(2000)
  const bookShots = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}book-icons-1280.png`, Buffer.from(bookShots.data, 'base64'))
  const imgCount = await cdp.evaluate(`document.querySelectorAll('.book-item img').length`)
  console.log('book item imgs:', imgCount)

  await cdp.send('Page.navigate', { url: `${BASE}#/demo/grid` })
  await delay(1500)
  const demoShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}grid-icons-1280.png`, Buffer.from(demoShot.data, 'base64'))
  const gridImgs = await cdp.evaluate(`document.querySelectorAll('.item-grid img').length`)
  console.log('grid imgs:', gridImgs)

  // 种子存档：给仓库放 3 件藏品（官方图标验证）
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(1200)
  await cdp.evaluate(`(() => {
    const items = [
      { uid:'seed-1', itemId:'item-001', name:'艺术画花原', quality:'white', category:'古董', price:241, shape:'1x2', w:1,h:2,cells:2, obtainedAt: Date.now() },
      { uid:'seed-2', itemId:'item-010', name:'测试藏品', quality:'gold', category:'宝石', price:62456, shape:'1x4', w:1,h:4,cells:4, obtainedAt: Date.now() },
      { uid:'seed-3', itemId:'item-223', name:'超级储存盘', quality:'red_special', category:'科技', price:5121024, shape:'2x1', w:2,h:1,cells:2, obtainedAt: Date.now() }
    ]
    const exhibition = [
      { uid:'exh-1', itemId:'item-212', name:'储蓄小呼', quality:'red', category:'日用', price:500001, shape:'5x5', w:5,h:5,cells:25, obtainedAt: Date.now(), x:0, y:0 },
      { uid:'exh-2', itemId:'item-192', name:'古老手提箱', quality:'red', category:'古董', price:577777, shape:'3x2', w:3,h:2,cells:6, obtainedAt: Date.now(), x:5, y:0 },
      { uid:'exh-3', itemId:'item-223', name:'超级储存盘', quality:'red_special', category:'科技', price:5121024, shape:'2x1', w:2,h:1,cells:2, obtainedAt: Date.now(), x:5, y:2 }
    ]
    const raw = localStorage.getItem('gavel-real-save-v1')
    const data = raw ? JSON.parse(raw) : { player: {} }
    data.player = { ...(data.player || {}), inventory: items, exhibition, shells: 0, exhibitionClaimedAt: Date.now() - 2 * 3600 * 1000 }
    localStorage.setItem('gavel-real-save-v1', JSON.stringify(data))
    return items.length + exhibition.length
  })()`)
  await cdp.send('Page.reload')
  await delay(800)
  await cdp.send('Page.navigate', { url: `${BASE}#/warehouse` })
  await delay(1800)
  const whShot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}warehouse-icons-${process.env.SHOT_WIDTH || 1280}${process.env.SHOT_SUFFIX || ''}.png`, Buffer.from(whShot.data, 'base64'))
  const whImgs = await cdp.evaluate(`document.querySelectorAll('.warehouse-page img').length`)
  console.log('warehouse imgs:', whImgs)
  cdp.close()
}

main().catch((error) => { console.error('ICONS SHOT ERROR:', error); process.exitCode = 1 }).finally(() => chrome.kill('SIGKILL'))
