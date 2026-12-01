export type Permission =
  | 'dashboard:read'
  | 'users:read'
  | 'accounts:write'
  | 'assets:read'
  | 'assets:adjust'
  | 'rooms:read'
  | 'settlements:read'
  | 'announcements:read'
  | 'announcements:write'
  | 'releases:read'
  | 'releases:write'
  | 'content:read'
  | 'content:write'
  | 'admins:read'
  | 'admins:write'
  | 'audit:read'
  | 'system:read'
  | 'system:write'

export interface AdminAccount {
  id: string
  username: string
  displayName: string
  roleKey: string
  roleName: string
  status: 'active' | 'disabled'
  permissions: Permission[]
  createdAt: number
  lastLoginAt: number
  accountStatus: 'active' | 'disabled' | 'unbound'
  disabledReason: string
}

export interface WarehouseItem {
  uid: string
  itemId: string
  name: string
  image?: string | null
  quality: string
  category: string
  price: number
  shape: string
  w: number
  h: number
  x?: number
  y?: number
  obtainedAt: number
  source: string
}

export interface SettlementParticipant {
  playerId: string
  playerName: string
  isWinner: boolean
  profit: number
  dividend: number
}

export interface SettlementItem {
  uid: string
  itemId: string
  name: string
  image: string | null
  quality: string
  category: string
  shape: string
  w: number
  h: number
  x: number
  y: number
  price: number
}

export interface SettlementGame {
  settlementId: string
  roomCode: string
  venueId: string
  venueName: string
  boxType: string
  finishedAt: number
  round: number
  winnerId: string | null
  winnerName: string | null
  winnerProfit: number | null
  finalPrice: number | null
  realTotal: number
  participantCount: number
  participants: SettlementParticipant[]
  grid: { cols: number; rows: number }
  items: SettlementItem[]
}

export interface UserSummary {
  playerId: string
  name: string
  username: string | null
  nickname: string | null
  currency: number
  stats: { games?: number; wins?: number; totalProfit?: number; bestProfit?: number }
  inventoryCount: number
  exhibitionCount: number
  warehouseValue: number
  inventoryValue: number
  exhibitionValue: number
  record: {
    games: number
    wins: number
    profitable: number
    losing: number
  }
  createdAt: number
  updatedAt: number
  lastLoginAt: number
  lastSeenAt: number
  accountStatus: 'active' | 'disabled' | 'unbound'
  disabledReason: string
}

export interface UserDetail {
  playerId: string
  name: string
  createdAt: number
  updatedAt: number
  currency: number
  stats: { games?: number; wins?: number; totalProfit?: number; bestProfit?: number }
  history: Array<Record<string, unknown>>
  ownedInstrumentGroups: string[]
  instrumentInventory: Record<string, string[]>
  account: {
    username: string
    nickname: string
    createdAt: number
    lastLoginAt: number
    status: 'active' | 'disabled'
    disabledAt: number
    disabledReason: string
    mustChangePassword: boolean
  } | null
  warehouse: {
    initialized: boolean
    revision: number
    updatedAt: number
    inventory: WarehouseItem[]
    exhibition: WarehouseItem[]
    collectionBook: Record<string, unknown>
    exhibitionPendingShells: number
    exhibitionCycleStartedAt: number
    exhibitionCycleRatePerHour: number
    exhibitionNextRatePerHour: number | null
  }
}

export interface LedgerEntry {
  id: string
  playerId: string
  playerName: string
  kind: string
  currencyDelta: number
  balanceBefore: number
  balanceAfter: number
  itemName: string | null
  quantity: number
  source: string
  sourceId: string | null
  operatorType: string
  operatorName: string | null
  reason: string
  requestId: string | null
  createdAt: number
}

export interface BackupEntry {
  name: string
  size: number
  createdAt: number
}

export type ContentEntityType = 'items' | 'groups' | 'instruments' | 'characters'

export interface ContentVersion {
  id: string
  versionNumber: number
  note: string
  createdBy: string
  createdAt: number
  active?: boolean
}

export interface ContentState {
  activeVersion: ContentVersion | null
  runtimeVersionId: string
  runtimePending: boolean
  draft: {
    baseVersionId: string
    baseVersionNumber: number
    dirty: boolean
    updatedBy: string
    updatedAt: number
  } | null
  versions: ContentVersion[]
}

export interface ContentDocument {
  ITEMS: Array<Record<string, unknown>>
  INSTRUMENT_GROUPS: Array<Record<string, unknown>>
  INSTRUMENTS: Array<Record<string, unknown>>
  CHARACTERS: Array<Record<string, unknown>>
  CATEGORIES?: string[]
}

export interface CatalogItem {
  id: string
  name: string
  quality: string
  category: string
  price: number
  shape: string
  w: number
  h: number
}

export interface RoomSummary {
  code: string
  venueId: string
  venueName: string
  status: string
  phase: string
  round: number
  humans: number
  connectedHumans: number
  hostName: string
  winnerName: string | null
  finalPrice: number | null
  deadline: number | null
  createdAt: number
  updatedAt: number
}

export interface RoomDetail extends RoomSummary {
  boxType: string | null
  boxItemCount: number
  realTotal: number
  specialRule: string | null
  doubling: { purple: boolean; gold: boolean }
  items: Array<{
    uid: string
    itemId: string
    name: string
    image: string | null
    quality: string
    qualityLabel: string
    category: string
    shape: string
    x: number
    y: number
    w: number
    h: number
    cells: number
    realPrice: number
  }>
  seats: Array<{
    id: string
    name: string
    isAI: boolean
    connected: boolean
    isHost: boolean
    active: boolean
    ready: boolean
    characterName: string | null
    instrumentGroup: string | null
    lastBid: number | null
    roundBid: number | null
    usedInstruments: string[]
  }>
  lastRoundBids: Record<string, number | null>
  roundBids: Record<string, unknown>
  clues: Array<Record<string, unknown>>
  logs: string[]
}

export interface Announcement {
  id: string
  title: string
  body: string
  level: 'info' | 'warning' | 'critical'
  status: 'draft' | 'published' | 'archived'
  startsAt: number
  endsAt: number | null
  createdBy: string
  createdAt: number
  updatedAt: number
}

export interface Release {
  id: string
  channel: 'pwa' | 'apk'
  version: string
  status: 'draft' | 'published' | 'revoked'
  url: string
  checksum: string
  notes: string
  mandatory: boolean
  publishedAt: number | null
  createdBy: string
  createdAt: number
  updatedAt: number
}

export interface AuditEntry {
  id: string
  adminId: string | null
  adminName: string | null
  action: string
  targetType: string
  targetId: string | null
  before: unknown
  after: unknown
  reason: string
  requestId: string | null
  ip: string
  userAgent: string
  success: boolean
  error: string | null
  createdAt: number
}

export interface Role {
  key: string
  name: string
  description: string
  permissions: Permission[]
  system: boolean
}

class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

let csrfToken = ''

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT'
    body?: Record<string, unknown>
  } = {},
): Promise<T> {
  const method = options.method || 'GET'
  const headers: Record<string, string> = {}
  if (options.body) headers['Content-Type'] = 'application/json'
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  const response = await fetch(`/admin-api${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    throw new ApiError(String(payload.error || `请求失败 (${response.status})`), response.status)
  }
  return payload as T
}

export const adminApi = {
  async bootstrapStatus(): Promise<{ initialized: boolean }> {
    return request('/bootstrap-status')
  },

  async login(username: string, password: string): Promise<AdminAccount> {
    const response = await request<{ admin: AdminAccount; csrfToken: string }>('/auth/login', {
      method: 'POST',
      body: { username, password },
    })
    csrfToken = response.csrfToken
    return response.admin
  },

  async restoreSession(): Promise<AdminAccount> {
    const response = await request<{ admin: AdminAccount; csrfToken: string }>('/auth/session')
    csrfToken = response.csrfToken
    return response.admin
  },

  async logout(): Promise<void> {
    await request('/auth/logout', { method: 'POST', body: { requestId: `logout-${crypto.randomUUID()}` } })
    csrfToken = ''
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await request('/auth/password', {
      method: 'POST',
      body: {
        currentPassword,
        newPassword,
        requestId: `password-${crypto.randomUUID()}`,
      },
    })
  },

  getDashboard: () => request<{
    counts: {
      accounts: number
      players: number
      totalCurrency: number
      inventoryItems: number
      exhibitionItems: number
      warehouseValue: number
      settlements24h: number
      newPlayers24h: number
      activeRooms: number
      playingRooms: number
      connectedPlayers: number
    }
    recentSettlements: SettlementGame[]
    recentAudit: AuditEntry[]
  }>('/dashboard'),

  getUsers: (query: string) => request<{ total: number; items: UserSummary[] }>(`/users?query=${encodeURIComponent(query)}&limit=100`),
  getUser: (playerId: string) => request<UserDetail>(`/users/${encodeURIComponent(playerId)}`),
  getUserLedger: (playerId: string) => request<{ items: LedgerEntry[] }>(`/users/${encodeURIComponent(playerId)}/ledger?limit=200`),
  getGlobalLedger: (query: string, kind: string) => request<{
    total: number
    summary: { netCurrency: number; positiveCurrency: number; negativeCurrency: number }
    items: LedgerEntry[]
  }>(`/ledger?query=${encodeURIComponent(query)}&kind=${encodeURIComponent(kind)}&limit=300`),
  getCatalogItems: () => request<{ items: CatalogItem[] }>('/catalog/items'),

  updateAccountStatus: (playerId: string, status: 'active' | 'disabled', reason: string) => request<{
    ok: boolean
    account: { status: 'active' | 'disabled' }
  }>(`/users/${encodeURIComponent(playerId)}/account/status`, {
    method: 'POST',
    body: {
      status,
      reason,
      requestId: `account-status-${crypto.randomUUID()}`,
    },
  }),

  resetAccountToken: (playerId: string, reason: string) => request<{ ok: boolean; tokenRotated: boolean }>(
    `/users/${encodeURIComponent(playerId)}/account/reset-token`,
    {
      method: 'POST',
      body: {
        reason,
        requestId: `account-token-${crypto.randomUUID()}`,
      },
    },
  ),

  resetAccountPassword: (playerId: string, reason: string) => request<{
    ok: boolean
    temporaryPassword: string
    mustChangePassword: boolean
  }>(`/users/${encodeURIComponent(playerId)}/account/reset-password`, {
    method: 'POST',
    body: {
      reason,
      requestId: `account-password-${crypto.randomUUID()}`,
    },
  }),

  removeWarehouseItem: (playerId: string, itemUid: string, reason: string) => request<{
    ok: boolean
    duplicate: boolean
    profile: UserDetail
  }>(`/users/${encodeURIComponent(playerId)}/warehouse/items/${encodeURIComponent(itemUid)}/remove`, {
    method: 'POST',
    body: {
      reason,
      requestId: `warehouse-remove-${crypto.randomUUID()}`,
    },
  }),

  restoreLedgerItem: (playerId: string, ledgerId: string, reason: string) => request<{
    ok: boolean
    duplicate: boolean
    ledgerId: string
    item: WarehouseItem | null
    profile: UserDetail
  }>(`/users/${encodeURIComponent(playerId)}/ledger/${encodeURIComponent(ledgerId)}/restore-item`, {
    method: 'POST',
    body: {
      reason,
      requestId: `ledger-restore-${crypto.randomUUID()}`,
    },
  }),

  compensate: (playerId: string, body: {
    requestId: string
    reason: string
    currencyDelta: number
    itemId?: string
    quantity?: number
  }) => request<{ duplicate: boolean; profile: UserDetail; ledgerId: string }>(
    `/users/${encodeURIComponent(playerId)}/compensations`,
    { method: 'POST', body },
  ),

  getRooms: () => request<{
    stats: { activeRooms: number; waitingRooms: number; playingRooms: number; finishedRooms: number; connectedPlayers: number }
    items: RoomSummary[]
  }>('/rooms'),
  getRoom: (code: string) => request<RoomDetail>(`/rooms/${encodeURIComponent(code)}`),
  getSettlements: (query: string) => request<{ total: number; items: SettlementGame[] }>(`/settlements?query=${encodeURIComponent(query)}&limit=100`),

  getAnnouncements: () => request<{ items: Announcement[] }>('/announcements'),
  createAnnouncement: (body: Record<string, unknown>) => request<Announcement>('/announcements', { method: 'POST', body }),
  updateAnnouncement: (id: string, body: Record<string, unknown>) => request<Announcement>(`/announcements/${encodeURIComponent(id)}`, { method: 'PATCH', body }),

  getReleases: () => request<{ items: Release[] }>('/releases'),
  createRelease: (body: Record<string, unknown>) => request<Release>('/releases', { method: 'POST', body }),
  updateRelease: (id: string, body: Record<string, unknown>) => request<Release>(`/releases/${encodeURIComponent(id)}`, { method: 'PATCH', body }),

  getAdmins: () => request<{ items: AdminAccount[]; roles: Role[]; permissions: Permission[] }>('/admins'),
  createAdmin: (body: Record<string, unknown>) => request<AdminAccount>('/admins', { method: 'POST', body }),
  updateAdmin: (id: string, body: Record<string, unknown>) => request<AdminAccount>(`/admins/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  getAudit: (action = '') => request<{ total: number; items: AuditEntry[] }>(`/audit?limit=200&action=${encodeURIComponent(action)}`),

  getSystemStatus: () => request<{
    database: { size: number; walSize: number; shmSize: number; integrity: boolean }
    backups: BackupEntry[]
    admins: number
    rooms: {
      activeRooms: number
      waitingRooms: number
      playingRooms: number
      finishedRooms: number
      connectedPlayers: number
    }
    restartAvailable: boolean
  }>('/system/status'),

  createBackup: () => request<{ ok: boolean; backup: BackupEntry; backups: BackupEntry[] }>('/system/backups', {
    method: 'POST',
    body: { reason: '后台手动备份', requestId: `backup-${crypto.randomUUID()}` },
  }),
  restartServer: (reason: string) => request<{
    ok: boolean
    acceptedAt: number
    restartAfterMs: number
    rooms: {
      activeRooms: number
      waitingRooms: number
      playingRooms: number
      finishedRooms: number
      connectedPlayers: number
    }
  }>('/system/restart', {
    method: 'POST',
    body: { reason, requestId: `system-restart-${crypto.randomUUID()}` },
  }),

  getContentState: () => request<ContentState>('/content'),
  getContentDraft: () => request<ContentState & { content: ContentDocument }>('/content/draft'),
  updateContentEntity: (
    type: ContentEntityType,
    key: string,
    data: Record<string, unknown>,
    reason: string,
  ) => request<{ ok: boolean; entity: Record<string, unknown>; state: ContentState }>(
    `/content/entities/${encodeURIComponent(type)}/${encodeURIComponent(key)}`,
    {
      method: 'PUT',
      body: {
        data,
        reason,
        requestId: `content-edit-${crypto.randomUUID()}`,
      },
    },
  ),
  async uploadContentAsset(
    type: ContentEntityType,
    key: string,
    blob: Blob,
    reason: string,
  ): Promise<{ ok: boolean; asset: { url: string; size: number }; entity: Record<string, unknown>; state: ContentState }> {
    const response = await fetch(`/admin-api/content/assets/${encodeURIComponent(type)}/${encodeURIComponent(key)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': blob.type || 'image/png',
        'X-CSRF-Token': csrfToken,
        'X-Request-ID': `content-asset-${crypto.randomUUID()}`,
        'X-Reason': encodeURIComponent(reason),
      },
      body: blob,
    })
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>
    if (!response.ok) throw new ApiError(String(payload.error || `上传失败 (${response.status})`), response.status)
    return payload as {
      ok: boolean
      asset: { url: string; size: number }
      entity: Record<string, unknown>
      state: ContentState
    }
  },
  publishContent: (note: string) => request<{ ok: boolean; version: ContentVersion; state: ContentState }>(
    '/content/publish',
    {
      method: 'POST',
      body: {
        note,
        requestId: `content-publish-${crypto.randomUUID()}`,
      },
    },
  ),
  rollbackContent: (versionId: string, note: string) => request<{ ok: boolean; version: ContentVersion; state: ContentState }>(
    `/content/rollback/${encodeURIComponent(versionId)}`,
    {
      method: 'POST',
      body: {
        note,
        requestId: `content-rollback-${crypto.randomUUID()}`,
      },
    },
  ),
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '请求失败'
}
