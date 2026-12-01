// Round-6 overtime rules test (4 human players, no AI seats).
// Official rule: only round-5 tied leaders may bid in round 6, each bid must be >= their own
// round-5 bid, and a round-6 tie means the auction is void (flop).
//
// Scenario per room:
//   rounds 1-4: everyone bids their current minimum (strict outbid)
//   round 5:   C,D bid m; A bids m+50k; B matches A's price (round-5 matching is allowed)
//              -> leaders A,B tied at m+50k; C,D not tied
//   round 6:   C/D must get "第 6 回合加赛仅限第 5 回合并列领先者。" error
//              room 1: A and B both bid their floor -> tie -> flop
//              room 2: A bids floor, B bids floor+50k -> B wins
//
// Usage: node local-test/round6-rules.mjs                                       (local server)
//        WS_URL=wss://maibot.cavingou.top/gavel-ws node local-test/round6-rules.mjs  (production)
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const PROD = Boolean(process.env.WS_URL)
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:18998/gavel-ws'
const PORT = 18998
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = `${SERVER_DIR}tmp-data-round6/`

const results = []
const clients = []
function check(id, ok, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function startServer() {
  rmSync(DATA_DIR, { recursive: true, force: true })
  return spawn(process.execPath, [`${SERVER_DIR}server.mjs`], {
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
  throw new Error('local server did not start')
}

function connect(label, playerId, name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL)
    const ctx = { label, playerId, name, ws, messages: [] }
    ws.addEventListener('open', () => {
      send(ctx, { type: 'hello', playerId, name })
      resolve(ctx)
    })
    ws.addEventListener('error', () => reject(new Error(`${label} ws error`)))
    ws.addEventListener('message', (ev) => ctx.messages.push({ ...JSON.parse(ev.data), _ts: Date.now() }))
  })
}

const send = (ctx, payload) => ctx.ws.send(JSON.stringify(payload))
const roomOf = (ctx) => [...ctx.messages].reverse().find((m) => m.type === 'room_state')?.room || null
const lastError = (ctx) => ctx.messages.filter((m) => m.type === 'error').at(-1)?.message || ''

async function waitUntil(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = fn()
    if (value) return value
    await delay(40)
  }
  throw new Error(`timeout: ${label}`)
}

const waitRound = (ctx, round, timeoutMs = 15000) => waitUntil(
  () => {
    const room = roomOf(ctx)
    return room && room.status === 'playing' && room.round === round && room.phase === 'accepting' ? room : null
  },
  timeoutMs,
  `${ctx.label} round ${round} accepting`,
)

async function bidMinimum(ctx) {
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const room = await waitUntil(
      () => {
        const r = roomOf(ctx)
        return r && r.status === 'playing' && r.phase === 'accepting' && !r.submitted && r.minBid !== null ? r : null
      },
      12000,
      `${ctx.label} bid window`,
    )
    const round = room.round
    send(ctx, { type: 'place_bid', amount: room.minBid })
    const settled = await waitUntil(
      () => {
        const latest = roomOf(ctx)
        if (latest && (latest.submitted || latest.round !== round || latest.status !== 'playing')) return 'accepted'
        const err = ctx.messages.filter((m) => m.type === 'error').at(-1)
        if (err && err.message.includes('最低出价')) return 'stale-min'
        if (err && err.message.includes('已经提交过')) return 'duplicate'
        return null
      },
      4000,
      `${ctx.label} bid ack`,
    )
    if (settled === 'accepted' || settled === 'duplicate') return
    await delay(150)
  }
  throw new Error(`${ctx.label} could not place minimum bid`)
}

async function bidExact(ctx, amount) {
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    const room = await waitUntil(
      () => {
        const r = roomOf(ctx)
        return r && r.status === 'playing' && r.phase === 'accepting' && !r.submitted && r.minBid !== null ? r : null
      },
      12000,
      `${ctx.label} explicit bid window`,
    )
    const round = room.round
    send(ctx, { type: 'place_bid', amount })
    const settled = await waitUntil(
      () => {
        const latest = roomOf(ctx)
        if (latest && (latest.submitted || latest.round !== round || latest.status !== 'playing')) return 'accepted'
        const err = ctx.messages.filter((m) => m.type === 'error').at(-1)
        if (err && err.message.includes('最低出价')) return 'stale-min'
        if (err && err.message.includes('已经提交过')) return 'duplicate'
        return null
      },
      4000,
      `${ctx.label} explicit bid ack`,
    )
    if (settled === 'accepted' || settled === 'duplicate') return
    if (settled === 'stale-min') {
      // refresh the requested amount from the latest minimum + delta
      const latest = roomOf(ctx)
      amount = Math.max(amount, (latest?.minBid || amount))
    }
    await delay(150)
  }
  throw new Error(`${ctx.label} could not place explicit bid`)
}

async function runGame(players, { round6Tie }) {
  const host = players[0]
  send(host, { type: 'create_room', name: host.name, venueId: 'shell' })
  const created = await waitUntil(() => {
    const r = roomOf(host)
    return r && r.status === 'waiting' && r.code ? r : null
  }, 12000, 'create room')
  const code = created.code
  for (let i = 1; i < players.length; i += 1) {
    send(players[i], { type: 'join_room', code, name: players[i].name })
    await waitUntil(() => {
      const r = roomOf(players[i])
      return r && r.code === code && r.seats.filter((s) => !s.isAI).length >= i + 1 ? r : null
    }, 12000, `player ${i} joined`)
  }
  await waitUntil(() => {
    const r = roomOf(host)
    return r && r.seats.length === 4 ? r : null
  }, 12000, '4 humans seated')
  send(host, { type: 'start_room' })

  for (let round = 1; round <= 4; round += 1) {
    await waitRound(host, round)
    for (const client of players) await bidMinimum(client)
  }

  const r5 = await waitRound(host, 5)
  await bidMinimum(players[2])
  await bidMinimum(players[3])
  await delay(120)
  const m = (roomOf(players[2])?.currentMax || r5.minBid)
  await bidExact(players[0], m + 50000)
  const aBid = roomOf(players[0])?.seats.find((s) => s.isYou)?.bid || m + 50000
  await bidExact(players[1], aBid)

  const r6 = await waitRound(host, 6)
  const tiePrice = aBid
  check('round 5 tie -> round 6 with tieBreakSeatIds (2 leaders)', Array.isArray(r6.tieBreakSeatIds) && r6.tieBreakSeatIds.length === 2, JSON.stringify(r6.tieBreakSeatIds))
  const tied = r6.seats.filter((s) => r6.tieBreakSeatIds?.includes(s.id)).map((s) => s.name).sort()
  check('tied leaders are A and B', tied.join(',') === [players[0].name, players[1].name].sort().join(','), tied.join(','))
  const inactive = r6.seats.filter((s) => r6.tieBreakSeatIds && !r6.tieBreakSeatIds.includes(s.id) && !s.active).map((s) => s.name).sort()
  check('C/D are inactive in round 6', inactive.join(',') === [players[2].name, players[3].name].sort().join(','), inactive.join(','))
  check('A minBid in round 6 equals own round-5 bid', roomOf(players[0])?.minBid === tiePrice, `${roomOf(players[0])?.minBid} vs ${tiePrice}`)
  check('B minBid in round 6 equals own round-5 bid', roomOf(players[1])?.minBid === tiePrice, `${roomOf(players[1])?.minBid} vs ${tiePrice}`)

  await waitRound(players[2], 6)
  send(players[2], { type: 'place_bid', amount: tiePrice + 100000 })
  await waitUntil(() => lastError(players[2]).includes('第 6 回合加赛仅限'), 6000, 'C rejection')
  check('C bid rejected with round-6 eligibility error', lastError(players[2]) === '第 6 回合加赛仅限第 5 回合并列领先者。', lastError(players[2]))
  send(players[3], { type: 'pass_round' })
  await waitUntil(() => lastError(players[3]).includes('第 6 回合加赛仅限'), 6000, 'D rejection')
  check('D pass rejected with round-6 eligibility error', lastError(players[3]) === '第 6 回合加赛仅限第 5 回合并列领先者。', lastError(players[3]))

  if (round6Tie) {
    await bidExact(players[0], tiePrice)
    await delay(120)
    await bidExact(players[1], tiePrice)
  } else {
    await bidExact(players[0], tiePrice)
    await delay(120)
    await bidExact(players[1], tiePrice + 50000)
  }

  const finished = await waitUntil(() => {
    const r = roomOf(host)
    return r && r.status === 'finished' ? r : null
  }, 15000, 'finished')
  const settlement = await waitUntil(() => host.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement || null, 12000, 'settlement')
  const logText = (finished.logs || []).join('\n')
  check('eligibility log written', logText.includes('第 6 回合加赛：仅第 5 回合并列'), '')
  return { finished, settlement, logText, floor: tiePrice }
}

let server
try {
  if (!PROD) {
    server = startServer()
    const health = await waitHealth()
    check('local server started', health.ok === true, JSON.stringify(health))
  }
  const suffix = Math.random().toString(36).slice(2, 8)
  for (let i = 0; i < 4; i += 1) {
    let ctx = null
    for (let attempt = 1; attempt <= 4 && !ctx; attempt += 1) {
      try {
        ctx = await connect(`P${i}`, `r6-${i}-${suffix}`, `P${i}-${['房主', '买家乙', '买家丙', '买家丁'][i]}`)
      } catch (error) {
        console.log(`P${i} connect attempt ${attempt} failed: ${error.message}`)
        await delay(600)
      }
    }
    if (!ctx) throw new Error(`P${i} could not connect`)
    clients.push(ctx)
    await waitUntil(() => ctx.messages.find((m) => m.type === 'welcome'), 10000, `P${i} welcome`)
    await delay(250)
  }

  const g1 = await runGame(clients, { round6Tie: true })
  check('game 1: round-6 tie means flop', g1.finished.winnerId === null && g1.finished.finalPrice === null, `winner=${g1.finished.winnerName || 'none'}`)
  check('game 1: flop log written', g1.logText.includes('第 6 回合加赛仍出现并列'), '')
  check('game 1: settlement has no winner', g1.settlement.winnerId === null, g1.settlement.settlementId)
  check('game 1: settlement covers 4 humans', g1.settlement.results.length === 4, `results=${g1.settlement.results.length}`)

  const g2 = await runGame(clients, { round6Tie: false })
  const winner = g2.settlement.results.find((r) => r.playerId === clients[1].playerId)
  check('game 2: B wins uniquely in round 6', g2.settlement.winnerId === clients[1].playerId && winner?.isWinner === true, `winner=${g2.settlement.winnerName}, price=${g2.settlement.finalPrice}`)
  check('game 2: winner profit = realTotal - price', winner?.profit === g2.settlement.realTotal - g2.settlement.finalPrice, `profit=${winner?.profit}`)
  check('game 2: round-6 bids respected floor', g2.settlement.finalPrice === g2.floor + 50000, `${g2.settlement.finalPrice} vs ${g2.floor + 50000}`)
} catch (error) {
  console.error('TEST ERROR:', error)
  process.exitCode = 1
} finally {
  for (const client of clients) {
    try { client.ws.close() } catch { /* ignore */ }
  }
  if (server) server.kill()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
