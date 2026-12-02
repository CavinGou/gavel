// 「天黑了」单人浏览器验收：循环开珊瑚局直到遇到天黑了，验证他人出价被隐藏、只显示名次。
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9344
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const ORIGIN = new URL(BASE).origin
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile-dark`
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
    this.consoleErrors = []
    this.pageErrors = []
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300))
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.pageErrors.push(String(msg.params?.exceptionDetails?.text || 'exception').slice(0, 300))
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
    await delay(120)
  }
  throw new Error(`timeout: ${label}`)
}

const clickButton = (text) => `(() => {
  const btns = [...document.querySelectorAll('button')]
  const target = btns.find((b) => b.textContent.trim().includes(${JSON.stringify(text)}) && !b.disabled)
  if (!target) return false
  target.click()
  return true
})()`

async function startCoralGame(cdp) {
  await cdp.evaluate(`location.hash = '#/venue'`)
  await waitFor(cdp, `document.querySelectorAll('.venue-card').length >= 3`, 10000, 'venue cards')
  await cdp.evaluate(`(() => { document.querySelectorAll('.venue-card')[1].querySelector('button').click(); return true })()`)
  await waitFor(cdp, `location.hash.includes('/prepare')`, 10000, 'prepare')
  await waitFor(cdp, `document.querySelectorAll('.group-card').length >= 1`, 10000, 'groups')
  await cdp.evaluate(`(() => {
    const group = document.querySelectorAll('.group-card')[0]
    const btn = [...group.querySelectorAll('button')].find((b) => b.textContent.includes('选择') && !b.disabled)
    if (btn) btn.click()
    return Boolean(btn)
  })()`)
  await delay(200)
  await cdp.evaluate(clickButton('开始竞拍'))
  await waitFor(cdp, `location.hash.includes('/bidding')`, 12000, 'bidding')
  await delay(400)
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await cdp.send('Page.navigate', { url: `${BASE}#/` })
  await delay(2000)
  await cdp.evaluate(`(() => {
    const raw = localStorage.getItem('gavel-real-save-v1')
    const data = raw ? JSON.parse(raw) : { player: {} }
    data.player = { ...(data.player || {}), currency: 10000000 }
    localStorage.setItem('gavel-real-save-v1', JSON.stringify(data))
    return true
  })()`)
  await cdp.send('Page.reload')
  await delay(1500)

  let darkFound = false
  let analyzed = false
  let attempts = 0
  for (attempts = 1; attempts <= 60; attempts += 1) {
    await startCoralGame(cdp)
    const text = await cdp.evaluate('document.body.innerText')
    if (!text.includes('天黑了')) {
      await cdp.evaluate(`location.hash = '#/'`)
      await delay(250)
      continue
    }
    darkFound = true
    check('dark hint visible on bidding page', text.includes('无法看到其他玩家出价金额'))
    check('dark bidding no horizontal overflow', await cdp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
    await cdp.evaluate(`(() => {
      const input = document.querySelector('.bid-input')
      input.value = '500000'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await cdp.evaluate(clickButton('提交出价'))
    await delay(1200)
    const afterText = await cdp.evaluate('document.body.innerText')
    if (afterText.includes('查看结算')) {
      // 第 1 回合直接买断，继续寻找能进入下一回合的天黑了局
      await cdp.evaluate(`location.hash = '#/'`)
      await delay(250)
      continue
    }
    check('status bar hides highest bid', afterText.includes('不可见（天黑了）'), afterText.match(/上一回合最高价[\s\S]{0,40}/)?.[0] ?? '')
    check('seat list shows bid ranks', (afterText.match(/第\s*\d\s*高/g) ?? []).length >= 1, String((afterText.match(/第\s*\d\s*高/g) ?? []).length))
    check('own bid amount still visible', afterText.includes('500,000'))
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}single-dark-390.png`, Buffer.from(shot.data, 'base64'))
    check('next round started after dark resolution', Boolean(await cdp.evaluate(`document.querySelector('.bid-input') !== null`)))
    analyzed = true
    break
  }
  check('found 天黑了 game', darkFound, `attempts=${attempts}`)
  check('verified dark masking in a continued game', analyzed, '')
  if (!darkFound) {
    cdp.close()
    return
  }
  check('no console errors', cdp.consoleErrors.filter((line) => !line.includes('favicon')).length === 0, JSON.stringify(cdp.consoleErrors.slice(0, 2)))
  check('no page exceptions', cdp.pageErrors.length === 0, JSON.stringify(cdp.pageErrors.slice(0, 2)))
  cdp.close()
}

main()
  .catch((error) => {
    console.error('DARK E2E ERROR:', error)
    process.exitCode = 1
  })
  .finally(() => {
    chrome.kill('SIGKILL')
    const failed = results.filter((result) => !result.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    if (failed.length) process.exitCode = 1
  })
