import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'

const PORT = 18139
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = mkdtempSync(join(tmpdir(), 'gavel-entry-eligibility-'))
const results = []
let host
let guest
let server

function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

async function waitUntil(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await fn()
    if (value) return value
    await delay(50)
  }
  throw new Error(`timeout: ${label}`)
}

async function connectClient(id, name, currency) {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`${id} websocket failed`)), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: id, name, currency }))
  await waitUntil(() => messages.some((message) => message.type === 'welcome'), 8000, `${id} welcome`)
  return {
    ws,
    messages,
    send: (payload) => ws.send(JSON.stringify(payload)),
    room: () => [...messages].reverse().find((message) => message.type === 'room_state')?.room || null,
    latestError: () => [...messages].reverse().find((message) => message.type === 'error')?.message || '',
  }
}

function entryFeeRows(playerId) {
  const db = new DatabaseSync(join(DATA_DIR, 'gavel.db'), { readOnly: true })
  const count = db.prepare(`
    SELECT COUNT(*) AS count FROM asset_ledger
    WHERE kind = 'venue_entry_fee' AND player_id = ?
  `).get(playerId).count
  db.close()
  return count
}

async function main() {
  try {
    server = spawn(process.execPath, ['server.mjs'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        PORT: String(PORT),
        GAVEL_DATA_DIR: DATA_DIR,
        GAVEL_LOG_DIR: join(DATA_DIR, 'logs'),
        GAVEL_REQUIRE_ACCOUNT: '0',
        GAVEL_LLM_API_KEY: '',
        GAVEL_LLM_BASE_URL: 'http://127.0.0.1:1',
      },
      stdio: 'ignore',
      windowsHide: true,
    })
    await waitUntil(async () => {
      try {
        return (await fetch(`http://127.0.0.1:${PORT}/health`)).ok
      } catch {
        return false
      }
    }, 12_000, 'health')

    host = await connectClient('entry-host', '门槛房主', 2_000_000)
    guest = await connectClient('entry-guest', '门槛玩家', 2_000_000)
    host.send({ type: 'create_room', name: '门槛房主', venueId: 'coral' })
    const created = await waitUntil(() => host.room(), 8000, 'coral room')
    guest.send({ type: 'join_room', code: created.code, name: '门槛玩家' })
    await waitUntil(() => host.room()?.seats?.length === 2, 8000, 'guest joined')

    host.send({ type: 'select_character', index: 1 })
    guest.send({ type: 'select_character', index: 2 })
    await waitUntil(() => host.room()?.seats?.every((seat) => seat.characterIndex), 8000, 'characters selected')

    guest.send({ type: 'sync_currency', amount: 100_000 })
    await delay(150)
    guest.send({ type: 'set_ready', ready: true })
    await waitUntil(() => guest.latestError().includes('当前额度不足，不能准备'), 8000, 'guest below threshold')
    check(
      'player below venue threshold cannot ready',
      guest.latestError().includes('当前额度不足，不能准备')
        && host.room()?.seats?.find((seat) => seat.id === 'entry-guest')?.ready === false,
      guest.latestError(),
    )
    check('failed ready attempt does not charge entry fee', entryFeeRows('entry-guest') === 0)

    guest.send({ type: 'sync_currency', amount: 2_000_000 })
    await delay(150)
    guest.send({ type: 'set_ready', ready: true })
    await waitUntil(
      () => host.room()?.seats?.find((seat) => seat.id === 'entry-guest')?.ready === true,
      8000,
      'guest ready after restore',
    )

    host.send({ type: 'sync_currency', amount: 100_000 })
    await delay(150)
    host.send({ type: 'start_room' })
    await waitUntil(() => host.latestError().includes('房主无法开局'), 8000, 'host below threshold')
    check(
      'host below venue threshold cannot start',
      host.latestError().includes('房主无法开局')
        && host.room()?.status === 'waiting'
        && entryFeeRows('entry-host') === 0,
      host.latestError(),
    )

    host.send({ type: 'sync_currency', amount: 2_000_000 })
    await delay(150)
    host.send({ type: 'start_room' })
    await waitUntil(() => host.room()?.status === 'playing', 8000, 'room starts after restore')
    check(
      'room starts and charges once after both players meet the threshold',
      host.room()?.status === 'playing'
        && entryFeeRows('entry-host') === 1
        && entryFeeRows('entry-guest') === 1,
    )
  } finally {
    for (const client of [host, guest]) {
      try { client?.ws?.close() } catch { /* ignore */ }
    }
    if (server && server.exitCode === null) {
      server.kill()
      for (let index = 0; index < 20 && server.exitCode === null; index += 1) await delay(100)
      if (server.exitCode === null) server.kill('SIGKILL')
    }
    rmSync(DATA_DIR, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  const failed = results.filter((entry) => !entry.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) process.exitCode = 1
})
