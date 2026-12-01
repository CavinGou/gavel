// Headless Chrome (CDP) smoke test for the live Gavel site:
// - desktop + 390x844 mobile viewport horizontal-overflow check
// - console errors / page exceptions / failed requests
// - hash-route deep link (#/rooms) rendering
// Usage: node ui-smoke.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9337
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const PROFILE = `${OUT}profile`
mkdirSync(OUT, { recursive: true })

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--hide-scrollbars',
  '--disable-extensions',
  '--disable-background-networking',
  'about:blank',
], { stdio: 'ignore' })

async function waitVersion() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch { /* not up yet */ }
    await delay(250)
  }
  throw new Error('chrome devtools endpoint did not start')
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.seq = 0
    this.pending = new Map()
    this.handlers = []
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      } else if (msg.method) {
        for (const h of this.handlers) h(msg)
      }
    })
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', (e) => reject(new Error(`ws error ${e?.message || ''}`)))
    })
  }
  send(method, params = {}) {
    const id = ++this.seq
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.ws.send(JSON.stringify({ id, method, params }))
    return p
  }
  on(fn) { this.handlers.push(fn) }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function probe(cdp, url, { width, height, mobile }) {
  const errors = []
  const failed = []
  const handler = (msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${msg.params?.exceptionDetails?.text || 'unknown'}`)
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      errors.push(`console.error: ${(msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`)
    } else if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
      errors.push(`log: ${msg.params.entry.text}`.slice(0, 300))
    } else if (msg.method === 'Network.loadingFailed') {
      failed.push(`${msg.params?.errorText} ${msg.params?.blockedReason || ''}`.trim())
    }
  }
  cdp.on(handler)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Log.enable')
  await cdp.send('Network.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: mobile ? 2 : 1, mobile,
  })
  await cdp.send('Page.navigate', { url })
  await delay(3500)
  const { result } = await cdp.send('Runtime.evaluate', {
    expression: `JSON.stringify((() => {
      const doc = document.documentElement
      const app = document.querySelector('#app')
      const links = [...document.querySelectorAll('a')].map((a) => (a.textContent || '').trim()).filter(Boolean)
      const overflowEls = [...document.querySelectorAll('body *')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 })
        .slice(0, 8)
        .map((el) => el.tagName + '.' + String(el.className || '').split(' ')[0] + '@' + Math.round(el.getBoundingClientRect().right))
      return {
        url: location.href,
        title: document.title,
        lang: document.documentElement.lang,
        viewport: window.innerWidth + 'x' + window.innerHeight,
        docScrollWidth: doc.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        horizontalOverflow: doc.scrollWidth > window.innerWidth + 1,
        overflowEls,
        appHtmlLength: app ? app.innerHTML.length : 0,
        navLinks: links.slice(0, 8),
        h1: document.querySelector('h1')?.textContent?.trim() || null,
        bodyTextSample: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 260),
      }
    })())`,
    returnByValue: true,
  })
  cdp.handlers = cdp.handlers.filter((h) => h !== handler)
  const metrics = JSON.parse(result.value)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const name = `${mobile ? 'mobile-390x844' : 'desktop-1280x800'}-${(new URL(url).hash || '#home').replace(/[^a-z0-9]+/gi, '_')}.png`
  writeFileSync(`${OUT}${name}`, Buffer.from(shot.data, 'base64'))
  return { metrics, errors, failed, screenshot: `${OUT}${name}` }
}

try {
  await waitVersion()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  const report = { ranAt: new Date().toISOString(), checks: [] }
  const cases = [
    { url: `${BASE}#/rooms`, width: 390, height: 844, mobile: true, label: 'mobile rooms' },
    { url: `${BASE}#/`, width: 390, height: 844, mobile: true, label: 'mobile home' },
    { url: `${BASE}#/`, width: 1280, height: 800, mobile: false, label: 'desktop home' },
    { url: `${BASE}#/rooms`, width: 1280, height: 800, mobile: false, label: 'desktop rooms' },
  ]
  for (const c of cases) {
    const out = await probe(cdp, c.url, c)
    report.checks.push({ label: c.label, ...out })
    console.log(`\n=== ${c.label} (${out.metrics.viewport}) ===`)
    console.log(JSON.stringify(out.metrics, null, 2))
    console.log('errors:', out.errors.length ? out.errors : 'none')
    console.log('failedRequests:', out.failed.length ? out.failed : 'none')
    console.log('screenshot:', out.screenshot)
  }
  writeFileSync(`${OUT}report.json`, JSON.stringify(report, null, 2))
  cdp.close()
} catch (err) {
  console.error('SMOKE TEST ERROR:', err)
  process.exitCode = 1
} finally {
  chrome.kill('SIGKILL')
}
