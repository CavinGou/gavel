import { readFileSync } from 'node:fs'

const MIN_BID = 1_000
const MAX_BID = 100_000_000
const COLS = 10
const CONVICTION = [0.9, 0.96, 1, 1.01, 1.04, 1]
const VENUE_ANCHOR_RATIO = [0.56, 0.66, 0.78, 0.9, 1.02, 1]

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function randomBetween(min, max, random = Math.random) {
  return min + random() * (max - min)
}

function stripInlineComment(line) {
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '"' && line[index - 1] !== '\\') quoted = !quoted
    if (line[index] === '#' && !quoted) return line.slice(0, index)
  }
  return line
}

function parseValue(raw) {
  const value = raw.trim()
  if (value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value)
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

function parseTableBlocks(text, name) {
  const marker = `[[${name}]]`
  const lines = String(text || '').split(/\r?\n/)
  const blocks = []
  let current = null
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === marker) {
      if (current) blocks.push(current)
      current = {}
      continue
    }
    if (trimmed.startsWith('[') && current) {
      blocks.push(current)
      current = null
      continue
    }
    if (!current) continue
    const matched = stripInlineComment(line).match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (matched) current[matched[1]] = parseValue(matched[2])
  }
  if (current) blocks.push(current)
  return blocks
}

export function parseLLMConfig(text, modelIdentifier) {
  const models = parseTableBlocks(text, 'models')
  const providers = parseTableBlocks(text, 'api_providers')
  const model = models.find((entry) =>
    entry.model_identifier === modelIdentifier || entry.name === modelIdentifier,
  )
  if (!model) return null
  const provider = providers.find((entry) =>
    String(entry.name || '').toLowerCase() === String(model.api_provider || '').toLowerCase(),
  )
  if (!provider?.base_url || !provider?.api_key) return null
  return {
    model: String(model.model_identifier || model.identifier || modelIdentifier),
    providerName: String(provider.name || ''),
    baseUrl: String(provider.base_url).replace(/\/+$/, ''),
    apiKey: String(provider.api_key),
    clientType: String(provider.client_type || 'openai'),
  }
}

function extractResponseText(data) {
  if (typeof data?.output_text === 'string') return data.output_text
  if (Array.isArray(data?.output)) {
    const finalParts = []
    const fallbackParts = []
    for (const item of data.output) {
      for (const content of item?.content ?? []) {
        if (typeof content?.text !== 'string') continue
        fallbackParts.push(content.text)
        if (item?.type === 'message' && content?.type === 'output_text') {
          finalParts.push(content.text)
        }
      }
    }
    if (finalParts.length) return finalParts.join('\n')
    if (fallbackParts.length) return fallbackParts.join('\n')
  }
  const content = data?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((part) => part?.text || '').filter(Boolean).join('\n')
  }
  return ''
}

function parseDecisionText(text) {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

export function chooseAIMode(lastMode, round, random = Math.random) {
  if (round >= 6) return 'serious'
  if (round === 1 || !lastMode) {
    const roll = random()
    return roll < 0.72 ? 'serious' : roll < 0.88 ? 'pass' : 'wild'
  }
  const transitions = {
    serious: [0.56, 0.22, 0.22],
    pass: [0.32, 0.32, 0.36],
    wild: [0.28, 0.16, 0.56],
  }
  const weights = transitions[lastMode] ?? transitions.serious
  const roll = random()
  if (roll < weights[0]) return 'serious'
  if (roll < weights[0] + weights[1]) return 'pass'
  return 'wild'
}

export function chooseAIThinkDelay(round, random = Math.random) {
  const pressure = round >= 4 ? 0.8 : 1
  return Math.round(randomBetween(120, 900, random) * pressure)
}

export function venueAnchorForRound(venueAverage, round) {
  const ratio = VENUE_ANCHOR_RATIO[clamp(round, 1, 6) - 1] ?? 1
  return Math.max(0, Number(venueAverage) || 0) * ratio
}

export function chooseAIInstrumentGroup(venueId, index, groups, random = Math.random) {
  if (!groups.length) return null
  const maxPrice = {
    shell: 15_000,
    coral: 50_000,
    pearl: 200_000,
  }[venueId] ?? 50_000
  const eligible = groups.filter((group) => Number(group.price) <= maxPrice)
  if (!eligible.length) return groups[0].name
  const target = {
    shell: 6_000,
    coral: 25_000,
    pearl: 100_000,
  }[venueId] ?? 20_000
  const desired = target * randomBetween(0.5, 1.8, random)
  const weighted = eligible.map((group, groupIndex) => {
    const price = Math.max(1, Number(group.price) || 0)
    const distance = Math.abs(Math.log(price) - Math.log(desired))
    const variety = groupIndex % eligible.length === index % eligible.length ? 1.15 : 1
    return { value: group.name, weight: variety / (1 + distance) ** 2 }
  })
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0)
  let roll = random() * total
  for (const entry of weighted) {
    roll -= entry.weight
    if (roll <= 0) return entry.value
  }
  return weighted.at(-1)?.value ?? eligible[0].name
}

export function chooseAIInstrument(availableInstruments, round, random = Math.random) {
  if (!Array.isArray(availableInstruments) || availableInstruments.length === 0) return null
  const weighted = availableInstruments.map((name) => {
    let weight = 1
    if (name.includes('鉴定')) weight = round >= 3 ? 2.1 : 1.35
    else if (name.includes('尺寸')) weight = round <= 2 ? 1.55 : 1.15
    else if (name.includes('品鉴')) weight = 1.3
    else if (name.includes('估值') || name.includes('均价')) weight = 1.15
    else if (name.includes('计数') || name.includes('占格')) weight = 0.85
    return { value: name, weight }
  })
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0)
  let roll = random() * total
  for (const entry of weighted) {
    roll -= entry.weight
    if (roll <= 0) return entry.value
  }
  return weighted.at(-1)?.value ?? availableInstruments[0]
}

function actualValue(candidate, doubling) {
  if (doubling?.purple && candidate.quality === 'purple') return candidate.price * 2
  if (doubling?.gold && candidate.quality === 'gold') return candidate.price * 2
  return candidate.price
}

function knownFreeCells(items, knowledge, currentUid) {
  const cells = new Set()
  for (const item of items) {
    if (item.uid === currentUid) continue
    const state = knowledge[item.uid] ?? {}
    if (state.outline || state.full) {
      for (let y = item.y; y < item.y + item.def.h; y += 1) {
        for (let x = item.x; x < item.x + item.def.w; x += 1) cells.add(`${x},${y}`)
      }
    } else if (state.quality && Number.isInteger(state.markerX) && Number.isInteger(state.markerY)) {
      cells.add(`${state.markerX},${state.markerY}`)
    }
  }
  return cells
}

export function qualityMarkerShapes(item, items, knowledge, rows) {
  const state = knowledge[item.uid] ?? {}
  const markerX = state.markerX ?? item.x
  const markerY = state.markerY ?? item.y
  if (markerX < 0 || markerX >= COLS || markerY < 0 || markerY >= rows) return new Set(['1x1'])
  const blocked = knownFreeCells(items, knowledge, item.uid)
  const prefix = Array.from({ length: rows + 1 }, () => Array(COLS + 1).fill(0))
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      prefix[y + 1][x + 1] = (blocked.has(`${x},${y}`) ? 1 : 0)
        + prefix[y][x + 1]
        + prefix[y + 1][x]
        - prefix[y][x]
    }
  }
  const blockedIn = (top, left, bottom, right) =>
    prefix[bottom + 1][right + 1] - prefix[top][right + 1]
    - prefix[bottom + 1][left] + prefix[top][left]
  let bestArea = 0
  let bestRects = []
  for (let top = 0; top <= markerY; top += 1) {
    for (let bottom = markerY; bottom < rows; bottom += 1) {
      for (let left = 0; left <= markerX; left += 1) {
        for (let right = markerX; right < COLS; right += 1) {
          if (blockedIn(top, left, bottom, right) > 0) continue
          const area = (bottom - top + 1) * (right - left + 1)
          const rect = { w: right - left + 1, h: bottom - top + 1 }
          if (area > bestArea) {
            bestArea = area
            bestRects = [rect]
          } else if (area === bestArea) {
            bestRects.push(rect)
          }
        }
      }
    }
  }
  const shapes = new Set()
  for (const rect of bestRects) {
    for (let width = 1; width <= rect.w; width += 1) {
      for (let height = 1; height <= rect.h; height += 1) shapes.add(`${width}x${height}`)
    }
  }
  if (!shapes.size) shapes.add('1x1')
  return shapes
}

export function summarizeAIValuation(items, knowledge, catalog, doubling, rows) {
  let value = 0
  let full = 0
  let partial = 0
  const knownNames = []
  for (const item of items) {
    const state = knowledge[item.uid] ?? {}
    if (!state.quality && !state.outline && !state.category && !state.full) continue
    if (state.full) {
      value += actualValue(item.def, doubling)
      full += 1
      knownNames.push(item.def.name)
      continue
    }
    partial += 1
    const useOutline = Boolean(state.outline)
    const useQuality = Boolean(state.quality)
    const useCategory = Boolean(state.category)
    const shapes = useQuality && !useOutline
      ? qualityMarkerShapes(item, items, knowledge, rows)
      : null
    const candidates = catalog.filter((candidate) => {
      if (useQuality && candidate.quality !== item.def.quality) return false
      if (useCategory && candidate.category !== item.def.category) return false
      if (useOutline && (candidate.w !== item.def.w || candidate.h !== item.def.h)) return false
      if (shapes && !shapes.has(`${candidate.w}x${candidate.h}`)) return false
      return true
    })
    if (candidates.length) {
      value += Math.min(...candidates.map((candidate) => actualValue(candidate, doubling)))
    }
  }
  return {
    value: Math.round(value),
    full,
    partial,
    knownNames: knownNames.slice(0, 12),
  }
}

export function fallbackAIDecision({
  mode,
  estimate,
  venueAverage,
  round,
  riskFactor = 1,
  lastTop = null,
  roundFloor = MIN_BID,
  random = Math.random,
}) {
  if (mode === 'pass') return { action: 'pass', amount: null, source: 'policy' }
  const anchor = Math.max(MIN_BID, estimate || 0, venueAnchorForRound(venueAverage, round))
  const floor = Math.max(MIN_BID, roundFloor || MIN_BID)
  let amount
  if (mode === 'wild') {
    if (random() < 0.22) return { action: 'pass', amount: null, source: 'policy' }
    amount = anchor * randomBetween(0.2, 2.5, random)
  } else {
    const conviction = CONVICTION[Math.min(round, CONVICTION.length) - 1] ?? 1
    const temperament = random()
    let variance = randomBetween(0.84, 1.2, random)
    if (temperament < 0.18) {
      variance = randomBetween(0.52, 0.78, random)
    } else if (temperament > 0.88) {
      variance = randomBetween(1.2, 1.6, random)
    }
    amount = anchor * conviction * riskFactor * variance
    if (typeof lastTop === 'number' && lastTop > 0) {
      amount = Math.max(amount, lastTop * (round >= 5 ? 0.98 : 0.82))
    }
  }
  amount = Math.max(floor, Math.round(amount / 1000) * 1000)
  return {
    action: 'bid',
    amount: clamp(amount, floor, MAX_BID),
    source: 'policy',
  }
}

function validDecision(value, mode, floor, anchor) {
  if (!value || (value.action !== 'bid' && value.action !== 'pass')) return null
  if (value.action === 'pass') return { action: 'pass', amount: null }
  const raw = Math.round(Number(value.amount))
  if (!Number.isFinite(raw)) return null
  const maxReasonable = Math.min(
    MAX_BID,
    Math.max(floor, Math.round(Math.max(anchor, 1) * (mode === 'wild' ? 2.5 : 2.1))),
  )
  return {
    action: 'bid',
    amount: clamp(raw, floor, maxReasonable),
  }
}

export function applyAIBidPressure(decision, {
  mode,
  round,
  anchor,
  floor,
  aggression = 1,
  random = Math.random,
}) {
  if (mode !== 'serious' || round < 3 || decision?.action !== 'bid') return decision
  if (random() < 0.35) return decision
  const ratio = [0, 0, 0.58, 0.68, 0.8, 0.86][clamp(round, 1, 6) - 1] ?? 0.86
  const competitiveBid = Math.max(
    floor,
    Math.max(0, anchor) * ratio * clamp(aggression, 0.7, 1.4) * randomBetween(0.94, 1.08, random),
  )
  return {
    ...decision,
    amount: clamp(
      Math.max(decision.amount, Math.round(competitiveBid / 1_000) * 1_000),
      floor,
      MAX_BID,
    ),
    pressured: true,
  }
}

function buildPrompt(mode, context) {
  const modeRules = {
    serious: '有逻辑但不精算：可压价、试探或跟随会场气氛，出价允许明显低于或高于估价；没有把握时可以放弃。',
    wild: '明显主观：可以情绪化跟价、试探、抬价或乱报，也可放弃；金额仍要贴近本会场的总体量级。',
    pass: '本回合放弃。',
  }
  return [
    {
      role: 'system',
      content: [
        '你在《即刻落槌》中扮演一个竞拍 AI。',
        '你要像真人玩家，而不是估价机器人：会犹豫、压价、跟风、冲动，也会误判。',
        '你只能使用用户消息中提供的可见信息，不得假设自己能看见隐藏藏品真实信息。',
        '你只输出一个 JSON 对象，不要输出 Markdown 或解释文字。',
        'JSON 格式：{"action":"bid"|"pass","amount":整数,"confidence":0到1,"reason":"简短理由"}',
        `本轮行为模式：${mode}。${modeRules[mode]}`,
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify(context),
    },
  ]
}

function traceEvent(trace, event, meta, data = {}) {
  if (!trace) return
  try {
    trace(event, {
      roomCode: meta?.roomCode || '',
      seatId: meta?.seatId || '',
      seatName: meta?.seatName || '',
      mode: meta?.mode || '',
      round: meta?.round ?? null,
      ...data,
    })
  } catch {
    // Audit tracing must never affect a live auction.
  }
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

export function createAIPlayerEngine({
  configFile,
  apiKey,
  baseUrl,
  clientType = 'openai_responses',
  providerName = 'configured',
  modelIdentifier,
  timeoutMs = 8_000,
  random = Math.random,
  trace = null,
} = {}) {
  let config = null
  if (apiKey && baseUrl && modelIdentifier) {
    config = {
      model: modelIdentifier,
      providerName,
      baseUrl: String(baseUrl).replace(/\/+$/, ''),
      apiKey: String(apiKey),
      clientType,
    }
  } else if (configFile) {
    try {
      config = parseLLMConfig(readFileSync(configFile, 'utf8'), modelIdentifier)
    } catch {
      config = null
    }
  }
  let cooldownUntil = 0

  async function callJson(messages, mode, meta) {
    if (!config) {
      traceEvent(trace, 'skip', meta, { reason: 'model_not_configured' })
      return null
    }
    if (Date.now() < cooldownUntil) {
      traceEvent(trace, 'skip', meta, {
        reason: 'cooldown',
        cooldownRemainingMs: Math.max(0, cooldownUntil - Date.now()),
      })
      return null
    }
    const base = config.baseUrl
    const attemptResponses = config.clientType === 'openai_responses'
    const requests = []
    if (attemptResponses) {
      requests.push({
        apiType: 'responses',
        url: `${base}/responses`,
        body: {
          model: config.model,
          input: messages,
          max_output_tokens: 260,
          temperature: mode === 'wild' ? 0.95 : 0.55,
        },
      })
    }
    requests.push({
      apiType: 'chat_completions',
      url: `${base}${base.endsWith('/v1') ? '' : ''}/chat/completions`,
      body: {
        model: config.model,
        messages,
        max_tokens: 260,
        temperature: mode === 'wild' ? 0.95 : 0.55,
      },
    })
    traceEvent(trace, 'prompt', meta, {
      provider: config.providerName,
      model: config.model,
      clientType: config.clientType,
      messages,
    })
    for (let index = 0; index < requests.length; index += 1) {
      const request = requests[index]
      const attempt = index + 1
      const startedAt = Date.now()
      traceEvent(trace, 'request', meta, {
        attempt,
        apiType: request.apiType,
        url: request.url,
        body: request.body,
      })
      try {
        const response = await fetch(request.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify(request.body),
          signal: AbortSignal.timeout(timeoutMs),
        })
        const responseBody = await response.text()
        let data = null
        try {
          data = responseBody ? JSON.parse(responseBody) : null
        } catch {
          data = null
        }
        const outputText = extractResponseText(data)
        const parsed = response.ok ? parseDecisionText(outputText) : null
        traceEvent(trace, 'response', meta, {
          attempt,
          apiType: request.apiType,
          url: request.url,
          status: response.status,
          ok: response.ok,
          durationMs: Date.now() - startedAt,
          outputText,
          parsedDecision: parsed,
          ...(!response.ok && !outputText ? { responseBody: responseBody.slice(0, 4000) } : {}),
        })
        if (parsed) return parsed
        if (index < requests.length - 1) {
          traceEvent(trace, 'retry', meta, {
            attempt,
            apiType: request.apiType,
            reason: response.ok ? 'invalid_model_response' : `http_${response.status}`,
          })
        }
      } catch (error) {
        traceEvent(trace, 'error', meta, {
          attempt,
          apiType: request.apiType,
          url: request.url,
          durationMs: Date.now() - startedAt,
          error: errorText(error),
        })
        break
      }
    }
    cooldownUntil = Date.now() + 30_000
    traceEvent(trace, 'cooldown', meta, {
      durationMs: 30_000,
      cooldownUntil: new Date(cooldownUntil).toISOString(),
    })
    return null
  }

  async function decide({
    mode,
    round,
    context,
    fallback,
    anchor,
    floor,
    aggression = 1,
    traceContext = {},
  }) {
    const meta = {
      roomCode: traceContext.roomCode || '',
      seatId: traceContext.seatId || '',
      seatName: traceContext.seatName || '',
      mode,
      round,
    }
    if (mode === 'pass') {
      traceEvent(trace, 'skip', meta, { reason: 'mode_pass' })
      traceEvent(trace, 'decision', meta, { decision: fallback, fallback: true })
      return fallback
    }
    if (!config) {
      traceEvent(trace, 'decision', meta, { decision: fallback, fallback: true })
      return fallback
    }
    const modelDecision = await callJson(buildPrompt(mode, context), mode, meta)
    const normalized = validDecision(modelDecision, mode, floor, anchor)
    if (!normalized) {
      traceEvent(trace, 'fallback', meta, {
        reason: modelDecision ? 'invalid_decision' : 'model_unavailable',
        modelDecision,
        fallback,
      })
      traceEvent(trace, 'decision', meta, { decision: fallback, fallback: true })
      return fallback
    }
    const decision = applyAIBidPressure({
      ...normalized,
      confidence: clamp(Number(modelDecision.confidence) || 0.5, 0, 1),
      reason: String(modelDecision.reason || '').slice(0, 120),
      source: 'llm',
    }, { mode, round, anchor, floor, aggression, random })
    traceEvent(trace, 'decision', meta, {
      decision,
      fallback: false,
      modelDecision: normalized,
    })
    return decision
  }

  return {
    enabled: Boolean(config),
    provider: config?.providerName || '',
    model: config?.model || '',
    decide,
  }
}
