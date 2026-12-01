import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, readdir, stat, unlink } from 'node:fs/promises'
import { gzip, constants as zlibConstants } from 'node:zlib'
import { promisify } from 'node:util'

const gzipAsync = promisify(gzip)
const SECRET_KEY = /password|passwd|token|authorization|api[_-]?key|cookie|secret/i
const BEARER_TOKEN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi
const ASSIGNED_SECRET = /\b(password|passwd|token|authorization|api[_-]?key|cookie|secret)\b(\s*[:=]\s*)([^\s,;"']+)/gi
const MAX_REDACT_DEPTH = 8

function redactString(value, redactValues) {
  let output = String(value)
    .replace(BEARER_TOKEN, '$1[REDACTED]')
    .replace(ASSIGNED_SECRET, '$1$2[REDACTED]')
  for (const secret of redactValues) {
    if (secret) output = output.split(secret).join('[REDACTED]')
  }
  return output
}

function redact(value, redactValues, depth = 0) {
  if (depth > MAX_REDACT_DEPTH) return '[MAX_DEPTH]'
  if (typeof value === 'string') return redactString(value, redactValues)
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Error) {
    return redactString(value.message, redactValues)
  }
  if (Array.isArray(value)) return value.map((entry) => redact(entry, redactValues, depth + 1))
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, entry] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) ? '[REDACTED]' : redact(entry, redactValues, depth + 1)
  }
  return out
}

function hash(text) {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`
}

function hourKey(date) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}`
}

function fileName(date) {
  return `gavel-${hourKey(date)}.ndjson`
}

export function createAuditLogger({
  dir,
  retentionMs = 24 * 60 * 60 * 1000,
  redactValues = [],
} = {}) {
  if (!dir) throw new Error('audit log directory is required')
  const secrets = redactValues
    .map((value) => String(value || ''))
    .filter((value) => value.length >= 4)
  let currentHour = ''
  let currentFile = ''
  let queue = Promise.resolve()
  let closed = false
  let cleanupTimer = null

  async function compressClosedHour(file) {
    try {
      const info = await stat(file)
      if (!info.isFile() || info.size === 0) {
        if (info.isFile()) await unlink(file)
        return
      }
      const raw = await readFile(file)
      const compressed = await gzipAsync(raw, { level: zlibConstants.Z_BEST_SPEED })
      await appendFile(`${file}.gz`, compressed)
      await unlink(file)
    } catch {
      // Keep the raw file if compression fails; cleanup will handle it later.
    }
  }

  async function cleanup() {
    const cutoff = Date.now() - retentionMs
    let names = []
    try {
      names = await readdir(dir)
    } catch {
      return
    }
    await Promise.all(names
      .filter((name) =>
        name.startsWith('gavel-')
        && (name.endsWith('.ndjson') || name.endsWith('.ndjson.gz')),
      )
      .map(async (name) => {
        const file = `${dir}/${name}`
        try {
          const info = await stat(file)
          if (info.mtimeMs < cutoff) await unlink(file)
        } catch {
          // Another cleanup may have removed it.
        }
      }))
  }

  async function rotate(now) {
    const nextHour = hourKey(now)
    if (nextHour === currentHour) return
    const previous = currentFile
    currentHour = nextHour
    currentFile = `${dir}/${fileName(now)}`
    await mkdir(dir, { recursive: true })
    if (previous) await compressClosedHour(previous)
    void cleanup()
  }

  function enqueue(buildRecord, eventTime = Date.now()) {
    if (closed) return
    queue = queue
      .then(async () => {
        const record = await buildRecord()
        await rotate(new Date(eventTime))
        await appendFile(currentFile, `${JSON.stringify(record)}\n`, 'utf8')
      })
      .catch((error) => {
        console.error('Audit log write failed:', error instanceof Error ? error.message : String(error))
      })
  }

  function event(eventName, data = {}, category = 'operation') {
    try {
      const now = Date.now()
      const safeData = redact(data, secrets)
      enqueue(() => ({
        ts: new Date(now).toISOString(),
        category,
        event: eventName,
        data: safeData,
      }), now)
    } catch (error) {
      console.error('Audit log event failed:', error instanceof Error ? error.message : String(error))
    }
  }

  function flow({
    direction,
    event: eventName,
    category = 'data_flow',
    playerId = '',
    sessionId = '',
    roomCode = '',
    payload,
    extra = {},
  }) {
    try {
      const now = Date.now()
      const raw = JSON.stringify(redact(payload ?? null, secrets))
      const safeExtra = redact(extra, secrets)
      enqueue(async () => {
        const compressed = await gzipAsync(raw, { level: zlibConstants.Z_BEST_SPEED })
        return {
          ...safeExtra,
          ts: new Date(now).toISOString(),
          category,
          event: eventName,
          direction,
          playerId,
          sessionId,
          roomCode,
          payloadBytes: Buffer.byteLength(raw),
          payloadHash: hash(raw),
          payloadEncoding: 'gzip+base64',
          payload: compressed.toString('base64'),
        }
      }, now)
    } catch (error) {
      console.error('Audit log flow failed:', error instanceof Error ? error.message : String(error))
    }
  }

  async function close() {
    closed = true
    if (cleanupTimer) clearInterval(cleanupTimer)
    await queue
    await compressClosedHour(currentFile)
  }

  void mkdir(dir, { recursive: true })
  void cleanup()
  cleanupTimer = setInterval(() => void cleanup(), 60 * 1000)
  cleanupTimer.unref?.()

  return {
    dir,
    event,
    flow,
    cleanup,
    close,
  }
}
