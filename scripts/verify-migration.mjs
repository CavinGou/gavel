import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const dataDir = process.argv[2] || process.env.GAVEL_DATA_DIR || './gavel-server/data'
const accountFile = join(dataDir, 'accounts.json')
const profileFile = join(dataDir, 'players.json')
const databaseFile = join(dataDir, 'gavel.db')

if (!existsSync(accountFile) || !existsSync(profileFile)) {
  throw new Error('accounts.json or players.json is missing')
}
if (!existsSync(databaseFile)) {
  throw new Error('gavel.db is missing')
}

const legacyAccounts = Object.values(JSON.parse(readFileSync(accountFile, 'utf8')).accounts || {})
const legacyProfiles = JSON.parse(readFileSync(profileFile, 'utf8')).players || {}
const db = new DatabaseSync(databaseFile, { readOnly: true })
const errors = []

function check(condition, message) {
  if (!condition) errors.push(message)
}

function parse(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function sameSet(left, right) {
  const a = [...new Set(left)].sort()
  const b = [...new Set(right)].sort()
  return a.length === b.length && a.every((value, index) => value === b[index])
}

const accounts = db.prepare('SELECT * FROM accounts').all()
check(accounts.length === legacyAccounts.length, `account count ${accounts.length} != ${legacyAccounts.length}`)
for (const account of legacyAccounts) {
  const row = accounts.find((entry) => entry.player_id === account.playerId)
  check(Boolean(row), `missing account ${account.playerId}`)
  if (!row) continue
  check(row.username === account.username, `username mismatch ${account.playerId}`)
  check(row.nickname === account.nickname, `nickname mismatch ${account.playerId}`)
  check(row.password_hash === account.passwordHash, `password hash mismatch ${account.playerId}`)
  check(row.token === account.token, `token mismatch ${account.playerId}`)
}

const profiles = db.prepare('SELECT * FROM profiles').all()
check(profiles.length === Object.keys(legacyProfiles).length, `profile count ${profiles.length} != ${Object.keys(legacyProfiles).length}`)
for (const [playerId, profile] of Object.entries(legacyProfiles)) {
  const row = profiles.find((entry) => entry.player_id === playerId)
  check(Boolean(row), `missing profile ${playerId}`)
  if (!row) continue
  check(row.currency === profile.currency, `currency mismatch ${playerId}`)
  check(row.name === profile.name, `name mismatch ${playerId}`)
  const history = parse(row.history_json) || []
  const expectedHistory = profile.history || []
  check(
    sameSet(history.map((entry) => entry.settlementId), expectedHistory.map((entry) => entry.settlementId)),
    `settlement ids mismatch ${playerId}`,
  )
  const warehouse = parse(row.warehouse_json) || {}
  check(
    sameSet((warehouse.inventory || []).map((item) => item.uid), (profile.warehouse?.inventory || []).map((item) => item.uid)),
    `inventory mismatch ${playerId}`,
  )
  check(
    sameSet((warehouse.exhibition || []).map((item) => item.uid), (profile.warehouse?.exhibition || []).map((item) => item.uid)),
    `exhibition mismatch ${playerId}`,
  )
  check(
    sameSet(Object.keys(warehouse.collectionBook || {}), Object.keys(profile.warehouse?.collectionBook || {})),
    `collection book mismatch ${playerId}`,
  )
}

const ledgerCount = db.prepare("SELECT COUNT(*) AS count FROM asset_ledger WHERE kind = 'opening_balance_snapshot'").get().count
check(ledgerCount === Object.keys(legacyProfiles).length, `opening ledger count ${ledgerCount} != ${Object.keys(legacyProfiles).length}`)
db.close()

if (errors.length) {
  console.error(`Migration verification failed (${errors.length}):`)
  for (const error of errors) console.error(`- ${error}`)
  process.exitCode = 1
} else {
  console.log(JSON.stringify({
    ok: true,
    accounts: accounts.length,
    profiles: profiles.length,
    openingLedgerEntries: ledgerCount,
    inventoryItems: profiles.reduce((sum, row) => sum + (parse(row.warehouse_json)?.inventory?.length || 0), 0),
    exhibitionItems: profiles.reduce((sum, row) => sum + (parse(row.warehouse_json)?.exhibition?.length || 0), 0),
  }))
}
