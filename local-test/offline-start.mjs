import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const PORT = 18138
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = mkdtempSync(join(tmpdir(), 'gavel-offline-start-'))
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

async function connectClient(id, name) {
  const messages = []
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/gavel-ws`)
  ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error(`${id} websocket failed`)), { once: true })
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: id, name, currency: 10_000_000 }))
  await waitUntil(() => messages.some((message) => message.type === 'welcome'), 8000, `${id} welcome`)
  return {
    ws,
    messages,
    send: (payload) => ws.send(JSON.stringify(payload)),
    room: () => [...messages].reverse().find((message) => message.type === 'room_state')?.room || null,
    error: () => [...messages].reverse().find((message) => message.type === 'error')?.message || '',
  }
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

  host = await connectClient('offline-host', '房主')
  host.send({ type: 'create_room', name: '房主', venueId: 'shell' })
  const created = await waitUntil(() => host.room(), 8000, 'room created')
  const code = created.code

  guest = await connectClient('offline-guest', '离线测试客')
  guest.send({ type: 'join_room', code, name: '离线测试客' })
  await waitUntil(() => host.room()?.seats?.length === 2, 8000, 'guest joined')

  host.send({ type: 'select_character', index: 1 })
  guest.send({ type: 'select_character', index: 2 })
  await waitUntil(() => host.room()?.seats?.every((seat) => seat.characterIndex), 8000, 'characters selected')
  guest.send({ type: 'set_ready', ready: true })
  await waitUntil(
    () => host.room()?.seats?.find((seat) => seat.id === 'offline-guest')?.ready === true,
    8000,
    'guest ready',
  )

  guest.ws.close()
  await waitUntil(
    () => host.room()?.seats?.find((seat) => seat.id === 'offline-guest')?.connected === false,
    8000,
    'guest offline',
  )
  host.send({ type: 'start_room' })
  await waitUntil(() => host.error().includes('等待玩家重新连接'), 8000, 'offline start rejected')
  check(
    'room cannot start while a human seat is offline',
    host.room()?.status === 'waiting' && host.error().includes('等待玩家重新连接'),
    host.error(),
  )

  guest = await connectClient('offline-guest', '离线测试客')
  guest.send({ type: 'resume_room', code })
  await waitUntil(
    () => host.room()?.seats?.find((seat) => seat.id === 'offline-guest')?.connected === true,
    8000,
    'guest reconnected',
  )
  host.send({ type: 'start_room' })
  await waitUntil(() => host.room()?.status === 'playing', 8000, 'room starts after reconnect')
  check('room can start after the player reconnects', host.room()?.status === 'playing')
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
