// 当前 UI 各页面截图（桌面横屏 1280×589），用于接管后统一检查。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9351
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-state`,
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
  const width = Number(process.env.SHOT_WIDTH || 1280)
  const height = Number(process.env.SHOT_HEIGHT || 589)
  const suffix = process.env.SHOT_SUFFIX || ''
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 })

  const pages = [
    ['home', '#/'],
    ['venue', '#/venue'],
    ['prepare', '#/prepare?venue=shell'],
    ['book', '#/book'],
    ['warehouse', '#/warehouse'],
    ['rooms', '#/rooms'],
    ['demo', '#/demo/grid'],
  ]
  for (const [name, hash] of pages) {
    await cdp.send('Page.navigate', { url: `${BASE}${hash}` })
    await delay(1600)
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}state-${name}${suffix}.png`, Buffer.from(shot.data, 'base64'))
    const info = await cdp.evaluate(`(() => {
      const el = document.querySelector('.hud-page')
      return {
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight,
        pageScroll: el ? el.scrollHeight + '/' + el.clientHeight : null,
        top: (() => { const t = document.querySelector('.topbar'); return t ? Math.round(t.getBoundingClientRect().height) : 0 })(),
        head: (() => { const h = document.querySelector('.hud-head'); return h ? Math.round(h.getBoundingClientRect().height) : 0 })(),
        native: [...document.querySelectorAll('button,select,input,textarea')].filter((e) => {
          const cs = getComputedStyle(e)
          return cs.fontFamily.includes('Arial') || (e.tagName === 'SELECT' && cs.appearance !== 'none')
        }).length,
        imgs: document.querySelectorAll('img').length,
      }
    })()`)
    console.log(name, JSON.stringify(info))
  }
  cdp.close()
}

main().catch((error) => { console.error('STATE SHOTS ERROR:', error); process.exitCode = 1 }).finally(() => chrome.kill('SIGKILL'))
