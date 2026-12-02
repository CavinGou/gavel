import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9355
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')}profile-bookinspect`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })
async function main() {
  for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* wait */ } await delay(250) }
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0; const pending = new Map()
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { resolve } = pending.get(m.id); pending.delete(m.id); resolve(m.result) } })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) => { const i = ++id; const p = new Promise((r) => pending.set(i, { resolve: r })); ws.send(JSON.stringify({ id: i, method, params })); return p }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `${BASE}#/book` })
  await delay(2000)
  const out = await send('Runtime.evaluate', { expression: `(() => {
    const card = document.querySelector('.book-item')
    const vis = card.querySelector('.item-visual')
    const img = vis.querySelector('img')
    const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } }
    const cs = (el) => { const c = getComputedStyle(el); return { pos: c.position, display: c.display, height: c.height, overflow: c.overflow, flex: c.flex } }
    return { card: r(card), vis: r(vis), img: r(img), visStyle: cs(vis), imgStyle: cs(img), cardStyle: cs(card) }
  })()`, returnByValue: true })
  console.log(JSON.stringify(out.result.value, null, 2))
  ws.close()
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => chrome.kill('SIGKILL'))
