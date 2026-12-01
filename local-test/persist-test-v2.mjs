// Local integration test for gavel room persistence (no LLM, no network).
// - starts gavel-server/server.mjs on PORT 18999 with GAVEL_DATA_DIR=./tmp-data
// - game 1: one human creates a room, starts it (AI fills 3 seats), bids minimum each
//   round so rounds resolve immediately; asserts settlement + profile + players.json
// - game 2: human wins with a large round-1 bid; asserts winner profit/items
// - restarts the server process and asserts the profile survives
// Usage: node local-test/persist-test-v2.mjs
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const PORT = 18999
const DATA_DIR = new URL('../gavel-server/tmp-data/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const SERVER = `${SERVER_DIR}server.mjs`
rmSync(DATA_DIR, { recursive: true, force: true })

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function startServer() {
  return spawn(process.execPath, [SERVER], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      GAVEL_DATA_DIR: DATA_DIR,
      GAVEL_REQUIRE_ACCOUNT: '0',
      MAIBOT_MODEL_CONFIG: '/nonexistent/model_config.toml',
      GAVEL_LLM_API_KEY: '',
      GAVEL_LLM_BASE_URL: 'http://127.0.0.1:1',
    },
    stdio: 'ignore',
    windowsHide: true,
  })
}

async function waitHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`)
      if (res.ok) return await res.json()
    } catch { /* not up */ }
    await delay(100)
  }
  throw new Error('server did not start')
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
    const ctx = { ws, messages: [], waiters: [] }
    ws.addEventListener('open', () => resolve(ctx))
    ws.addEventListener('error', (e) => reject(new Error(`ws error ${e?.message || ''}`)))
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      msg._ts = Date.now()
      ctx.messages.push(msg)
      for (const waiter of [...ctx.waiters]) {
        if (waiter.predicate(msg)) {
          ctx.waiters = ctx.waiters.filter((w) => w !== waiter)
          waiter.resolve(msg)
        }
      }
    })
  })
}

function waitFor(ctx, predicate, timeoutMs = 20000) {
  const found = ctx.messages.find(predicate)
  if (found) return Promise.resolve(found)
  return new Promise((resolve, reject) => {
    const waiter = {
      predicate,
      resolve: (msg) => { clearTimeout(timer); resolve(msg) },
    }
    const timer = setTimeout(() => {
      ctx.waiters = ctx.waiters.filter((w) => w !== waiter)
      reject(new Error('timeout waiting for message'))
    }, timeoutMs)
    ctx.waiters.push(waiter)
  })
}

function send(ctx, payload) {
  ctx.ws.send(JSON.stringify(payload))
}

const latestRoom = (ctx) => [...ctx.messages].reverse().find((m) => m.type === 'room_state')?.room || null

async function playWithMinimumBids(ctx, timeoutMs = 60000) {
  const started = Date.now()
  const seenRounds = new Set()
  while (Date.now() - started < timeoutMs) {
    const room = latestRoom(ctx)
    if (room?.status === 'finished') return room
    if (room?.status === 'playing' && room.phase === 'accepting' && room.round > 0 && !room.submitted) {
      const key = `${room.round}:${room.minBid}`
      if (!seenRounds.has(key)) {
        seenRounds.add(key)
        send(ctx, { type: 'place_bid', amount: room.minBid })
      }
    }
    await delay(60)
  }
  throw new Error('game did not finish in time')
}

async function main() {
  let child = startServer()
  try {
    const health = await waitHealth()
    check('server starts + health', health.ok === true, JSON.stringify(health))

    const client = await connect()
    const playerId = 'local-test-player-1'
    send(client, { type: 'hello', playerId, name: '本地测试甲' })
    await waitFor(client, (m) => m.type === 'welcome')
    const initialProfile = await waitFor(client, (m) => m.type === 'profile')
    check(
      'hello -> profile sent (empty history)',
      Array.isArray(initialProfile.profile.history) && initialProfile.profile.history.length === 0,
      `games=${initialProfile.profile.stats.games}`,
    )

    send(client, { type: 'create_room', name: '本地测试甲', venueId: 'shell' })
    const created = await waitFor(client, (m) => m.type === 'room_state')
    const code = created.room.code
    check('create_room -> 6 char code', /^[A-Z2-9]{6}$/.test(code), code)

    send(client, { type: 'select_character', index: 1 })
    await waitFor(client, (m) => m.type === 'room_state' && m.room.seats.some((seat) => seat.isYou && seat.characterIndex === 1))
    send(client, { type: 'start_room' })
    const started = await waitFor(client, (m) => m.type === 'room_state' && m.room.status === 'playing')
    check('start_room fills 4 seats (3 AI)', started.room.seats.length === 4 && started.room.seats.filter((s) => s.isAI).length === 3)
    check('first round minimum bid is zero', started.room.round === 1 && started.room.minBid === 0)

    const finishedRoom = await playWithMinimumBids(client)
    check('game 1 reached finished state', finishedRoom.status === 'finished', `round=${finishedRoom.round}, winner=${finishedRoom.winnerName || 'flop'}`)

    const settlement = await waitFor(client, (m) => m.type === 'settlement', 20000)
    check('settlement received', Boolean(settlement.settlement?.settlementId), settlement.settlement?.settlementId)
    const myResult = settlement.settlement.results.find((r) => r.playerId === playerId)
    check('settlement contains self', Boolean(myResult), JSON.stringify(myResult))
    check('settlement id format', /^st-[A-Z2-9]{6}-\d+$/.test(settlement.settlement.settlementId || ''))
    check('settlement includes an authoritative realTotal', Number(settlement.settlement.realTotal) > 0, `${settlement.settlement.realTotal}`)
    check('settlement results only humans', settlement.settlement.results.length === 1)

    const updatedProfile = await waitFor(client, (m) => m.type === 'profile' && m.profile.history.length >= 1)
    check('profile updated after settle', updatedProfile.profile.stats.games === 1, JSON.stringify(updatedProfile.profile.stats))
    const record = updatedProfile.profile.history[0]
    check('history record matches settlement', record.settlementId === settlement.settlement.settlementId && record.roomCode === code)
    check('profile record has numeric profit', typeof record.profit === 'number', `profit=${record.profit}`)

    await delay(300)
    const file = `${DATA_DIR}players.json`
    check('players.json persisted', existsSync(file))
    const onDisk = JSON.parse(readFileSync(file, 'utf8'))
    check('players.json contains player + history', onDisk.players?.[playerId]?.history?.length >= 1, `players=${Object.keys(onDisk.players || {}).length}`)

    send(client, { type: 'get_profile' })
    await waitFor(client, (m) => m.type === 'profile' && m.profile.stats.games >= 1)
    check('get_profile returns latest stats', true)

    // --- game 2: human wins with a large round-1 bid; settlement must carry items + profit ---
    console.log('STEP game2: create room')
    send(client, { type: 'create_room', name: '本地测试甲', venueId: 'shell' })
    const created2 = await waitFor(client, (m) => m.type === 'room_state' && m.room.status === 'waiting' && m.room.code !== code)
    console.log('STEP game2: created', created2.room.code)
    send(client, { type: 'select_character', index: 1 })
    await waitFor(client, (m) => (
      m.type === 'room_state'
      && m.room.code === created2.room.code
      && m.room.seats.some((seat) => seat.isYou && seat.characterIndex === 1)
    ))
    send(client, { type: 'start_room' })
    await waitFor(client, (m) => m.type === 'room_state' && m.room.status === 'playing' && m.room.code === created2.room.code)
    console.log('STEP game2: playing, sending all-in bid')
    send(client, { type: 'place_bid', amount: 3_000_000 })
    const settlement2 = await waitFor(client, (m) => m.type === 'settlement' && m.settlement.roomCode === created2.room.code, 20000)
    console.log('STEP game2: settlement received')
    const myResult2 = settlement2.settlement.results.find((r) => r.playerId === playerId)
    check('game 2: human is winner', myResult2?.isWinner === true, JSON.stringify({ winner: settlement2.settlement.winnerName, price: settlement2.settlement.finalPrice }))
    check('game 2: winner items carried', (myResult2?.items || []).length > 0, `items=${myResult2?.items?.length}`)
    check('game 2: winner profit = realTotal - price', myResult2?.profit === settlement2.settlement.realTotal - settlement2.settlement.finalPrice, `profit=${myResult2?.profit}`)
    const profile2 = await waitFor(client, (m) => m.type === 'profile' && m.profile.history.length === 2)
    check('profile accumulates games/wins', profile2.profile.stats.games === 2 && profile2.profile.stats.wins === 1, JSON.stringify(profile2.profile.stats))

    client.ws.close()
    child.kill()
    await delay(600)

    child = startServer()
    const health2 = await waitHealth()
    check('restart: health + profiles loaded', health2.ok === true && health2.profiles >= 1, JSON.stringify(health2))
    const client2 = await connect()
    send(client2, { type: 'hello', playerId, name: '本地测试甲' })
    const profileAfterRestart = await waitFor(client2, (m) => m.type === 'profile')
    check(
      'restart: profile history survived',
      profileAfterRestart.profile.history.length === 2 && profileAfterRestart.profile.stats.games === 2,
      `games=${profileAfterRestart.profile.stats.games}, history=${profileAfterRestart.profile.history.length}`,
    )
    client2.ws.close()
  } finally {
    child.kill()
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

main().catch((error) => {
  console.error('TEST ERROR:', error)
  process.exitCode = 1
})
