// 验证：真人弃权、场上只剩 AI 时，不再等待 35 秒倒计时，快速结算。
const PORT = Number(process.env.PORT || 18002)
const URL_WS = process.env.WS_URL || `ws://127.0.0.1:${PORT}/gavel-ws`

const results = []
const check = (id, ok, detail = '') => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const ws = new WebSocket(URL_WS)
  const messages = []
  let room = null
  let startedAt = 0
  let passedAt = 0
  ws.addEventListener('message', (event) => {
    let message
    try { message = JSON.parse(String(event.data)) } catch { return }
    messages.push(message)
    if (message.type === 'room_state') room = message.room
  })
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', reject)
  })
  ws.send(JSON.stringify({ type: 'hello', playerId: 'ai-only-test', name: '测试玩家' }))
  await delay(300)
  ws.send(JSON.stringify({ type: 'create_room', name: '测试玩家', venueId: 'shell' }))
  for (let i = 0; i < 80 && !room; i += 1) await delay(100)
  check('room created', Boolean(room?.code))
  ws.send(JSON.stringify({ type: 'select_character', index: 1 }))
  ws.send(JSON.stringify({ type: 'select_instrument_group', name: '初级泛用仪器组' }))
  await delay(300)
  startedAt = Date.now()
  ws.send(JSON.stringify({ type: 'start_room' }))
  for (let i = 0; i < 100 && room?.status !== 'playing'; i += 1) await delay(100)
  check('game started with AI', room?.status === 'playing', room?.status)
  passedAt = Date.now()
  ws.send(JSON.stringify({ type: 'pass_round' }))
  for (let i = 0; i < 100 && room?.status !== 'finished'; i += 1) await delay(100)
  const elapsed = Date.now() - passedAt
  check('AI-only rounds finish quickly without 35s timer', room?.status === 'finished' && elapsed < 8000, `status=${room?.status}, elapsed=${elapsed}ms`)
  check('settlement delivered', messages.some((message) => message.type === 'settlement'))
  try { ws.close() } catch { /* ignore */ }
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`)
  if (results.some((r) => !r.ok)) process.exitCode = 1
}

main().catch((error) => { console.error('AI ONLY TEST ERROR:', error); process.exitCode = 1 })
