import { gunzipSync, gzipSync } from 'node:zlib'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createAuditLogger } from '../gavel-server/logger.mjs'

const results = []
function check(id, ok, detail = '') {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${id}${detail ? ` | ${detail}` : ''}`)
}

const dir = mkdtempSync(join(tmpdir(), 'gavel-log-'))

try {
  const logger = createAuditLogger({
    dir,
    retentionMs: 24 * 60 * 60 * 1000,
    redactValues: ['prod-api-secret-key'],
  })
  const circular = { label: 'cycle' }
  circular.self = circular
  logger.event('secret.test', {
    password: 'hunter2',
    nested: {
      token: 'session-token',
      api_key: 'api-secret',
      message: 'Authorization: Bearer abc123 api_key=inline-secret prod-api-secret-key',
    },
    circular,
  })
  logger.flow({
    direction: 'c2s',
    event: 'place_bid',
    playerId: 'player-1',
    sessionId: 'ws-1',
    roomCode: 'ABCDEF',
    payload: {
      type: 'place_bid',
      amount: 12_345,
      password: 'flow-password',
      note: 'prod-api-secret-key',
      keep: 'visible-value',
    },
    extra: { round: 3 },
  })
  await logger.close()

  const files = readdirSync(dir)
  const compressed = files.filter((name) => name.endsWith('.ndjson.gz'))
  check('logger compresses its current hour on close', compressed.length === 1, files.join(','))
  const text = compressed
    .map((name) => gunzipSync(readFileSync(join(dir, name))).toString('utf8'))
    .join('')
  const records = text.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  const eventRecord = records.find((record) => record.event === 'secret.test')
  const flowRecord = records.find((record) => record.event === 'place_bid')
  const decodedFlow = flowRecord
    ? JSON.parse(gunzipSync(Buffer.from(flowRecord.payload, 'base64')).toString('utf8'))
    : null

  check(
    'logger redacts secret object keys',
    eventRecord?.data?.password === '[REDACTED]'
      && eventRecord?.data?.nested?.token === '[REDACTED]'
      && eventRecord?.data?.nested?.api_key === '[REDACTED]',
  )
  check(
    'logger redacts secrets embedded in strings',
    !text.includes('hunter2')
      && !text.includes('session-token')
      && !text.includes('abc123')
      && !text.includes('inline-secret')
      && !text.includes('prod-api-secret-key')
      && text.includes('[REDACTED]'),
  )
  check(
    'logger does not throw on circular event data',
    Boolean(eventRecord) && JSON.stringify(eventRecord.data.circular).includes('[MAX_DEPTH]'),
  )
  check(
    'gzip flow payloads decode with metadata and redaction intact',
    decodedFlow?.amount === 12_345
      && decodedFlow?.keep === 'visible-value'
      && decodedFlow?.password === '[REDACTED]'
      && decodedFlow?.note === '[REDACTED]'
      && flowRecord?.round === 3
      && flowRecord?.payloadHash?.startsWith('sha256:')
      && flowRecord?.payloadBytes > 0,
  )

  const oldRaw = join(dir, 'gavel-2020-01-01-00.ndjson')
  const oldGzip = `${oldRaw}.gz`
  const freshGzip = join(dir, 'gavel-2999-01-01-00.ndjson.gz')
  writeFileSync(oldRaw, '{"old":true}\n')
  writeFileSync(oldGzip, gzipSync('{"old":true}\n'))
  writeFileSync(freshGzip, gzipSync('{"fresh":true}\n'))
  const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000)
  utimesSync(oldRaw, oldTime, oldTime)
  utimesSync(oldGzip, oldTime, oldTime)

  const maintenanceLogger = createAuditLogger({ dir })
  await maintenanceLogger.cleanup()
  check(
    'retention cleanup removes raw and compressed logs older than 24 hours',
    !readdirSync(dir).includes(basename(oldRaw))
      && !readdirSync(dir).includes(basename(oldGzip)),
  )
  check(
    'retention cleanup keeps current logs',
    readdirSync(dir).includes(basename(freshGzip)),
  )
  await maintenanceLogger.close()
} catch (error) {
  console.error('LOGGING TEST ERROR:', error)
  process.exitCode = 1
} finally {
  rmSync(dir, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
