// 多人真实数据版后端验收（本地 18002）：
// A) 2 真人 + 2 AI 完整对局（独立出价、买断、真实结算、分红、档案）
// B) 4 真人：第 5 回合并列 → 第 6 回合仅并列者可出价；再并列作废；非并列者报错
// C) 4 真人：第 6 回合加价 → 成交；结算真实价格
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'

const PORT = 18002
const PROD = Boolean(process.env.WS_URL)
const WS_URL = process.env.WS_URL || `ws://127.0.0.1:${PORT}/gavel-ws`
const SERVER_DIR = new URL('../gavel-server/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DATA_DIR = `${SERVER_DIR}tmp-data-mp/`

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function startServer() {
  rmSync(DATA_DIR, { recursive: true, force: true })
  mkdirSync(DATA_DIR, { recursive: true })
  const emptyGroupProfile = (playerId, name) => ({
    playerId,
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    stats: { games: 0, wins: 0, totalProfit: 0, bestProfit: 0 },
    history: [],
    currency: 10_000_000,
    ownedInstrumentGroups: ['初级数据仪器组'],
    instrumentInventory: { '初级数据仪器组': [] },
  })
  writeFileSync(`${DATA_DIR}players.json`, JSON.stringify({
    version: 2,
    players: {
      'mp-zero-a': emptyGroupProfile('mp-zero-a', 'I-零库存A'),
      'mp-zero-b': emptyGroupProfile('mp-zero-b', 'I-零库存B'),
      'mp-zero-c': emptyGroupProfile('mp-zero-c', 'I-零库存C'),
    },
  }))
  return spawn(process.execPath, [`${SERVER_DIR}server.mjs`], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: String(PORT), GAVEL_DATA_DIR: DATA_DIR, GAVEL_REQUIRE_ACCOUNT: '0' },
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

function connect(label, playerId, name, currency) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL)
    const ctx = { label, playerId, name, ws, messages: [] }
    ws.addEventListener('open', () => {
      send(ctx, { type: 'hello', playerId, name, ...(Number.isFinite(currency) ? { currency } : {}) })
      resolve(ctx)
    })
    ws.addEventListener('error', () => reject(new Error(`${label} ws error`)))
    ws.addEventListener('message', (ev) => ctx.messages.push({ ...JSON.parse(ev.data), _ts: Date.now() }))
  })
}

const send = (ctx, payload) => ctx.ws.send(JSON.stringify(payload))
const roomOf = (ctx) => [...ctx.messages].reverse().find((m) => m.type === 'room_state')?.room || null
const errorsOf = (ctx) => ctx.messages.filter((m) => m.type === 'error')
const lastError = (ctx) => errorsOf(ctx).at(-1)?.message || ''

async function waitUntil(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = fn()
    if (value) return value
    await delay(40)
  }
  throw new Error(`timeout: ${label}`)
}

const waitWelcome = (ctx) => waitUntil(() => ctx.messages.find((m) => m.type === 'welcome'), 8000, `${ctx.label} welcome`)
const waitPlaying = (ctx) => waitUntil(() => { const room = roomOf(ctx); return room && room.status === 'playing' ? room : null }, 12000, `${ctx.label} playing`)
const waitRound = (ctx, round) => waitUntil(() => {
  const room = roomOf(ctx)
  return room && room.status === 'playing' && room.round === round && room.phase === 'accepting' ? room : null
}, 15000, `${ctx.label} round ${round}`)
const waitFinished = (ctx) => waitUntil(() => { const room = roomOf(ctx); return room && room.status === 'finished' ? room : null }, 20000, `${ctx.label} finished`)

async function bid(ctx, amount) {
  send(ctx, { type: 'place_bid', amount })
  await delay(80)
}

async function prepareLoadouts(clients) {
  for (let i = 0; i < clients.length; i += 1) {
    send(clients[i], { type: 'select_character', index: i + 1 })
    send(clients[i], { type: 'select_instrument_group', name: '初级泛用仪器组' })
    await delay(80)
  }
  for (let i = 1; i < clients.length; i += 1) {
    send(clients[i], { type: 'set_ready', ready: true })
    await delay(40)
  }
  await waitUntil(() => {
    const room = roomOf(clients[0])
    if (!room) return null
    const humans = room.seats.filter((seat) => !seat.isAI)
    const loaded = humans.every((seat) => seat.characterIndex && seat.instrumentGroup)
    const guestsReady = humans.filter((seat) => seat.id !== room.hostId && seat.connected).every((seat) => seat.ready)
    return loaded && guestsReady ? room : null
  }, 10000, 'loadouts ready')
}

async function createAndJoin(clients, venueId = 'shell', start = true) {
  const host = clients[0]
  send(host, { type: 'create_room', name: host.name, venueId })
  const created = await waitUntil(() => { const r = roomOf(host); return r && r.status === 'waiting' ? r : null }, 10000, 'create')
  const code = created.code
  for (let i = 1; i < clients.length; i += 1) {
    send(clients[i], { type: 'join_room', code, name: clients[i].name })
    await waitUntil(() => {
      const r = roomOf(clients[i])
      return r && r.code === code && r.seats.filter((s) => !s.isAI).length >= i + 1 ? r : null
    }, 10000, `join ${i}`)
  }
  await prepareLoadouts(clients)
  if (start) {
    send(host, { type: 'start_room' })
    await waitPlaying(host)
  }
  return code
}

async function scenarioA(server) {
  const a = await connect('A', 'mp-a', 'A-买家')
  const b = await connect('B', 'mp-b', 'B-买家')
  await Promise.all([waitWelcome(a), waitWelcome(b)])
  const profile0 = await waitUntil(() => a.messages.find((m) => m.type === 'profile')?.profile, 8000, 'initial profile')
  const code = await createAndJoin([a, b])
  const initial = roomOf(a)
  check('A: room starts with real box', Boolean(initial.boxType) && initial.boxRows === 25 && initial.boxItemCount === null, `${initial.boxType}, rows=${initial.boxRows}, count=${initial.boxItemCount}`)
  check('A: 2 humans + 2 AI', initial.seats.filter((s) => s.isAI).length === 2 && initial.seats.length === 4, initial.seats.map((s) => s.name).join(','))
  check('A: round 1 clue present', initial.clues.length === 1, initial.clues[0]?.text)
  const visibleItems = initial.items
  check(
    'A: only revealed items visible (no hidden leak)',
    visibleItems.every((item) => item.knowledge.quality || item.knowledge.outline || item.knowledge.full)
      && visibleItems.every((item) => item.knowledge.full || (item.name === null && item.price === null)),
    `visible=${visibleItems.length}`,
  )
  check('A: round deadline ~35s', initial.deadline - Date.now() > 30000, String(initial.deadline - Date.now()))

  // 第 1 回合：A 2,000,000 / B 1,000,000（AI 估值低会弃权）
  await waitRound(a, 1)
  await bid(a, 2_000_000)
  await bid(b, 1_000_000)
  const r2 = await waitRound(a, 2)
  check('A: round 1 no buyout (strict > 2x)', r2.round === 2)
  const aiSeats = r2.seats.filter((seat) => seat.isAI)
  check(
    'A: AI seats selected instrument groups',
    aiSeats.length === 2 && aiSeats.every((seat) => Boolean(seat.instrumentGroup)),
    JSON.stringify(aiSeats.map((seat) => seat.instrumentGroup)),
  )
  check(
    'A: AI seats used instruments in round 1',
    aiSeats.some((seat) => Boolean(seat.rounds?.find((entry) => entry.round === 1)?.instrument)),
    JSON.stringify(aiSeats.map((seat) => seat.rounds)),
  )
  // 第 2 回合：B 出价比上一回合低（独立出价，允许下降）
  await bid(a, 9_000_000)
  await bid(b, 500_000)
  const finished = await waitFinished(a)
  const settlement = await waitUntil(() => a.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement || null, 12000, 'settlement')
  check('A: game finished', finished.status === 'finished', `round=${finished.round}, result=${finished.result}`)
  check('A: winner is A', settlement.results.find((r) => r.playerId === 'mp-a')?.isWinner === true, settlement.winnerName)
  const aResult = settlement.results.find((r) => r.playerId === 'mp-a')
  const bResult = settlement.results.find((r) => r.playerId === 'mp-b')
  check('A: winner profit = realTotal - price', aResult.profit === settlement.realTotal - settlement.finalPrice, `${aResult.profit}`)
  check('A: loser dividend = 10% of winner loss', bResult.dividend === Math.round(Math.max(0, settlement.finalPrice - settlement.realTotal) * 0.1), `dividend=${bResult.dividend}`)
  check('A: winner items carry real prices', aResult.items.length > 0 && aResult.items.every((item) => typeof item.price === 'number' && item.price > 0), `items=${aResult.items.length}`)
  check('A: final snapshot reveals all items', roomOf(a).items.length === aResult.items.length && roomOf(a).items.every((item) => item.name && item.price !== null), `visible=${roomOf(a).items.length}`)
  const sumPrices = roomOf(a).items.reduce((sum, item) => sum + (item.price ?? 0), 0)
  check('A: revealed item price sum = realTotal', sumPrices === settlement.realTotal, `${sumPrices} vs ${settlement.realTotal}`)
  check('A: settlementId format', /^st-[A-Z2-9]{6}-\d+$/.test(settlement.settlementId), settlement.settlementId)

  const profile = await waitUntil(() => {
    const latest = a.messages.filter((message) => message.type === 'profile').at(-1)?.profile
    return latest?.history?.some((entry) => entry.settlementId === settlement.settlementId) ? latest : null
  }, 8000, 'settled profile A')
  check('A: profile games+1 wins+1', profile.stats.games === profile0.stats.games + 1 && profile.stats.wins === profile0.stats.wins + 1, JSON.stringify(profile.stats))
  check(
    'A: winner balance is charged the final price exactly once',
    profile.currency === profile0.currency - settlement.finalPrice,
    `${profile0.currency} - ${settlement.finalPrice} = ${profile.currency}`,
  )
  check('A: profile history has real fields', profile.history[0]?.settlementId === settlement.settlementId && profile.history[0]?.boxType === finished.boxType && profile.history[0]?.items?.[0]?.price > 0, JSON.stringify(profile.history[0]?.boxType))
  check('A: health profiles >= 2', PROD ? true : (await waitHealth()).profiles >= 2)
  if (!PROD) {
    await delay(200)
    check('A: players.json persisted with real history', existsSync(`${DATA_DIR}players.json`) && readFileSync(`${DATA_DIR}players.json`, 'utf8').includes(settlement.settlementId))
  }

  // 断线恢复：同 playerId resume 到已结束房间，补发 settlement
  b.ws.close()
  await delay(300)
  const b2 = await connect('B2', 'mp-b', 'B-买家')
  await waitWelcome(b2)
  send(b2, { type: 'resume_room', code })
  const resumedSettlement = await waitUntil(() => b2.messages.find((m) => m.type === 'settlement')?.settlement, 8000, 'resume settlement')
  check('A: resume finished room re-sends settlement', resumedSettlement.settlementId === settlement.settlementId)
  for (const ctx of [a, b2]) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function setupFourHumans(prefix) {
  const clients = []
  for (let i = 0; i < 4; i += 1) {
    const ctx = await connect(`P${i}`, `${prefix}-${i}`, `${prefix}-${i}`)
    await waitWelcome(ctx)
    clients.push(ctx)
  }
  await createAndJoin(clients)
  return clients
}

async function scenarioB() {
  const players = await setupFourHumans('b')
  const [p0, p1, p2, p3] = players
  // 1-4 回合：四人同价，避免买断
  for (let round = 1; round <= 4; round += 1) {
    await waitRound(p0, round)
    if (round === 3) {
      const clues = roomOf(p0).clues
      check(
        'B: auctioneer clues do not repeat within one game',
        clues.length === 2
          && new Set(clues.map((clue) => clue.type)).size === clues.length
          && new Set(clues.map((clue) => clue.text)).size === clues.length,
        JSON.stringify(clues.map((clue) => ({ type: clue.type, text: clue.text }))),
      )
    }
    const amount = 100_000 * round
    for (const player of players) await bid(player, amount)
    if (round < 4) await waitRound(p0, round + 1)
  }
  // 第 5 回合：p0/p1 并列 1,000,000；p2/p3 较低
  await waitRound(p0, 5)
  await bid(p2, 500_000)
  await bid(p3, 500_000)
  await bid(p0, 1_000_000)
  await bid(p1, 1_000_000)
  const r6 = await waitRound(p0, 6)
  check('B: round 5 tie enters round 6', Array.isArray(r6.tieBreakSeatIds) && r6.tieBreakSeatIds.length === 2, JSON.stringify(r6.tieBreakSeatIds))
  check('B: round 6 includes only tied seats as active', r6.seats.filter((s) => s.active).length === 2, r6.seats.map((s) => `${s.name}:${s.active}`).join(','))
  check('B: minBid in round 6 = own round-5 bid', roomOf(p0).minBid === 1_000_000, `${roomOf(p0).minBid}`)
  send(p2, { type: 'place_bid', amount: 2_000_000 })
  await waitUntil(() => lastError(p2).includes('第 6 回合加赛仅限'), 6000, 'non-eligible error')
  check('B: non-tied player rejected in round 6', lastError(p2) === '第 6 回合加赛仅限第 5 回合并列领先者。', lastError(p2))
  await bid(p0, 1_000_000)
  await bid(p1, 1_000_000)
  const finished = await waitFinished(p0)
  check('B: round 6 tie -> void', finished.result === 'void' && finished.winnerId === null, `${finished.result}`)
  const settlement = await waitUntil(() => p0.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement || null, 10000, 'settlement B')
  check('B: void settlement has no winner', settlement.winnerId === null, settlement.settlementId)
  check('B: void settlement results 4 humans', settlement.results.length === 4, String(settlement.results.length))
  for (const ctx of players) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function scenarioD() {
  // C2：角色 + 仪器（2 真人 + 2 AI）
  const a = await connect('D1', 'mp-d1', 'D1-甲')
  const b = await connect('D2', 'mp-d2', 'D2-乙')
  await Promise.all([waitWelcome(a), waitWelcome(b)])
  await createAndJoin([a, b], 'shell', false)
  send(a, { type: 'select_character', index: 1 })
  send(b, { type: 'select_character', index: 2 })
  send(a, { type: 'select_instrument_group', name: '初级泛用仪器组' })
  await waitUntil(() => {
    const room = roomOf(a)
    const seats = room?.seats ?? []
    return seats.filter((s) => s.characterName).length === 2 && seats.some((s) => s.instrumentGroup === '初级泛用仪器组')
  }, 8000, 'selections broadcast')
  check('D: character/instrument selections broadcast', true, '')

  // 仪器组需要购买：购买「初级数据仪器组」后自动选中，并扣除金贝铢
  const profileBefore = await waitUntil(
    () => [...b.messages].reverse().find((m) => m.type === 'profile')?.profile,
    8000,
    'profile before purchase',
  )
  send(b, { type: 'buy_instrument_group', name: '初级数据仪器组' })
  const profileAfter = await waitUntil(() => {
    const profile = [...b.messages].reverse().find((m) => m.type === 'profile')?.profile
    return profile && profile.ownedInstrumentGroups?.includes('初级数据仪器组') ? profile : null
  }, 8000, 'profile after purchase')
  check('D: instrument group purchase deducts currency', profileAfter.currency === profileBefore.currency - 2000, `${profileBefore.currency} -> ${profileAfter.currency}`)
  await waitUntil(() => roomOf(a).seats.some((s) => s.instrumentGroup === '初级数据仪器组'), 8000, 'purchased group selected')
  check('D: purchased instrument auto-selected', true, '')
  await waitUntil(() => roomOf(a).seats.find((s) => s.instrumentGroup === '初级数据仪器组')?.ready === false, 8000, 'ready reset after purchase')

  // 房主在其他人准备前不能开始
  send(a, { type: 'start_room' })
  await waitUntil(() => lastError(a).includes('准备'), 6000, 'start blocked before ready')
  check('D: host cannot start before guest ready', lastError(a).includes('等待其他玩家准备'), lastError(a))
  send(b, { type: 'set_ready', ready: true })
  await waitUntil(() => roomOf(a).seats.find((s) => s.instrumentGroup === '初级数据仪器组')?.ready === true, 8000, 'guest ready')
  check('D: guest ready broadcast', true, '')
  send(a, { type: 'start_room' })
  const playing = await waitPlaying(a)
  check('D: myCharacter assigned in snapshot', Boolean(playing.myCharacter?.name && playing.myCharacter?.skill), JSON.stringify(playing.myCharacter))
  check('D: myInstrumentGroup + available instruments', playing.myInstrumentGroup?.name === '初级泛用仪器组' && playing.availableInstruments.length >= 3, `${playing.myInstrumentGroup?.name} / ${playing.availableInstruments.length}`)
  check('D: canUseInstrument true at round 1', playing.canUseInstrument === true)

  // 角色技能在第 1 回合触发（私有 reveal）
  await waitUntil(() => a.messages.some((m) => m.type === 'reveal' && m.kind === 'skill' && m.message), 8000, 'skill reveal')
  check('D: character skill reveal at round 1', true, a.messages.filter((m) => m.type === 'reveal' && m.kind === 'skill').at(-1)?.message)

  const visibleBefore = roomOf(a).items.length
  const instrument = roomOf(a).availableInstruments[0]
  send(a, { type: 'use_instrument', name: instrument })
  await waitUntil(() => a.messages.some((m) => m.type === 'reveal' && m.kind === 'instrument' && m.message), 8000, 'instrument reveal')
  await delay(200)
  const afterUse = roomOf(a)
  check('D: instrument reveal message', true, a.messages.filter((m) => m.type === 'reveal' && m.kind === 'instrument').at(-1)?.message)
  check('D: usedInstrumentThisRound true', afterUse.usedInstrumentThisRound === true)
  check('D: instrument removed from available', afterUse.availableInstruments.length === playing.availableInstruments.length - 1, `${afterUse.availableInstruments.length}`)
  check('D: reveal instrument increases known items', afterUse.items.length >= visibleBefore, `before=${visibleBefore}, after=${afterUse.items.length}`)
  const opponentViewBeforeReveal = roomOf(b)
  const hiddenInstrumentRound = opponentViewBeforeReveal.seats
    .find((seat) => seat.id === 'mp-d1')
    ?.rounds?.find((entry) => entry.round === 1)
  check('D: opponent instrument hidden before price reveal', !hiddenInstrumentRound?.instrument)
  check('D: public log hides instrument before price reveal', !opponentViewBeforeReveal.logs.some((line) => line.includes('使用了「')))

  // 同回合第二次使用被拒绝
  const second = afterUse.availableInstruments[0]
  send(a, { type: 'use_instrument', name: second })
  await waitUntil(() => lastError(a).includes('本回合已经使用过仪器'), 6000, 'second instrument rejected')
  check('D: second instrument same round rejected', lastError(a) === '本回合已经使用过仪器。', lastError(a))

  // 仪器账号持久化 + 补全价格
  const bProfileBefore = [...b.messages].reverse().find((m) => m.type === 'profile')?.profile
  const bGroupName = roomOf(b).myInstrumentGroup?.name
  const bAvailable = roomOf(b).availableInstruments ?? []
  const bTotal = bAvailable.length
  const bInvBefore = bProfileBefore?.instrumentInventory?.[bGroupName]?.length ?? bTotal
  send(b, { type: 'use_instrument', name: bAvailable[0] })
  const bProfileAfterUse = await waitUntil(() => {
    const profile = [...b.messages].reverse().find((m) => m.type === 'profile')?.profile
    return profile?.instrumentInventory?.[bGroupName]?.length === bInvBefore - 1 ? profile : null
  }, 8000, 'instrument inventory consumed')
  check('D: instrument use persists to account inventory', bProfileAfterUse.instrumentInventory[bGroupName].length === bInvBefore - 1)
  const groupPrice = 2000
  send(b, { type: 'buy_instrument_group', name: bGroupName })
  const bProfileAfterRefill = await waitUntil(() => {
    const profile = [...b.messages].reverse().find((m) => m.type === 'profile')?.profile
    return profile?.instrumentInventory?.[bGroupName]?.length === bTotal ? profile : null
  }, 8000, 'instrument inventory refilled')
  const expectedRefill = Math.ceil((groupPrice / bTotal) * 1)
  check('D: refill restores missing instruments', bProfileAfterRefill.instrumentInventory[bGroupName].length === bTotal)
  check('D: refill cost = group price / total * missing', bProfileAfterRefill.currency === bProfileAfterUse.currency - expectedRefill, `${bProfileAfterUse.currency} -> ${bProfileAfterRefill.currency}, expected -${expectedRefill}`)

  // 出价进入下一回合，仪器使用状态重置
  await bid(a, 300_000)
  await bid(b, 250_000)
  const nextRound = await waitRound(a, 2)
  check('D: next round resets usedInstrumentThisRound', nextRound.usedInstrumentThisRound === false)
  check('D: available instruments persist across rounds', roomOf(a).availableInstruments.length === afterUse.availableInstruments.length, `${roomOf(a).availableInstruments.length}`)
  const revealedInstrumentRound = roomOf(b).seats
    .find((seat) => seat.id === 'mp-d1')
    ?.rounds?.find((entry) => entry.round === 1)
  check('D: instrument revealed with price after round resolution', revealedInstrumentRound?.instrument === instrument, revealedInstrumentRound?.instrument ?? '')
  for (const ctx of [a, b]) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function scenarioE() {
  // 「天黑了」：他人出价金额不可见，只显示名次
  const players = []
  for (let i = 0; i < 4; i += 1) {
    const ctx = await connect(`E${i}`, `mp-e${i}`, `E-${i}`, 100_000_000)
    await waitWelcome(ctx)
    players.push(ctx)
  }
  const host = players[0]
  let darkRoom = null
  let attempt = 0
  for (attempt = 1; attempt <= 40; attempt += 1) {
    send(host, { type: 'create_room', name: host.name, venueId: 'pearl' })
    const created = await waitUntil(() => {
      const r = roomOf(host)
      return r && r.status === 'waiting' ? r : null
    }, 10000, `dark create ${attempt}`)
    const code = created.code
    for (let i = 1; i < 4; i += 1) {
      send(players[i], { type: 'join_room', code, name: players[i].name })
      await waitUntil(() => {
        const r = roomOf(players[i])
        return r && r.code === code && r.seats.filter((s) => !s.isAI).length >= i + 1 ? r : null
      }, 10000, `dark join ${i}`)
    }
    await prepareLoadouts(players)
    send(host, { type: 'start_room' })
    const playing = await waitPlaying(host)
    if (playing.specialRule === '天黑了') {
      darkRoom = playing
      break
    }
    for (const ctx of players) send(ctx, { type: 'leave_room' })
    await delay(120)
  }
  check('E: found 天黑了 room', Boolean(darkRoom), `attempt=${attempt}`)
  if (!darkRoom) {
    for (const ctx of players) { try { ctx.ws.close() } catch { /* ignore */ } }
    return
  }

  await bid(host, 500_000)
  await bid(players[1], 300_000)
  await bid(players[2], 200_000)
  send(players[3], { type: 'pass_round' })
  await waitRound(host, 2)
  const roomA = roomOf(host)
  check('E: playing snapshot flags darkBids', roomA.darkBids === true, String(roomA.darkBids))
  check(
    'E: all bid amounts hidden including own',
    roomA.lastRoundBids['mp-e0'] === null && roomA.lastRoundBids['mp-e1'] === null && roomA.lastRoundBids['mp-e2'] === null,
    JSON.stringify(roomA.lastRoundBids),
  )
  check(
    'E: own previous bid remains available privately',
    roomA.myLastBid === 500_000 && roomOf(players[1]).myLastBid === 300_000 && roomOf(players[3]).myLastBid === null,
    JSON.stringify({ host: roomA.myLastBid, second: roomOf(players[1]).myLastBid, passed: roomOf(players[3]).myLastBid }),
  )
  check(
    'E: ranks shown for every bidder',
    roomA.seats.find((s) => s.id === 'mp-e0')?.bidRank === 1
      && roomA.seats.find((s) => s.id === 'mp-e1')?.bidRank === 2
      && roomA.seats.find((s) => s.id === 'mp-e2')?.bidRank === 3,
    JSON.stringify(roomA.seats.map((s) => [s.name, s.bid, s.bidRank])),
  )
  const hostRoundOne = roomA.seats.find((s) => s.id === 'mp-e0')?.rounds?.find((entry) => entry.round === 1)
  check('E: round history carries rank without amount', hostRoundOne?.bid === null && hostRoundOne?.rank === 1, JSON.stringify(hostRoundOne))
  check('E: logs hide others amounts', !roomA.logs.some((line) => /(?:500|300|200),000/.test(line)) && roomA.logs.some((line) => line.includes('金额不可见')))

  const roomB = roomOf(players[1])
  check('E: every viewer sees no exact amounts', roomB.lastRoundBids['mp-e1'] === null && roomB.lastRoundBids['mp-e0'] === null)
  check(
    'E: every viewer sees complete ranks',
    roomB.seats.find((s) => s.id === 'mp-e0')?.bidRank === 1 && roomB.seats.find((s) => s.id === 'mp-e1')?.bidRank === 2,
  )
  const roomD = roomOf(players[3])
  check('E: passed player sees no own bid but others ranks', roomD.lastRoundBids['mp-e3'] === null && roomD.seats.find((s) => s.id === 'mp-e0')?.bidRank === 1)

  await bid(host, 3_000_000)
  send(players[1], { type: 'pass_round' })
  send(players[2], { type: 'pass_round' })
  const finished = await waitFinished(host)
  const settlement = await waitUntil(() => host.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement || null, 12000, 'settlement E')
  const finalRoom = roomOf(host)
  check('E: finished reveals all bids', finalRoom.darkBids === false && finalRoom.lastRoundBids['mp-e0'] === 3_000_000, JSON.stringify(finalRoom.lastRoundBids))
  check('E: settlement final price visible', settlement.finalPrice === 3_000_000 && finished.result === 'sold', `${settlement.finalPrice}`)
  for (const ctx of players) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function scenarioF() {
  const poor = await connect('F-poor', 'mp-f-poor', 'F-资产不足', 500_000)
  await waitWelcome(poor)
  send(poor, { type: 'create_room', name: poor.name, venueId: 'pearl' })
  await waitUntil(() => lastError(poor).includes('至少 5,000,000'), 8000, 'pearl asset requirement')
  check('F: venue asset requirement rejected server-side', roomOf(poor) === null, lastError(poor))

  const host = await connect('F-host', 'mp-f-host', 'F-房主', 6_000_000)
  const guest = await connect('F-guest', 'mp-f-guest', 'F-访客', 1_100_000)
  await Promise.all([waitWelcome(host), waitWelcome(guest)])
  send(host, { type: 'create_room', name: host.name, venueId: 'coral' })
  const room = await waitUntil(() => roomOf(host)?.status === 'waiting' ? roomOf(host) : null, 10000, 'coral room')
  const hostProfile = await waitUntil(
    () => host.messages.filter((m) => m.type === 'profile').at(-1)?.profile,
    8000,
    'host initial profile',
  )
  check('F: create room does not charge entry fee', hostProfile.currency === 6_000_000, String(hostProfile.currency))

  send(guest, { type: 'join_room', code: room.code, name: guest.name })
  await waitUntil(() => roomOf(guest)?.code === room.code, 10000, 'coral join')
  const guestProfile = await waitUntil(
    () => guest.messages.filter((m) => m.type === 'profile').at(-1)?.profile,
    8000,
    'guest initial profile',
  )
  check('F: joining room does not charge entry fee', guestProfile.currency === 1_100_000, String(guestProfile.currency))

  await prepareLoadouts([host, guest])
  send(host, { type: 'start_room' })
  await waitRound(host, 1)
  const hostCharged = await waitUntil(
    () => host.messages.filter((m) => m.type === 'profile').at(-1)?.profile?.currency === 5_995_000,
    8000,
    'host entry fee at start',
  )
  const guestCharged = await waitUntil(
    () => guest.messages.filter((m) => m.type === 'profile').at(-1)?.profile?.currency === 1_095_000,
    8000,
    'guest entry fee at start',
  )
  check('F: starting game charges each human entry fee', Boolean(hostCharged && guestCharged))
  await bid(host, 2_000_000)
  await bid(guest, 1_200_000)
  check('F: bid above available currency rejected', lastError(guest).includes('可用金贝铢不足'), lastError(guest))
  await bid(guest, 100_000)
  const advanced = await waitUntil(() => {
    const room = roomOf(host)
    return room && (room.status === 'finished' || (room.status === 'playing' && room.round > 1)) ? room : null
  }, 15000, 'F valid bid advances')
  check('F: valid bid accepted after rejection', Boolean(advanced), `${advanced.status}:${advanced.round}`)

  let current = advanced
  for (let guard = 0; current.status !== 'finished' && guard < 8; guard += 1) {
    if (current.phase === 'accepting') {
      const round = current.round
      await bid(host, 2_000_000)
      send(guest, { type: 'pass_round' })
      current = await waitUntil(() => {
        const next = roomOf(host)
        return next && (next.status === 'finished' || next.round !== round || next.phase === 'revealing') ? next : null
      }, 12000, 'F round resolves')
    } else {
      const round = current.round
      current = await waitUntil(() => {
        const next = roomOf(host)
        return next && (next.status === 'finished' || next.round !== round) ? next : null
      }, 12000, 'F next round')
    }
  }
  check('F: first game finished for repeat-fee check', current.status === 'finished', `${current.status}:${current.round}`)
  const firstSettlement = await waitUntil(
    () => host.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement,
    10000,
    'F first settlement',
  )
  const hostFirstResult = firstSettlement.results.find((result) => result.playerId === 'mp-f-host')
  const guestFirstResult = firstSettlement.results.find((result) => result.playerId === 'mp-f-guest')
  const hostAfterSettlement = 5_995_000
    - (hostFirstResult?.isWinner ? firstSettlement.finalPrice ?? 0 : 0)
    + (hostFirstResult?.isWinner ? 0 : hostFirstResult?.dividend ?? 0)
  const guestAfterSettlement = 1_095_000
    - (guestFirstResult?.isWinner ? firstSettlement.finalPrice ?? 0 : 0)
    + (guestFirstResult?.isWinner ? 0 : guestFirstResult?.dividend ?? 0)

  send(host, { type: 'return_to_room' })
  const hostAcknowledged = await waitUntil(() => {
    const room = roomOf(host)
    return room?.status === 'finished' && room.myReturnedToRoom ? room : null
  }, 10000, 'F host return acknowledgement')
  const guestSettlementStillOpen = roomOf(guest)?.status === 'finished' && roomOf(guest)?.myReturnedToRoom === false
  check('F: one player returning does not close others settlement', hostAcknowledged.status === 'finished' && guestSettlementStillOpen)

  send(guest, { type: 'return_to_room' })
  await waitUntil(() => roomOf(host)?.status === 'waiting' && roomOf(guest)?.status === 'waiting', 10000, 'F all players return to room')
  check('F: room resets after all connected humans return', true)
  await prepareLoadouts([host, guest])
  send(host, { type: 'start_room' })
  await waitRound(host, 1)
  const hostChargedAgain = await waitUntil(
    () => host.messages.filter((m) => m.type === 'profile').at(-1)?.profile?.currency === hostAfterSettlement - 5_000,
    8000,
    'host second-game entry fee',
  )
  const guestChargedAgain = await waitUntil(
    () => guest.messages.filter((m) => m.type === 'profile').at(-1)?.profile?.currency === guestAfterSettlement - 5_000,
    8000,
    'guest second-game entry fee',
  )
  check('F: every new game charges entry fee again', Boolean(hostChargedAgain && guestChargedAgain))
  const feeDb = new DatabaseSync(`${DATA_DIR}gavel.db`, { readOnly: true })
  const hostFeeRows = feeDb.prepare(`
    SELECT COUNT(*) AS count FROM asset_ledger
    WHERE kind = 'venue_entry_fee' AND player_id = 'mp-f-host'
  `).get().count
  const guestFeeRows = feeDb.prepare(`
    SELECT COUNT(*) AS count FROM asset_ledger
    WHERE kind = 'venue_entry_fee' AND player_id = 'mp-f-guest'
  `).get().count
  feeDb.close()
  check(
    'F: repeated games create separate entry-fee ledger rows',
    hostFeeRows === 2 && guestFeeRows === 2,
    `${hostFeeRows}/${guestFeeRows}`,
  )

  for (const ctx of [poor, host, guest]) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function scenarioG() {
  const host = await connect('G-host', 'mp-g-host', 'G-浔', 10_000_000)
  await waitWelcome(host)
  send(host, { type: 'create_room', name: host.name, venueId: 'shell' })
  const waiting = await waitUntil(() => roomOf(host)?.status === 'waiting' ? roomOf(host) : null, 10000, 'G waiting room')
  check('G: created valuation test room', Boolean(waiting.code))
  send(host, { type: 'select_character', index: 8 })
  send(host, { type: 'select_instrument_group', name: '初级泛用仪器组' })
  await waitUntil(
    () => roomOf(host)?.seats.find((seat) => seat.id === host.playerId)?.instrumentGroup === '初级泛用仪器组',
    8000,
    'G loadout',
  )
  send(host, { type: 'start_room' })
  const playing = await waitPlaying(host)
  const categoryOutlines = playing.items.filter(
    (item) => item.knowledge.category && item.knowledge.outline && !item.knowledge.full,
  )
  check('G: Shen persists category with outline knowledge', categoryOutlines.length > 0 && categoryOutlines.every((item) => Boolean(item.category)), JSON.stringify(categoryOutlines.slice(0, 2)))
  check('G: category outline remains a lower-bound valuation input', categoryOutlines.every((item) => item.price === null), `count=${categoryOutlines.length}`)
  try { host.ws.close() } catch { /* ignore */ }
}

async function scenarioH() {
  const host = await connect('H-host', 'mp-h-host', 'H-品质', 10_000_000)
  await waitWelcome(host)
  send(host, { type: 'create_room', name: host.name, venueId: 'shell' })
  await waitUntil(() => roomOf(host)?.status === 'waiting' ? roomOf(host) : null, 10000, 'H waiting room')
  send(host, { type: 'select_character', index: 5 })
  send(host, { type: 'select_instrument_group', name: '初级泛用仪器组' })
  await waitUntil(
    () => roomOf(host)?.seats.find((seat) => seat.id === host.playerId)?.instrumentGroup === '初级泛用仪器组',
    8000,
    'H loadout',
  )
  send(host, { type: 'start_room' })
  await waitPlaying(host)
  send(host, { type: 'use_instrument', name: '微型品鉴仪器' })
  await waitUntil(() => host.messages.some((message) => message.type === 'reveal' && message.kind === 'instrument'), 8000, 'H quality reveal')
  await delay(120)
  const qualityOnly = roomOf(host).items.filter(
    (item) => item.knowledge.quality && !item.knowledge.outline && !item.knowledge.full,
  )
  check(
    'H: quality-only snapshot carries random marker coordinates',
    qualityOnly.length > 0 && qualityOnly.every((item) => Number.isInteger(item.knowledge.markerX) && Number.isInteger(item.knowledge.markerY)),
    JSON.stringify(qualityOnly.map((item) => item.knowledge)),
  )
  try { host.ws.close() } catch { /* ignore */ }
}

async function scenarioI() {
  const host = await connect('I-host', 'mp-zero-a', 'I-零库存A')
  const guest = await connect('I-guest', 'mp-zero-b', 'I-零库存B')
  await Promise.all([waitWelcome(host), waitWelcome(guest)])
  send(host, { type: 'create_room', name: host.name, venueId: 'shell' })
  const waiting = await waitUntil(() => roomOf(host)?.status === 'waiting' ? roomOf(host) : null, 10000, 'I waiting room')
  send(guest, { type: 'join_room', code: waiting.code, name: guest.name })
  await waitUntil(() => roomOf(host)?.seats.filter((seat) => !seat.isAI).length === 2, 10000, 'I guest joined')

  send(host, { type: 'select_character', index: 1 })
  send(guest, { type: 'select_character', index: 2 })
  await waitUntil(() => {
    const room = roomOf(host)
    return room?.seats.filter((seat) => seat.characterIndex).length === 2
  }, 8000, 'I characters selected')
  send(host, { type: 'select_instrument_group', name: '初级数据仪器组' })
  await waitUntil(() => lastError(host).includes('请先购买该仪器组'), 6000, 'I empty group treated as unowned')
  check('I: zero-stock group cannot be selected as owned', lastError(host) === '请先购买该仪器组。', lastError(host))

  send(guest, { type: 'set_ready', ready: true })
  await waitUntil(() => roomOf(host)?.seats.find((seat) => seat.id === guest.playerId)?.ready === true, 8000, 'I guest ready without instrument')
  send(host, { type: 'start_room' })
  const playing = await waitPlaying(host)
  check('I: humans can start without carrying instruments', playing.myInstrumentGroup === null && playing.availableInstruments.length === 0, JSON.stringify(playing.myInstrumentGroup))
  check('I: instrument use is unavailable with no instrument group', playing.canUseInstrument === false)

  const buyer = await connect('I-buyer', 'mp-zero-c', 'I-零库存C')
  await waitWelcome(buyer)
  send(buyer, { type: 'create_room', name: buyer.name, venueId: 'shell' })
  await waitUntil(() => roomOf(buyer)?.status === 'waiting' ? roomOf(buyer) : null, 10000, 'I buyer room')
  send(buyer, { type: 'select_character', index: 1 })
  await waitUntil(() => roomOf(buyer)?.seats.find((seat) => seat.id === buyer.playerId)?.characterIndex === 1, 8000, 'I buyer character')
  send(buyer, { type: 'buy_instrument_group', name: '初级数据仪器组' })
  const buyerProfile = await waitUntil(() => {
    const profile = [...buyer.messages].reverse().find((message) => message.type === 'profile')?.profile
    return profile?.instrumentInventory?.['初级数据仪器组']?.length === 4 ? profile : null
  }, 8000, 'I buyer full group purchase')
  check('I: zero-stock group purchase includes full group price', buyerProfile.currency === 9_998_000, String(buyerProfile.currency))
  const purchaseNotice = [...buyer.messages].reverse().find((message) => message.type === 'notice')?.message || ''
  check('I: zero-stock group is purchased, not labeled refill', purchaseNotice.includes('已购买「初级数据仪器组」'), purchaseNotice)
  await waitUntil(
    () => roomOf(buyer)?.seats.find((seat) => seat.id === buyer.playerId)?.instrumentGroup === '初级数据仪器组',
    8000,
    'I purchased group selected',
  )

  for (const client of [host, guest, buyer]) {
    try { client.ws.close() } catch { /* ignore */ }
  }
}

async function scenarioJ() {
  const a = await connect('J-A', 'mp-a', 'J-零元出价A')
  const b = await connect('J-B', 'mp-b', 'J-零元出价B')
  await Promise.all([waitWelcome(a), waitWelcome(b)])
  await createAndJoin([a, b])
  const first = await waitRound(a, 1)
  check('J: normal round minimum bid is zero', first.minBid === 0, String(first.minBid))
  await bid(a, 0)
  await bid(b, 1000)
  const second = await waitRound(a, 2)
  const entry = second.seats
    .find((seat) => seat.id === a.playerId)
    ?.rounds?.find((round) => round.round === 1)
  check(
    'J: zero is a submitted bid and is not treated as pass',
    entry?.bid === 0 && entry?.passed === false,
    JSON.stringify(entry),
  )
  for (const ctx of [a, b]) { try { ctx.ws.close() } catch { /* ignore */ } }
}

async function scenarioC() {
  const players = await setupFourHumans('c')
  const [p0, p1, p2, p3] = players
  for (let round = 1; round <= 4; round += 1) {
    await waitRound(p0, round)
    const amount = 100_000 * round
    for (const player of players) await bid(player, amount)
    if (round < 4) await waitRound(p0, round + 1)
  }
  await waitRound(p0, 5)
  await bid(p2, 500_000)
  await bid(p3, 500_000)
  await bid(p0, 1_000_000)
  await bid(p1, 1_000_000)
  await waitRound(p0, 6)
  await bid(p0, 1_000_000)
  await bid(p1, 1_100_000)
  const finished = await waitFinished(p0)
  const settlement = await waitUntil(() => p0.messages.filter((m) => m.type === 'settlement').at(-1)?.settlement || null, 10000, 'settlement C')
  check('C: round-6 raise wins', settlement.winnerId === 'c-1' && settlement.finalPrice === 1_100_000, `${settlement.winnerName} ${settlement.finalPrice}`)
  check('C: finished snapshot consistent', finished.round === 6 && finished.result === 'sold')
  const sum = roomOf(p0).items.reduce((total, item) => total + (item.price ?? 0), 0)
  check('C: item prices sum = realTotal', sum === settlement.realTotal, `${sum} vs ${settlement.realTotal}`)
  for (const ctx of players) { try { ctx.ws.close() } catch { /* ignore */ } }
}

let server
try {
  if (!PROD) {
    server = startServer()
    const health = await waitHealth()
    check('local server started (real v2)', health.ok === true, JSON.stringify(health))
  } else {
    check('production mode (no local server)', true, WS_URL)
  }
  await scenarioA(server)
  await scenarioB()
  await scenarioC()
  await scenarioD()
  await scenarioE()
  await scenarioF()
  await scenarioG()
  await scenarioH()
  await scenarioI()
  await scenarioJ()
} catch (error) {
  console.error('TEST ERROR:', error)
  process.exitCode = 1
} finally {
  if (server) server.kill()
  await delay(300)
  rmSync(DATA_DIR, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
