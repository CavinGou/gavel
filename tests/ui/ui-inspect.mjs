// UI 巡检：在桌面横屏 1280×589 与手机横屏 844×390 下截图各页面，并列出仍使用原生外观的控件。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9346
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-inspect`
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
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

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })

  const pages = [
    ['home', '#/'],
    ['venue', '#/venue'],
    ['prepare', '#/prepare'],
    ['book', '#/book'],
    ['warehouse', '#/warehouse'],
    ['rooms', '#/rooms'],
  ]
  const viewports = [
    ['desk', 1280, 589],
    ['mland', 844, 390],
    ['mport', 390, 844],
  ]
  for (const [label, width, height] of viewports) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: label !== 'desk' })
    for (const [name, hash] of pages) {
      await cdp.send('Page.navigate', { url: `${BASE}${hash}` })
      await delay(1600)
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(`${OUT}inspect-${label}-${name}.png`, Buffer.from(shot.data, 'base64'))
      const info = await cdp.evaluate(`(() => {
        const native = []
        const describe = (el) => {
          const cs = getComputedStyle(el)
          return {
            tag: el.tagName.toLowerCase(),
            cls: el.className.toString().slice(0, 60),
            text: (el.textContent || '').trim().slice(0, 24),
            appearance: cs.appearance || cs.webkitAppearance,
            bg: cs.backgroundColor,
            border: cs.borderTopWidth + ' ' + cs.borderTopStyle,
            font: cs.fontFamily.slice(0, 30),
          }
        }
        for (const el of document.querySelectorAll('button, select, input, textarea')) {
          const cs = getComputedStyle(el)
          const nativeish = (cs.appearance && cs.appearance !== 'none') || cs.backgroundColor === 'rgb(239, 239, 239)' || cs.fontFamily.includes('Arial') || cs.borderTopStyle === 'outset'
          if (nativeish) native.push(describe(el))
        }
        return {
          title: document.title,
          scroll: { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight },
          native: native.slice(0, 20),
          buttons: document.querySelectorAll('button').length,
        }
      })()`)
      console.log(`[${label}-${name}] scroll=${info.scroll.sw}/${info.scroll.cw} x ${info.scroll.sh}/${info.scroll.ch} buttons=${info.buttons} native=${info.native.length}`)
      for (const item of info.native) console.log('   native:', JSON.stringify(item))
    }
  }
  cdp.close()
}

main()
  .catch((error) => {
    console.error('INSPECT ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
  })
