// 强制登录验收：未登录拦截、注册登录、按钮尺寸和登录后路由。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { ensureLoggedIn } from './ensure-login.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9364
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const WS_URL = `${ORIGIN.replace(/^http/, 'ws')}/gavel-ws`
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-auth-${Date.now()}`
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

async function guestRoomRejection() {
  const ws = new WebSocket(WS_URL)
  const messages = []
  ws.addEventListener('message', (event) => messages.push(JSON.parse(event.data)))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: 'guest-auth-check', name: '未登录验收' }))
  await waitFor(() => messages.find((message) => message.type === 'welcome'), 8000, 'guest welcome')
  ws.send(JSON.stringify({ type: 'create_room', name: '未登录验收', venueId: 'shell' }))
  const error = await waitFor(() => messages.find((message) => message.type === 'error'), 8000, 'guest rejection')
  ws.close()
  return error.message
}

async function main() {
  const guestError = await guestRoomRejection()
  check('server rejects guest room creation', guestError.includes('请先登录账号'), guestError)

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
  await cdp.send('Page.navigate', { url: `${BASE}?auth=${Date.now()}` })
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.auth-gate'))`), 30000, 'auth gate')

  const authState = await cdp.evaluate(`(() => {
    const tab = document.querySelector('.account-tabs button')
    const submit = document.querySelector('.account-submit')
    return {
      hasNav: Boolean(document.querySelector('.navlinks')),
      guestText: document.body.innerText.includes('游客'),
      tabHeight: tab?.getBoundingClientRect().height || 0,
      submitHeight: submit?.getBoundingClientRect().height || 0,
      tabBackground: tab ? getComputedStyle(tab).backgroundColor : '',
    }
  })()`)
  check('unauthenticated users cannot access app navigation', !authState.hasNav, JSON.stringify(authState))
  check('guest UI is removed', authState.guestText === false)
  check(
    'login controls use themed large buttons',
    authState.tabHeight >= 34 && authState.submitHeight >= 38 && authState.tabBackground !== 'rgba(0, 0, 0, 0)',
    JSON.stringify(authState),
  )
  const before = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}auth-login-screen.png`, Buffer.from(before.data, 'base64'))

  await ensureLoggedIn(cdp, 'authcheck')
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.navlinks') && document.querySelector('.home-page'))`), 20000, 'logged-in home')
  check('registration unlocks the application', true)

  await cdp.evaluate(`document.querySelector('a[href="#/warehouse"]')?.click()`)
  await waitFor(() => cdp.evaluate(`Boolean(document.querySelector('.warehouse-page'))`), 15000, 'authenticated warehouse')
  check('authenticated route navigation works', true)
  const after = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}auth-logged-in.png`, Buffer.from(after.data, 'base64'))
  cdp.close()
}

main().catch((error) => { console.error('AUTH E2E ERROR:', error); process.exitCode = 1 }).finally(() => {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
  const failed = results.filter((result) => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
