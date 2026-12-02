// 主页账号 UI：注册 → 修改昵称 → 截图
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9361
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
mkdirSync(OUT, { recursive: true })
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}profile-account`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`) }

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (res.ok) return await res.json() } catch { /* wait */ }
    await delay(250)
  }
  throw new Error('chrome devtools endpoint did not start')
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
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 300))
    return result.value
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await cdp.evaluate(expression)) return
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

async function main() {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((item) => item.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable')
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Storage.clearDataForOrigin', { origin: ORIGIN, storageTypes: 'all' })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await waitFor(cdp, `Boolean(document.querySelector('.account-card'))`, 20000, 'account card')
  const username = `ui_${Date.now().toString(36)}`
  const filled = await cdp.evaluate(`(() => {
    const card = document.querySelector('.account-card')
    const tabs = [...card.querySelectorAll('.account-tabs button')]
    const reg = tabs.find((b) => b.textContent.trim() === '注册')
    if (!reg) return false
    reg.click()
    return true
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.account-card input[placeholder*="游戏昵称"]'))`, 10000, 'register form')
  await cdp.evaluate(`(() => {
    const card = document.querySelector('.account-card')
    const inputs = [...card.querySelectorAll('input')]
    const values = [${JSON.stringify(username)}, 'secret123', 'UI昵称']
    inputs.forEach((input, index) => {
      input.value = values[index] || ''
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const submit = [...card.querySelectorAll('button')].find((b) => b.textContent.includes('注册并登录'))
    submit?.click()
    return true
  })()`)
  try {
    await waitFor(cdp, `document.querySelector('.account-card')?.textContent.includes('我的账号')`, 15000, 'logged in')
  } catch (error) {
    const debug = await cdp.evaluate(`(() => ({
      text: document.querySelector('.account-card')?.innerText,
      inputs: [...document.querySelectorAll('.account-card input')].map((i) => i.value),
      error: document.querySelector('.error-banner')?.innerText || '',
      body: document.body.innerText.slice(0, 400),
    }))()`)
    console.log('ACCOUNT DEBUG', JSON.stringify(debug))
    throw error
  }
  check('register logs in from homepage', filled === true && (await cdp.evaluate(`document.querySelector('.account-card')?.textContent.includes('我的账号')`)))
  const renamed = await cdp.evaluate(`(() => {
    const card = document.querySelector('.account-card')
    const input = card.querySelector('.account-nick-row input')
    if (!input) return false
    input.value = '主页昵称'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const save = [...card.querySelectorAll('button')].find((b) => b.textContent.includes('保存昵称'))
    save?.click()
    return true
  })()`)
  await waitFor(cdp, `document.querySelector('.account-card')?.textContent.includes('主页昵称')`, 15000, 'renamed')
  check('nickname edited on homepage', renamed === true)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${OUT}home-account.png`, Buffer.from(shot.data, 'base64'))
  cdp.close()
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`)
  if (results.some((ok) => !ok)) process.exitCode = 1
}

main().catch((error) => { console.error('ACCOUNT UI ERROR:', error); process.exitCode = 1 }).finally(() => { try { chrome.kill() } catch { /* ignore */ } })
