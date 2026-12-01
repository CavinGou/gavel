import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import REAL from '../gavel-server/real-game-data.mjs'

const PORT = 18124
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = mkdtempSync(join(tmpdir(), 'gavel-warehouse-sync-'))
const LOG_DIR = join(DATA_DIR, 'logs')
const server = spawn(process.execPath, [join(SERVER_DIR, 'server.mjs')], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    GAVEL_DATA_DIR: DATA_DIR,
    GAVEL_LOG_DIR: LOG_DIR,
    GAVEL_REQUIRE_ACCOUNT: '1',
  },
  stdio: 'ignore',
  windowsHide: true,
})

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

async function waitUntil(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await fn()
    if (value) return value
    await delay(40)
  }
  throw new Error(`timeout: ${label}`)
}

async function connectClient(label) {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`${label} websocket error`)), { once: true })
  })
  const send = (payload) => ws.send(JSON.stringify(payload))
  send({ type: 'hello', name: label, playerId: `${label}-anon`, currency: 10_000_000 })
  await waitUntil(() => messages.some((message) => message.type === 'welcome'), 8000, `${label} welcome`)
  return {
    ws,
    messages,
    send,
    latestProfile: () => [...messages].reverse().find((message) => message.type === 'profile')?.profile ?? null,
    latestRoom: () => [...messages].reverse().find((message) => message.type === 'room_state')?.room ?? null,
    settlement: () => [...messages].reverse().find((message) => message.type === 'settlement')?.settlement ?? null,
  }
}

function makeOwned(def, uid, extra = {}) {
  return {
    uid,
    itemId: def.id,
    name: def.name,
    quality: def.quality,
    category: def.category,
    price: def.price,
    shape: def.shape,
    w: def.w,
    h: def.h,
    cells: def.cells,
    obtainedAt: Date.now(),
    source: 'single',
    ...extra,
  }
}

let first
let second
try {
  await waitUntil(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`)
      return response.ok
    } catch {
      return false
    }
  }, 10_000, 'health')

  first = await connectClient('warehouse-first')
  first.send({
    type: 'register_account',
    username: 'whsync_user',
    password: 'warehouse-sync-pass',
    nickname: '云仓测试',
  })
  const initialProfile = await waitUntil(
    () => first.latestProfile()?.warehouse ? first.latestProfile() : null,
    8000,
    'initial profile',
  )
  check('new accounts start without an initialized cloud warehouse', initialProfile.warehouse.initialized === false)

  const reds = REAL.ITEMS.filter((item) => item.quality === 'red').slice(0, 2)
  const inventoryItem = makeOwned(reds[0], 'cloud-inventory-1')
  const exhibitionItem = makeOwned(reds[1], 'cloud-exhibition-1', { x: 1, y: 2 })
  const collectionBook = {
    [reds[0].id]: {
      itemId: reds[0].id,
      name: reds[0].name,
      quality: reds[0].quality,
      category: reds[0].category,
      price: reds[0].price,
      unlockedAt: Date.now(),
      count: 1,
    },
  }

  first.send({
    type: 'initialize_warehouse',
    warehouse: {
      initialized: true,
      revision: 0,
      updatedAt: 0,
      inventory: [inventoryItem],
      exhibition: [exhibitionItem],
      collectionBook,
      exhibitionPendingShells: 50,
      exhibitionCycleStartedAt: 1_000_000,
      exhibitionCycleRatePerHour: 600,
      exhibitionNextRatePerHour: 1200,
    },
  })
  const initializedProfile = await waitUntil(
    () => first.latestProfile()?.warehouse?.initialized ? first.latestProfile() : null,
    8000,
    'warehouse initialized',
  )
  check(
    'first login migrates the local warehouse into the account',
    initializedProfile.warehouse.revision === 1
      && initializedProfile.warehouse.inventory.length === 1
      && initializedProfile.warehouse.exhibition[0]?.x === 1
      && initializedProfile.warehouse.exhibition[0]?.y === 2,
    JSON.stringify(initializedProfile.warehouse),
  )

  second = await connectClient('warehouse-second')
  second.send({
    type: 'login_account',
    username: 'whsync_user',
    password: 'warehouse-sync-pass',
  })
  const secondProfile = await waitUntil(
    () => second.latestProfile()?.warehouse?.initialized ? second.latestProfile() : null,
    8000,
    'second account profile',
  )
  check(
    'a second device receives the same cloud warehouse',
    secondProfile.warehouse.revision === 1
      && secondProfile.warehouse.inventory[0]?.uid === 'cloud-inventory-1'
      && secondProfile.warehouse.exhibition[0]?.uid === 'cloud-exhibition-1',
  )

  second.send({
    type: 'sync_warehouse',
    baseRevision: 1,
    warehouse: {
      ...secondProfile.warehouse,
      inventory: [inventoryItem, exhibitionItem],
      exhibition: [],
      exhibitionNextRatePerHour: 0,
    },
  })
  const updatedProfile = await waitUntil(
    () => second.latestProfile()?.warehouse?.revision >= 2 ? second.latestProfile() : null,
    8000,
    'warehouse revision 2',
  )
  check(
    'cloud warehouse mutations increment the account revision',
    updatedProfile.warehouse.revision === 2 && updatedProfile.warehouse.exhibition.length === 0,
    JSON.stringify(updatedProfile.warehouse),
  )

  first.send({
    type: 'sync_warehouse',
    baseRevision: 1,
    warehouse: {
      ...initializedProfile.warehouse,
      exhibitionPendingShells: 999_999,
    },
  })
  await waitUntil(
    () => first.messages.some((message) => message.type === 'notice' && message.message.includes('其他设备更新')),
    8000,
    'stale sync rejected',
  )
  check(
    'stale device writes are rejected and receive the newest revision',
    first.latestProfile()?.warehouse?.revision === 2,
  )

  first.send({ type: 'create_room', name: '云仓测试', venueId: 'shell' })
  await waitUntil(() => first.latestRoom()?.status === 'waiting', 8000, 'warehouse game waiting room')
  first.send({ type: 'select_character', index: 1 })
  first.send({ type: 'select_instrument_group', name: '初级泛用仪器组' })
  await waitUntil(
    () => first.latestRoom()?.seats.find((seat) => seat.id === first.latestProfile()?.playerId)?.characterIndex === 1,
    8000,
    'warehouse game loadout',
  )
  first.send({ type: 'start_room' })
  await waitUntil(() => first.latestRoom()?.status === 'playing', 12000, 'warehouse game playing')
  for (let round = 1; round <= 6; round += 1) {
    if (first.settlement()) break
    const accepting = await waitUntil(
      () => first.latestRoom()?.phase === 'accepting' && first.latestRoom()?.round === round
        ? first.latestRoom()
        : first.latestRoom()?.status === 'finished'
          ? first.latestRoom()
          : null,
      20_000,
      `warehouse game round ${round}`,
    )
    if (accepting.status === 'finished') break
    first.send({ type: 'place_bid', amount: 10_000_000 })
    await waitUntil(
      () => Boolean(first.settlement())
        || first.latestRoom()?.status === 'finished'
        || first.latestRoom()?.round > round
        || first.latestRoom()?.phase === 'revealing',
      20_000,
      `warehouse game round ${round} submitted`,
    )
  }
  const settlement = await waitUntil(() => first.settlement(), 20_000, 'warehouse settlement')
  check('warehouse cloud test reaches a settled auction', Boolean(settlement?.settlementId))
  const settledProfile = await waitUntil(
    () => first.latestProfile()?.warehouse?.revision >= 3 ? first.latestProfile() : null,
    8000,
    'settlement warehouse revision',
  )
  check(
    'winner items are appended to the server-side cloud warehouse at settlement',
    settledProfile.warehouse.inventory.length > 2
      && settledProfile.warehouse.inventory.some((item) => item.source === 'multiplayer'),
    JSON.stringify({
      inventory: settledProfile.warehouse.inventory.length,
      revision: settledProfile.warehouse.revision,
    }),
  )

  const persisted = JSON.parse(readFileSync(join(DATA_DIR, 'players.json'), 'utf8'))
  const persistedProfile = Object.values(persisted.players).find((profile) => profile.name === '云仓测试')
  check(
    'warehouse state is persisted without touching account credentials',
    persistedProfile?.warehouse?.revision >= 3
      && persistedProfile.warehouse.exhibition.length === 0,
  )
} finally {
  try { first?.ws.close() } catch { /* ignore */ }
  try { second?.ws.close() } catch { /* ignore */ }
  server.kill()
  await delay(200)
  rmSync(DATA_DIR, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
