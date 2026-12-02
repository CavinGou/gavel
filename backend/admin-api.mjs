import { randomBytes, randomUUID } from 'node:crypto'

const COOKIE_NAME = 'gavel_admin_session'
const SESSION_TTL_MS = 8 * 60 * 60 * 1000
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_MAX_ATTEMPTS = 6
const MAX_BODY_BYTES = 256 * 1024
const MAX_ASSET_BYTES = 5 * 1024 * 1024

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  })
  res.end(body)
}

function parseCookies(header) {
  const cookies = {}
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!key) continue
    try {
      cookies[key] = decodeURIComponent(value)
    } catch {
      cookies[key] = value
    }
  }
  return cookies
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  return forwarded || req.socket?.remoteAddress || ''
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function requestId(req, body) {
  const supplied = String(body?.requestId || req.headers['x-request-id'] || '').trim()
  return /^[A-Za-z0-9:_-]{8,100}$/.test(supplied) ? supplied : `req-${randomUUID()}`
}

function requiredRequestId(body) {
  const value = String(body?.requestId || '').trim()
  return /^[A-Za-z0-9:_-]{8,100}$/.test(value) ? value : ''
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求内容过大。'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          reject(new Error('请求内容必须是 JSON 对象。'))
          return
        }
        resolve(value)
      } catch {
        reject(new Error('JSON 格式不正确。'))
      }
    })
    req.on('error', reject)
  })
}

function readBinary(req, maxBytes = MAX_ASSET_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('图片不能超过 5MB。'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function imageExtension(buffer) {
  if (!buffer?.length) return ''
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp'
  return ''
}

function cookieString(token, secure, maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)) {
  return [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/admin-api',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'Secure' : '',
  ].filter(Boolean).join('; ')
}

function safeReason(value, min = 4) {
  const reason = String(value || '').trim()
  return reason.length >= min && reason.length <= 500 ? reason : ''
}

function oneOf(value, allowed, fallback = '') {
  return allowed.includes(value) ? value : fallback
}

function normalizeLimit(value, fallback = 50, max = 200) {
  if (value === null || value === undefined || value === '') return fallback
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(1, Math.min(max, number)) : fallback
}

function normalizeOffset(value) {
  if (value === null || value === undefined || value === '') return 0
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

export function createAdminApi({
  storage,
  realGameData,
  getRoomStats,
  listRooms,
  getRoomDetails,
  onProfileUpdated,
  onAccountUpdated,
  disconnectPlayerSessions,
  requestSafeRestart,
  runtimeContentVersionId = '',
  secureCookie = true,
  logger,
}) {
  const loginAttempts = new Map()
  let restartPending = false
  const itemByName = new Map((realGameData?.ITEMS || []).map((item) => [item.name, item]))
  const itemById = new Map((realGameData?.ITEMS || []).map((item) => [item.id, item]))

  function validateContentOrThrow(content) {
    if (!content || typeof content !== 'object') throw new Error('内容数据格式无效。')
    const arrays = ['ITEMS', 'INSTRUMENT_GROUPS', 'INSTRUMENTS', 'CHARACTERS']
    for (const key of arrays) {
      if (!Array.isArray(content[key])) throw new Error(`${key} 必须是数组。`)
    }
    const qualityKeys = new Set(['white', 'green', 'blue', 'purple', 'gold', 'red', 'red_special'])
    const itemIds = new Set()
    const itemNames = new Set()
    for (const item of content.ITEMS) {
      const id = String(item?.id || '').trim()
      const name = String(item?.name || '').trim()
      if (!id || !name) throw new Error('藏品必须包含 id 和名称。')
      if (itemIds.has(id)) throw new Error(`藏品 id 重复：${id}`)
      if (itemNames.has(name)) throw new Error(`藏品名称重复：${name}`)
      itemIds.add(id)
      itemNames.add(name)
      if (!qualityKeys.has(item.quality)) throw new Error(`藏品「${name}」品质无效。`)
      if (!Number.isFinite(Number(item.price)) || Number(item.price) < 0) throw new Error(`藏品「${name}」价格无效。`)
      const width = Math.floor(Number(item.w))
      const height = Math.floor(Number(item.h))
      if (width < 1 || width > 10 || height < 1 || height > 25) throw new Error(`藏品「${name}」尺寸无效。`)
      item.w = width
      item.h = height
      item.cells = width * height
      item.shape = `${width}x${height}`
      item.enabled = item.enabled !== false
    }
    for (const [key, field, label] of [
      ['INSTRUMENT_GROUPS', 'name', '仪器组'],
      ['INSTRUMENTS', 'name', '仪器'],
      ['CHARACTERS', 'index', '角色'],
    ]) {
      const values = new Set()
      for (const entry of content[key]) {
        const value = field === 'index' ? Math.floor(Number(entry?.index)) : String(entry?.[field] || '').trim()
        if (field === 'index' && value <= 0) throw new Error('角色 index 必须为正整数。')
        if (field !== 'index' && !value) throw new Error(`${label}必须包含名称。`)
        if (values.has(value)) throw new Error(`${label}标识重复：${value}`)
        values.add(value)
        entry.enabled = entry.enabled !== false
      }
    }
    return content
  }

  const cleanupTimer = setInterval(() => {
    storage.cleanupExpiredSessions()
    const now = Date.now()
    for (const [ip, state] of loginAttempts) {
      if (state.resetAt <= now) loginAttempts.delete(ip)
    }
  }, 60_000)
  cleanupTimer.unref?.()

  function audit(req, session, {
    action,
    targetType,
    targetId = '',
    before = null,
    after = null,
    reason = '',
    requestId: eventRequestId = '',
    success = true,
    error = '',
  }) {
    storage.appendAdminAudit({
      adminId: session?.admin?.id || null,
      adminName: session?.admin?.displayName || session?.admin?.username || '',
      action,
      targetType,
      targetId,
      before,
      after,
      reason,
      requestId: eventRequestId,
      ip: clientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      success,
      error,
    })
  }

  function sessionFromRequest(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME]
    return token ? storage.getSession(token) : null
  }

  function hasPermission(session, permission) {
    return Boolean(session?.admin?.permissions?.includes(permission))
  }

  function requirePermission(req, res, session, permission, body = {}) {
    if (hasPermission(session, permission)) return true
    const eventRequestId = requestId(req, body)
    audit(req, session, {
      action: 'permission.denied',
      targetType: 'permission',
      targetId: permission,
      reason: '',
      requestId: eventRequestId,
      success: false,
      error: '权限不足',
    })
    sendJson(res, 403, { error: `缺少权限：${permission}`, requestId: eventRequestId })
    return false
  }

  function verifyMutation(req, res, session, body) {
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: '请求来源无效。' })
      return false
    }
    if (!storage.verifyCsrf(session, req.headers['x-csrf-token'])) {
      audit(req, session, {
        action: 'csrf.rejected',
        targetType: 'session',
        targetId: session.admin.id,
        success: false,
        error: 'CSRF 校验失败',
        requestId: requestId(req, body),
      })
      sendJson(res, 403, { error: '安全校验已过期，请刷新页面后重试。' })
      return false
    }
    return true
  }

  function loginAllowed(ip) {
    const now = Date.now()
    const state = loginAttempts.get(ip)
    if (!state || state.resetAt <= now) {
      loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
      return true
    }
    state.count += 1
    return state.count <= LOGIN_MAX_ATTEMPTS
  }

  async function handleLogin(req, res) {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: '请求来源无效。' })
    const ip = clientIp(req)
    if (!loginAllowed(ip)) {
      audit(req, null, {
        action: 'auth.login_rate_limited',
        targetType: 'admin_session',
        success: false,
        error: '登录尝试过于频繁',
      })
      return sendJson(res, 429, { error: '登录尝试过于频繁，请稍后再试。' })
    }
    const body = await readJson(req)
    const admin = storage.authenticateAdmin(body.username, body.password)
    if (!admin) {
      audit(req, null, {
        action: 'auth.login_failed',
        targetType: 'admin',
        targetId: String(body.username || '').slice(0, 32),
        success: false,
        error: '账号或密码错误',
      })
      return sendJson(res, 401, { error: '管理员账号或密码不正确。' })
    }
    const token = randomBytes(32).toString('base64url')
    const csrfToken = randomBytes(32).toString('base64url')
    storage.createSession({
      adminId: admin.id,
      token,
      csrfToken,
      ip,
      userAgent: String(req.headers['user-agent'] || ''),
      ttlMs: SESSION_TTL_MS,
    })
    audit(req, { admin }, {
      action: 'auth.login',
      targetType: 'admin_session',
      targetId: admin.id,
      requestId: `login-${randomUUID()}`,
    })
    res.setHeader('Set-Cookie', cookieString(token, secureCookie))
    return sendJson(res, 200, { admin, csrfToken, expiresIn: SESSION_TTL_MS })
  }

  async function handle(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    if (!url.pathname.startsWith('/admin-api')) return false
    const path = url.pathname.slice('/admin-api'.length) || '/'

    try {
      if (path === '/bootstrap-status' && req.method === 'GET') {
        sendJson(res, 200, { initialized: storage.listAdminUsers().length > 0 })
        return true
      }

      if (path === '/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, initialized: storage.listAdminUsers().length > 0 })
        return true
      }

      if (path === '/auth/login' && req.method === 'POST') {
        await handleLogin(req, res)
        return true
      }

      const session = sessionFromRequest(req)
      if (!session) {
        sendJson(res, 401, { error: '请先登录管理后台。' })
        return true
      }

      if (path === '/auth/session' && req.method === 'GET') {
        const csrfToken = randomBytes(32).toString('base64url')
        storage.rotateSessionCsrf(session.tokenHash, csrfToken)
        sendJson(res, 200, {
          admin: session.admin,
          csrfToken,
          expiresAt: session.expiresAt,
        })
        return true
      }

      if (path === '/auth/logout' && req.method === 'POST') {
        const body = await readJson(req)
        if (!verifyMutation(req, res, session, body)) return true
        storage.revokeSession(parseCookies(req.headers.cookie)[COOKIE_NAME])
        audit(req, session, {
          action: 'auth.logout',
          targetType: 'admin_session',
          targetId: session.admin.id,
          requestId: requestId(req, body),
        })
        res.setHeader('Set-Cookie', cookieString('', secureCookie, 0))
        sendJson(res, 200, { ok: true })
        return true
      }

      const assetUploadMatch = path.match(/^\/content\/assets\/([^/]+)\/(.+)$/)
      if (assetUploadMatch && req.method === 'POST') {
        const eventRequestId = String(req.headers['x-request-id'] || '').trim()
        const reason = safeReason(decodeURIComponent(String(req.headers['x-reason'] || '')))
        if (!verifyMutation(req, res, session, { requestId: eventRequestId })) return true
        if (!requirePermission(req, res, session, 'content:write', { requestId: eventRequestId })) return true
        if (!/^[A-Za-z0-9:_-]{8,100}$/.test(eventRequestId) || !reason) {
          sendJson(res, 400, { error: '素材上传缺少有效 requestId 或原因。' })
          return true
        }
        const entityType = decodeURIComponent(assetUploadMatch[1])
        const entityKey = decodeURIComponent(assetUploadMatch[2])
        const assetField = {
          items: 'image',
          instruments: 'icon',
          characters: 'portrait',
        }[entityType]
        if (!assetField) return sendJson(res, 400, { error: '不支持的素材类型。' }), true
        const bytes = await readBinary(req)
        const extension = imageExtension(bytes)
        if (!extension) return sendJson(res, 400, { error: '仅支持 PNG、JPEG 或 WebP 图片。' }), true
        const asset = storage.saveContentAsset({
          type: entityType,
          key: entityKey,
          bytes,
          extension,
        })
        const draft = storage.getContentDraft()
        const keyField = entityType === 'items' ? 'id' : entityType === 'characters' ? 'index' : 'name'
        const collection = draft?.content?.[{
          items: 'ITEMS',
          instruments: 'INSTRUMENTS',
          characters: 'CHARACTERS',
        }[entityType]] || []
        const current = collection.find((entry) => (
          entityType === 'characters'
            ? Number(entry.index) === Number(entityKey)
            : String(entry[keyField]) === entityKey
        ))
        if (!current) return sendJson(res, 404, { error: '内容实体不存在。' }), true
        const result = storage.updateContentEntity(
          entityType,
          entityKey,
          { ...current, [assetField]: asset.url },
          session.admin,
          validateContentOrThrow,
        )
        audit(req, session, {
          action: 'content.asset_upload',
          targetType: entityType,
          targetId: entityKey,
          before: { [assetField]: current[assetField] || '' },
          after: { [assetField]: asset.url, size: asset.size },
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 201, {
          ok: true,
          asset,
          entity: result.entity,
          state: storage.getContentState(runtimeContentVersionId),
        })
        return true
      }

      let body = {}
      if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method)) body = await readJson(req)
      if (['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method) && !verifyMutation(req, res, session, body)) {
        return true
      }

      if (path === '/auth/password' && req.method === 'POST') {
        storage.changeAdminPassword(
          session.admin.id,
          String(body.currentPassword || ''),
          String(body.newPassword || ''),
          session.tokenHash,
        )
        audit(req, session, {
          action: 'auth.password_changed',
          targetType: 'admin',
          targetId: session.admin.id,
          reason: '管理员修改自己的密码',
          requestId: requestId(req, body),
        })
        sendJson(res, 200, { ok: true })
        return true
      }

      if (path === '/dashboard' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'dashboard:read')) return true
        const payload = storage.getDashboard(getRoomStats?.() || {})
        sendJson(res, 200, payload)
        return true
      }

      if (path === '/catalog/items' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'assets:read')) return true
        sendJson(res, 200, {
          items: (realGameData?.ITEMS || []).map((item) => ({
            id: item.id,
            name: item.name,
            quality: item.quality,
            category: item.category,
            price: item.price,
            shape: item.shape,
            w: item.w,
            h: item.h,
          })),
        })
        return true
      }

      if (path === '/users' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'users:read')) return true
        sendJson(res, 200, storage.listUsers({
          query: url.searchParams.get('query') || '',
          limit: normalizeLimit(url.searchParams.get('limit'), 50, 200),
          offset: normalizeOffset(url.searchParams.get('offset')),
        }))
        return true
      }

      const userMatch = path.match(/^\/users\/([^/]+)$/)
      if (userMatch && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'users:read')) return true
        const user = storage.getUser(decodeURIComponent(userMatch[1]))
        if (!user) return sendJson(res, 404, { error: '玩家不存在。' }), true
        const addItemImage = (item) => ({
          ...item,
          image: itemById.get(item.itemId)?.image || itemByName.get(item.name)?.image || '',
        })
        if (user.warehouse) {
          user.warehouse.inventory = user.warehouse.inventory.map(addItemImage)
          user.warehouse.exhibition = user.warehouse.exhibition.map(addItemImage)
        }
        sendJson(res, 200, user)
        return true
      }

      const ledgerMatch = path.match(/^\/users\/([^/]+)\/ledger$/)
      if (ledgerMatch && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'assets:read')) return true
        sendJson(res, 200, {
          items: storage.listUserLedger(decodeURIComponent(ledgerMatch[1]), {
            limit: normalizeLimit(url.searchParams.get('limit'), 100, 500),
            offset: normalizeOffset(url.searchParams.get('offset')),
          }),
        })
        return true
      }

      if (path === '/ledger' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'assets:read')) return true
        sendJson(res, 200, storage.listAssetLedger({
          query: url.searchParams.get('query') || '',
          kind: url.searchParams.get('kind') || '',
          limit: normalizeLimit(url.searchParams.get('limit'), 100, 500),
          offset: normalizeOffset(url.searchParams.get('offset')),
        }))
        return true
      }

      const accountStatusMatch = path.match(/^\/users\/([^/]+)\/account\/status$/)
      if (accountStatusMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'accounts:write', body)) return true
        const playerId = decodeURIComponent(accountStatusMatch[1])
        const status = oneOf(body.status, ['active', 'disabled'])
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!status || !reason || !eventRequestId) {
          return sendJson(res, 400, { error: '账号状态、原因和 requestId 不完整。' }), true
        }
        const result = storage.updateAccountStatus(playerId, status, reason)
        onAccountUpdated?.(result.after)
        if (status === 'disabled') disconnectPlayerSessions?.(playerId, '该账号已被管理员停用。')
        audit(req, session, {
          action: status === 'disabled' ? 'user.account_disable' : 'user.account_enable',
          targetType: 'player_account',
          targetId: playerId,
          before: { status: result.before.status },
          after: { status: result.after.status, reason },
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 200, {
          ok: true,
          account: {
            username: result.after.username,
            nickname: result.after.nickname,
            playerId: result.after.playerId,
            status: result.after.status,
            disabledAt: result.after.disabledAt,
            disabledReason: result.after.disabledReason,
          },
        })
        return true
      }

      const accountTokenMatch = path.match(/^\/users\/([^/]+)\/account\/reset-token$/)
      if (accountTokenMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'accounts:write', body)) return true
        const playerId = decodeURIComponent(accountTokenMatch[1])
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!reason || !eventRequestId) return sendJson(res, 400, { error: '原因和 requestId 不能为空。' }), true
        const result = storage.resetAccountToken(playerId)
        onAccountUpdated?.(result.after)
        disconnectPlayerSessions?.(playerId, '登录状态已被管理员重置，请重新登录。')
        audit(req, session, {
          action: 'user.account_token_reset',
          targetType: 'player_account',
          targetId: playerId,
          before: { tokenRotated: false },
          after: { tokenRotated: true },
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 200, { ok: true, tokenRotated: true })
        return true
      }

      const accountPasswordMatch = path.match(/^\/users\/([^/]+)\/account\/reset-password$/)
      if (accountPasswordMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'accounts:write', body)) return true
        const playerId = decodeURIComponent(accountPasswordMatch[1])
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!reason || !eventRequestId) return sendJson(res, 400, { error: '原因和 requestId 不能为空。' }), true
        const result = storage.resetAccountPassword(playerId)
        onAccountUpdated?.(result.after)
        disconnectPlayerSessions?.(playerId, '管理员已重置账号密码，请使用临时密码重新登录。')
        audit(req, session, {
          action: 'user.account_password_reset',
          targetType: 'player_account',
          targetId: playerId,
          before: { passwordChangedAt: result.before.passwordChangedAt },
          after: { passwordChangedAt: result.after.passwordChangedAt, mustChangePassword: true },
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 200, {
          ok: true,
          temporaryPassword: result.temporaryPassword,
          mustChangePassword: true,
        })
        return true
      }

      const removeItemMatch = path.match(/^\/users\/([^/]+)\/warehouse\/items\/([^/]+)\/remove$/)
      if (removeItemMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'assets:adjust', body)) return true
        const playerId = decodeURIComponent(removeItemMatch[1])
        const itemUid = decodeURIComponent(removeItemMatch[2])
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!reason || !eventRequestId) return sendJson(res, 400, { error: '原因和 requestId 不能为空。' }), true
        const result = storage.removeWarehouseItem({
          playerId,
          itemUid,
          reason,
          requestId: eventRequestId,
          admin: session.admin,
          ip: clientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
        })
        if (result.profile) onProfileUpdated?.(result.profile)
        sendJson(res, result.duplicate ? 200 : 201, {
          ok: true,
          duplicate: result.duplicate,
          ledgerId: result.ledgerId,
          item: result.item || null,
          zone: result.zone || '',
          profile: result.profile,
        })
        return true
      }

      const restoreItemMatch = path.match(/^\/users\/([^/]+)\/ledger\/([^/]+)\/restore-item$/)
      if (restoreItemMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'assets:adjust', body)) return true
        const playerId = decodeURIComponent(restoreItemMatch[1])
        const sourceLedgerId = decodeURIComponent(restoreItemMatch[2])
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!reason || !eventRequestId) return sendJson(res, 400, { error: '原因和 requestId 不能为空。' }), true
        const result = storage.restoreItemFromLedger({
          playerId,
          sourceLedgerId,
          reason,
          requestId: eventRequestId,
          admin: session.admin,
          ip: clientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
        })
        if (result.profile) onProfileUpdated?.(result.profile)
        sendJson(res, result.duplicate ? 200 : 201, {
          ok: true,
          duplicate: result.duplicate,
          ledgerId: result.ledgerId,
          item: result.item || null,
          profile: result.profile,
        })
        return true
      }

      const compensationMatch = path.match(/^\/users\/([^/]+)\/compensations$/)
      if (compensationMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'assets:adjust', body)) return true
        const playerId = decodeURIComponent(compensationMatch[1])
        const player = storage.getUser(playerId)
        if (!player) return sendJson(res, 404, { error: '玩家不存在。' }), true
        const eventRequestId = requiredRequestId(body)
        if (!eventRequestId) return sendJson(res, 400, { error: '缺少有效的 requestId。' }), true
        const reason = safeReason(body.reason)
        if (!reason) return sendJson(res, 400, { error: '请填写 4-500 字补偿原因。' }), true
        const currencyDelta = Number(body.currencyDelta || 0)
        if (!Number.isInteger(currencyDelta) || Math.abs(currencyDelta) > 1_000_000_000_000) {
          return sendJson(res, 400, { error: '余额调整值无效。' }), true
        }
        const quantity = Math.floor(Number(body.quantity || 0))
        if (quantity < 0 || quantity > 99) return sendJson(res, 400, { error: '藏品数量需为 0-99。' }), true
        const itemId = String(body.itemId || '').trim()
        if ((quantity > 0) !== Boolean(itemId)) {
          return sendJson(res, 400, { error: '藏品数量和 itemId 必须同时提供。' }), true
        }
        if (!currencyDelta && !quantity) return sendJson(res, 400, { error: '没有需要补偿的内容。' }), true
        if (currencyDelta < 0 && player.currency + currencyDelta < 0) {
          return sendJson(res, 400, { error: '扣减后余额不能小于 0。' }), true
        }
        const inventoryCount = player.warehouse?.inventory?.length || 0
        if (inventoryCount + quantity > 5_000) {
          return sendJson(res, 400, { error: '补偿后云仓库超过 5000 件上限。' }), true
        }

        const grantedItems = []
        if (quantity) {
          const definition = itemById.get(itemId) || itemByName.get(itemId)
          if (!definition) return sendJson(res, 400, { error: '藏品不存在。' }), true
          for (let index = 0; index < quantity; index += 1) {
            grantedItems.push({
              uid: `own-admin-${randomUUID()}`,
              itemId: definition.id,
              name: definition.name,
              quality: definition.quality,
              category: definition.category,
              price: definition.price,
              shape: definition.shape,
              w: definition.w,
              h: definition.h,
              cells: definition.cells || definition.w * definition.h,
              obtainedAt: Date.now(),
              source: 'single',
            })
          }
        }

        const result = storage.applyCompensation({
          playerId,
          currencyDelta,
          items: grantedItems,
          reason,
          requestId: eventRequestId,
          admin: session.admin,
          ip: clientIp(req),
          userAgent: String(req.headers['user-agent'] || ''),
        })
        if (result.profile) onProfileUpdated?.(result.profile)
        logger?.event?.('admin.compensation', {
          adminId: session.admin.id,
          playerId,
          requestId: eventRequestId,
          duplicate: result.duplicate,
          currencyDelta,
          quantity,
        }, 'admin')
        sendJson(res, result.duplicate ? 200 : 201, {
          ok: true,
          duplicate: result.duplicate,
          requestId: eventRequestId,
          ledgerId: result.ledgerId,
          profile: result.profile,
        })
        return true
      }

      if (path === '/settlements' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'settlements:read')) return true
        sendJson(res, 200, storage.listSettlements({
          query: url.searchParams.get('query') || '',
          limit: normalizeLimit(url.searchParams.get('limit'), 100, 200),
          offset: normalizeOffset(url.searchParams.get('offset')),
        }))
        return true
      }

      if (path === '/rooms' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'rooms:read')) return true
        sendJson(res, 200, {
          stats: getRoomStats?.() || {},
          items: listRooms?.() || [],
        })
        return true
      }

      const roomMatch = path.match(/^\/rooms\/([^/]+)$/)
      if (roomMatch && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'rooms:read')) return true
        const room = getRoomDetails?.(decodeURIComponent(roomMatch[1]))
        if (!room) return sendJson(res, 404, { error: '房间不存在或已结束。' }), true
        sendJson(res, 200, room)
        return true
      }

      if (path === '/announcements' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'announcements:read')) return true
        sendJson(res, 200, { items: storage.listAnnouncements() })
        return true
      }

      if (path === '/content' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'content:read')) return true
        sendJson(res, 200, storage.getContentState(runtimeContentVersionId))
        return true
      }

      if (path === '/content/draft' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'content:read')) return true
        const draft = storage.getContentDraft()
        if (!draft) return sendJson(res, 404, { error: '内容草稿尚未初始化。' }), true
        sendJson(res, 200, {
          ...storage.getContentState(runtimeContentVersionId),
          content: draft.content,
        })
        return true
      }

      const contentEntityMatch = path.match(/^\/content\/entities\/([^/]+)\/(.+)$/)
      if (contentEntityMatch && req.method === 'PUT') {
        if (!requirePermission(req, res, session, 'content:write', body)) return true
        const entityType = decodeURIComponent(contentEntityMatch[1])
        const entityKey = decodeURIComponent(contentEntityMatch[2])
        if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
          return sendJson(res, 400, { error: '缺少有效的实体内容。' }), true
        }
        const reason = safeReason(body.reason)
        const eventRequestId = requiredRequestId(body)
        if (!reason || !eventRequestId) return sendJson(res, 400, { error: '原因和 requestId 不能为空。' }), true
        const beforeDraft = storage.getContentDraft()?.content
        const keyField = entityType === 'items' ? 'id' : entityType === 'characters' ? 'index' : 'name'
        const data = { ...body.data }
        data[keyField] = entityType === 'characters' ? Number(entityKey) : entityKey
        const result = storage.updateContentEntity(
          entityType,
          entityKey,
          data,
          session.admin,
          validateContentOrThrow,
        )
        audit(req, session, {
          action: 'content.entity_update',
          targetType: entityType,
          targetId: entityKey,
          before: beforeDraft?.[{
            items: 'ITEMS',
            groups: 'INSTRUMENT_GROUPS',
            instruments: 'INSTRUMENTS',
            characters: 'CHARACTERS',
          }[entityType]]?.find((entry) => (
            entityType === 'characters'
              ? Number(entry.index) === Number(entityKey)
              : String(entry[keyField]) === entityKey
          )) || null,
          after: result.entity,
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 200, {
          ok: true,
          entity: result.entity,
          state: storage.getContentState(runtimeContentVersionId),
        })
        return true
      }

      if (path === '/content/publish' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'content:write', body)) return true
        const note = safeReason(body.note, 2)
        const eventRequestId = requiredRequestId(body)
        if (!note || !eventRequestId) return sendJson(res, 400, { error: '发布说明和 requestId 不能为空。' }), true
        const draft = storage.getContentDraft()
        if (!draft) return sendJson(res, 404, { error: '内容草稿尚未初始化。' }), true
        validateContentOrThrow(draft.content)
        const version = storage.publishContentDraft(session.admin, note)
        audit(req, session, {
          action: 'content.publish',
          targetType: 'content_version',
          targetId: version.id,
          after: { versionNumber: version.versionNumber, note },
          reason: note,
          requestId: eventRequestId,
        })
        sendJson(res, 201, {
          ok: true,
          version: { ...version, content: undefined },
          state: storage.getContentState(runtimeContentVersionId),
        })
        return true
      }

      const contentRollbackMatch = path.match(/^\/content\/rollback\/([^/]+)$/)
      if (contentRollbackMatch && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'content:write', body)) return true
        const versionId = decodeURIComponent(contentRollbackMatch[1])
        const note = safeReason(body.note, 2)
        const eventRequestId = requiredRequestId(body)
        if (!note || !eventRequestId) return sendJson(res, 400, { error: '回滚说明和 requestId 不能为空。' }), true
        const version = storage.rollbackContentVersion(versionId, session.admin, note)
        audit(req, session, {
          action: 'content.rollback',
          targetType: 'content_version',
          targetId: version.id,
          after: { versionNumber: version.versionNumber, note },
          reason: note,
          requestId: eventRequestId,
        })
        sendJson(res, 201, {
          ok: true,
          version: { ...version, content: undefined },
          state: storage.getContentState(runtimeContentVersionId),
        })
        return true
      }

      if (path === '/announcements' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'announcements:write', body)) return true
        const title = String(body.title || '').trim()
        const content = String(body.body || '').trim()
        const level = oneOf(body.level, ['info', 'warning', 'critical'], 'info')
        const status = oneOf(body.status, ['draft', 'published', 'archived'], 'draft')
        if (title.length < 2 || title.length > 120 || content.length < 2 || content.length > 5000) {
          return sendJson(res, 400, { error: '公告标题或正文长度不正确。' }), true
        }
        const eventRequestId = requestId(req, body)
        const announcement = storage.createAnnouncement({
          title,
          body: content,
          level,
          status,
          startsAt: body.startsAt || Date.now(),
          endsAt: body.endsAt || null,
          admin: session.admin,
        })
        audit(req, session, {
          action: 'announcement.create',
          targetType: 'announcement',
          targetId: announcement.id,
          after: announcement,
          reason: safeReason(body.reason, 0),
          requestId: eventRequestId,
        })
        sendJson(res, 201, announcement)
        return true
      }

      const announcementMatch = path.match(/^\/announcements\/([^/]+)$/)
      if (announcementMatch && req.method === 'PATCH') {
        if (!requirePermission(req, res, session, 'announcements:write', body)) return true
        const result = storage.updateAnnouncement(decodeURIComponent(announcementMatch[1]), body)
        audit(req, session, {
          action: 'announcement.update',
          targetType: 'announcement',
          targetId: result.after.id,
          before: result.before,
          after: result.after,
          reason: safeReason(body.reason, 0),
          requestId: requestId(req, body),
        })
        sendJson(res, 200, result.after)
        return true
      }

      if (path === '/releases' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'releases:read')) return true
        sendJson(res, 200, { items: storage.listReleases() })
        return true
      }

      if (path === '/releases' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'releases:write', body)) return true
        const channel = oneOf(body.channel, ['pwa', 'apk'])
        const status = oneOf(body.status, ['draft', 'published', 'revoked'], 'draft')
        const version = String(body.version || '').trim()
        const releaseUrl = String(body.url || '').trim()
        if (!channel || !version || version.length > 40) return sendJson(res, 400, { error: '版本渠道或版本号无效。' }), true
        if (!releaseUrl || releaseUrl.length > 1000) return sendJson(res, 400, { error: '发布地址无效。' }), true
        const release = storage.createRelease({
          channel,
          version,
          status,
          url: releaseUrl,
          checksum: body.checksum,
          notes: body.notes,
          mandatory: Boolean(body.mandatory),
          admin: session.admin,
        })
        audit(req, session, {
          action: 'release.create',
          targetType: 'release',
          targetId: release.id,
          after: release,
          reason: safeReason(body.reason, 0),
          requestId: requestId(req, body),
        })
        sendJson(res, 201, release)
        return true
      }

      const releaseMatch = path.match(/^\/releases\/([^/]+)$/)
      if (releaseMatch && req.method === 'PATCH') {
        if (!requirePermission(req, res, session, 'releases:write', body)) return true
        const result = storage.updateRelease(decodeURIComponent(releaseMatch[1]), body)
        audit(req, session, {
          action: 'release.update',
          targetType: 'release',
          targetId: result.after.id,
          before: result.before,
          after: result.after,
          reason: safeReason(body.reason, 0),
          requestId: requestId(req, body),
        })
        sendJson(res, 200, result.after)
        return true
      }

      if (path === '/admins' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'admins:read')) return true
        sendJson(res, 200, {
          items: storage.listAdminUsers(),
          roles: storage.listRoles(),
          permissions: session.admin.permissions,
        })
        return true
      }

      if (path === '/admins' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'admins:write', body)) return true
        const admin = storage.createAdminUser({
          username: body.username,
          password: body.password,
          displayName: body.displayName,
          createdBy: session.admin.id,
        })
        audit(req, session, {
          action: 'admin.create',
          targetType: 'admin',
          targetId: admin.id,
          after: admin,
          reason: safeReason(body.reason, 0),
          requestId: requestId(req, body),
        })
        sendJson(res, 201, admin)
        return true
      }

      const adminMatch = path.match(/^\/admins\/([^/]+)$/)
      if (adminMatch && req.method === 'PATCH') {
        if (!requirePermission(req, res, session, 'admins:write', body)) return true
        const targetId = decodeURIComponent(adminMatch[1])
        const target = storage.getAdminById(targetId)
        if (!target) return sendJson(res, 404, { error: '管理员不存在。' }), true
        if (targetId === session.admin.id && body.status === 'disabled') {
          return sendJson(res, 400, { error: '不能禁用自己的账号。' }), true
        }
        if (body.status === 'disabled') {
          const activeAdmins = storage.listAdminUsers().filter((entry) => entry.status === 'active')
          if (activeAdmins.length <= 1) return sendJson(res, 400, { error: '不能停用最后一个启用的管理员。' }), true
        }
        const result = storage.updateAdminUser(targetId, {
          displayName: body.displayName,
          status: body.status,
        })
        audit(req, session, {
          action: 'admin.update',
          targetType: 'admin',
          targetId,
          before: result.before,
          after: result.after,
          reason: safeReason(body.reason, 0),
          requestId: requestId(req, body),
        })
        sendJson(res, 200, result.after)
        return true
      }

      if (path === '/roles' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'admins:read')) return true
        sendJson(res, 200, { items: storage.listRoles() })
        return true
      }

      if (path === '/audit' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'audit:read')) return true
        sendJson(res, 200, storage.listAdminAudit({
          limit: normalizeLimit(url.searchParams.get('limit'), 100, 500),
          offset: normalizeOffset(url.searchParams.get('offset')),
          adminId: url.searchParams.get('adminId') || '',
          action: url.searchParams.get('action') || '',
        }))
        return true
      }

      if (path === '/system/status' && req.method === 'GET') {
        if (!requirePermission(req, res, session, 'system:read')) return true
        const database = storage.getDatabaseStatus()
        const rooms = getRoomStats()
        sendJson(res, 200, {
          database: {
            size: database.size,
            walSize: database.walSize,
            shmSize: database.shmSize,
            integrity: database.integrity,
          },
          backups: database.backups,
          admins: storage.listAdminUsers().length,
          rooms,
          restartAvailable: Boolean(requestSafeRestart),
        })
        return true
      }

      if (path === '/system/backups' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'system:write', body)) return true
        const eventRequestId = requestId(req, body)
        const backup = storage.createBackup('manual')
        audit(req, session, {
          action: 'system.backup_create',
          targetType: 'database_backup',
          targetId: backup.name,
          after: { name: backup.name, size: backup.size, createdAt: backup.createdAt },
          reason: safeReason(body.reason, 0),
          requestId: eventRequestId,
        })
        sendJson(res, 201, { ok: true, backup, backups: storage.listBackups() })
        return true
      }

      if (path === '/system/restart' && req.method === 'POST') {
        if (!requirePermission(req, res, session, 'system:write', body)) return true
        const eventRequestId = requestId(req, body)
        const reason = safeReason(body.reason)
        if (!reason) {
          sendJson(res, 400, { error: '请填写至少 4 个字的操作原因。' })
          return true
        }
        if (!requestSafeRestart) {
          sendJson(res, 503, { error: '当前运行环境不支持自助重启。' })
          return true
        }
        const rooms = getRoomStats()
        if (rooms.activeRooms > 0) {
          sendJson(res, 409, {
            error: `当前仍有 ${rooms.activeRooms} 个房间，请等待所有对局结束后再重启。`,
            rooms,
          })
          return true
        }
        if (restartPending) {
          sendJson(res, 409, { error: '安全重启已经提交，请等待服务重新启动。' })
          return true
        }
        restartPending = true
        const acceptedAt = Date.now()
        audit(req, session, {
          action: 'system.restart_requested',
          targetType: 'server',
          targetId: 'gavel-room',
          before: { rooms },
          after: { acceptedAt, restartAfterMs: 750 },
          reason,
          requestId: eventRequestId,
        })
        sendJson(res, 202, {
          ok: true,
          acceptedAt,
          restartAfterMs: 750,
          rooms,
        })
        setTimeout(() => {
          try {
            requestSafeRestart()
          } catch (error) {
            restartPending = false
            logger?.event?.('admin.restart_failed', {
              error: error instanceof Error ? error.message : String(error),
            }, 'admin')
          }
        }, 750)
        return true
      }

      sendJson(res, 404, { error: '后台接口不存在。' })
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      logger?.event?.('admin.api_error', { path, error: message }, 'admin')
      sendJson(res, 400, { error: message })
      return true
    }
  }

  return {
    handle,
    close() {
      clearInterval(cleanupTimer)
    },
  }
}
