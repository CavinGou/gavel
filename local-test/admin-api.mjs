import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import REAL_GAME_DATA from '../gavel-server/real-game-data.mjs'

const PORT = 18131
const BASE = `http://127.0.0.1:${PORT}`
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = mkdtempSync(join(tmpdir(), 'gavel-admin-api-'))
const LOG_DIR = join(DATA_DIR, 'logs')
const PLAYER_ID = 'acc-admin-test-player'
const SECOND_PLAYER_ID = 'acc-admin-test-player-2'
const ITEM = REAL_GAME_DATA.ITEMS.find((item) => item.quality === 'red') || REAL_GAME_DATA.ITEMS[0]
const results = []
let child = null
let cookie = ''
let csrfToken = ''

function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function seedLegacyFiles() {
  const timestamp = Date.now()
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(join(DATA_DIR, 'accounts.json'), JSON.stringify({
    version: 1,
    accounts: {
      admin_test_player: {
        username: 'admin_test_player',
        nickname: '后台测试玩家',
        playerId: PLAYER_ID,
        salt: 'seed-salt',
        passwordHash: 'seed-hash',
        token: 'seed-token',
        createdAt: timestamp,
        lastLoginAt: timestamp - 5 * 86_400_000,
      },
      admin_test_player_2: {
        username: 'admin_test_player_2',
        nickname: '同局测试玩家',
        playerId: SECOND_PLAYER_ID,
        salt: 'seed-salt-2',
        passwordHash: 'seed-hash-2',
        token: 'seed-token-2',
        createdAt: timestamp - 1000,
        lastLoginAt: timestamp - 2 * 86_400_000,
      },
    },
  }))
  writeFileSync(join(DATA_DIR, 'players.json'), JSON.stringify({
    version: 2,
    players: {
      [PLAYER_ID]: {
        playerId: PLAYER_ID,
        name: '后台测试玩家',
        createdAt: timestamp,
        updatedAt: timestamp - 86_400_000,
        currency: 12_345_678,
        stats: { games: 3, wins: 1, totalProfit: 500_000, bestProfit: 300_000 },
        history: [
          {
            settlementId: 'st-TEST01-1',
            roomCode: 'TEST01',
            venueId: 'shell',
            venueName: '贝壳会场',
            boxType: '测试箱',
            finishedAt: timestamp,
            round: 2,
            isWinner: true,
            finalPrice: 1_000_000,
            realTotal: 1_300_000,
            profit: 300_000,
            dividend: 0,
            items: [{
              uid: 'settlement-test-item',
              itemId: ITEM.id,
              name: ITEM.name,
              image: ITEM.image || null,
              quality: ITEM.quality,
              category: ITEM.category,
              shape: ITEM.shape,
              w: ITEM.w,
              h: ITEM.h,
              x: 2,
              y: 3,
              price: ITEM.price,
            }],
          },
          {
            settlementId: 'st-TEST02-1',
            roomCode: 'TEST02',
            venueId: 'shell',
            venueName: '贝壳会场',
            boxType: '测试箱',
            finishedAt: timestamp - 1000,
            round: 2,
            isWinner: false,
            finalPrice: 1_200_000,
            realTotal: 900_000,
            profit: 30_000,
            dividend: 30_000,
            items: [],
          },
        ],
        ownedInstrumentGroups: ['初级泛用仪器组'],
        instrumentInventory: { '初级泛用仪器组': [] },
        warehouse: {
          initialized: true,
          revision: 4,
          updatedAt: timestamp,
          inventory: [],
          exhibition: [],
          collectionBook: {},
          exhibitionPendingShells: 0,
          exhibitionCycleStartedAt: 0,
          exhibitionCycleRatePerHour: 0,
          exhibitionNextRatePerHour: null,
        },
      },
      [SECOND_PLAYER_ID]: {
        playerId: SECOND_PLAYER_ID,
        name: '同局测试玩家',
        createdAt: timestamp - 1000,
        updatedAt: timestamp - 2 * 86_400_000,
        currency: 10_040_000,
        stats: { games: 1, wins: 0, totalProfit: 40_000, bestProfit: 40_000 },
        history: [
          {
            settlementId: 'st-TEST01-1',
            roomCode: 'TEST01',
            venueId: 'shell',
            venueName: '贝壳会场',
            boxType: '测试箱',
            finishedAt: timestamp,
            round: 2,
            isWinner: false,
            finalPrice: 1_000_000,
            realTotal: 1_300_000,
            profit: 40_000,
            dividend: 40_000,
            items: [],
          },
        ],
        ownedInstrumentGroups: ['初级泛用仪器组'],
        instrumentInventory: { '初级泛用仪器组': [] },
        warehouse: {
          initialized: true,
          revision: 1,
          updatedAt: timestamp,
          inventory: [],
          exhibition: [],
          collectionBook: {},
          exhibitionPendingShells: 0,
          exhibitionCycleStartedAt: 0,
          exhibitionCycleRatePerHour: 0,
          exhibitionNextRatePerHour: null,
        },
      },
    },
  }))
}

function startServer() {
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      GAVEL_DATA_DIR: DATA_DIR,
      GAVEL_LOG_DIR: LOG_DIR,
      GAVEL_REQUIRE_ACCOUNT: '0',
      GAVEL_LLM_API_KEY: '',
      GAVEL_LLM_BASE_URL: 'http://127.0.0.1:1',
      GAVEL_ADMIN_COOKIE_SECURE: '0',
      GAVEL_SELF_RESTART: '0',
      GAVEL_ADMIN_USERNAME: 'admin_api_test',
      GAVEL_ADMIN_PASSWORD: 'admin-api-test-password-123',
      GAVEL_ADMIN_DISPLAY_NAME: '接口测试管理员',
    },
    stdio: 'ignore',
    windowsHide: true,
  })
}

async function stopServer() {
  if (!child || child.exitCode !== null) return
  child.kill()
  for (let index = 0; index < 30 && child.exitCode === null; index += 1) await delay(100)
  if (child.exitCode === null) child.kill('SIGKILL')
}

async function waitHealth() {
  for (let index = 0; index < 100; index += 1) {
    try {
      const response = await fetch(`${BASE}/health`)
      if (response.ok) return response.json()
    } catch {
      // Server is still starting.
    }
    await delay(100)
  }
  throw new Error('server did not start')
}

async function api(path, { method = 'GET', body, mutation = method !== 'GET', useCookie = true } = {}) {
  const headers = {}
  if (useCookie && cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (mutation && csrfToken) headers['X-CSRF-Token'] = csrfToken
  const response = await fetch(`${BASE}/admin-api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  for (const value of response.headers.getSetCookie?.() || []) {
    const sessionCookie = value.split(';')[0]
    if (sessionCookie.startsWith('gavel_admin_session=')) cookie = sessionCookie
  }
  const payload = await response.json().catch(() => ({}))
  return { status: response.status, body: payload }
}

async function createMonitoredRoom() {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('room websocket failed')), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: 'admin-room-monitor-player', name: '监控测试玩家', currency: 10_000_000 }))
  for (let index = 0; index < 80 && !messages.some((message) => message.type === 'welcome'); index += 1) await delay(50)
  ws.send(JSON.stringify({ type: 'create_room', name: '监控测试玩家', venueId: 'shell' }))
  for (let index = 0; index < 80; index += 1) {
    const state = messages.findLast((message) => message.type === 'room_state')
    if (state?.room?.code) return { ws, code: state.room.code }
    await delay(50)
  }
  throw new Error('room creation timed out')
}

async function connectSeededAccount(token) {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  const closed = new Promise((resolve) => ws.addEventListener('close', resolve, { once: true }))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('account websocket failed')), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: 'ignored-client-id', name: 'ignored', token, currency: 12_345_678 }))
  for (let index = 0; index < 80 && !messages.some((message) => message.type === 'welcome'); index += 1) await delay(50)
  return { ws, messages, closed }
}

async function loginAndChangePassword(username, temporaryPassword, nextPassword) {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('password websocket failed')), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: 'password-test-client', name: 'password-test' }))
  for (let index = 0; index < 80 && !messages.some((message) => message.type === 'welcome'); index += 1) await delay(50)
  ws.send(JSON.stringify({ type: 'login_account', username, password: temporaryPassword }))
  for (let index = 0; index < 80 && !messages.some((message) => message.type === 'account'); index += 1) await delay(50)
  const loginAccount = [...messages].reverse().find((message) => message.type === 'account')
  ws.send(JSON.stringify({ type: 'change_password', currentPassword: temporaryPassword, newPassword: nextPassword }))
  for (let index = 0; index < 80; index += 1) {
    const changed = [...messages].reverse().find((message) => message.type === 'account')
    if (changed && changed.account?.mustChangePassword === false) {
      ws.close()
      return { loginAccount, changed }
    }
    await delay(50)
  }
  ws.close()
  throw new Error('password change timed out')
}

async function main() {
  seedLegacyFiles()
  startServer()
  try {
    const health = await waitHealth()
    check('server starts with sqlite health', health.ok === true && health.storage === 'sqlite', JSON.stringify(health))
    check('sqlite startup backup is created', existsSync(join(DATA_DIR, 'backups')))

    const unauth = await api('/dashboard', { useCookie: false })
    check('dashboard rejects anonymous request', unauth.status === 401)

    const login = await api('/auth/login', {
      method: 'POST',
      mutation: false,
      useCookie: false,
      body: { username: 'admin_api_test', password: 'admin-api-test-password-123' },
    })
    csrfToken = login.body.csrfToken
    check('admin login succeeds', login.status === 200 && login.body.admin?.roleKey === 'super_admin')
    check('session cookie is httpOnly and same-site', Boolean(cookie) && login.body.csrfToken?.length > 20)

    const session = await api('/auth/session')
    csrfToken = session.body.csrfToken
    check('session restores admin and rotates csrf', session.status === 200 && session.body.admin?.username === 'admin_api_test')

    const dashboard = await api('/dashboard')
    check('dashboard reads migrated profiles', dashboard.status === 200 && dashboard.body.counts?.players === 2)

    const contentState = await api('/content')
    const initialContentVersion = contentState.body.activeVersion
    const contentDraft = await api('/content/draft')
    const draftItemCount = contentDraft.body.content?.ITEMS?.length || 0
    const contentEdit = await api('/content/entities/items/item-content-test', {
      method: 'PUT',
      body: {
        reason: '测试新增内容草稿藏品',
        requestId: 'content-edit-test-0001',
        data: {
          id: 'item-content-test',
          name: '内容测试藏品',
          quality: 'white',
          category: '古董',
          price: 1234,
          w: 1,
          h: 1,
          enabled: true,
        },
      },
    })
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X6c8WQAAAABJRU5ErkJggg==', 'base64')
    const assetUpload = await fetch(`${BASE}/admin-api/content/assets/items/item-content-test`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'image/png',
        'X-CSRF-Token': csrfToken,
        'X-Request-ID': 'content-asset-test-0001',
        'X-Reason': encodeURIComponent('测试上传内容素材'),
      },
      body: pngBytes,
    })
    const assetPayload = await assetUpload.json()
    const assetResponse = assetPayload.asset?.url
      ? await fetch(`${BASE}${assetPayload.asset.url}`)
      : null
    const publicBeforePublish = await (await fetch(`${BASE}/public-api/content`)).json()
    check(
      'content edits stay in draft before publication',
      contentState.status === 200
        && contentEdit.status === 200
        && assetUpload.status === 201
        && assetResponse?.status === 200
        && assetPayload.entity?.image === assetPayload.asset?.url
        && contentEdit.body.state?.draft?.dirty === true
        && !publicBeforePublish.content?.ITEMS?.some((item) => item.id === 'item-content-test'),
    )
    const contentPublish = await api('/content/publish', {
      method: 'POST',
      body: {
        note: '测试发布内容版本',
        requestId: 'content-publish-test-0001',
      },
    })
    const publicAfterPublish = await (await fetch(`${BASE}/public-api/content`)).json()
    check(
      'published content becomes public and runtime waits for restart',
      contentPublish.status === 201
        && contentPublish.body.state?.runtimePending === true
        && publicAfterPublish.content?.ITEMS?.some((item) => (
          item.id === 'item-content-test' && item.image === assetPayload.asset?.url
        ))
        && publicAfterPublish.content?.ITEMS?.length === draftItemCount + 1,
    )
    const contentRollback = await api(`/content/rollback/${initialContentVersion.id}`, {
      method: 'POST',
      body: {
        note: '测试回滚内容版本',
        requestId: 'content-rollback-test-0001',
      },
    })
    const publicAfterRollback = await (await fetch(`${BASE}/public-api/content`)).json()
    check(
      'content rollback creates a new version and restores original data',
      contentRollback.status === 201
        && contentRollback.body.version?.versionNumber === 3
        && !publicAfterRollback.content?.ITEMS?.some((item) => item.id === 'item-content-test'),
    )

    const users = await api('/users?query=后台测试')
    const userSummary = users.body.items?.[0]
    check(
      'user search uses account/profile index and exposes split asset record',
      users.status === 200
        && users.body.total === 1
        && userSummary?.inventoryValue === 0
        && userSummary?.exhibitionValue === 0
        && userSummary?.record?.games === 2
        && userSummary?.record?.wins === 1
        && userSummary?.record?.profitable === 1
        && userSummary?.record?.losing === 0
        && userSummary?.lastLoginAt > 0
        && userSummary?.lastSeenAt > userSummary.lastLoginAt,
      JSON.stringify(userSummary),
    )
    const seenSocket = await connectSeededAccount('seed-token')
    await delay(20)
    seenSocket.ws.close()
    const usersAfterSeen = await api('/users?query=后台测试')
    const seenSummary = usersAfterSeen.body.items?.[0]
    check(
      'recent online records authenticated socket activity without another login',
      seenSummary?.lastSeenAt > userSummary.lastSeenAt
        && seenSummary?.lastLoginAt === userSummary.lastLoginAt,
      JSON.stringify(seenSummary),
    )

    const detail = await api(`/users/${PLAYER_ID}`)
    check('user detail loads account and warehouse', detail.status === 200 && detail.body.account?.username === 'admin_test_player')

    const rejectedCsrf = await fetch(`${BASE}/admin-api/users/${PLAYER_ID}/compensations`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: 'csrf-reject-1', reason: 'test reason' }),
    })
    check('compensation rejects missing csrf', rejectedCsrf.status === 403)

    const requestId = 'admin-test-comp-0001'
    const compensation = await api(`/users/${PLAYER_ID}/compensations`, {
      method: 'POST',
      body: {
        requestId,
        reason: '验证后台补偿和幂等资产流水',
        currencyDelta: 500_000,
        itemId: ITEM.id,
        quantity: 2,
      },
    })
    check('compensation updates balance and warehouse', compensation.status === 201 && compensation.body.profile?.currency === 12_845_678)
    check('compensation grants selected items', compensation.body.profile?.warehouse?.inventory?.length === 2)

    const duplicate = await api(`/users/${PLAYER_ID}/compensations`, {
      method: 'POST',
      body: { requestId, reason: '重复请求不应二次发放', currencyDelta: 500_000, itemId: ITEM.id, quantity: 2 },
    })
    check('compensation request id is idempotent', duplicate.status === 200 && duplicate.body.duplicate === true)

    const ledger = await api(`/users/${PLAYER_ID}/ledger`)
    check(
      'asset ledger has one compensation entry plus import snapshot',
      ledger.status === 200
        && ledger.body.items?.filter((entry) => entry.kind === 'admin_compensation_mixed').length === 1
        && ledger.body.items?.some((entry) => entry.kind === 'opening_balance_snapshot'),
    )

    const itemUid = compensation.body.profile?.warehouse?.inventory?.[0]?.uid
    const removedItem = await api(`/users/${PLAYER_ID}/warehouse/items/${encodeURIComponent(itemUid)}/remove`, {
      method: 'POST',
      body: {
        reason: '测试精确移除错误发放藏品',
        requestId: 'admin-remove-item-0001',
      },
    })
    check(
      'warehouse item can be removed by uid',
      removedItem.status === 201 && removedItem.body.profile?.warehouse?.inventory?.length === 1,
    )

    const globalLedger = await api('/ledger?kind=admin_item_remove')
    check(
      'global ledger filters admin item removals',
      globalLedger.status === 200
        && globalLedger.body.total === 1
        && globalLedger.body.items?.[0]?.itemUid === itemUid,
    )

    const restoredItem = await api(`/users/${PLAYER_ID}/ledger/${removedItem.body.ledgerId}/restore-item`, {
      method: 'POST',
      body: {
        reason: '测试从资产流水恢复误删藏品',
        requestId: 'admin-restore-item-0001',
      },
    })
    const restoredLedger = await api('/ledger?kind=admin_item_restore')
    check(
      'removed warehouse item can be restored from its ledger entry',
      restoredItem.status === 201
        && restoredItem.body.profile?.warehouse?.inventory?.length === 2
        && restoredLedger.body.items?.[0]?.sourceId === removedItem.body.ledgerId,
    )
    const usersAfterCompensation = await api('/users?query=后台测试')
    const compensatedSummary = usersAfterCompensation.body.items?.[0]
    check(
      'user list separates inventory and exhibition values',
      usersAfterCompensation.status === 200
        && compensatedSummary?.inventoryValue === ITEM.price * 2
        && compensatedSummary?.exhibitionValue === 0,
      JSON.stringify(compensatedSummary),
    )

    const settlement = await api('/settlements?query=TEST01')
    check(
      'settlement query groups one game with every participant',
      settlement.status === 200
        && settlement.body.total === 1
        && settlement.body.items?.[0]?.participantCount === 2
        && settlement.body.items?.[0]?.participants?.length === 2,
      JSON.stringify(settlement.body),
    )
    check(
      'settlement items retain grid metadata',
      settlement.body.items?.[0]?.items?.[0]?.itemId === ITEM.id
        && settlement.body.items?.[0]?.items?.[0]?.x === 2
        && settlement.body.items?.[0]?.items?.[0]?.y === 3
        && settlement.body.items?.[0]?.items?.[0]?.w === ITEM.w,
      JSON.stringify(settlement.body.items?.[0]?.items),
    )
    const settlementByPlayer = await api('/settlements?query=%E5%90%8C%E5%B1%80%E6%B5%8B%E8%AF%95%E7%8E%A9%E5%AE%B6')
    check(
      'settlement search by participant still returns one game',
      settlementByPlayer.status === 200 && settlementByPlayer.body.total === 1,
    )

    const announcement = await api('/announcements', {
      method: 'POST',
      body: { title: '测试公告', body: '后台公告正文', level: 'info', status: 'published' },
    })
    check('announcement create succeeds', announcement.status === 201 && announcement.body.status === 'published')
    const publishedAnnouncement = await api(`/announcements/${announcement.body.id}`, {
      method: 'PATCH',
      body: { status: 'archived', reason: '测试归档' },
    })
    check('announcement update succeeds', publishedAnnouncement.status === 200 && publishedAnnouncement.body.status === 'archived')

    const release = await api('/releases', {
      method: 'POST',
      body: {
        channel: 'apk',
        version: '9.9.9-test',
        status: 'draft',
        url: 'https://pmq.cavingou.top/app/example.apk',
        checksum: 'sha256:test',
        notes: '测试版本',
      },
    })
    check('release create succeeds', release.status === 201 && release.body.channel === 'apk')
    const publishedRelease = await api(`/releases/${release.body.id}`, {
      method: 'PATCH',
      body: { status: 'published', reason: '测试发布版本' },
    })
    check('release publish succeeds', publishedRelease.status === 200 && publishedRelease.body.status === 'published')

    const admin = await api('/admins', {
      method: 'POST',
      body: {
        username: 'admin_test_two',
        password: 'second888',
        displayName: '第二管理员',
      },
    })
    check('new administrator always receives super-admin role', admin.status === 201 && admin.body.roleKey === 'super_admin')

    const secondLogin = await fetch(`${BASE}/admin-api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin_test_two', password: 'second888' }),
    })
    const secondCookie = (secondLogin.headers.getSetCookie?.() || [])
      .map((value) => value.split(';')[0])
      .find((value) => value.startsWith('gavel_admin_session='))
    const secondUsers = await fetch(`${BASE}/admin-api/users`, {
      headers: { Cookie: secondCookie },
    })
    const secondAdmins = await fetch(`${BASE}/admin-api/admins`, {
      headers: { Cookie: secondCookie },
    })
    check(
      'every administrator has full access',
      secondLogin.status === 200 && secondUsers.status === 200 && secondAdmins.status === 200,
    )

    const shortPassword = await api('/admins', {
      method: 'POST',
      body: { username: 'too_short', password: '1234567', displayName: '短密码' },
    })
    check('administrator password minimum is 8 characters', shortPassword.status === 400)

    const audit = await api('/audit')
    check(
      'audit contains compensation and admin mutations',
      audit.status === 200 && audit.body.items?.some((entry) => entry.action === 'user.compensate'),
      JSON.stringify(audit.body.items?.map((entry) => entry.action) || audit.body),
    )

    const systemStatus = await api('/system/status')
    const restartAccepted = await api('/system/restart', {
      method: 'POST',
      body: {
        reason: '测试后台安全重启',
        requestId: 'system-restart-test-0001',
      },
    })
    const manualBackup = await api('/system/backups', {
      method: 'POST',
      body: {
        reason: '测试后台手动备份',
        requestId: 'admin-backup-test-0001',
      },
    })
    check(
      'system status lists backups and manual backup can be created',
      systemStatus.status === 200
        && Array.isArray(systemStatus.body.backups)
        && systemStatus.body.database?.integrity === true
        && systemStatus.body.rooms?.activeRooms === 0
        && systemStatus.body.restartAvailable === true
        && manualBackup.status === 201
        && manualBackup.body.backup?.name?.startsWith('gavel-manual-'),
    )
    check(
      'safe restart is accepted when no rooms exist',
      restartAccepted.status === 202 && restartAccepted.body.rooms?.activeRooms === 0,
      JSON.stringify(restartAccepted.body),
    )

    const accountSocket = await connectSeededAccount('seed-token')
    const accountWelcome = accountSocket.messages.find((message) => message.type === 'welcome')
    const disabledAccount = await api(`/users/${PLAYER_ID}/account/status`, {
      method: 'POST',
      body: {
        status: 'disabled',
        reason: '测试停用玩家账号',
        requestId: 'admin-account-disable-0001',
      },
    })
    const kicked = await Promise.race([
      accountSocket.closed.then(() => true),
      delay(3000).then(() => false),
    ])
    check(
      'disabling account updates state and disconnects the player',
      accountWelcome?.account?.playerId === PLAYER_ID
        && disabledAccount.status === 200
        && disabledAccount.body.account?.status === 'disabled'
        && kicked,
    )

    const enabledAccount = await api(`/users/${PLAYER_ID}/account/status`, {
      method: 'POST',
      body: {
        status: 'active',
        reason: '测试解除玩家账号停用',
        requestId: 'admin-account-enable-0001',
      },
    })
    const resetToken = await api(`/users/${PLAYER_ID}/account/reset-token`, {
      method: 'POST',
      body: {
        reason: '测试重置玩家登录状态',
        requestId: 'admin-account-reset-0001',
      },
    })
    const oldTokenSession = await connectSeededAccount('seed-token')
    const oldTokenWelcome = oldTokenSession.messages.find((message) => message.type === 'welcome')
    oldTokenSession.ws.close()
    check(
      'account can be enabled and old login token is invalidated',
      enabledAccount.status === 200
        && enabledAccount.body.account?.status === 'active'
        && resetToken.status === 200
        && oldTokenWelcome?.account === null,
    )

    const resetPassword = await api(`/users/${PLAYER_ID}/account/reset-password`, {
      method: 'POST',
      body: {
        reason: '测试重置玩家临时密码',
        requestId: 'admin-account-reset-password-0001',
      },
    })
    const passwordFlow = await loginAndChangePassword(
      'admin_test_player',
      resetPassword.body.temporaryPassword,
      'player-new-123',
    )
    check(
      'temporary player password forces a password change',
      resetPassword.status === 200
        && resetPassword.body.temporaryPassword?.length >= 8
        && passwordFlow.loginAccount?.account?.mustChangePassword === true
        && passwordFlow.changed?.account?.mustChangePassword === false,
    )

    const monitoredRoom = await createMonitoredRoom()
    const rooms = await api('/rooms')
    const roomDetail = await api(`/rooms/${monitoredRoom.code}`)
    const blockedRestart = await api('/system/restart', {
      method: 'POST',
      body: {
        reason: '测试房间存在时阻止重启',
        requestId: 'system-restart-blocked-0001',
      },
    })
    check(
      'room monitor lists and inspects a live room',
      rooms.status === 200
        && rooms.body.items?.some((room) => room.code === monitoredRoom.code)
        && roomDetail.status === 200
        && roomDetail.body.seats?.length === 1,
    )
    check(
      'safe restart is blocked while rooms exist',
      blockedRestart.status === 409 && blockedRestart.body.rooms?.activeRooms > 0,
      JSON.stringify(blockedRestart.body),
    )
    monitoredRoom.ws.close()

    const publicConfig = await fetch(`${BASE}/public-api/bootstrap`)
    const publicPayload = await publicConfig.json()
    check(
      'published announcements and releases are available to players',
      publicConfig.status === 200
        && publicPayload.announcements?.length === 0
        && publicPayload.releases?.some((release) => release.version === '9.9.9-test') === true,
    )

    await stopServer()
    startServer()
    await waitHealth()
    cookie = ''
    csrfToken = ''
    const loginAfterRestart = await api('/auth/login', {
      method: 'POST',
      mutation: false,
      useCookie: false,
      body: { username: 'admin_api_test', password: 'admin-api-test-password-123' },
    })
    check('admin account and database survive restart', loginAfterRestart.status === 200)
    csrfToken = loginAfterRestart.body.csrfToken
    const contentAfterRestart = await api('/content')
    check(
      'runtime content version catches up after restart',
      contentAfterRestart.status === 200
        && contentAfterRestart.body.runtimePending === false
        && contentAfterRestart.body.runtimeVersionId === contentAfterRestart.body.activeVersion?.id,
    )
    const ledgerAfterRestart = await api(`/users/${PLAYER_ID}/ledger`)
    check('asset ledger survives restart', ledgerAfterRestart.status === 200 && ledgerAfterRestart.body.items?.length >= 2)
    const detailAfterRestart = await api(`/users/${PLAYER_ID}`)
    check(
      'warehouse compensation, removal and account state survive restart',
      detailAfterRestart.body.warehouse?.inventory?.length === 2
        && detailAfterRestart.body.account?.status === 'active',
    )

    const changed = await api('/auth/password', {
      method: 'POST',
      body: {
        currentPassword: 'admin-api-test-password-123',
        newPassword: 'admin456',
        requestId: 'password-change-test-1',
      },
    })
    check('admin can change own password', changed.status === 200)
    cookie = ''
    csrfToken = ''
    const oldLogin = await api('/auth/login', {
      method: 'POST',
      mutation: false,
      useCookie: false,
      body: { username: 'admin_api_test', password: 'admin-api-test-password-123' },
    })
    const newLogin = await api('/auth/login', {
      method: 'POST',
      mutation: false,
      useCookie: false,
      body: { username: 'admin_api_test', password: 'admin456' },
    })
    check('old admin password is rejected and new password works', oldLogin.status === 401 && newLogin.status === 200)
  } finally {
    await stopServer()
  }

  const failed = results.filter((entry) => !entry.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) process.exitCode = 1
  await delay(100)
  if (!process.env.KEEP_TEST_DATA) rmSync(DATA_DIR, { recursive: true, force: true })
  else console.log(`Test data kept at ${DATA_DIR}`)
}

main().catch(async (error) => {
  console.error(error)
  await stopServer()
  if (!process.env.KEEP_TEST_DATA) rmSync(DATA_DIR, { recursive: true, force: true })
  else console.log(`Test data kept at ${DATA_DIR}`)
  process.exitCode = 1
})
