// 管理后台独立审计：真实接口 + 独立管理包 + 登录/导航/补偿 + 桌面/移动截图。
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createPasswordMaterial, createStorage } from '../gavel-server/database.mjs'
import REAL_GAME_DATA from '../gavel-server/real-game-data.mjs'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const APP_PORT = 4175
const ASSET_PORT = 4176
const API_PORT = 18132
const DEBUG_PORT = 9368
const BASE = `http://127.0.0.1:${APP_PORT}/admin/admin.html`
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const APP_DIR = new URL('../instant-auction/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const OUT = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const TEST_IMAGE = join(APP_DIR, 'public', 'icons', 'pwa-192.png')
const DATA_DIR = mkdtempSync(join(tmpdir(), 'gavel-admin-ui-'))
const PROFILE_DIR = join(OUT, `profile-admin-audit-${Date.now()}`)
const ADMIN_USERNAME = 'admin_audit'
const ADMIN_PASSWORD = 'admin-audit-password-123'
let serverProcess = null
let previewProcess = null
let assetPreviewProcess = null
let chromeProcess = null
let roomClient = null

mkdirSync(OUT, { recursive: true })

function makeItem(def, index, zone = 'inventory') {
  return {
    uid: `admin-ui-${zone}-${index}-${def.id}`,
    itemId: def.id,
    name: def.name,
    quality: def.quality,
    category: def.category,
    price: def.price,
    shape: def.shape,
    w: def.w,
    h: def.h,
    cells: def.w * def.h,
    obtainedAt: Date.now() - index * 86_400_000,
    source: 'multiplayer',
    ...(zone === 'exhibition' ? { x: index * 2, y: 0 } : {}),
  }
}

function seedData() {
  const storage = createStorage({ dataDir: DATA_DIR })
  const timestamp = Date.now()
  const admin = storage.bootstrapAdmin({
    username: ADMIN_USERNAME,
    password: ADMIN_PASSWORD,
    displayName: '审计管理员',
  })
  const accounts = []
  const profiles = []
  const names = ['海风收藏家', '蓝调买手', '赤金鉴藏', '高塔观察员', '远岸新人']
  for (let index = 0; index < names.length; index += 1) {
    const playerId = `acc-admin-ui-${index + 1}`
    const sharedSettlement = index < 2
    const gameIndex = sharedSettlement ? 0 : index
    const isWinner = sharedSettlement ? index === 0 : index % 2 === 0
    const settlementId = `st-ADMT${gameIndex + 1}-${timestamp - gameIndex * 10_000}`
    const roomCode = `ADMT${gameIndex + 1}`
    const finalPrice = 1_500_000 + gameIndex * 100_000
    const realTotal = 1_800_000 + gameIndex * 120_000
    const profit = isWinner ? 300_000 + gameIndex * 20_000 : sharedSettlement ? 30_000 : 0
    const dividend = !isWinner && sharedSettlement ? 30_000 : 0
    const material = createPasswordMaterial(`unused-password-${index}`)
    accounts.push({
      username: `collector_${index + 1}`,
      nickname: names[index],
      playerId,
      ...material,
      token: `token-${index}-${timestamp}`,
      createdAt: timestamp - index * 3_600_000,
      lastLoginAt: timestamp - index * 120_000,
    })
    const inventory = REAL_GAME_DATA.ITEMS
      .slice(index * 8, index * 8 + 18)
      .map((item, itemIndex) => makeItem(item, itemIndex + index * 10))
    let exhibitionX = 0
    const exhibition = inventory.slice(0, index % 3).map((item) => {
      const placed = {
        ...item,
        uid: `exhibition-${item.uid}`,
        x: exhibitionX,
        y: 0,
      }
      exhibitionX += Math.max(1, item.w)
      return placed
    })
    profiles.push({
      playerId,
      name: names[index],
      createdAt: timestamp - index * 7_200_000,
      updatedAt: timestamp - index * 60_000,
      currency: 10_000_000 + index * 1_250_000,
      stats: {
        games: 8 + index,
        wins: 2 + index,
        totalProfit: 420_000 + index * 180_000,
        bestProfit: 210_000 + index * 80_000,
      },
      history: [{
        settlementId,
        roomCode,
        venueId: 'shell',
        venueName: '贝壳会场',
        boxType: '精品箱',
        finishedAt: timestamp - gameIndex * 10_000,
        round: 2 + index % 3,
        isWinner,
        finalPrice,
        realTotal,
        profit,
        dividend,
        items: isWinner ? inventory.slice(0, 3).map((item) => ({
          name: item.name,
          quality: item.quality,
          qualityLabel: item.quality,
          price: item.price,
        })) : [],
      }],
      ownedInstrumentGroups: ['初级泛用仪器组'],
      instrumentInventory: { '初级泛用仪器组': ['微型品鉴仪器'] },
      warehouse: {
        initialized: true,
        revision: 4 + index,
        updatedAt: timestamp - index * 60_000,
        inventory,
        exhibition,
        collectionBook: Object.fromEntries(inventory.slice(0, 8).map((item) => [item.itemId, {
          itemId: item.itemId,
          name: item.name,
          quality: item.quality,
          category: item.category,
          price: item.price,
          unlockedAt: item.obtainedAt,
          count: 1,
        }])),
        exhibitionPendingShells: 0,
        exhibitionCycleStartedAt: timestamp - 600_000,
        exhibitionCycleRatePerHour: 12,
        exhibitionNextRatePerHour: 12,
      },
    })
  }
  storage.importLegacyAccounts(accounts)
  storage.saveProfiles(profiles)
  storage.createAnnouncement({
    title: '版本维护公告',
    body: '今晚 23:00 进行例行维护，预计持续 10 分钟。',
    level: 'warning',
    status: 'published',
    startsAt: timestamp - 3_600_000,
    endsAt: timestamp + 86_400_000,
    admin,
  })
  storage.createRelease({
    channel: 'apk',
    version: '1.0.1',
    status: 'published',
    url: 'https://pmq.cavingou.top/app/jike-luochui-1.0.1.apk',
    checksum: 'sha256:demo',
    notes: '修复对局与仓库问题。',
    mandatory: false,
    admin,
  })
  storage.close()
}

function startProcesses() {
  serverProcess = spawn(process.execPath, ['server.mjs'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(API_PORT),
      GAVEL_DATA_DIR: DATA_DIR,
      GAVEL_LOG_DIR: join(DATA_DIR, 'logs'),
      GAVEL_REQUIRE_ACCOUNT: '0',
      GAVEL_LLM_API_KEY: '',
      GAVEL_LLM_BASE_URL: 'http://127.0.0.1:1',
      GAVEL_ADMIN_COOKIE_SECURE: '0',
    },
    stdio: 'ignore',
    windowsHide: true,
  })
  previewProcess = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--config',
    'vite.admin.config.ts',
    '--host',
    '127.0.0.1',
    '--port',
    String(APP_PORT),
    '--strictPort',
  ], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      GAVEL_ADMIN_API_TARGET: `http://127.0.0.1:${API_PORT}`,
      GAVEL_PLAYER_ASSET_TARGET: `http://127.0.0.1:${ASSET_PORT}`,
    },
    stdio: 'ignore',
    windowsHide: true,
  })
  assetPreviewProcess = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(ASSET_PORT),
    '--strictPort',
    '--outDir',
    'dist-pmq',
  ], {
    cwd: APP_DIR,
    stdio: 'ignore',
    windowsHide: true,
  })
}

async function stopProcesses() {
  for (const child of [assetPreviewProcess, previewProcess, serverProcess]) {
    if (!child || child.exitCode !== null) continue
    child.kill()
    for (let index = 0; index < 20 && child.exitCode === null; index += 1) await delay(100)
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

async function waitHttp(url, timeoutMs = 20_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Process is still starting.
    }
    await delay(150)
  }
  throw new Error(`timeout waiting for ${url}`)
}

function connectRoomClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${API_PORT}/gavel-ws`)
    const context = { ws, messages: [], playerId: 'acc-admin-ui-3', name: '赤金鉴藏' }
    const timeout = setTimeout(() => reject(new Error('room socket timeout')), 12_000)
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({
        type: 'hello',
        playerId: context.playerId,
        name: context.name,
        currency: 12_500_000,
      }))
    })
    ws.addEventListener('error', () => {
      clearTimeout(timeout)
      reject(new Error('room socket failed'))
    })
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      context.messages.push(message)
      if (message.type === 'welcome') {
        clearTimeout(timeout)
        resolve(context)
      }
    })
  })
}

async function waitRoomState(context, predicate, label) {
  const started = Date.now()
  while (Date.now() - started < 15_000) {
    const state = [...context.messages].reverse().find((message) => message.type === 'room_state')?.room
    if (state && predicate(state)) return state
    await delay(100)
  }
  throw new Error(`timeout: ${label}`)
}

async function createAuditRoom() {
  const context = await connectRoomClient()
  const send = (payload) => context.ws.send(JSON.stringify(payload))
  send({ type: 'create_room', name: context.name, venueId: 'shell' })
  const waiting = await waitRoomState(context, (room) => room.status === 'waiting', 'audit room created')
  send({ type: 'select_character', index: 1 })
  send({ type: 'select_instrument_group', name: '初级泛用仪器组' })
  await delay(120)
  send({ type: 'start_room' })
  const playing = await waitRoomState(context, (room) => room.status === 'playing', 'audit room playing')
  if (playing.code !== waiting.code) throw new Error('audit room code changed')
  return context
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.sequence = 0
    this.pending = new Map()
    this.exceptions = []
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(message.params?.exceptionDetails?.text || 'runtime exception')
      }
      if (!message.id || !this.pending.has(message.id)) return
      const { resolve, reject } = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
    })
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', () => reject(new Error('chrome websocket failed')), { once: true })
    })
  }

  send(method, params = {}) {
    const id = ++this.sequence
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.ws.send(JSON.stringify({ id, method, params }))
    return promise
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 500))
    return result.result.value
  }
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await cdp.evaluate(expression)
      if (value) return value
    } catch {
      // Navigation can temporarily destroy the execution context.
    }
    await delay(160)
  }
  throw new Error(`timeout: ${label}`)
}

async function screenshot(cdp, name) {
  await delay(650)
  const data = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data.data, 'base64'))
}

async function clickNav(cdp, label) {
  const clicked = await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.admin-nav-button')]
      .find((entry) => entry.textContent.includes(${JSON.stringify(label)}))
    if (!button) return false
    button.click()
    return true
  })()`)
  if (!clicked) throw new Error(`nav not found: ${label}`)
  await delay(400)
}

async function assertNoOverflow(cdp, label) {
  const metrics = await cdp.evaluate(`(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }))()`)
  if (metrics.scrollWidth > metrics.width + 1 || metrics.bodyScrollWidth > metrics.width + 1) {
    throw new Error(`${label} horizontal overflow: ${JSON.stringify(metrics)}`)
  }
  return metrics
}

async function main() {
  seedData()
  startProcesses()
  await Promise.all([
    waitHttp(`http://127.0.0.1:${API_PORT}/health`),
    waitHttp(BASE),
    waitHttp(`http://127.0.0.1:${ASSET_PORT}/`),
  ])

  chromeProcess = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--hide-scrollbars',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true })

  await waitHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`)
  const pages = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()
  const page = pages.find((entry) => entry.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Network.enable')
  await cdp.send('DOM.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await cdp.send('Page.navigate', { url: BASE })
  await waitFor(cdp, `Boolean(document.querySelector('.login-panel'))`, 20_000, 'admin login page')
  await assertNoOverflow(cdp, 'admin login desktop')
  await screenshot(cdp, 'admin-login-1440x900')

  await cdp.evaluate(`(() => {
    const set = (selector, value) => {
      const input = document.querySelector(selector)
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set('#admin-username', ${JSON.stringify(ADMIN_USERNAME)})
    set('#admin-password', ${JSON.stringify(ADMIN_PASSWORD)})
    document.querySelector('.login-form').requestSubmit()
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.admin-shell'))`, 20_000, 'admin authenticated shell')
  await waitFor(cdp, `document.querySelectorAll('.stat-card').length >= 8`, 15_000, 'dashboard cards')
  await assertNoOverflow(cdp, 'admin dashboard desktop')
  await screenshot(cdp, 'admin-dashboard-1440x900')

  await clickNav(cdp, '用户与资产')
  await waitFor(cdp, `document.querySelectorAll('.data-table tbody tr').length >= 5`, 15_000, 'admin users table')
  const userTableHeaders = await cdp.evaluate(`Array.from(document.querySelectorAll('.user-asset-table th')).map((cell) => cell.textContent.replace(/\\s+/g, ''))`)
  if (userTableHeaders.join('|') !== '玩家|账号状态|余额|仓库价值|展柜价值|战绩参与/中/赚/亏|最近在线') {
    throw new Error(`unexpected user table headers: ${JSON.stringify(userTableHeaders)}`)
  }
  await cdp.evaluate(`document.querySelectorAll('.data-table tbody tr')[2].click()`)
  await waitFor(cdp, `Boolean(document.querySelector('.drawer-panel .tabs'))`, 15_000, 'admin user detail')
  await waitFor(cdp, `document.querySelectorAll('.admin-inventory-card').length > 0`, 10_000, 'warehouse cards')
  await waitFor(
    cdp,
    `Boolean(Array.from(document.querySelectorAll('.admin-inventory-card img')).find((image) => image.complete && image.naturalWidth > 0))`,
    15_000,
    'warehouse images',
  )
  await waitFor(
    cdp,
    `Boolean(document.querySelector('.admin-item-board .admin-item-board-tile img'))`,
    10_000,
    'exhibition board tiles',
  )
  await assertNoOverflow(cdp, 'admin users desktop')
  await screenshot(cdp, 'admin-users-1440x900')
  await cdp.evaluate(`(() => {
    const drawer = document.querySelector('.drawer-panel')
    const warehouse = document.querySelectorAll('.admin-warehouse-section')[1]
    if (drawer && warehouse) drawer.scrollTop = Math.max(0, warehouse.offsetTop - 72)
  })()`)
  await delay(250)
  await screenshot(cdp, 'admin-users-warehouse-1440x900')

  await cdp.evaluate(`(() => {
    const input = document.querySelector('#currency-delta')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, '10000')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const reason = document.querySelector('#compensation-reason')
    const textSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    textSetter.call(reason, '浏览器端补偿联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.button'))
      .find((button) => button.textContent.includes('确认补偿'))
      .click()
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.notice.success'))`, 15_000, 'admin compensation success')

  await cdp.evaluate(`(() => {
    Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.includes('账号资料')).click()
  })()`)
  await waitFor(cdp, `Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('停用账号')))`, 10_000, 'account disable action')
  await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('停用账号')).click()`)
  await cdp.evaluate(`(() => {
    const reason = document.querySelector('#account-action-reason')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(reason, '浏览器端账号停用联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('确认执行')).click()
  })()`)
  await waitFor(
    cdp,
    `document.querySelector('.drawer-body').textContent.includes('已停用') && Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('解除停用')))`,
    15_000,
    'account disabled',
  )
  await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('解除停用')).click()`)
  await cdp.evaluate(`(() => {
    const reason = document.querySelector('#account-action-reason')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(reason, '浏览器端账号解封联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('确认执行')).click()
  })()`)
  await waitFor(
    cdp,
    `Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('停用账号'))) && !Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('解除停用'))`,
    15_000,
    'account enabled',
  )

  await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.includes('云仓库')).click()`)
  await waitFor(cdp, `document.querySelectorAll('.admin-inventory-remove').length > 0`, 10_000, 'warehouse items ready')
  await cdp.evaluate(`(() => {
    window.__adminBeforeItemCount = document.querySelectorAll('.admin-inventory-card').length
    document.querySelector('.admin-inventory-remove').click()
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('#item-remove-reason'))`, 10_000, 'item removal modal')
  await cdp.evaluate(`(() => {
    const reason = document.querySelector('#item-remove-reason')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(reason, '浏览器端精确移除藏品联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.modal .button')).find((entry) => entry.textContent.includes('确认移除')).click()
  })()`)
  await waitFor(
    cdp,
    `!document.querySelector('#item-remove-reason') && document.querySelectorAll('.admin-inventory-card').length === window.__adminBeforeItemCount - 1`,
    15_000,
    'warehouse item removed',
  )
  await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.includes('资产流水')).click()`)
  await waitFor(cdp, `Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('恢复藏品')))`, 10_000, 'ledger restore action')
  await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('恢复藏品')).click()`)
  await waitFor(cdp, `Boolean(document.querySelector('#ledger-restore-reason'))`, 10_000, 'ledger restore modal')
  await cdp.evaluate(`(() => {
    const reason = document.querySelector('#ledger-restore-reason')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(reason, '浏览器端从流水恢复藏品联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('确认恢复')).click()
  })()`)
  await waitFor(cdp, `!document.querySelector('#ledger-restore-reason')`, 10_000, 'ledger restore submitted')
  await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.includes('云仓库')).click()`)
  await waitFor(cdp, `document.querySelectorAll('.admin-inventory-card').length === window.__adminBeforeItemCount`, 15_000, 'warehouse item restored')

  await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.includes('账号资料')).click()`)
  await waitFor(cdp, `Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('重置玩家密码')))`, 10_000, 'password reset action')
  await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('重置玩家密码')).click()`)
  await waitFor(cdp, `Boolean(document.querySelector('#account-action-reason'))`, 10_000, 'password reset modal')
  await cdp.evaluate(`(() => {
    const reason = document.querySelector('#account-action-reason')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(reason, '浏览器端临时密码联调')
    reason.dispatchEvent(new Event('input', { bubbles: true }))
    Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('确认执行')).click()
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.modal code')) && document.querySelector('.modal code').textContent.trim().length >= 8`, 15_000, 'temporary password shown')
  await cdp.evaluate(`Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('完成')).click()`)

  roomClient = await createAuditRoom()

  const pagesToVisit = [
    ['对局监控', '.page-head h2', 'admin-rooms-1440x900'],
    ['结算查询', '.data-table, .empty-state', 'admin-settlements-1440x900'],
    ['全局资产流水', '.data-table', 'admin-ledger-1440x900'],
    ['内容管理', '.content-status-grid', 'admin-content-1440x900'],
    ['公告管理', '.content-card', 'admin-announcements-1440x900'],
    ['版本发布', '.content-card', 'admin-releases-1440x900'],
    ['管理员', '.data-table', 'admin-admins-1440x900'],
    ['操作审计', '.data-table', 'admin-audit-1440x900'],
    ['系统维护', '.stats-grid', 'admin-system-1440x900'],
  ]
  for (const [label, selector, shotName] of pagesToVisit) {
    await clickNav(cdp, label)
    await waitFor(cdp, `Boolean(document.querySelector(${JSON.stringify(selector)}))`, 15_000, label)
    if (label === '对局监控') {
      await waitFor(cdp, `document.querySelectorAll('.room-card').length > 0`, 15_000, 'audit room card')
      await cdp.evaluate(`document.querySelector('.room-card').click()`)
      await waitFor(cdp, `document.querySelectorAll('.admin-item-board-tile').length > 0`, 15_000, 'room item board')
      await waitFor(
        cdp,
        `Boolean(Array.from(document.querySelectorAll('.admin-item-board-tile img')).find((image) => image.complete && image.naturalWidth > 0))`,
        15_000,
        'room item images',
      )
      const boardMetrics = await cdp.evaluate(`(() => {
        const board = document.querySelector('.admin-room-board-wrap .admin-item-board')
        const tiles = Array.from(document.querySelectorAll('.admin-room-board-wrap .admin-item-board-tile'))
        return {
          board: board ? { width: board.getBoundingClientRect().width, height: board.getBoundingClientRect().height } : null,
          tiles: tiles.slice(0, 6).map((tile) => {
            const rect = tile.getBoundingClientRect()
            const image = tile.querySelector('img')
            const computed = getComputedStyle(tile)
            return {
              width: rect.width,
              height: rect.height,
              left: rect.left,
              top: rect.top,
              inlineStyle: tile.getAttribute('style'),
              position: computed.position,
              computedWidth: computed.width,
              computedHeight: computed.height,
              imageWidth: image?.naturalWidth || 0,
              imageComplete: image?.complete || false,
            }
          }),
        }
      })()`)
      if (!boardMetrics.tiles.length || boardMetrics.tiles.some((tile) => tile.width < 8 || tile.height < 8)) {
        throw new Error(`room board tiles collapsed: ${JSON.stringify(boardMetrics)}`)
      }
      await cdp.evaluate(`(() => {
        const drawer = document.querySelector('.drawer-panel')
        const board = document.querySelector('.admin-room-board-wrap')
        if (drawer && board) drawer.scrollTop = Math.max(0, board.offsetTop - 18)
      })()`)
      await delay(250)
    }
    if (label === '内容管理') {
      await waitFor(cdp, `document.querySelectorAll('.content-gallery-card').length > 0`, 15_000, 'content gallery')
      await waitFor(
        cdp,
        `Boolean(Array.from(document.querySelectorAll('.content-gallery-card img')).find((image) => image.complete && image.naturalWidth > 0))`,
        15_000,
        'content gallery images',
      )
      const itemCountBeforeCreate = await cdp.evaluate(`document.querySelectorAll('.content-gallery-card').length`)
      await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('新增藏品')).click()`)
      await waitFor(cdp, `document.querySelector('.modal-head h3')?.textContent.includes('新建藏品')`, 10_000, 'new item editor')
      const reasonIsEmpty = await cdp.evaluate(`document.querySelector('.modal textarea')?.value === ''`)
      if (!reasonIsEmpty) throw new Error('new item upload unexpectedly requires a reason before file selection')
      const createDocumentNode = await cdp.send('DOM.getDocument')
      const createFileNode = await cdp.send('DOM.querySelector', {
        nodeId: createDocumentNode.root.nodeId,
        selector: '.content-asset-editor input[type="file"]',
      })
      await cdp.send('DOM.setFileInputFiles', { nodeId: createFileNode.nodeId, files: [TEST_IMAGE] })
      await waitFor(
        cdp,
        `Boolean(document.querySelector('.modal .notice.success')?.textContent.includes('素材已上传')) && Boolean(document.querySelector('.content-asset-editor img'))`,
        20_000,
        'new item asset uploaded without reason',
      )
      await cdp.evaluate(`(() => {
        const reason = document.querySelector('.modal textarea')
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
        setter.call(reason, '浏览器端新建藏品联调')
        reason.dispatchEvent(new Event('input', { bubbles: true }))
        Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('保存草稿')).click()
      })()`)
      await waitFor(
        cdp,
        `!document.querySelector('.modal') && document.querySelectorAll('.content-gallery-card').length === ${itemCountBeforeCreate + 1}`,
        15_000,
        'new item draft saved',
      )
      await cdp.evaluate(`document.querySelector('.content-gallery-card .content-edit-button').click()`)
      await waitFor(cdp, `Boolean(document.querySelector('.modal input[type="number"]'))`, 10_000, 'content editor')
      await cdp.evaluate(`(() => {
        const reason = document.querySelector('.modal textarea')
        const textSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
        textSetter.call(reason, '浏览器端内容草稿联调')
        reason.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      const documentNode = await cdp.send('DOM.getDocument')
      const fileNode = await cdp.send('DOM.querySelector', {
        nodeId: documentNode.root.nodeId,
        selector: '.content-asset-editor input[type="file"]',
      })
      await cdp.send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [TEST_IMAGE] })
      await waitFor(cdp, `Boolean(document.querySelector('.content-asset-editor img'))`, 15_000, 'content asset upload')
      await cdp.evaluate(`(() => {
        const price = document.querySelector('.modal input[type="number"]')
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        setter.call(price, String(Number(price.value) + 1))
        price.dispatchEvent(new Event('input', { bubbles: true }))
        Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('保存草稿')).click()
      })()`)
      await waitFor(cdp, `Boolean(document.querySelector('.notice.success')) && !document.querySelector('.modal')`, 15_000, 'content draft saved')
      await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('发布草稿')).click()`)
      await waitFor(cdp, `Boolean(document.querySelector('.modal textarea'))`, 10_000, 'content publish modal')
      await cdp.evaluate(`(() => {
        const note = document.querySelector('.modal textarea')
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
        setter.call(note, '浏览器端内容发布联调')
        note.dispatchEvent(new Event('input', { bubbles: true }))
        Array.from(document.querySelectorAll('.modal .button')).find((button) => button.textContent.includes('确认发布')).click()
      })()`)
      await waitFor(cdp, `document.body.textContent.includes('已发布版本尚未在当前进程生效')`, 15_000, 'content publish pending restart')
      for (const tab of ['仪器组', '仪器', '角色']) {
        await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.trim() === ${JSON.stringify(tab)}).click()`)
        await waitFor(
          cdp,
          `Boolean(Array.from(document.querySelectorAll('.content-gallery-card img')).find((image) => image.complete && image.naturalWidth > 0))`,
          15_000,
          `${tab} images`,
        )
      }
      await cdp.evaluate(`Array.from(document.querySelectorAll('.tab-button')).find((button) => button.textContent.trim() === '藏品').click()`)
      await waitFor(
        cdp,
        `Boolean(Array.from(document.querySelectorAll('.content-gallery-card img')).find((image) => image.complete && image.naturalWidth > 0))`,
        15_000,
        'item gallery restored',
      )
    }
    if (label === '系统维护') {
      await waitFor(
        cdp,
        `Boolean(Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('重启')))`,
        10_000,
        'safe restart button',
      )
      const before = await cdp.evaluate(`document.querySelectorAll('.data-table tbody tr').length`)
      await cdp.evaluate(`Array.from(document.querySelectorAll('.button')).find((button) => button.textContent.includes('立即备份')).click()`)
      await waitFor(cdp, `document.querySelectorAll('.data-table tbody tr').length === ${before + 1}`, 15_000, 'manual backup created')
    }
    await assertNoOverflow(cdp, `${label} desktop`)
    await screenshot(cdp, shotName)
    if (label === '结算查询') {
      await waitFor(cdp, `document.querySelectorAll('.data-table tbody tr').length > 0`, 15_000, 'settlement game row')
      await cdp.evaluate(`document.querySelector('.data-table tbody tr').click()`)
      await waitFor(cdp, `Boolean(document.querySelector('.drawer-panel'))`, 15_000, 'settlement detail')
      await waitFor(cdp, `document.querySelectorAll('.drawer-panel .admin-item-board-tile').length > 0`, 15_000, 'settlement item grid')
      await assertNoOverflow(cdp, '结算查询详情 desktop')
      await screenshot(cdp, 'admin-settlement-detail-1440x900')
      await cdp.evaluate(`(() => {
        const drawer = document.querySelector('.drawer-panel')
        const board = document.querySelector('.drawer-panel .admin-room-board-wrap')
        if (drawer && board) drawer.scrollTop = Math.max(0, board.offsetTop - 18)
      })()`)
      await delay(250)
      await screenshot(cdp, 'admin-settlement-board-1440x900')
    }
    if (label === '对局监控') roomClient?.ws.close()
  }

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await delay(300)
  await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('.admin-nav-button')].find((entry) => entry.textContent.includes('数据看板'))
    button?.click()
  })()`)
  await waitFor(cdp, `Boolean(document.querySelector('.stats-grid'))`, 15_000, 'mobile dashboard')
  await assertNoOverflow(cdp, 'admin dashboard mobile')
  await screenshot(cdp, 'admin-dashboard-390x844')
  await cdp.evaluate(`document.querySelector('.mobile-nav-button').click()`)
  await waitFor(cdp, `document.querySelector('.admin-sidebar').classList.contains('open')`, 5000, 'mobile navigation')
  await screenshot(cdp, 'admin-navigation-390x844')
  await cdp.evaluate(`document.querySelector('.mobile-sidebar-close').click()`)
  await waitFor(cdp, `!document.querySelector('.admin-sidebar').classList.contains('open')`, 5000, 'mobile navigation closes')

  if (cdp.exceptions.length) throw new Error(`runtime exceptions: ${cdp.exceptions.join(' | ')}`)
  console.log(JSON.stringify({
    ok: true,
    screenshots: 17,
    compensationVerified: true,
    responsiveVerified: ['1440x900', '390x844'],
  }))
  cdp.ws.close()
}

main().catch((error) => {
  console.error('ADMIN AUDIT ERROR:', error)
  process.exitCode = 1
}).finally(async () => {
  try { roomClient?.ws.close() } catch { /* ignore */ }
  try { chromeProcess?.kill('SIGKILL') } catch { /* ignore */ }
  await stopProcesses()
  await delay(250)
  try { rmSync(PROFILE_DIR, { recursive: true, force: true }) } catch { /* ignore */ }
  try { rmSync(DATA_DIR, { recursive: true, force: true }) } catch { /* ignore */ }
})
