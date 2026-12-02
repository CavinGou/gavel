import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { REAL_GAME_DATA } from './real-game-data.mjs'

export const ADMIN_PERMISSIONS = Object.freeze([
  'dashboard:read',
  'users:read',
  'accounts:write',
  'assets:read',
  'assets:adjust',
  'rooms:read',
  'settlements:read',
  'announcements:read',
  'announcements:write',
  'releases:read',
  'releases:write',
  'content:read',
  'content:write',
  'admins:read',
  'admins:write',
  'audit:read',
  'system:read',
  'system:write',
])

const DEFAULT_ROLES = [
  {
    key: 'super_admin',
    name: '超级管理员',
    description: '拥有全部后台权限',
    permissions: ADMIN_PERMISSIONS,
    system: true,
  },
]

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  username_key TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  nickname TEXT NOT NULL,
  player_id TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  disabled_at INTEGER,
  disabled_reason TEXT NOT NULL DEFAULT '',
  password_changed_at INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS profiles (
  player_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  currency INTEGER NOT NULL,
  stats_json TEXT NOT NULL,
  history_json TEXT NOT NULL,
  owned_instrument_groups_json TEXT NOT NULL,
  instrument_inventory_json TEXT NOT NULL,
  warehouse_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settlements (
  settlement_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  venue_id TEXT NOT NULL,
  venue_name TEXT NOT NULL,
  box_type TEXT NOT NULL,
  finished_at INTEGER NOT NULL,
  round INTEGER NOT NULL,
  is_winner INTEGER NOT NULL,
  final_price INTEGER,
  real_total INTEGER NOT NULL,
  profit INTEGER NOT NULL,
  dividend INTEGER NOT NULL,
  items_json TEXT NOT NULL,
  PRIMARY KEY (settlement_id, player_id),
  FOREIGN KEY (player_id) REFERENCES profiles(player_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS settlements_finished_at_idx
  ON settlements(finished_at DESC);
CREATE INDEX IF NOT EXISTS settlements_player_idx
  ON settlements(player_id, finished_at DESC);

CREATE TABLE IF NOT EXISTS warehouse_items (
  uid TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  zone TEXT NOT NULL CHECK (zone IN ('inventory', 'exhibition')),
  item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quality TEXT NOT NULL,
  category TEXT NOT NULL,
  price INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  x INTEGER,
  y INTEGER,
  obtained_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  source_settlement_id TEXT,
  item_json TEXT NOT NULL,
  FOREIGN KEY (player_id) REFERENCES profiles(player_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS warehouse_items_player_idx
  ON warehouse_items(player_id, zone);
CREATE INDEX IF NOT EXISTS warehouse_items_name_idx
  ON warehouse_items(name);

CREATE TABLE IF NOT EXISTS collection_entries (
  player_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  item_json TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (player_id, item_id),
  FOREIGN KEY (player_id) REFERENCES profiles(player_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS asset_ledger (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  currency_delta INTEGER NOT NULL DEFAULT 0,
  balance_before INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  item_uid TEXT,
  item_id TEXT,
  item_name TEXT,
  quantity INTEGER NOT NULL DEFAULT 0,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT,
  operator_type TEXT NOT NULL,
  operator_id TEXT,
  operator_name TEXT,
  reason TEXT NOT NULL,
  request_id TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS asset_ledger_player_idx
  ON asset_ledger(player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS asset_ledger_created_idx
  ON asset_ledger(created_at DESC);

CREATE TABLE IF NOT EXISTS admin_roles (
  role_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  username_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at INTEGER NOT NULL,
  created_by TEXT,
  last_login_at INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (role_key) REFERENCES admin_roles(role_key)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  csrf_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS admin_sessions_expiry_idx
  ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  admin_id TEXT,
  admin_name TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  request_id TEXT,
  ip TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  success INTEGER NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS admin_audit_created_idx
  ON admin_audit(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_admin_idx
  ON admin_audit(admin_id, created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('info', 'warning', 'critical')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS releases (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('pwa', 'apk')),
  version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'revoked')),
  url TEXT NOT NULL,
  checksum TEXT NOT NULL,
  notes TEXT NOT NULL,
  mandatory INTEGER NOT NULL DEFAULT 0,
  published_at INTEGER,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(channel, version)
);

CREATE TABLE IF NOT EXISTS content_versions (
  id TEXT PRIMARY KEY,
  version_number INTEGER NOT NULL UNIQUE,
  content_json TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS content_draft (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  base_version_id TEXT NOT NULL,
  content_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`

function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value)
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function json(value) {
  return JSON.stringify(value ?? null)
}

function safeInt(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.trunc(number) : fallback
}

const SETTLEMENT_GRID_COLS = 10
const SETTLEMENT_GRID_ROWS = 25
const SETTLEMENT_ITEM_BY_ID = new Map(
  (REAL_GAME_DATA.ITEMS || []).map((item) => [String(item.id), item]),
)
const SETTLEMENT_ITEM_BY_NAME = new Map(
  (REAL_GAME_DATA.ITEMS || []).map((item) => [String(item.name), item]),
)

function settlementItemDef(item) {
  return SETTLEMENT_ITEM_BY_ID.get(String(item?.itemId || ''))
    || SETTLEMENT_ITEM_BY_NAME.get(String(item?.name || ''))
    || null
}

function layoutSettlementItems(rawItems) {
  const items = Array.isArray(rawItems) ? rawItems : []
  const prepared = items.map((item, index) => {
    const def = settlementItemDef(item)
    const width = Math.min(
      SETTLEMENT_GRID_COLS,
      Math.max(1, safeInt(item?.w ?? def?.w, 1)),
    )
    const height = Math.min(
      SETTLEMENT_GRID_ROWS,
      Math.max(1, safeInt(item?.h ?? def?.h, 1)),
    )
    const sourceX = item?.x === null || item?.x === undefined ? null : safeInt(item.x, -1)
    const sourceY = item?.y === null || item?.y === undefined ? null : safeInt(item.y, -1)
    return {
      uid: String(item?.uid || `settlement-item-${index + 1}`),
      itemId: String(item?.itemId || def?.id || ''),
      name: String(item?.name || def?.name || '神秘藏品'),
      image: item?.image || def?.image || null,
      quality: String(item?.quality || def?.quality || 'white'),
      category: String(item?.category || def?.category || '未知'),
      shape: String(item?.shape || def?.shape || `${width}x${height}`),
      w: width,
      h: height,
      x: sourceX,
      y: sourceY,
      price: safeInt(item?.price ?? item?.realPrice ?? def?.price, 0),
    }
  })
  const occupied = new Set()
  const keyFor = (x, y) => `${x}:${y}`
  const canPlace = (x, y, width, height) => {
    if (x < 0 || y < 0 || x + width > SETTLEMENT_GRID_COLS || y + height > SETTLEMENT_GRID_ROWS) {
      return false
    }
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) {
        if (occupied.has(keyFor(col, row))) return false
      }
    }
    return true
  }
  const reserve = (x, y, width, height) => {
    for (let row = y; row < y + height; row += 1) {
      for (let col = x; col < x + width; col += 1) occupied.add(keyFor(col, row))
    }
  }

  for (const item of prepared) {
    if (item.x === null || item.y === null || !canPlace(item.x, item.y, item.w, item.h)) continue
    reserve(item.x, item.y, item.w, item.h)
    item.placed = true
  }
  for (const item of prepared) {
    if (item.placed) continue
    let position = null
    for (let y = 0; y <= SETTLEMENT_GRID_ROWS - item.h && !position; y += 1) {
      for (let x = 0; x <= SETTLEMENT_GRID_COLS - item.w; x += 1) {
        if (canPlace(x, y, item.w, item.h)) {
          position = { x, y }
          break
        }
      }
    }
    item.x = position?.x ?? 0
    item.y = position?.y ?? 0
    reserve(item.x, item.y, item.w, item.h)
  }
  return prepared.map(({ placed, ...item }) => item)
}

function hashToken(value) {
  return createHash('sha256').update(String(value || '')).digest('hex')
}

function passwordHash(password, salt) {
  return scryptSync(String(password), salt, 32).toString('hex')
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = Buffer.from(passwordHash(password, salt), 'hex')
    const expected = Buffer.from(expectedHash, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function mapAccount(row) {
  return row ? {
    username: row.username,
    nickname: row.nickname,
    playerId: row.player_id,
    salt: row.salt,
    passwordHash: row.password_hash,
    token: row.token,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    lastSeenAt: row.last_seen_at || 0,
    status: row.status || 'active',
    disabledAt: row.disabled_at || 0,
    disabledReason: row.disabled_reason || '',
    passwordChangedAt: row.password_changed_at || 0,
    mustChangePassword: Boolean(row.must_change_password),
  } : null
}

function mapProfile(row, settlements) {
  return {
    playerId: row.player_id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    currency: row.currency,
    stats: parseJson(row.stats_json, {}),
    history: settlements,
    ownedInstrumentGroups: parseJson(row.owned_instrument_groups_json, []),
    instrumentInventory: parseJson(row.instrument_inventory_json, {}),
    warehouse: parseJson(row.warehouse_json, {}),
  }
}

function mapAdmin(row) {
  if (!row) return null
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    roleKey: row.role_key,
    roleName: row.role_name,
    status: row.status,
    permissions: parseJson(row.permissions_json, []),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  }
}

function mapAudit(row) {
  return {
    id: row.id,
    adminId: row.admin_id,
    adminName: row.admin_name,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    before: parseJson(row.before_json, null),
    after: parseJson(row.after_json, null),
    reason: row.reason,
    requestId: row.request_id,
    ip: row.ip,
    userAgent: row.user_agent,
    success: Boolean(row.success),
    error: row.error,
    createdAt: row.created_at,
  }
}

function mapLedgerEntry(row) {
  return {
    id: row.id,
    playerId: row.player_id,
    playerName: row.player_name || '',
    kind: row.kind,
    currencyDelta: row.currency_delta,
    balanceBefore: row.balance_before,
    balanceAfter: row.balance_after,
    itemUid: row.item_uid,
    itemId: row.item_id,
    itemName: row.item_name,
    quantity: row.quantity,
    before: parseJson(row.before_json, null),
    after: parseJson(row.after_json, null),
    source: row.source,
    sourceId: row.source_id,
    operatorType: row.operator_type,
    operatorId: row.operator_id,
    operatorName: row.operator_name,
    reason: row.reason,
    requestId: row.request_id,
    createdAt: row.created_at,
  }
}

function mapAnnouncement(row) {
  return row ? {
    id: row.id,
    title: row.title,
    body: row.body,
    level: row.level,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } : null
}

function mapRelease(row) {
  return row ? {
    id: row.id,
    channel: row.channel,
    version: row.version,
    status: row.status,
    url: row.url,
    checksum: row.checksum,
    notes: row.notes,
    mandatory: Boolean(row.mandatory),
    publishedAt: row.published_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } : null
}

export function createStorage({ dataDir }) {
  mkdirSync(dataDir, { recursive: true })
  const databaseFile = join(dataDir, 'gavel.db')
  const db = new DatabaseSync(databaseFile)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
  `)
  db.exec(SCHEMA)
  const accountColumns = new Set(db.prepare('PRAGMA table_info(accounts)').all().map((column) => column.name))
  if (!accountColumns.has('status')) {
    db.exec("ALTER TABLE accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")
  }
  if (!accountColumns.has('disabled_at')) {
    db.exec('ALTER TABLE accounts ADD COLUMN disabled_at INTEGER')
  }
  if (!accountColumns.has('disabled_reason')) {
    db.exec("ALTER TABLE accounts ADD COLUMN disabled_reason TEXT NOT NULL DEFAULT ''")
  }
  if (!accountColumns.has('password_changed_at')) {
    db.exec('ALTER TABLE accounts ADD COLUMN password_changed_at INTEGER NOT NULL DEFAULT 0')
  }
  if (!accountColumns.has('must_change_password')) {
    db.exec('ALTER TABLE accounts ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0')
  }
  if (!accountColumns.has('last_seen_at')) {
    db.exec('ALTER TABLE accounts ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0')
    db.exec(`
      UPDATE accounts
      SET last_seen_at = MAX(
        COALESCE(last_login_at, 0),
        COALESCE((SELECT p.updated_at FROM profiles p WHERE p.player_id = accounts.player_id), 0)
      )
      WHERE last_seen_at = 0
    `)
  }
  try {
    chmodSync(databaseFile, 0o600)
  } catch {
    // Windows and some bind mounts do not expose POSIX permissions.
  }

  const now = Date.now()
  const seedRole = db.prepare(`
    INSERT OR IGNORE INTO admin_roles
      (role_key, name, description, permissions_json, system, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  for (const role of DEFAULT_ROLES) {
    seedRole.run(role.key, role.name, role.description, json(role.permissions), role.system ? 1 : 0, now)
  }
  db.prepare(`
    UPDATE admin_roles
    SET name = ?, description = ?, permissions_json = ?, system = 1
    WHERE role_key = 'super_admin'
  `).run(
    DEFAULT_ROLES[0].name,
    DEFAULT_ROLES[0].description,
    json(DEFAULT_ROLES[0].permissions),
  )
  db.exec(`
    UPDATE admin_users SET role_key = 'super_admin' WHERE role_key != 'super_admin';
    DELETE FROM admin_roles WHERE role_key != 'super_admin';
  `)
  db.prepare(`
    INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')
  `).run()

  function transaction(callback) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = callback()
      db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Preserve the original database error.
      }
      throw error
    }
  }

  function importLegacyAccounts(accounts) {
    if (!accounts?.length) return 0
    const statement = db.prepare(`
      INSERT OR IGNORE INTO accounts
        (username_key, username, nickname, player_id, salt, password_hash, token, created_at, last_login_at,
         last_seen_at, status, disabled_at, disabled_reason, password_changed_at, must_change_password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    return transaction(() => {
      let imported = 0
      for (const account of accounts) {
        const result = statement.run(
          String(account.username || '').toLowerCase(),
          account.username,
          account.nickname,
          account.playerId,
          account.salt,
          account.passwordHash,
          account.token,
          safeInt(account.createdAt, now),
          safeInt(account.lastLoginAt, 0),
          safeInt(account.lastSeenAt || account.lastLoginAt, 0),
          account.status === 'disabled' ? 'disabled' : 'active',
          account.disabledAt ? safeInt(account.disabledAt, 0) : null,
          String(account.disabledReason || '').slice(0, 500),
          safeInt(account.passwordChangedAt, 0),
          account.mustChangePassword ? 1 : 0,
        )
        imported += Number(result.changes || 0)
      }
      return imported
    })
  }

  function importLegacyProfiles(profiles) {
    if (!profiles?.length) return 0
    return transaction(() => {
      let imported = 0
      for (const profile of profiles) {
        const existing = db.prepare('SELECT player_id FROM profiles WHERE player_id = ?').get(profile.playerId)
        if (existing) continue
        saveProfileInsideTransaction(profile)
        appendAssetLedger({
          playerId: profile.playerId,
          kind: 'opening_balance_snapshot',
          currencyDelta: safeInt(profile.currency, 0),
          balanceBefore: 0,
          balanceAfter: safeInt(profile.currency, 0),
          quantity: profile.warehouse?.inventory?.length || 0,
          before: null,
          after: {
            currency: safeInt(profile.currency, 0),
            inventory: profile.warehouse?.inventory?.length || 0,
            exhibition: profile.warehouse?.exhibition?.length || 0,
          },
          source: 'legacy_import',
          sourceId: profile.playerId,
          operatorType: 'system',
          reason: '旧 JSON 存档迁移时记录余额和仓库快照',
          requestId: `legacy-opening:${profile.playerId}`,
        })
        imported += 1
      }
      return imported
    })
  }

  function loadAccounts() {
    return db.prepare('SELECT * FROM accounts ORDER BY created_at ASC').all().map(mapAccount)
  }

  function saveAccounts(accounts) {
    const statement = db.prepare(`
      INSERT INTO accounts
        (username_key, username, nickname, player_id, salt, password_hash, token, created_at, last_login_at,
         last_seen_at, status, disabled_at, disabled_reason, password_changed_at, must_change_password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(username_key) DO UPDATE SET
        username = excluded.username,
        nickname = excluded.nickname,
        player_id = excluded.player_id,
        salt = excluded.salt,
        password_hash = excluded.password_hash,
        token = excluded.token,
        created_at = excluded.created_at,
        last_login_at = excluded.last_login_at,
        last_seen_at = excluded.last_seen_at,
        status = excluded.status,
        disabled_at = excluded.disabled_at,
        disabled_reason = excluded.disabled_reason,
        password_changed_at = excluded.password_changed_at,
        must_change_password = excluded.must_change_password
    `)
    return transaction(() => {
      for (const account of accounts) {
        statement.run(
          String(account.username || '').toLowerCase(),
          account.username,
          account.nickname,
          account.playerId,
          account.salt,
          account.passwordHash,
          account.token,
          safeInt(account.createdAt, now),
          safeInt(account.lastLoginAt, 0),
          safeInt(account.lastSeenAt || account.lastLoginAt, 0),
          account.status === 'disabled' ? 'disabled' : 'active',
          account.disabledAt ? safeInt(account.disabledAt, 0) : null,
          String(account.disabledReason || '').slice(0, 500),
          safeInt(account.passwordChangedAt, 0),
          account.mustChangePassword ? 1 : 0,
        )
      }
    })
  }

  function getAccountByPlayerId(playerId) {
    return mapAccount(db.prepare('SELECT * FROM accounts WHERE player_id = ?').get(playerId))
  }

  function updateAccountStatus(playerId, status, reason = '') {
    if (!['active', 'disabled'].includes(status)) throw new Error('玩家账号状态无效。')
    const before = getAccountByPlayerId(playerId)
    if (!before) throw new Error('玩家账号不存在。')
    const now = Date.now()
    db.prepare(`
      UPDATE accounts
      SET status = ?, disabled_at = ?, disabled_reason = ?
      WHERE player_id = ?
    `).run(
      status,
      status === 'disabled' ? now : null,
      status === 'disabled' ? String(reason || '').slice(0, 500) : '',
      playerId,
    )
    return { before, after: getAccountByPlayerId(playerId) }
  }

  function resetAccountToken(playerId) {
    const before = getAccountByPlayerId(playerId)
    if (!before) throw new Error('玩家账号不存在。')
    const token = randomBytes(24).toString('hex')
    db.prepare('UPDATE accounts SET token = ? WHERE player_id = ?').run(token, playerId)
    return { before, after: getAccountByPlayerId(playerId) }
  }

  function resetAccountPassword(playerId) {
    const before = getAccountByPlayerId(playerId)
    if (!before) throw new Error('玩家账号不存在。')
    const temporaryPassword = randomBytes(9).toString('base64url')
    const salt = randomBytes(16).toString('hex')
    const token = randomBytes(24).toString('hex')
    const now = Date.now()
    db.prepare(`
      UPDATE accounts
      SET salt = ?, password_hash = ?, token = ?, password_changed_at = ?, must_change_password = 1
      WHERE player_id = ?
    `).run(salt, passwordHash(temporaryPassword, salt), token, now, playerId)
    return { before, after: getAccountByPlayerId(playerId), temporaryPassword }
  }

  function changePlayerPassword(playerId, currentPassword, nextPassword) {
    const before = getAccountByPlayerId(playerId)
    if (!before) throw new Error('玩家账号不存在。')
    if (!verifyPassword(currentPassword, before.salt, before.passwordHash)) throw new Error('当前密码不正确。')
    if (String(nextPassword || '').length < 6 || String(nextPassword || '').length > 64) {
      throw new Error('新密码需为 6-64 位。')
    }
    if (String(nextPassword) === String(currentPassword)) throw new Error('新密码不能与当前密码相同。')
    const salt = randomBytes(16).toString('hex')
    db.prepare(`
      UPDATE accounts
      SET salt = ?, password_hash = ?, password_changed_at = ?, must_change_password = 0
      WHERE player_id = ?
    `).run(salt, passwordHash(nextPassword, salt), Date.now(), playerId)
    return { before, after: getAccountByPlayerId(playerId) }
  }

  function loadSettlementsForPlayer(playerId) {
    return db.prepare(`
      SELECT * FROM settlements WHERE player_id = ? ORDER BY finished_at DESC
    `).all(playerId).map((row) => ({
      ...parseJson(row.items_json, []),
      settlementId: row.settlement_id,
      roomCode: row.room_code,
      venueId: row.venue_id,
      venueName: row.venue_name,
      boxType: row.box_type,
      finishedAt: row.finished_at,
      round: row.round,
      isWinner: Boolean(row.is_winner),
      finalPrice: row.final_price,
      realTotal: row.real_total,
      profit: row.profit,
      dividend: row.dividend,
      items: parseJson(row.items_json, []),
    }))
  }

  function loadProfiles() {
    const rows = db.prepare('SELECT * FROM profiles ORDER BY created_at ASC').all()
    return rows.map((row) => mapProfile(row, loadSettlementsForPlayer(row.player_id)))
  }

  function loadProfile(playerId) {
    const row = db.prepare('SELECT * FROM profiles WHERE player_id = ?').get(playerId)
    return row ? mapProfile(row, loadSettlementsForPlayer(playerId)) : null
  }

  function saveProfileInsideTransaction(profile) {
    db.prepare(`
      INSERT INTO profiles
        (player_id, name, created_at, updated_at, currency, stats_json, history_json,
         owned_instrument_groups_json, instrument_inventory_json, warehouse_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(player_id) DO UPDATE SET
        name = excluded.name,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        currency = excluded.currency,
        stats_json = excluded.stats_json,
        history_json = excluded.history_json,
        owned_instrument_groups_json = excluded.owned_instrument_groups_json,
        instrument_inventory_json = excluded.instrument_inventory_json,
        warehouse_json = excluded.warehouse_json
    `).run(
      profile.playerId,
      profile.name,
      safeInt(profile.createdAt, now),
      safeInt(profile.updatedAt, now),
      safeInt(profile.currency, 0),
      json(profile.stats || {}),
      json(profile.history || []),
      json(profile.ownedInstrumentGroups || []),
      json(profile.instrumentInventory || {}),
      json(profile.warehouse || {}),
    )

    db.prepare('DELETE FROM settlements WHERE player_id = ?').run(profile.playerId)
    const settlementStatement = db.prepare(`
      INSERT INTO settlements
        (settlement_id, player_id, room_code, venue_id, venue_name, box_type, finished_at,
         round, is_winner, final_price, real_total, profit, dividend, items_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const record of profile.history || []) {
      const items = Array.isArray(record.items) ? record.items : []
      settlementStatement.run(
        String(record.settlementId || ''),
        profile.playerId,
        String(record.roomCode || ''),
        String(record.venueId || ''),
        String(record.venueName || ''),
        String(record.boxType || ''),
        safeInt(record.finishedAt, 0),
        safeInt(record.round, 0),
        record.isWinner ? 1 : 0,
        record.finalPrice === null || record.finalPrice === undefined ? null : safeInt(record.finalPrice, 0),
        safeInt(record.realTotal, 0),
        safeInt(record.profit, 0),
        safeInt(record.dividend, 0),
        json(items),
      )
    }

    db.prepare('DELETE FROM warehouse_items WHERE player_id = ?').run(profile.playerId)
    const warehouse = profile.warehouse || {}
    const itemStatement = db.prepare(`
      INSERT INTO warehouse_items
        (uid, player_id, zone, item_id, name, quality, category, price, width, height,
         x, y, obtained_at, source, source_settlement_id, item_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const [zone, key] of [['inventory', 'inventory'], ['exhibition', 'exhibition']]) {
      for (const item of Array.isArray(warehouse[key]) ? warehouse[key] : []) {
        itemStatement.run(
          String(item.uid || randomUUID()),
          profile.playerId,
          zone,
          String(item.itemId || ''),
          String(item.name || ''),
          String(item.quality || 'white'),
          String(item.category || ''),
          safeInt(item.price, 0),
          safeInt(item.w, 1),
          safeInt(item.h, 1),
          item.x === undefined ? null : safeInt(item.x, 0),
          item.y === undefined ? null : safeInt(item.y, 0),
          safeInt(item.obtainedAt, 0),
          String(item.source || 'single'),
          item.sourceSettlementId ? String(item.sourceSettlementId) : null,
          json(item),
        )
      }
    }

    db.prepare('DELETE FROM collection_entries WHERE player_id = ?').run(profile.playerId)
    const collectionStatement = db.prepare(`
      INSERT INTO collection_entries (player_id, item_id, item_json, unlocked_at, count)
      VALUES (?, ?, ?, ?, ?)
    `)
    for (const [itemId, entry] of Object.entries(warehouse.collectionBook || {})) {
      collectionStatement.run(
        profile.playerId,
        String(entry.itemId || itemId),
        json(entry),
        safeInt(entry.unlockedAt, 0),
        safeInt(entry.count, 0),
      )
    }
  }

  function saveProfiles(profiles) {
    return transaction(() => {
      for (const profile of profiles) saveProfileInsideTransaction(profile)
    })
  }

  function saveProfile(profile) {
    return transaction(() => saveProfileInsideTransaction(profile))
  }

  function listUsers({ query = '', limit = 50, offset = 0 } = {}) {
    const normalizedLimit = Math.max(1, Math.min(200, safeInt(limit, 50)))
    const normalizedOffset = Math.max(0, safeInt(offset, 0))
    const search = String(query || '').trim()
    const like = `%${search}%`
    const rows = db.prepare(`
      SELECT
        p.player_id,
        p.name,
        p.created_at,
        p.updated_at,
        p.currency,
        p.stats_json,
        a.username,
        a.nickname,
        a.last_login_at,
        CASE
          WHEN a.player_id IS NULL THEN p.updated_at
          WHEN COALESCE(a.last_seen_at, 0) <= COALESCE(a.last_login_at, 0)
            THEN MAX(COALESCE(a.last_login_at, 0), COALESCE(a.last_seen_at, 0), COALESCE(p.updated_at, 0))
          ELSE MAX(COALESCE(a.last_seen_at, 0), COALESCE(a.last_login_at, 0))
        END AS last_seen_at,
        a.status AS account_status,
        a.disabled_reason,
        (SELECT COUNT(*) FROM warehouse_items w WHERE w.player_id = p.player_id AND w.zone = 'inventory') AS inventory_count,
        (SELECT COUNT(*) FROM warehouse_items w WHERE w.player_id = p.player_id AND w.zone = 'exhibition') AS exhibition_count,
        (SELECT COALESCE(SUM(w.price), 0) FROM warehouse_items w WHERE w.player_id = p.player_id) AS warehouse_value,
        (SELECT COALESCE(SUM(w.price), 0) FROM warehouse_items w WHERE w.player_id = p.player_id AND w.zone = 'inventory') AS inventory_value,
        (SELECT COALESCE(SUM(w.price), 0) FROM warehouse_items w WHERE w.player_id = p.player_id AND w.zone = 'exhibition') AS exhibition_value,
        (SELECT COUNT(*) FROM settlements s WHERE s.player_id = p.player_id) AS record_games,
        (SELECT COUNT(*) FROM settlements s WHERE s.player_id = p.player_id AND s.is_winner = 1) AS record_wins,
        (SELECT COUNT(*) FROM settlements s WHERE s.player_id = p.player_id AND s.is_winner = 1 AND s.profit > 0) AS record_profitable,
        (SELECT COUNT(*) FROM settlements s WHERE s.player_id = p.player_id AND s.is_winner = 1 AND s.profit < 0) AS record_losing
      FROM profiles p
      LEFT JOIN accounts a ON a.player_id = p.player_id
      WHERE (? = '' OR p.player_id LIKE ? OR p.name LIKE ? OR COALESCE(a.username, '') LIKE ? OR COALESCE(a.nickname, '') LIKE ?)
      ORDER BY p.updated_at DESC
      LIMIT ? OFFSET ?
    `).all(search, like, like, like, like, normalizedLimit, normalizedOffset)
    const totalRow = db.prepare(`
      SELECT COUNT(*) AS count
      FROM profiles p
      LEFT JOIN accounts a ON a.player_id = p.player_id
      WHERE (? = '' OR p.player_id LIKE ? OR p.name LIKE ? OR COALESCE(a.username, '') LIKE ? OR COALESCE(a.nickname, '') LIKE ?)
    `).get(search, like, like, like, like)
    return {
      total: safeInt(totalRow?.count, 0),
      limit: normalizedLimit,
      offset: normalizedOffset,
      items: rows.map((row) => ({
        playerId: row.player_id,
        name: row.name,
        username: row.username || null,
        nickname: row.nickname || null,
        currency: row.currency,
        stats: parseJson(row.stats_json, {}),
        inventoryCount: row.inventory_count,
        exhibitionCount: row.exhibition_count,
        warehouseValue: row.warehouse_value,
        inventoryValue: row.inventory_value,
        exhibitionValue: row.exhibition_value,
        record: {
          games: row.record_games,
          wins: row.record_wins,
          profitable: row.record_profitable,
          losing: row.record_losing,
        },
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        lastLoginAt: row.last_login_at,
        lastSeenAt: row.last_seen_at || row.last_login_at || 0,
        accountStatus: row.account_status || 'unbound',
        disabledReason: row.disabled_reason || '',
      })),
    }
  }

  function getUser(playerId) {
    const profile = loadProfile(playerId)
    if (!profile) return null
    const account = db.prepare('SELECT * FROM accounts WHERE player_id = ?').get(playerId)
    return {
      ...profile,
      account: account ? {
        username: account.username,
        nickname: account.nickname,
        createdAt: account.created_at,
        lastLoginAt: account.last_login_at,
        status: account.status || 'active',
        disabledAt: account.disabled_at || 0,
        disabledReason: account.disabled_reason || '',
      } : null,
    }
  }

  function listUserLedger(playerId, { limit = 100, offset = 0 } = {}) {
    const normalizedLimit = Math.max(1, Math.min(500, safeInt(limit, 100)))
    const normalizedOffset = Math.max(0, safeInt(offset, 0))
    const rows = db.prepare(`
      SELECT l.*, p.name AS player_name
      FROM asset_ledger l
      LEFT JOIN profiles p ON p.player_id = l.player_id
      WHERE l.player_id = ?
      ORDER BY l.created_at DESC
      LIMIT ? OFFSET ?
    `).all(playerId, normalizedLimit, normalizedOffset)
    return rows.map(mapLedgerEntry)
  }

  function listAssetLedger({ query = '', kind = '', limit = 100, offset = 0 } = {}) {
    const normalizedLimit = Math.max(1, Math.min(500, safeInt(limit, 100)))
    const normalizedOffset = Math.max(0, safeInt(offset, 0))
    const search = String(query || '').trim()
    const like = `%${search}%`
    const normalizedKind = String(kind || '').trim()
    const rows = db.prepare(`
      SELECT l.*, p.name AS player_name
      FROM asset_ledger l
      LEFT JOIN profiles p ON p.player_id = l.player_id
      WHERE (
        ? = ''
        OR l.player_id LIKE ?
        OR COALESCE(p.name, '') LIKE ?
        OR COALESCE(l.item_name, '') LIKE ?
        OR COALESCE(l.reason, '') LIKE ?
        OR COALESCE(l.request_id, '') LIKE ?
        OR COALESCE(l.source_id, '') LIKE ?
      )
      AND (? = '' OR l.kind = ?)
      ORDER BY l.created_at DESC
      LIMIT ? OFFSET ?
    `).all(search, like, like, like, like, like, like, normalizedKind, normalizedKind, normalizedLimit, normalizedOffset)
    const total = db.prepare(`
      SELECT
        COUNT(*) AS count,
        COALESCE(SUM(l.currency_delta), 0) AS net_currency,
        COALESCE(SUM(CASE WHEN l.currency_delta > 0 THEN l.currency_delta ELSE 0 END), 0) AS positive_currency,
        COALESCE(SUM(CASE WHEN l.currency_delta < 0 THEN -l.currency_delta ELSE 0 END), 0) AS negative_currency
      FROM asset_ledger l
      LEFT JOIN profiles p ON p.player_id = l.player_id
      WHERE (
        ? = ''
        OR l.player_id LIKE ?
        OR COALESCE(p.name, '') LIKE ?
        OR COALESCE(l.item_name, '') LIKE ?
        OR COALESCE(l.reason, '') LIKE ?
        OR COALESCE(l.request_id, '') LIKE ?
        OR COALESCE(l.source_id, '') LIKE ?
      )
      AND (? = '' OR l.kind = ?)
    `).get(search, like, like, like, like, like, like, normalizedKind, normalizedKind)
    return {
      total: safeInt(total?.count, 0),
      summary: {
        netCurrency: safeInt(total?.net_currency, 0),
        positiveCurrency: safeInt(total?.positive_currency, 0),
        negativeCurrency: safeInt(total?.negative_currency, 0),
      },
      items: rows.map(mapLedgerEntry),
    }
  }

  function appendAssetLedger(entry) {
    const id = entry.id || `ledger-${randomUUID()}`
    db.prepare(`
      INSERT INTO asset_ledger
        (id, player_id, kind, currency_delta, balance_before, balance_after, item_uid, item_id,
         item_name, quantity, before_json, after_json, source, source_id, operator_type,
         operator_id, operator_name, reason, request_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.playerId,
      entry.kind,
      safeInt(entry.currencyDelta, 0),
      safeInt(entry.balanceBefore, 0),
      safeInt(entry.balanceAfter, 0),
      entry.itemUid || null,
      entry.itemId || null,
      entry.itemName || null,
      safeInt(entry.quantity, 0),
      json(entry.before ?? null),
      json(entry.after ?? null),
      entry.source,
      entry.sourceId || null,
      entry.operatorType || 'system',
      entry.operatorId || null,
      entry.operatorName || null,
      String(entry.reason || ''),
      entry.requestId || null,
      safeInt(entry.createdAt, Date.now()),
    )
    return id
  }

  function appendAdminAudit(entry) {
    const id = `audit-${randomUUID()}`
    db.prepare(`
      INSERT INTO admin_audit
        (id, admin_id, admin_name, action, target_type, target_id, before_json, after_json,
         reason, request_id, ip, user_agent, success, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.adminId || null,
      entry.adminName || null,
      entry.action,
      entry.targetType,
      entry.targetId || null,
      json(entry.before ?? null),
      json(entry.after ?? null),
      String(entry.reason || ''),
      entry.requestId || null,
      String(entry.ip || ''),
      String(entry.userAgent || ''),
      entry.success === false ? 0 : 1,
      entry.error ? String(entry.error) : null,
      safeInt(entry.createdAt, Date.now()),
    )
    return id
  }

  function applyCompensation({
    playerId,
    currencyDelta = 0,
    items = [],
    reason,
    requestId,
    admin,
    ip,
    userAgent,
  }) {
    return transaction(() => {
      const existing = db.prepare('SELECT * FROM asset_ledger WHERE request_id = ?').get(requestId)
      if (existing) {
        const profile = loadProfile(playerId)
        return {
          duplicate: true,
          profile,
          ledgerId: existing.id,
        }
      }
      const profile = loadProfile(playerId)
      if (!profile) throw new Error('玩家档案不存在。')
      const beforeCurrency = safeInt(profile.currency, 0)
      profile.currency = Math.max(0, beforeCurrency + safeInt(currencyDelta, 0))
      profile.updatedAt = Date.now()
      if (!profile.warehouse?.initialized) {
        profile.warehouse = {
          initialized: true,
          revision: 1,
          updatedAt: Date.now(),
          inventory: [],
          exhibition: [],
          collectionBook: {},
          exhibitionPendingShells: 0,
          exhibitionCycleStartedAt: 0,
          exhibitionCycleRatePerHour: 0,
          exhibitionNextRatePerHour: null,
        }
      }
      if (items.length) {
        profile.warehouse.inventory.push(...items)
        profile.warehouse.revision = Math.max(0, safeInt(profile.warehouse.revision, 0)) + 1
        profile.warehouse.updatedAt = Date.now()
        for (const item of items) {
          const entry = profile.warehouse.collectionBook[item.itemId] || {
            itemId: item.itemId,
            name: item.name,
            quality: item.quality,
            category: item.category,
            price: item.price,
            unlockedAt: item.obtainedAt,
            count: 0,
          }
          entry.count = safeInt(entry.count, 0) + 1
          profile.warehouse.collectionBook[item.itemId] = entry
        }
      }
      saveProfileInsideTransaction(profile)

      const ledgerId = appendAssetLedger({
        playerId,
        kind: items.length && currencyDelta ? 'admin_compensation_mixed' : items.length ? 'admin_item_grant' : 'admin_balance_adjustment',
        currencyDelta: safeInt(currencyDelta, 0),
        balanceBefore: beforeCurrency,
        balanceAfter: profile.currency,
        itemId: items[0]?.itemId,
        itemName: items[0]?.name,
        quantity: items.length,
        before: {
          currency: beforeCurrency,
          warehouseRevision: Math.max(0, safeInt(profile.warehouse.revision, 0) - (items.length ? 1 : 0)),
        },
        after: {
          currency: profile.currency,
          warehouseRevision: profile.warehouse.revision,
          grantedItems: items.map((item) => ({ itemId: item.itemId, name: item.name, uid: item.uid })),
        },
        source: 'admin_compensation',
        sourceId: requestId,
        operatorType: 'admin',
        operatorId: admin.id,
        operatorName: admin.displayName || admin.username,
        reason,
        requestId,
      })
      appendAdminAudit({
        adminId: admin.id,
        adminName: admin.displayName || admin.username,
        action: 'user.compensate',
        targetType: 'player',
        targetId: playerId,
        before: { currency: beforeCurrency },
        after: { currency: profile.currency, grantedItems: items.map((item) => item.itemId) },
        reason,
        requestId,
        ip,
        userAgent,
      })
      return { duplicate: false, profile, ledgerId }
    })
  }

  function removeWarehouseItem({
    playerId,
    itemUid,
    reason,
    requestId,
    admin,
    ip,
    userAgent,
  }) {
    return transaction(() => {
      const existing = db.prepare('SELECT * FROM asset_ledger WHERE request_id = ?').get(requestId)
      if (existing) {
        return { duplicate: true, profile: loadProfile(playerId), ledgerId: existing.id }
      }
      const profile = loadProfile(playerId)
      if (!profile?.warehouse?.initialized) throw new Error('玩家云仓库不存在。')
      let zone = ''
      let item = null
      let itemIndex = -1
      for (const candidateZone of ['inventory', 'exhibition']) {
        const list = Array.isArray(profile.warehouse[candidateZone]) ? profile.warehouse[candidateZone] : []
        const index = list.findIndex((candidate) => candidate.uid === itemUid)
        if (index >= 0) {
          zone = candidateZone
          item = list[index]
          itemIndex = index
          break
        }
      }
      if (!item || itemIndex < 0) throw new Error('藏品不在该玩家的云仓库或展柜中。')
      profile.warehouse[zone].splice(itemIndex, 1)
      profile.warehouse.revision = Math.max(0, safeInt(profile.warehouse.revision, 0)) + 1
      profile.warehouse.updatedAt = Date.now()
      profile.updatedAt = profile.warehouse.updatedAt
      const collection = profile.warehouse.collectionBook?.[item.itemId]
      if (collection) collection.count = Math.max(0, safeInt(collection.count, 0) - 1)
      saveProfileInsideTransaction(profile)
      const ledgerId = appendAssetLedger({
        playerId,
        kind: 'admin_item_remove',
        currencyDelta: 0,
        balanceBefore: profile.currency,
        balanceAfter: profile.currency,
        itemUid: item.uid,
        itemId: item.itemId,
        itemName: item.name,
        quantity: 1,
        before: { zone, item },
        after: { zone, item: null, warehouseRevision: profile.warehouse.revision },
        source: 'admin_warehouse',
        sourceId: requestId,
        operatorType: 'admin',
        operatorId: admin.id,
        operatorName: admin.displayName || admin.username,
        reason,
        requestId,
      })
      appendAdminAudit({
        adminId: admin.id,
        adminName: admin.displayName || admin.username,
        action: 'user.warehouse_item_remove',
        targetType: 'warehouse_item',
        targetId: item.uid,
        before: { zone, item },
        after: { zone, warehouseRevision: profile.warehouse.revision },
        reason,
        requestId,
        ip,
        userAgent,
      })
      return { duplicate: false, profile, ledgerId, item, zone }
    })
  }

  function restoreItemFromLedger({
    playerId,
    sourceLedgerId,
    reason,
    requestId,
    admin,
    ip,
    userAgent,
  }) {
    return transaction(() => {
      const existing = db.prepare('SELECT * FROM asset_ledger WHERE request_id = ?').get(requestId)
      if (existing) {
        return { duplicate: true, profile: loadProfile(playerId), ledgerId: existing.id }
      }
      const source = db.prepare(`
        SELECT * FROM asset_ledger
        WHERE id = ? AND player_id = ? AND kind = 'admin_item_remove'
      `).get(sourceLedgerId, playerId)
      if (!source) throw new Error('未找到可恢复的藏品移除流水。')
      const before = parseJson(source.before_json, null)
      const item = before?.item
      if (!item?.uid) throw new Error('原流水没有完整的藏品快照。')
      const profile = loadProfile(playerId)
      if (!profile?.warehouse?.initialized) throw new Error('玩家云仓库不存在。')
      const exists = [...(profile.warehouse.inventory || []), ...(profile.warehouse.exhibition || [])]
        .some((entry) => entry.uid === item.uid)
      if (exists) throw new Error('该藏品已经存在于云仓库，无需重复恢复。')
      const restored = {
        ...item,
        uid: item.uid,
        obtainedAt: Date.now(),
        source: item.source === 'multiplayer' ? 'multiplayer' : 'single',
      }
      delete restored.x
      delete restored.y
      profile.warehouse.inventory.push(restored)
      if (profile.warehouse.inventory.length > 5_000) profile.warehouse.inventory.splice(0, profile.warehouse.inventory.length - 5_000)
      profile.warehouse.revision = Math.max(0, safeInt(profile.warehouse.revision, 0)) + 1
      profile.warehouse.updatedAt = Date.now()
      profile.updatedAt = profile.warehouse.updatedAt
      const collection = profile.warehouse.collectionBook?.[restored.itemId] || {
        itemId: restored.itemId,
        name: restored.name,
        quality: restored.quality,
        category: restored.category,
        price: restored.price,
        unlockedAt: restored.obtainedAt,
        count: 0,
      }
      collection.count = safeInt(collection.count, 0) + 1
      profile.warehouse.collectionBook[restored.itemId] = collection
      saveProfileInsideTransaction(profile)
      const ledgerId = appendAssetLedger({
        playerId,
        kind: 'admin_item_restore',
        currencyDelta: 0,
        balanceBefore: profile.currency,
        balanceAfter: profile.currency,
        itemUid: restored.uid,
        itemId: restored.itemId,
        itemName: restored.name,
        quantity: 1,
        before: null,
        after: { zone: 'inventory', item: restored, sourceLedgerId },
        source: 'admin_warehouse',
        sourceId: sourceLedgerId,
        operatorType: 'admin',
        operatorId: admin.id,
        operatorName: admin.displayName || admin.username,
        reason,
        requestId,
      })
      appendAdminAudit({
        adminId: admin.id,
        adminName: admin.displayName || admin.username,
        action: 'user.warehouse_item_restore',
        targetType: 'warehouse_item',
        targetId: restored.uid,
        before: { sourceLedgerId },
        after: { zone: 'inventory', item: restored },
        reason,
        requestId,
        ip,
        userAgent,
      })
      return { duplicate: false, profile, ledgerId, item: restored }
    })
  }

  function listSettlements({ query = '', limit = 100, offset = 0 } = {}) {
    const normalizedLimit = Math.max(1, Math.min(200, safeInt(limit, 100)))
    const normalizedOffset = Math.max(0, safeInt(offset, 0))
    const search = String(query || '').trim()
    const like = `%${search}%`
    const searchSql = `
      (? = ''
        OR s.settlement_id LIKE ?
        OR s.room_code LIKE ?
        OR s.venue_name LIKE ?
        OR s.box_type LIKE ?
        OR s.player_id LIKE ?
        OR p.name LIKE ?)
    `
    const searchParams = [search, like, like, like, like, like, like]
    const gameRows = db.prepare(`
      SELECT
        s.settlement_id,
        MAX(s.room_code) AS room_code,
        MAX(s.venue_id) AS venue_id,
        MAX(s.venue_name) AS venue_name,
        MAX(s.box_type) AS box_type,
        MAX(s.finished_at) AS finished_at,
        MAX(s.round) AS round,
        MAX(s.final_price) AS final_price,
        MAX(s.real_total) AS real_total
      FROM settlements s
      JOIN profiles p ON p.player_id = s.player_id
      WHERE ${searchSql}
      GROUP BY s.settlement_id
      ORDER BY MAX(s.finished_at) DESC
      LIMIT ? OFFSET ?
    `).all(...searchParams, normalizedLimit, normalizedOffset)
    const total = db.prepare(`
      SELECT COUNT(DISTINCT s.settlement_id) AS count
      FROM settlements s
      JOIN profiles p ON p.player_id = s.player_id
      WHERE ${searchSql}
    `).get(...searchParams)
    const settlementIds = gameRows.map((row) => row.settlement_id)
    const detailRows = settlementIds.length
      ? db.prepare(`
        SELECT s.*, p.name AS player_name
        FROM settlements s
        JOIN profiles p ON p.player_id = s.player_id
        WHERE s.settlement_id IN (${settlementIds.map(() => '?').join(', ')})
        ORDER BY s.finished_at DESC, s.player_id ASC
      `).all(...settlementIds)
      : []
    const detailBySettlement = new Map()
    for (const row of detailRows) {
      const rows = detailBySettlement.get(row.settlement_id) || []
      rows.push(row)
      detailBySettlement.set(row.settlement_id, rows)
    }
    return {
      total: safeInt(total?.count, 0),
      items: gameRows.map((game) => {
        const rows = detailBySettlement.get(game.settlement_id) || []
        const winner = rows.find((row) => Boolean(row.is_winner)) || null
        const participants = rows.map((row) => ({
          playerId: row.player_id,
          playerName: row.player_name,
          isWinner: Boolean(row.is_winner),
          profit: safeInt(row.profit, 0),
          dividend: safeInt(row.dividend, 0),
        })).sort((left, right) => (
          Number(right.isWinner) - Number(left.isWinner)
          || right.profit - left.profit
          || left.playerName.localeCompare(right.playerName, 'zh-CN')
        ))
        const itemSource = rows
          .map((row) => parseJson(row.items_json, []))
          .find((items) => Array.isArray(items) && items.length > 0) || []
        return {
          settlementId: game.settlement_id,
          roomCode: game.room_code,
          venueId: game.venue_id,
          venueName: game.venue_name,
          boxType: game.box_type,
          finishedAt: game.finished_at,
          round: game.round,
          winnerId: winner?.player_id || null,
          winnerName: winner?.player_name || null,
          winnerProfit: winner ? safeInt(winner.profit, 0) : null,
          finalPrice: game.final_price,
          realTotal: game.real_total,
          participantCount: participants.length,
          participants,
          grid: { cols: SETTLEMENT_GRID_COLS, rows: SETTLEMENT_GRID_ROWS },
          items: layoutSettlementItems(itemSource),
        }
      }),
    }
  }

  function getDashboard(roomStats = {}) {
    const summary = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM accounts) AS accounts,
        (SELECT COUNT(*) FROM profiles) AS players,
        (SELECT COALESCE(SUM(currency), 0) FROM profiles) AS total_currency,
        (SELECT COUNT(*) FROM warehouse_items WHERE zone = 'inventory') AS inventory_items,
        (SELECT COUNT(*) FROM warehouse_items WHERE zone = 'exhibition') AS exhibition_items,
        (SELECT COALESCE(SUM(price), 0) FROM warehouse_items) AS warehouse_value,
        (SELECT COUNT(DISTINCT settlement_id) FROM settlements WHERE finished_at >= ?) AS settlements_24h,
        (SELECT COUNT(*) FROM profiles WHERE created_at >= ?) AS new_players_24h
    `).get(Date.now() - 86_400_000, Date.now() - 86_400_000)
    const recentSettlements = listSettlements({ limit: 8 }).items
    const recentAudit = listAdminAudit({ limit: 8 }).items
    return {
      counts: {
        accounts: safeInt(summary.accounts),
        players: safeInt(summary.players),
        totalCurrency: safeInt(summary.total_currency),
        inventoryItems: safeInt(summary.inventory_items),
        exhibitionItems: safeInt(summary.exhibition_items),
        warehouseValue: safeInt(summary.warehouse_value),
        settlements24h: safeInt(summary.settlements_24h),
        newPlayers24h: safeInt(summary.new_players_24h),
        activeRooms: safeInt(roomStats.activeRooms),
        playingRooms: safeInt(roomStats.playingRooms),
        connectedPlayers: safeInt(roomStats.connectedPlayers),
      },
      recentSettlements,
      recentAudit,
    }
  }

  function getAdminByUsername(username) {
    const row = db.prepare(`
      SELECT u.*, r.name AS role_name, r.permissions_json
      FROM admin_users u
      JOIN admin_roles r ON r.role_key = u.role_key
      WHERE u.username_key = ?
    `).get(String(username || '').toLowerCase())
    return mapAdmin(row)
  }

  function getAdminById(id) {
    const row = db.prepare(`
      SELECT u.*, r.name AS role_name, r.permissions_json
      FROM admin_users u
      JOIN admin_roles r ON r.role_key = u.role_key
      WHERE u.id = ?
    `).get(id)
    return mapAdmin(row)
  }

  function authenticateAdmin(username, password) {
    const row = db.prepare(`
      SELECT u.*, r.name AS role_name, r.permissions_json
      FROM admin_users u
      JOIN admin_roles r ON r.role_key = u.role_key
      WHERE u.username_key = ?
    `).get(String(username || '').toLowerCase())
    if (!row || row.status !== 'active') return null
    if (!verifyPassword(password, row.salt, row.password_hash)) return null
    db.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').run(Date.now(), row.id)
    return mapAdmin({ ...row, last_login_at: Date.now() })
  }

  function createAdminUser({ username, password, displayName, createdBy = '' }) {
    const normalizedUsername = String(username || '').trim()
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(normalizedUsername)) throw new Error('管理员账号需为 3-32 位字母、数字、点、横线或下划线。')
    if (String(password || '').length < 8 || String(password || '').length > 128) throw new Error('管理员密码需为 8-128 位。')
    const salt = randomBytes(16).toString('hex')
    const id = `admin-${randomUUID()}`
    db.prepare(`
      INSERT INTO admin_users
        (id, username, username_key, display_name, salt, password_hash, role_key, status, created_at, created_by, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 0)
    `).run(
      id,
      normalizedUsername,
      normalizedUsername.toLowerCase(),
      String(displayName || normalizedUsername).slice(0, 40),
      salt,
      passwordHash(password, salt),
      'super_admin',
      Date.now(),
      createdBy || null,
    )
    return getAdminById(id)
  }

  function bootstrapAdmin({ username, password, displayName }) {
    const count = safeInt(db.prepare('SELECT COUNT(*) AS count FROM admin_users').get()?.count, 0)
    if (count > 0) throw new Error('管理员已初始化，不能重复创建引导管理员。')
    return createAdminUser({ username, password, displayName, createdBy: 'bootstrap' })
  }

  function updateAdminUser(id, { displayName, status }) {
    const before = getAdminById(id)
    if (!before) throw new Error('管理员不存在。')
    if (status && !['active', 'disabled'].includes(status)) throw new Error('管理员状态无效。')
    db.prepare(`
      UPDATE admin_users SET
        display_name = COALESCE(?, display_name),
        status = COALESCE(?, status)
      WHERE id = ?
    `).run(
      displayName === undefined ? null : String(displayName).slice(0, 40),
      status || null,
      id,
    )
    return { before, after: getAdminById(id) }
  }

  function changeAdminPassword(id, currentPassword, nextPassword, keepSessionHash = '') {
    const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id)
    if (!row) throw new Error('管理员不存在。')
    if (!verifyPassword(currentPassword, row.salt, row.password_hash)) throw new Error('当前密码不正确。')
    if (String(nextPassword || '').length < 8 || String(nextPassword || '').length > 128) {
      throw new Error('新密码需为 8-128 位。')
    }
    const salt = randomBytes(16).toString('hex')
    db.prepare('UPDATE admin_users SET salt = ?, password_hash = ? WHERE id = ?')
      .run(salt, passwordHash(nextPassword, salt), id)
    if (keepSessionHash) {
      db.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash != ?').run(id, keepSessionHash)
    } else {
      db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(id)
    }
  }

  function listAdminUsers() {
    return db.prepare(`
      SELECT u.*, r.name AS role_name, r.permissions_json
      FROM admin_users u
      JOIN admin_roles r ON r.role_key = u.role_key
      ORDER BY u.created_at ASC
    `).all().map(mapAdmin)
  }

  function listRoles() {
    return db.prepare('SELECT * FROM admin_roles ORDER BY system DESC, created_at ASC').all().map((row) => ({
      key: row.role_key,
      name: row.name,
      description: row.description,
      permissions: parseJson(row.permissions_json, []),
      system: Boolean(row.system),
    }))
  }

  function createSession({ adminId, token, csrfToken, ip, userAgent, ttlMs }) {
    const createdAt = Date.now()
    db.prepare(`
      INSERT INTO admin_sessions
        (token_hash, admin_id, csrf_hash, created_at, last_seen_at, expires_at, ip, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      hashToken(token),
      adminId,
      hashToken(csrfToken),
      createdAt,
      createdAt,
      createdAt + ttlMs,
      String(ip || ''),
      String(userAgent || '').slice(0, 500),
    )
  }

  function getSession(token) {
    if (!token) return null
    const tokenHash = hashToken(token)
    const row = db.prepare(`
      SELECT s.*, u.*, r.name AS role_name, r.permissions_json
      FROM admin_sessions s
      JOIN admin_users u ON u.id = s.admin_id
      JOIN admin_roles r ON r.role_key = u.role_key
      WHERE s.token_hash = ?
    `).get(tokenHash)
    if (!row) return null
    if (row.expires_at <= Date.now() || row.status !== 'active') {
      db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash)
      return null
    }
    db.prepare('UPDATE admin_sessions SET last_seen_at = ? WHERE token_hash = ?').run(Date.now(), tokenHash)
    return {
      tokenHash,
      csrfHash: row.csrf_hash,
      admin: mapAdmin(row),
      expiresAt: row.expires_at,
    }
  }

  function rotateSessionCsrf(tokenHash, csrfToken) {
    db.prepare('UPDATE admin_sessions SET csrf_hash = ?, last_seen_at = ? WHERE token_hash = ?')
      .run(hashToken(csrfToken), Date.now(), tokenHash)
    return hashToken(csrfToken)
  }

  function verifyCsrf(session, csrfToken) {
    if (!session || !csrfToken) return false
    const actual = Buffer.from(hashToken(csrfToken), 'hex')
    const expected = Buffer.from(session.csrfHash, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  function revokeSession(token) {
    if (!token) return
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashToken(token))
  }

  function listAdminAudit({ limit = 100, offset = 0, adminId = '', action = '' } = {}) {
    const normalizedLimit = Math.max(1, Math.min(500, safeInt(limit, 100)))
    const normalizedOffset = Math.max(0, safeInt(offset, 0))
    const rows = db.prepare(`
      SELECT * FROM admin_audit
      WHERE (? = '' OR admin_id = ?) AND (? = '' OR action LIKE ?)
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(adminId, adminId, action, `%${action}%`, normalizedLimit, normalizedOffset)
    const total = db.prepare(`
      SELECT COUNT(*) AS count FROM admin_audit
      WHERE (? = '' OR admin_id = ?) AND (? = '' OR action LIKE ?)
    `).get(adminId, adminId, action, `%${action}%`)
    return {
      total: safeInt(total?.count, 0),
      items: rows.map(mapAudit),
    }
  }

  function listAnnouncements({ includeAll = true } = {}) {
    const rows = includeAll
      ? db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all()
      : db.prepare(`
          SELECT * FROM announcements
          WHERE status = 'published' AND starts_at <= ? AND (ends_at IS NULL OR ends_at > ?)
          ORDER BY created_at DESC
        `).all(Date.now(), Date.now())
    return rows.map(mapAnnouncement)
  }

  function createAnnouncement({ title, body, level, status, startsAt, endsAt, admin }) {
    const id = `ann-${randomUUID()}`
    const timestamp = Date.now()
    db.prepare(`
      INSERT INTO announcements
        (id, title, body, level, status, starts_at, ends_at, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(title).slice(0, 120),
      String(body).slice(0, 5000),
      level,
      status,
      safeInt(startsAt, timestamp),
      endsAt === null || endsAt === undefined ? null : safeInt(endsAt, 0),
      admin.id,
      timestamp,
      timestamp,
    )
    return mapAnnouncement(db.prepare('SELECT * FROM announcements WHERE id = ?').get(id))
  }

  function updateAnnouncement(id, patch) {
    const before = mapAnnouncement(db.prepare('SELECT * FROM announcements WHERE id = ?').get(id))
    if (!before) throw new Error('公告不存在。')
    db.prepare(`
      UPDATE announcements SET
        title = COALESCE(?, title),
        body = COALESCE(?, body),
        level = COALESCE(?, level),
        status = COALESCE(?, status),
        starts_at = COALESCE(?, starts_at),
        ends_at = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(?, ends_at) END,
        updated_at = ?
      WHERE id = ?
    `).run(
      patch.title === undefined ? null : String(patch.title).slice(0, 120),
      patch.body === undefined ? null : String(patch.body).slice(0, 5000),
      patch.level || null,
      patch.status || null,
      patch.startsAt === undefined ? null : safeInt(patch.startsAt, 0),
      patch.endsAt === null ? 1 : 0,
      patch.endsAt === undefined || patch.endsAt === null ? null : safeInt(patch.endsAt, 0),
      Date.now(),
      id,
    )
    return { before, after: mapAnnouncement(db.prepare('SELECT * FROM announcements WHERE id = ?').get(id)) }
  }

  function listReleases() {
    return db.prepare('SELECT * FROM releases ORDER BY created_at DESC').all().map(mapRelease)
  }

  function createRelease({ channel, version, status, url, checksum, notes, mandatory, admin }) {
    const id = `release-${randomUUID()}`
    const timestamp = Date.now()
    db.prepare(`
      INSERT INTO releases
        (id, channel, version, status, url, checksum, notes, mandatory, published_at,
         created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      channel,
      String(version).slice(0, 40),
      status,
      String(url).slice(0, 1000),
      String(checksum || '').slice(0, 256),
      String(notes || '').slice(0, 5000),
      mandatory ? 1 : 0,
      status === 'published' ? timestamp : null,
      admin.id,
      timestamp,
      timestamp,
    )
    return mapRelease(db.prepare('SELECT * FROM releases WHERE id = ?').get(id))
  }

  function updateRelease(id, patch) {
    const before = mapRelease(db.prepare('SELECT * FROM releases WHERE id = ?').get(id))
    if (!before) throw new Error('版本记录不存在。')
    const status = patch.status || before.status
    db.prepare(`
      UPDATE releases SET
        status = ?,
        url = COALESCE(?, url),
        checksum = COALESCE(?, checksum),
        notes = COALESCE(?, notes),
        mandatory = COALESCE(?, mandatory),
        published_at = CASE
          WHEN ? = 'published' AND published_at IS NULL THEN ?
          WHEN ? != 'published' THEN NULL
          ELSE published_at
        END,
        updated_at = ?
      WHERE id = ?
    `).run(
      status,
      patch.url === undefined ? null : String(patch.url).slice(0, 1000),
      patch.checksum === undefined ? null : String(patch.checksum).slice(0, 256),
      patch.notes === undefined ? null : String(patch.notes).slice(0, 5000),
      patch.mandatory === undefined ? null : patch.mandatory ? 1 : 0,
      status,
      Date.now(),
      status,
      Date.now(),
      id,
    )
    return { before, after: mapRelease(db.prepare('SELECT * FROM releases WHERE id = ?').get(id)) }
  }

  function getMeta(key) {
    return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value || ''
  }

  function setMeta(key, value) {
    db.prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, String(value))
  }

  function mapContentVersion(row, includeContent = false) {
    if (!row) return null
    return {
      id: row.id,
      versionNumber: row.version_number,
      note: row.note,
      createdBy: row.created_by,
      createdAt: row.created_at,
      ...(includeContent ? { content: parseJson(row.content_json, null) } : {}),
    }
  }

  function initializeContent(defaultContent, createdBy = 'system') {
    const existing = getMeta('active_content_version')
    if (existing) return getContentState()
    return transaction(() => {
      const id = `content-${randomUUID()}`
      const timestamp = Date.now()
      const payload = json(defaultContent)
      db.prepare(`
        INSERT INTO content_versions
          (id, version_number, content_json, note, created_by, created_at)
        VALUES (?, 1, ?, ?, ?, ?)
      `).run(id, payload, '初始化当前线上内容', createdBy, timestamp)
      setMeta('active_content_version', id)
      db.prepare(`
        INSERT OR REPLACE INTO content_draft
          (id, base_version_id, content_json, updated_by, updated_at)
        VALUES (1, ?, ?, ?, ?)
      `).run(id, payload, createdBy, timestamp)
      return getContentState()
    })
  }

  function getActiveContentRecord() {
    const activeId = getMeta('active_content_version')
    if (!activeId) return null
    return mapContentVersion(
      db.prepare('SELECT * FROM content_versions WHERE id = ?').get(activeId),
      true,
    )
  }

  function getContentDraft() {
    const row = db.prepare('SELECT * FROM content_draft WHERE id = 1').get()
    if (!row) return null
    const base = mapContentVersion(
      db.prepare('SELECT * FROM content_versions WHERE id = ?').get(row.base_version_id),
      true,
    )
    const content = parseJson(row.content_json, null)
    return {
      baseVersionId: row.base_version_id,
      baseVersionNumber: base?.versionNumber || 0,
      content,
      dirty: json(content) !== json(base?.content),
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    }
  }

  function listContentVersions({ limit = 50 } = {}) {
    const normalizedLimit = Math.max(1, Math.min(200, safeInt(limit, 50)))
    const activeId = getMeta('active_content_version')
    return db.prepare(`
      SELECT * FROM content_versions ORDER BY version_number DESC LIMIT ?
    `).all(normalizedLimit).map((row) => ({
      ...mapContentVersion(row),
      active: row.id === activeId,
    }))
  }

  function getContentState(runtimeVersionId = '') {
    const draft = getContentDraft()
    const active = getActiveContentRecord()
    return {
      activeVersion: active ? mapContentVersion({
        id: active.id,
        version_number: active.versionNumber,
        note: active.note,
        created_by: active.createdBy,
        created_at: active.createdAt,
      }) : null,
      runtimeVersionId,
      runtimePending: Boolean(active && runtimeVersionId && active.id !== runtimeVersionId),
      draft: draft ? {
        baseVersionId: draft.baseVersionId,
        baseVersionNumber: draft.baseVersionNumber,
        dirty: draft.dirty,
        updatedBy: draft.updatedBy,
        updatedAt: draft.updatedAt,
      } : null,
      versions: listContentVersions(),
    }
  }

  function updateContentEntity(entityType, key, data, admin, validate) {
    return transaction(() => {
      const row = db.prepare('SELECT * FROM content_draft WHERE id = 1').get()
      if (!row) throw new Error('内容草稿尚未初始化。')
      const content = parseJson(row.content_json, null)
      if (!content) throw new Error('内容草稿损坏。')
      const collectionName = {
        items: 'ITEMS',
        groups: 'INSTRUMENT_GROUPS',
        instruments: 'INSTRUMENTS',
        characters: 'CHARACTERS',
      }[entityType]
      if (!collectionName || !Array.isArray(content[collectionName])) throw new Error('不支持的内容类型。')
      const keyField = {
        items: 'id',
        groups: 'name',
        instruments: 'name',
        characters: 'index',
      }[entityType]
      const normalizedKey = entityType === 'characters' ? safeInt(key, -1) : String(key)
      const index = content[collectionName].findIndex((entry) => (
        entityType === 'characters'
          ? safeInt(entry?.index, -1) === normalizedKey
          : String(entry?.[keyField]) === normalizedKey
      ))
      if (index >= 0) {
        content[collectionName][index] = { ...content[collectionName][index], ...data }
      } else {
        content[collectionName].push(data)
      }
      if (typeof validate === 'function') validate(content)
      db.prepare(`
        UPDATE content_draft SET content_json = ?, updated_by = ?, updated_at = ? WHERE id = 1
      `).run(json(content), admin.id, Date.now())
      return { content, entity: content[collectionName][index >= 0 ? index : content[collectionName].length - 1] }
    })
  }

  function publishContentDraft(admin, note) {
    return transaction(() => {
      const row = db.prepare('SELECT * FROM content_draft WHERE id = 1').get()
      if (!row) throw new Error('内容草稿尚未初始化。')
      const content = parseJson(row.content_json, null)
      if (!content) throw new Error('内容草稿损坏。')
      const next = safeInt(
        db.prepare('SELECT MAX(version_number) AS value FROM content_versions').get()?.value,
        0,
      ) + 1
      const id = `content-${randomUUID()}`
      const now = Date.now()
      db.prepare(`
        INSERT INTO content_versions
          (id, version_number, content_json, note, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, next, json(content), String(note || '').slice(0, 500), admin.id, now)
      setMeta('active_content_version', id)
      db.prepare(`
        UPDATE content_draft SET base_version_id = ?, updated_by = ?, updated_at = ? WHERE id = 1
      `).run(id, admin.id, now)
      return mapContentVersion(
        db.prepare('SELECT * FROM content_versions WHERE id = ?').get(id),
        true,
      )
    })
  }

  function rollbackContentVersion(versionId, admin, note) {
    return transaction(() => {
      const target = db.prepare('SELECT * FROM content_versions WHERE id = ?').get(versionId)
      if (!target) throw new Error('内容版本不存在。')
      const next = safeInt(
        db.prepare('SELECT MAX(version_number) AS value FROM content_versions').get()?.value,
        0,
      ) + 1
      const id = `content-${randomUUID()}`
      const now = Date.now()
      db.prepare(`
        INSERT INTO content_versions
          (id, version_number, content_json, note, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        next,
        target.content_json,
        String(note || `回滚到版本 ${target.version_number}`).slice(0, 500),
        admin.id,
        now,
      )
      setMeta('active_content_version', id)
      db.prepare(`
        UPDATE content_draft SET base_version_id = ?, content_json = ?, updated_by = ?, updated_at = ? WHERE id = 1
      `).run(id, target.content_json, admin.id, now)
      return mapContentVersion(db.prepare('SELECT * FROM content_versions WHERE id = ?').get(id), true)
    })
  }

  function cleanupExpiredSessions() {
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(Date.now())
  }

  function backup() {
    const backupDir = join(dataDir, 'backups')
    mkdirSync(backupDir, { recursive: true })
    const day = new Date().toISOString().slice(0, 10)
    const target = join(backupDir, `gavel-${day}.db`)
    if (!existsSync(target)) {
      db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
      try {
        chmodSync(target, 0o600)
      } catch {
        // Best effort on non-POSIX filesystems.
      }
    }
    const cutoff = Date.now() - 14 * 86_400_000
    for (const name of readdirSync(backupDir)) {
      if (!/^gavel-\d{4}-\d{2}-\d{2}\.db$/.test(name)) continue
      const file = join(backupDir, name)
      try {
        if (statSync(file).mtimeMs < cutoff) unlinkSync(file)
      } catch {
        // Another process may have rotated the backup.
      }
    }
    return target
  }

  function createBackup(label = 'manual') {
    const backupDir = join(dataDir, 'backups')
    mkdirSync(backupDir, { recursive: true })
    const safeLabel = String(label || 'manual').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40)
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
    const target = join(backupDir, `gavel-${safeLabel}-${stamp}.db`)
    if (existsSync(target)) throw new Error('同一秒的备份已存在，请稍后重试。')
    db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
    try {
      chmodSync(target, 0o600)
    } catch {
      // Best effort on non-POSIX filesystems.
    }
    const info = statSync(target)
    return { name: target.split(/[\\/]/).pop(), file: target, size: info.size, createdAt: info.mtimeMs }
  }

  function listBackups() {
    const backupDir = join(dataDir, 'backups')
    if (!existsSync(backupDir)) return []
    return readdirSync(backupDir)
      .filter((name) => /^gavel-.+\.db$/.test(name))
      .map((name) => {
        const file = join(backupDir, name)
        try {
          const info = statSync(file)
          return { name, size: info.size, createdAt: info.mtimeMs }
        } catch {
          return null
        }
      })
      .filter(Boolean)
      .sort((left, right) => right.createdAt - left.createdAt)
  }

  function getDatabaseStatus() {
    const main = statSync(databaseFile)
    const walFile = `${databaseFile}-wal`
    const shmFile = `${databaseFile}-shm`
    const integrityRows = db.prepare('PRAGMA quick_check').all()
    const integrity = integrityRows.every((row) => Object.values(row)[0] === 'ok')
    return {
      file: databaseFile,
      size: main.size,
      walSize: existsSync(walFile) ? statSync(walFile).size : 0,
      shmSize: existsSync(shmFile) ? statSync(shmFile).size : 0,
      integrity,
      backups: listBackups(),
    }
  }

  function saveContentAsset({ type, key, bytes, extension }) {
    const assetDir = join(dataDir, 'content-assets')
    mkdirSync(assetDir, { recursive: true })
    const safeType = String(type).replace(/[^a-z]/g, '')
    const safeKey = String(key).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80)
    const safeExtension = ['png', 'jpg', 'jpeg', 'webp'].includes(String(extension).toLowerCase())
      ? String(extension).toLowerCase()
      : 'png'
    const name = `${safeType}-${safeKey}-${Date.now()}-${randomUUID().slice(0, 8)}.${safeExtension}`
    const file = join(assetDir, name)
    writeFileSync(file, bytes, { mode: 0o644 })
    try {
      chmodSync(file, 0o644)
    } catch {
      // Best effort on non-POSIX filesystems.
    }
    return { name, file, url: `/content-assets/${name}`, size: bytes.length }
  }

  function close() {
    db.close()
  }

  return {
    databaseFile,
    importLegacyAccounts,
    importLegacyProfiles,
    loadAccounts,
    saveAccounts,
    loadProfiles,
    loadProfile,
    saveProfiles,
    saveProfile,
    listUsers,
    getUser,
    listUserLedger,
    listAssetLedger,
    appendAssetLedger,
    applyCompensation,
    removeWarehouseItem,
    restoreItemFromLedger,
    getAccountByPlayerId,
    updateAccountStatus,
    resetAccountToken,
    resetAccountPassword,
    changePlayerPassword,
    listSettlements,
    getDashboard,
    getAdminByUsername,
    getAdminById,
    authenticateAdmin,
    createAdminUser,
    bootstrapAdmin,
    updateAdminUser,
    changeAdminPassword,
    listAdminUsers,
    listRoles,
    createSession,
    getSession,
    rotateSessionCsrf,
    verifyCsrf,
    revokeSession,
    appendAdminAudit,
    listAdminAudit,
    listAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    listReleases,
    createRelease,
    updateRelease,
    initializeContent,
    getActiveContentRecord,
    getContentDraft,
    getContentState,
    listContentVersions,
    updateContentEntity,
    publishContentDraft,
    rollbackContentVersion,
    cleanupExpiredSessions,
    backup,
    createBackup,
    listBackups,
    getDatabaseStatus,
    saveContentAsset,
    close,
  }
}

export function readLegacyJson(file, key) {
  if (!existsSync(file)) return []
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed?.[key] && typeof parsed[key] === 'object'
      ? Object.values(parsed[key])
      : []
  } catch {
    return []
  }
}

export function createPasswordMaterial(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, passwordHash: passwordHash(password, salt) }
}
