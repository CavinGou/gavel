// One-off production smoke test for the persistence protocol + AI diversity.
// Runs against wss://maibot.cavingou.top/gavel-ws (single short-lived room).
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const WS = 'wss://maibot.cavingou.top/gavel-ws'
const playerId = `smoke-${randomUUID().slice(0, 8)}`
const name = 'Lead冒烟'
const messages = []
let ws

function connect() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(WS)
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', (e) => reject(new Error(`ws error ${e?.message || ''}`)))
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      messages.push(msg)
      if (msg.type === 'error') console.log('SERVER ERROR:', msg.message)
    })
  })
}

function send(payload) {
  ws.send(JSON.stringify(payload))
}

const waitFor = async (predicate, timeoutMs = 25000, label = '') => {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const found = messages.find(predicate)
    if (found) return found
    await delay(60)
  }
  throw new Error(`timeout waiting for ${label}`)
}

const latestRoom = () => [...messages].reverse().find((m) => m.type === 'room_state')?.room || null

try {
  await connect()
  send({ type: 'hello', playerId, name })
  const welcome = await waitFor((m) => m.type === 'welcome', 8000, 'welcome')
  console.log('welcome playerId=', welcome.playerId, 'llmEnabled=', welcome.llmEnabled)
  const profile0 = await waitFor((m) => m.type === 'profile', 8000, 'initial profile')
  console.log('initial profile stats=', JSON.stringify(profile0.profile.stats), 'history=', profile0.profile.history.length)

  send({ type: 'create_room', name, venueId: 'shell' })
  const created = await waitFor((m) => m.type === 'room_state', 8000, 'create room')
  console.log('room created:', created.room.code)
  send({ type: 'start_room' })
  await waitFor((m) => m.type === 'room_state' && m.room.status === 'playing', 8000, 'started')

  const seen = new Set()
  const aiBidSamples = []
  const started = Date.now()
  while (Date.now() - started < 60000) {
    const room = latestRoom()
    if (room?.status === 'finished') break
    if (room?.status === 'playing' && room.phase === 'accepting' && !room.submitted) {
      const key = `${room.round}:${room.minBid}`
      if (!seen.has(key)) {
        seen.add(key)
        send({ type: 'place_bid', amount: room.minBid })
        const aiLogs = (room.logs || []).filter((line) => line.startsWith('AI·') && line.includes('出价'))
        const lastTwo = aiLogs.slice(-2)
        if (lastTwo.length === 2 && room.round >= 1) {
          const amounts = lastTwo.map((line) => Number((line.match(/出价\s*([\d,]+)/)?.[1] || '0').replace(/,/g, '')))
          aiBidSamples.push({ round: room.round, amounts })
        }
      }
    }
    await delay(60)
  }
  const finished = latestRoom()
  console.log('finished:', finished?.status, 'round=', finished?.round, 'winner=', finished?.winnerName || '流拍', 'price=', finished?.finalPrice)
  console.log('AI bid samples (last two log lines per sampled round):', JSON.stringify(aiBidSamples.slice(-8)))

  const settlement = await waitFor((m) => m.type === 'settlement', 20000, 'settlement')
  console.log('settlement id=', settlement.settlement.settlementId, 'results=', JSON.stringify(settlement.settlement.results.map((r) => ({ name: r.name, isWinner: r.isWinner, profit: r.profit, dividend: r.dividend, items: r.items.length }))))
  const profileAfter = await waitFor((m) => m.type === 'profile' && m.profile.history.some((h) => h.settlementId === settlement.settlement.settlementId), 10000, 'profile after settle')
  console.log('profile after settle stats=', JSON.stringify(profileAfter.profile.stats), 'history[0].roomCode=', profileAfter.profile.history[0].roomCode)
  console.log('SMOKE PASS')
  ws.close()
  process.exitCode = 0
} catch (error) {
  console.error('SMOKE FAIL:', error)
  try { ws?.close() } catch { /* ignore */ }
  process.exitCode = 1
}
