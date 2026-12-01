// 竖屏横屏门禁验收：触屏竖屏显示「请横屏」，横屏恢复应用；桌面窄窗口不受影响。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9347
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-gate`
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

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })

  // 触屏 + 竖屏：应显示横屏提示，且应用隐藏
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(1800)
  const portrait = await cdp.evaluate(`(() => ({
    gate: getComputedStyle(document.querySelector('.rotate-gate')).display,
    app: getComputedStyle(document.querySelector('.app-shell')).display,
    gateText: document.querySelector('.rotate-gate')?.innerText ?? '',
    coarse: matchMedia('(pointer: coarse)').matches,
    portrait: matchMedia('(orientation: portrait)').matches,
  }))()`)
  check('touch portrait: gate visible', portrait.gate === 'flex' && portrait.app === 'none', JSON.stringify(portrait))
  check('touch portrait: headline text', portrait.gateText.includes('请横屏游玩') && portrait.gateText.includes('旋转设备'))
  const shotPortrait = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}rotate-gate-portrait-390.png`, Buffer.from(shotPortrait.data, 'base64'))

  // 触屏 + 横屏：应用恢复，提示消失
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true })
  await delay(900)
  const landscape = await cdp.evaluate(`(() => ({
    gate: getComputedStyle(document.querySelector('.rotate-gate')).display,
    app: getComputedStyle(document.querySelector('.app-shell')).display,
    portrait: matchMedia('(orientation: portrait)').matches,
  }))()`)
  check('touch landscape: gate hidden + app visible', landscape.gate === 'none' && landscape.app !== 'none', JSON.stringify(landscape))
  check('landscape has no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
  const shotLandscape = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}rotate-gate-landscape-844.png`, Buffer.from(shotLandscape.data, 'base64'))

  // 桌面（无触屏）窄窗口：不应被横屏门禁拦截
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
  await delay(700)
  const desktop = await cdp.evaluate(`(() => ({
    gate: getComputedStyle(document.querySelector('.rotate-gate')).display,
    app: getComputedStyle(document.querySelector('.app-shell')).display,
    coarse: matchMedia('(pointer: coarse)').matches,
  }))()`)
  check('desktop narrow window: no gate', desktop.gate === 'none' && desktop.app !== 'none' && desktop.coarse === false, JSON.stringify(desktop))
  cdp.close()
}

main()
  .catch((error) => {
    console.error('GATE E2E ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
    const failed = results.filter((result) => !result.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    if (failed.length) process.exitCode = 1
  })
