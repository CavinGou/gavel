import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import REAL from '../gavel-server/real-game-data.mjs'
import {
  applyAIBidPressure,
  chooseAIInstrument,
  chooseAIInstrumentGroup,
  chooseAIMode,
  chooseAIThinkDelay,
  createAIPlayerEngine,
  fallbackAIDecision,
  qualityMarkerShapes,
  summarizeAIValuation,
  venueAnchorForRound,
} from '../gavel-server/ai-player.mjs'

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

try {
  const random = seeded(20261105)
  const groups = REAL.INSTRUMENT_GROUPS
  const groupName = chooseAIInstrumentGroup('pearl', 1, groups, random)
  check('AI chooses a real instrument group', groups.some((group) => group.name === groupName), groupName)
  const shellGroupName = chooseAIInstrumentGroup('shell', 2, groups, random)
  const shellGroup = groups.find((group) => group.name === shellGroupName)
  check('shell AI stays within low-tier instrument groups', shellGroup.price <= 15_000, `${shellGroup.name}/${shellGroup.price}`)

  const instrument = chooseAIInstrument(['微型品鉴仪器', '微型鉴定仪器'], 4, random)
  check('AI chooses from its remaining instruments', ['微型品鉴仪器', '微型鉴定仪器'].includes(instrument), instrument)

  let seriousNext = 0
  let passNext = 0
  let wildNext = 0
  for (let index = 0; index < 5000; index += 1) {
    const mode = chooseAIMode('serious', 2, random)
    if (mode === 'serious') seriousNext += 1
    else if (mode === 'pass') passNext += 1
    else wildNext += 1
  }
  check(
    'AI modes keep momentum while allowing visible pass and wild behavior',
    seriousNext > 2_300 && passNext > 700 && wildNext > 700,
    JSON.stringify({ seriousNext, passNext, wildNext }),
  )
  const thinkDelays = Array.from({ length: 200 }, () => chooseAIThinkDelay(2, random))
  check(
    'AI thinking starts from round opening instead of waiting for a human bid',
    Math.min(...thinkDelays) >= 120 && Math.max(...thinkDelays) <= 900,
    `${Math.min(...thinkDelays)}-${Math.max(...thinkDelays)}ms`,
  )
  check(
    'late-round public anchor rises above half the venue average',
    venueAnchorForRound(1_000_000, 1) < venueAnchorForRound(1_000_000, 5)
      && venueAnchorForRound(1_000_000, 5) > 1_000_000,
    `${venueAnchorForRound(1_000_000, 1)} -> ${venueAnchorForRound(1_000_000, 5)}`,
  )

  const catalog = REAL.ITEMS
  const known = catalog.find((item) => item.quality === 'white' && item.w === 1 && item.h === 2)
  const items = [
    { uid: 'full', x: 0, y: 0, def: known },
    { uid: 'outline', x: 2, y: 0, def: known },
    { uid: 'hidden', x: 4, y: 0, def: catalog.find((item) => item.quality === 'red' && item.price > 1_000_000) },
  ]
  const knowledge = {
    full: { full: true, quality: true, outline: true, category: true },
    outline: { full: false, quality: false, outline: true, category: false },
    hidden: { full: false, quality: false, outline: false, category: false },
  }
  const valuation = summarizeAIValuation(items, knowledge, catalog, { purple: false, gold: false }, 25)
  const outlineMin = Math.min(...catalog.filter((item) => item.w === 1 && item.h === 2).map((item) => item.price))
  check(
    'AI valuation ignores hidden prices and prices known outline by minimum',
    valuation.value === known.price + outlineMin && valuation.full === 1 && valuation.partial === 1,
    JSON.stringify(valuation),
  )
  const adjacentRedItems = [
    { uid: 'red-a', x: 0, y: 0, def: { ...known, quality: 'red', w: 1, h: 1 } },
    { uid: 'red-b', x: 1, y: 0, def: { ...known, quality: 'red', w: 1, h: 1 } },
  ]
  const adjacentRedKnowledge = {
    'red-a': { quality: true, outline: false, category: false, full: false, markerX: 0, markerY: 0 },
    'red-b': { quality: true, outline: false, category: false, full: false, markerX: 1, markerY: 0 },
  }
  const shapesA5 = [...qualityMarkerShapes(adjacentRedItems[0], adjacentRedItems, adjacentRedKnowledge, 5)]
  const shapesB5 = qualityMarkerShapes(adjacentRedItems[1], adjacentRedItems, adjacentRedKnowledge, 5)
  check(
    'AI quality-marker simulation includes adjacent A 1x5',
    shapesA5.length === 5 && shapesA5.includes('1x5'),
    JSON.stringify(shapesA5),
  )
  check(
    'AI quality-marker simulation gives adjacent B the full 9x5 block',
    shapesB5.size === 45 && shapesB5.has('1x5') && shapesB5.has('9x5'),
    `count=${shapesB5.size}`,
  )

  check('AI pass mode always passes', fallbackAIDecision({ mode: 'pass', estimate: 10_000, venueAverage: 100_000, round: 2, random }).action === 'pass')
  const serious = fallbackAIDecision({ mode: 'serious', estimate: 200_000, venueAverage: 100_000, round: 2, roundFloor: 1_000, random })
  check('AI serious mode produces a valid bid', serious.action === 'bid' && serious.amount >= 1_000, JSON.stringify(serious))
  const wild = fallbackAIDecision({ mode: 'wild', estimate: 200_000, venueAverage: 100_000, round: 3, roundFloor: 1_000, random })
  check('AI wild mode remains within a plausible band', wild.action === 'pass' || (wild.amount >= 1_000 && wild.amount <= 100_000_000), JSON.stringify(wild))
  let lateBidBelowAverage = 0
  let lateBidAboveAverage = 0
  for (let index = 0; index < 2_000; index += 1) {
    const late = fallbackAIDecision({
      mode: 'serious',
      estimate: 0,
      venueAverage: 1_000_000,
      round: 5,
      riskFactor: 1,
      roundFloor: 1_000,
      random,
    })
    if (late.amount < 1_000_000) lateBidBelowAverage += 1
    else lateBidAboveAverage += 1
  }
  check(
    'late-round AI bids can finish both below and above venue value',
    lateBidBelowAverage > 300 && lateBidAboveAverage > 300,
    JSON.stringify({ lateBidBelowAverage, lateBidAboveAverage }),
  )
  const pressureTrials = Array.from({ length: 100 }, () => applyAIBidPressure(
    { action: 'bid', amount: 10_000, source: 'llm' },
    {
      mode: 'serious',
      round: 5,
      anchor: 1_000_000,
      floor: 1_000,
      aggression: 1.2,
      random,
    },
  ))
  const pressuredTrials = pressureTrials.filter((decision) => decision.pressured)
  check(
    'late-round competitive pressure remains possible without being deterministic',
    pressuredTrials.length > 40 && Math.max(...pressureTrials.map((decision) => decision.amount)) > 500_000,
    JSON.stringify({ pressured: pressuredTrials.length, max: Math.max(...pressureTrials.map((decision) => decision.amount)) }),
  )

  const mock = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      const payload = JSON.parse(body || '{}')
      const isResponses = req.url === '/responses' && Array.isArray(payload.input)
      const isChat = req.url === '/chat/completions' && Array.isArray(payload.messages)
      if (!isResponses && !isChat) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'bad request' }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      if (isResponses) {
        res.end(JSON.stringify({
          output: [
            {
              type: 'reasoning',
              content: [{ type: 'reasoning_text', text: 'I considered {"action":"pass"}' }],
            },
            {
              type: 'message',
              content: [{
                type: 'output_text',
                text: JSON.stringify({ action: 'bid', amount: 88_000, confidence: 0.8, reason: 'mock' }),
              }],
            },
          ],
        }))
      } else {
        res.end(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({ action: 'bid', amount: 88_000, confidence: 0.8, reason: 'mock' }),
            },
          }],
        }))
      }
    })
  })
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
  const address = mock.address()
  const tempDir = mkdtempSync(join(tmpdir(), 'gavel-ai-'))
  const configFile = join(tempDir, 'model_config.toml')
  writeFileSync(configFile, [
    '[[models]]',
    'model_type = "llm"',
    'model_identifier = "mock-model"',
    'name = "mock-name"',
    'api_provider = "Mock"',
    '',
    '[[api_providers]]',
    'name = "Mock"',
    `base_url = "http://127.0.0.1:${address.port}"`,
    'api_key = "test-key"',
    'client_type = "openai_responses"',
  ].join('\n'))
  const traces = []
  const engine = createAIPlayerEngine({
    configFile,
    modelIdentifier: 'mock-model',
    timeoutMs: 2_000,
    trace: (event, data) => traces.push({ event, data }),
  })
  const fallback = { action: 'bid', amount: 10_000, source: 'policy' }
  const llmDecision = await engine.decide({
    mode: 'serious',
    round: 2,
    context: { venue: 'mock', round: 2 },
    fallback,
    anchor: 100_000,
    floor: 1_000,
    traceContext: {
      roomCode: 'AITEST',
      seatId: 'ai-seat',
      seatName: 'AI测试席',
    },
  })
  check('configured LLM decision is parsed and validated', engine.enabled && llmDecision.source === 'llm' && llmDecision.amount === 88_000, JSON.stringify(llmDecision))
  const promptTrace = traces.find((entry) => entry.event === 'prompt')
  check(
    'AI trace records the full system and user prompt',
    promptTrace?.data?.messages?.length === 2
      && promptTrace.data.messages[0]?.role === 'system'
      && promptTrace.data.messages[1]?.role === 'user'
      && promptTrace.data.roomCode === 'AITEST',
    JSON.stringify(promptTrace?.data?.messages?.map((message) => message.role)),
  )
  const responseTrace = traces.find((entry) => entry.event === 'response' && entry.data.ok)
  check(
    'AI trace records only the final model output',
    responseTrace?.data?.outputText?.includes('"amount":88000')
      && !responseTrace.data.outputText.includes('I considered')
      && responseTrace.data.parsedDecision?.action === 'bid',
    responseTrace?.data?.outputText || '',
  )
  check(
    'AI trace never contains the configured API key or authorization header',
    !JSON.stringify(traces).includes('test-key')
      && !JSON.stringify(traces).toLowerCase().includes('bearer'),
  )
  await new Promise((resolve) => mock.close(resolve))
  rmSync(tempDir, { recursive: true, force: true })
} catch (error) {
  console.error('AI PLAYER TEST ERROR:', error)
  process.exitCode = 1
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
