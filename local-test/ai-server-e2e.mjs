import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { gunzipSync } from 'node:zlib'

const PORT = 18123
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = join(SERVER_DIR, 'tmp-data-ai-e2e')
const LOG_DIR = join(SERVER_DIR, 'tmp-logs-ai-e2e')

let llmRequests = 0
const mockLLM = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url !== '/chat/completions') {
      res.writeHead(404).end('not found')
      return
    }
    try {
      const payload = JSON.parse(body)
      if (!Array.isArray(payload.messages)) throw new Error('messages missing')
    } catch {
      res.writeHead(400).end('bad request')
      return
    }
    llmRequests += 1
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            action: 'bid',
            amount: 30_000,
            confidence: 0.8,
            reason: 'mock room decision',
          }),
        },
      }],
    }))
  })
})

await new Promise((resolve) => mockLLM.listen(0, '127.0.0.1', resolve))
const address = mockLLM.address()

rmSync(DATA_DIR, { recursive: true, force: true })
rmSync(LOG_DIR, { recursive: true, force: true })
const server = spawn(process.execPath, [join(SERVER_DIR, 'server.mjs')], {
  cwd: SERVER_DIR,
  env: {
    ...process.env,
    PORT: String(PORT),
    GAVEL_DATA_DIR: DATA_DIR,
    GAVEL_LOG_DIR: LOG_DIR,
    GAVEL_LOG_RETENTION_MS: '86400000',
    GAVEL_REQUIRE_ACCOUNT: '0',
    GAVEL_LLM_PROVIDER: 'Mock',
    GAVEL_LLM_BASE_URL: `http://127.0.0.1:${address.port}`,
    GAVEL_LLM_API_KEY: 'test-key',
    GAVEL_LLM_MODEL: 'mock-model',
    GAVEL_LLM_CLIENT_TYPE: 'openai',
    GAVEL_LLM_TIMEOUT_MS: '3000',
  },
  stdio: 'ignore',
  windowsHide: true,
})

const results = []
const check = (id, ok, detail = '') => {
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

function readAuditRecords() {
  const records = []
  let names = []
  try {
    names = readdirSync(LOG_DIR)
  } catch {
    return records
  }
  for (const name of names.filter((entry) => entry.startsWith('gavel-') && entry.endsWith('.ndjson'))) {
    const text = readFileSync(join(LOG_DIR, name), 'utf8')
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        records.push(JSON.parse(line))
      } catch {
        // The active writer may be appending the final line while it is read.
      }
    }
  }
  return records
}

function decodeAuditPayload(record) {
  if (!record?.payload || record.payloadEncoding !== 'gzip+base64') return null
  try {
    return JSON.parse(gunzipSync(Buffer.from(record.payload, 'base64')).toString('utf8'))
  } catch {
    return null
  }
}

let ws = null
const messages = []
let send = () => {}
const roomOf = () => [...messages].reverse().find((message) => message.type === 'room_state')?.room ?? null

try {
  const health = await waitUntil(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/health`)
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }, 10_000, 'health')
  check('server reports LLM enabled', health.llmEnabled === true, JSON.stringify(health))

  ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('websocket error')), { once: true })
  })
  send = (payload) => ws.send(JSON.stringify(payload))

  send({ type: 'hello', playerId: 'ai-e2e-host', name: 'AI联调', currency: 10_000_000 })
  await waitUntil(() => messages.some((message) => message.type === 'welcome'), 8000, 'welcome')
  send({ type: 'create_room', name: 'AI联调', venueId: 'shell' })
  await waitUntil(() => roomOf()?.status === 'waiting', 8000, 'waiting room')
  send({ type: 'select_character', index: 1 })
  send({ type: 'select_instrument_group', name: '初级泛用仪器组' })
  await waitUntil(
    () => roomOf()?.seats.find((seat) => seat.id === 'ai-e2e-host')?.instrumentGroup === '初级泛用仪器组',
    8000,
    'host loadout',
  )
  send({ type: 'start_room' })
  const playing = await waitUntil(() => roomOf()?.status === 'playing' ? roomOf() : null, 12_000, 'playing')
  const aiSeats = playing.seats.filter((seat) => seat.isAI)
  check('AI seats selected instrument groups', aiSeats.length === 3 && aiSeats.every((seat) => Boolean(seat.instrumentGroup)), JSON.stringify(aiSeats.map((seat) => seat.instrumentGroup)))

  await waitUntil(() => llmRequests > 0, 5_000, 'AI starts before human bid')
  const requestsBeforeHumanBid = llmRequests
  check(
    'AI starts thinking when the round opens instead of waiting for a human bid',
    requestsBeforeHumanBid > 0
      && roomOf()?.phase === 'accepting'
      && roomOf()?.seats.find((seat) => seat.id === 'ai-e2e-host')?.submittedRound !== 1,
    JSON.stringify({ requestsBeforeHumanBid, phase: roomOf()?.phase }),
  )

  const bidAt = Date.now()
  send({ type: 'place_bid', amount: 30_000 })
  const next = await waitUntil(() => {
    const room = roomOf()
    return room && (room.status === 'finished' || (room.status === 'playing' && room.round >= 2)) ? room : null
  }, 15_000, 'AI decision round')
  const decisionElapsed = Date.now() - bidAt
  check(
    'AI decisions do not restart their thinking interval after a human bid',
    decisionElapsed < 6_500,
    `${decisionElapsed}ms`,
  )
  const revealedAiSeats = next.seats.filter((seat) => seat.isAI)
  const biddingAiCount = revealedAiSeats.filter((seat) => {
    const round = seat.rounds?.find((entry) => entry.round === 1)
    return round?.bid !== null && round?.bid !== undefined
  }).length
  check('LLM is called for every AI that chooses to bid', llmRequests >= biddingAiCount, JSON.stringify({ llmRequests, biddingAiCount }))
  check(
    'AI instruments are revealed with completed round',
    revealedAiSeats.some((seat) => Boolean(seat.rounds?.find((entry) => entry.round === 1)?.instrument)),
    JSON.stringify(revealedAiSeats.map((seat) => seat.rounds)),
  )
  check('AI bids entered the resolved round', next.logs.some((line) => aiSeats.some((seat) => line.includes(seat.name) && line.includes('出价'))))

  const errorRoom = await waitUntil(
    () => roomOf()?.phase === 'accepting' && roomOf()?.round === 2 ? roomOf() : null,
    10_000,
    'round 2 accepting',
  )
  if (errorRoom) {
    send({ type: 'place_bid', amount: -1 })
    await waitUntil(
      () => messages.some((message) => message.type === 'error' && message.message.includes('最低出价')),
      5000,
      'operation error response',
    )
  }

  const audit = await waitUntil(() => {
    const records = readAuditRecords()
    const prompts = records.filter((record) => record.event === 'ai.prompt')
    const responses = records.filter((record) => record.event === 'ai.response')
    const snapshots = records.filter((record) => record.category === 'snapshot')
    return prompts.length && responses.length && snapshots.length ? records : null
  }, 10_000, 'audit logs')
  const decoded = audit.map((record) => ({ record, payload: decodeAuditPayload(record) }))
  const c2s = decoded.find((entry) => entry.record.direction === 'c2s' && entry.record.event === 'place_bid')
  const s2c = decoded.find((entry) => entry.record.direction === 's2c' && entry.record.event === 'room_state')
  const aiPrompt = decoded.find((entry) => entry.record.event === 'ai.prompt')
  const aiResponse = decoded.find((entry) => entry.record.event === 'ai.response' && entry.payload?.ok)
  const snapshot = decoded.find((entry) =>
    entry.record.category === 'snapshot'
    && ['round_start', 'round_resolve'].includes(entry.record.event),
  )
  check(
    'audit log records both C2S operations and S2C responses',
    c2s?.payload?.type === 'place_bid'
      && c2s?.payload?.amount === 30_000
      && s2c?.payload?.type === 'room_state'
      && Boolean(s2c?.payload?.room),
  )
  check(
    'audit log records failed operations with action and round',
    audit.some((record) =>
      record.event === 'operation.error'
      && record.data?.action === 'place_bid'
      && record.data?.round === 2,
    ),
  )
  check(
    'audit log contains the full AI prompt and final model output',
    aiPrompt?.payload?.messages?.length === 2
      && aiPrompt.payload.messages[0]?.role === 'system'
      && aiPrompt.payload.messages[1]?.role === 'user'
      && aiResponse?.payload?.outputText?.includes('"amount":30000')
      && aiResponse.payload.parsedDecision?.amount === 30_000,
  )
  check(
    'compact box snapshot contains a 10-column truth grid and viewer knowledge',
    snapshot?.payload?.schema === 'gavel-box-snapshot-v1'
      && snapshot.payload.width === 10
      && Buffer.from(snapshot.payload.grid, 'base64').length === snapshot.payload.rows * 10
      && snapshot.payload.viewers?.length === 4
      && snapshot.payload.dictionary?.length > 0
      && snapshot.payload.viewers.every((viewer) => Buffer.from(viewer.grid, 'base64').length === snapshot.payload.rows * 10),
  )
  const auditSearchText = JSON.stringify(decoded)
  check(
    'audit logs never contain the LLM API key',
    !auditSearchText.includes('test-key'),
  )
} catch (error) {
  console.error('AI SERVER E2E ERROR:', error)
  process.exitCode = 1
} finally {
  try { ws?.close() } catch { /* ignore */ }
  server.kill()
  await new Promise((resolve) => mockLLM.close(resolve))
  await delay(250)
  rmSync(DATA_DIR, { recursive: true, force: true })
  rmSync(LOG_DIR, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
