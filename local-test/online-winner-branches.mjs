// Online coverage for settlement winner + dividend branches (two human clients).
// A creates room, B joins, A starts. A bids 3,000,000 (>= AI willing caps -> all AI pass),
// B passes -> single active bidder -> A wins immediately at 3,000,000.
// Expected: A: isWinner=true, profit=realTotal-3,000,000, items non-empty;
//           B: isWinner=false, dividend=round(max(0, 3,000,000-realTotal)*0.1) (0 if no loss).
// Also checks each client's profile stats updated.
const WS = 'wss://maibot.cavingou.top/gavel-ws'
const roomVenue = 'shell'

function connect(label) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS)
    const ctx = { label, ws, messages: [], waiters: [] }
    ws.addEventListener('open', () => resolve(ctx))
    ws.addEventListener('error', () => reject(new Error(`${label} ws error`)))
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

function waitFor(ctx, predicate, timeoutMs = 20000, label = '') {
  const found = ctx.messages.find(predicate)
  if (found) return Promise.resolve(found)
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve: (msg) => { clearTimeout(timer); resolve(msg) } }
    const timer = setTimeout(() => {
      ctx.waiters = ctx.waiters.filter((w) => w !== waiter)
      reject(new Error(`${ctx.label} timeout: ${label}`))
    }, timeoutMs)
    ctx.waiters.push(waiter)
  })
}

const send = (ctx, payload) => ctx.ws.send(JSON.stringify(payload))
const latestRoom = (ctx) => [...ctx.messages].reverse().find((m) => m.type === 'room_state')?.room || null

const suffix = Math.random().toString(36).slice(2, 8)
const A = await connect('A')
const B = await connect('B')
const aId = `pb-winner-a-${suffix}`
const bId = `pb-winner-b-${suffix}`

send(A, { type: 'hello', playerId: aId, name: 'PB赢家甲' })
send(B, { type: 'hello', playerId: bId, name: 'PB见证乙' })
await waitFor(A, (m) => m.type === 'welcome', 8000, 'welcome A')
await waitFor(B, (m) => m.type === 'welcome', 8000, 'welcome B')
const aProfile0 = await waitFor(A, (m) => m.type === 'profile', 8000, 'profile A')
const bProfile0 = await waitFor(B, (m) => m.type === 'profile', 8000, 'profile B')
console.log('initial stats A/B:', JSON.stringify(aProfile0.profile.stats), JSON.stringify(bProfile0.profile.stats))

send(A, { type: 'create_room', name: 'PB赢家甲', venueId: roomVenue })
const created = await waitFor(A, (m) => m.type === 'room_state' && m.room.status === 'waiting', 8000, 'create')
const code = created.room.code
console.log('room:', code)
send(B, { type: 'join_room', code, name: 'PB见证乙' })
await waitFor(A, (m) => m.type === 'room_state' && m.room.seats.filter((s) => !s.isAI).length === 2, 8000, 'B joined')

send(A, { type: 'start_room' })
await waitFor(A, (m) => m.type === 'room_state' && m.room.status === 'playing', 8000, 'started')
await waitFor(B, (m) => m.type === 'room_state' && m.room.status === 'playing', 8000, 'started B')

send(A, { type: 'place_bid', amount: 3_000_000 })
send(B, { type: 'pass_round' })

const aSettlementMsg = await waitFor(A, (m) => m.type === 'settlement', 20000, 'settlement A')
const bSettlementMsg = await waitFor(B, (m) => m.type === 'settlement', 20000, 'settlement B')
const s = aSettlementMsg.settlement
const aResult = s.results.find((r) => r.playerId === aId)
const bResult = s.results.find((r) => r.playerId === bId)
const expectedDividend = Math.round(Math.max(0, (s.finalPrice || 0) - s.realTotal) * 0.1)

console.log('settlement:', s.settlementId, 'winner=', s.winnerName, 'price=', s.finalPrice, 'realTotal=', s.realTotal)
console.log('A result:', JSON.stringify({ win: aResult.isWinner, profit: aResult.profit, items: aResult.items.length }))
console.log('B result:', JSON.stringify({ win: bResult.isWinner, profit: bResult.profit, dividend: bResult.dividend }))
console.log('settlements identical:', JSON.stringify(aSettlementMsg.settlement) === JSON.stringify(bSettlementMsg.settlement))

const checks = [
  ['A is winner', aResult.isWinner === true],
  ['A profit = realTotal - price', aResult.profit === s.realTotal - s.finalPrice],
  ['A items carried', (aResult.items || []).length > 0],
  ['B not winner', bResult.isWinner === false],
  ['B dividend rule', bResult.dividend === expectedDividend && bResult.profit === expectedDividend],
  ['both settlements identical', JSON.stringify(aSettlementMsg.settlement) === JSON.stringify(bSettlementMsg.settlement)],
  ['settlementId format', /^st-[A-Z2-9]{6}-\d+$/.test(s.settlementId)],
]
const aProfile1 = await waitFor(A, (m) => m.type === 'profile' && m.profile.history.some((h) => h.settlementId === s.settlementId), 10000, 'profile A after')
const bProfile1 = await waitFor(B, (m) => m.type === 'profile' && m.profile.history.some((h) => h.settlementId === s.settlementId), 10000, 'profile B after')
checks.push(['A profile games+1/wins+1', aProfile1.profile.stats.games === aProfile0.profile.stats.games + 1 && aProfile1.profile.stats.wins === aProfile0.profile.stats.wins + 1])
checks.push(['B profile games+1/wins unchanged', bProfile1.profile.stats.games === bProfile0.profile.stats.games + 1 && bProfile1.profile.stats.wins === bProfile0.profile.stats.wins])

let failed = 0
for (const [id, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}`)
  if (!ok) failed += 1
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
A.ws.close()
B.ws.close()
if (failed) process.exitCode = 1
