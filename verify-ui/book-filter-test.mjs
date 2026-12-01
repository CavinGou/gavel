// 图鉴筛选验收：品质/品类/尺寸均支持多选（维度内取并集，维度间取交集）
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORT = 9356
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/gavel/'
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')}profile-bookfilter`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore', windowsHide: true })

const results = []
const check = (id, ok, detail = '') => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`) }

async function main() {
  for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* wait */ } await delay(250) }
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0; const pending = new Map()
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { resolve } = pending.get(m.id); pending.delete(m.id); resolve(m.result) } })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) => { const i = ++id; const p = new Promise((r) => pending.set(i, { resolve: r })); ws.send(JSON.stringify({ id: i, method, params })); return p }
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result.value }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 589, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `${BASE}#/book` })
  await delay(2000)

  const clickText = (selector, text) => evaluate(`(() => { const el = [...document.querySelectorAll('${selector}')].find((e) => e.textContent.trim().includes('${text}')); if (el) el.click(); return Boolean(el) })()`)
  const clickTitle = (title) => evaluate(`(() => { const el = [...document.querySelectorAll('[title="${title}"]')].find((e) => e.closest('.book-filters')); if (el) el.click(); return Boolean(el) })()`)
  const itemCount = () => evaluate(`document.querySelectorAll('.book-item').length`)
  const activeCount = (selector) => evaluate(`document.querySelectorAll('${selector}.active').length`)

  const n0 = await itemCount()
  check('初始有藏品', n0 > 0, String(n0))

  await clickTitle('白色')
  const nWhite = await itemCount()
  const qActive1 = await activeCount('.quality-dot-btn')
  check('品质单选生效', nWhite > 0 && qActive1 === 1, `items=${nWhite}, active=${qActive1}`)

  await clickTitle('绿色')
  const nWhiteGreen = await itemCount()
  const qActive2 = await activeCount('.quality-dot-btn')
  check('品质多选（并集）', nWhiteGreen >= nWhite && qActive2 === 2, `items=${nWhiteGreen}, active=${qActive2}`)

  const sizeClick = (label) => evaluate(`(() => { const el = [...document.querySelectorAll('.size-cell')].find((e) => e.textContent.replace(/\\s+/g, ' ').includes('${label}')); if (el) el.click(); return Boolean(el) })()`)
  await sizeClick('2×1')
  const nSize1 = await itemCount()
  const sActive1 = await activeCount('.size-cell')
  check('尺寸单选生效', sActive1 === 1, `items=${nSize1}, active=${sActive1}`)

  await sizeClick('3×1')
  const nSize2 = await itemCount()
  const sActive2 = await activeCount('.size-cell')
  check('尺寸多选（并集）', nSize2 >= nSize1 && sActive2 === 2, `items=${nSize2}, active=${sActive2}`)

  await clickText('.chip', '古董')
  const cActive1 = await activeCount('.chip')
  await clickText('.chip', '宝石')
  const cActive2 = await activeCount('.chip')
  check('品类多选', cActive2 === 2, `active=${cActive2} (古玩=${cActive1})`)

  const resetBtn = await evaluate(`(() => { const el = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === '清空筛选'); if (el) el.click(); return Boolean(el) })()`)
  await delay(200)
  const nReset = await itemCount()
  check('清空筛选恢复全部', resetBtn && nReset === n0, `${nReset} vs ${n0}`)

  ws.close()
}

main().catch((e) => { console.error('BOOK FILTER TEST ERROR:', e); process.exitCode = 1 }).finally(() => {
  chrome.kill('SIGKILL')
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
})
