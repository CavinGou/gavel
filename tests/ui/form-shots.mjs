// 局部截图：滚动到多人房间创建卡，确认表单控件不再呈原生样式。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9348
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-form`,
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
  throw new Error('no devtools')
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
  send(method, params = {}) { const id = ++this.seq; const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); this.ws.send(JSON.stringify({ id, method, params })); return p }
  async evaluate(expression) { const { result } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return result.value }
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/rooms` })
  await delay(2000)
  await cdp.evaluate('window.scrollTo(0, 420)')
  await delay(400)
  const shot1 = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}form-rooms-844.png`, Buffer.from(shot1.data, 'base64'))
  await cdp.evaluate('window.scrollTo(0, 0)')
  await cdp.send('Page.navigate', { url: `${BASE}#/venue` })
  await delay(1200)
  const shot2 = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}form-venue-844.png`, Buffer.from(shot2.data, 'base64'))
  console.log('done')
  cdp.close()
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => chrome.kill('SIGKILL'))
