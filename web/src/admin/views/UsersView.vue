<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  Ban,
  Coins,
  History,
  KeyRound,
  PackagePlus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserRound,
  Warehouse,
  X,
} from '@lucide/vue'
import GridCollectionTile from '../../components/GridCollectionTile.vue'
import AdminItemBoard from '../components/AdminItemBoard.vue'
import {
  adminApi,
  errorMessage,
  isUnauthorized,
  type AdminAccount,
  type CatalogItem,
  type LedgerEntry,
  type UserDetail,
  type UserSummary,
  type WarehouseItem,
} from '../api'
import { dateTime, money, qualityLabel, relativeTime } from '../format'
import { adminItemImage, qualityColor } from '../itemVisual'

const props = defineProps<{ admin: AdminAccount }>()
const emit = defineEmits<{ unauthorized: [] }>()

type DetailTab = 'warehouse' | 'ledger' | 'account'

const loading = ref(true)
const users = ref<UserSummary[]>([])
const total = ref(0)
const query = ref('')
const error = ref('')
const selectedId = ref('')
const detail = ref<UserDetail | null>(null)
const ledger = ref<LedgerEntry[]>([])
const catalog = ref<CatalogItem[]>([])
const detailLoading = ref(false)
const detailTab = ref<DetailTab>('warehouse')
const itemQuery = ref('')
const compensationBusy = ref(false)
const compensationError = ref('')
const compensationSuccess = ref('')
const requestId = ref('')
const currencyDelta = ref<number | string>(0)
const selectedItemId = ref('')
const quantity = ref<number | string>(1)
const reason = ref('')

const canAdjust = computed(() => props.admin.permissions.includes('assets:adjust'))
const canWriteAccount = computed(() => props.admin.permissions.includes('accounts:write'))
const selectedItem = computed(() => catalog.value.find((item) => item.id === selectedItemId.value) || null)
const filteredCatalog = computed(() => {
  const term = itemQuery.value.trim().toLowerCase()
  if (!term) return catalog.value
  return catalog.value.filter((item) => (
    item.name.toLowerCase().includes(term)
    || item.category.toLowerCase().includes(term)
    || qualityLabel(item.quality).includes(term)
  ))
})
const inventory = computed(() => detail.value?.warehouse?.inventory || [])
const exhibition = computed(() => detail.value?.warehouse?.exhibition || [])
const placedExhibition = computed(() => exhibition.value.filter(
  (item): item is WarehouseItem & { x: number; y: number } => (
    typeof item.x === 'number' && typeof item.y === 'number'
  ),
))
const accountAction = ref<'disable' | 'enable' | 'reset-token' | 'reset-password' | ''>('')
const accountActionReason = ref('')
const accountActionBusy = ref(false)
const accountActionError = ref('')
const temporaryPassword = ref('')
const itemToRemove = ref<WarehouseItem | null>(null)
const itemRemoveReason = ref('')
const itemRemoveBusy = ref(false)
const itemRemoveError = ref('')
const ledgerToRestore = ref<LedgerEntry | null>(null)
const ledgerRestoreReason = ref('')
const ledgerRestoreBusy = ref(false)
const ledgerRestoreError = ref('')

function handleError(caught: unknown) {
  if (isUnauthorized(caught)) emit('unauthorized')
  else error.value = errorMessage(caught)
}

async function loadUsers() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getUsers(query.value.trim())
    users.value = response.items
    total.value = response.total
  } catch (caught) {
    handleError(caught)
  } finally {
    loading.value = false
  }
}

async function loadCatalog() {
  try {
    catalog.value = (await adminApi.getCatalogItems()).items
  } catch (caught) {
    handleError(caught)
  }
}

async function selectUser(user: UserSummary) {
  selectedId.value = user.playerId
  detailLoading.value = true
  compensationError.value = ''
  compensationSuccess.value = ''
  requestId.value = ''
  try {
    const [userDetail, userLedger] = await Promise.all([
      adminApi.getUser(user.playerId),
      adminApi.getUserLedger(user.playerId),
    ])
    detail.value = userDetail
    ledger.value = userLedger.items
    detailTab.value = 'warehouse'
  } catch (caught) {
    handleError(caught)
  } finally {
    detailLoading.value = false
  }
}

function closeDetail() {
  selectedId.value = ''
  detail.value = null
  ledger.value = []
}

function openAccountAction(action: 'disable' | 'enable' | 'reset-token' | 'reset-password') {
  accountAction.value = action
  accountActionReason.value = ''
  accountActionError.value = ''
  temporaryPassword.value = ''
}

function closeAccountAction() {
  accountAction.value = ''
  temporaryPassword.value = ''
  accountActionError.value = ''
}

async function submitAccountAction() {
  if (!detail.value?.account || !accountAction.value) return
  if (accountActionReason.value.trim().length < 4) {
    accountActionError.value = '请填写至少 4 个字的原因。'
    return
  }
  accountActionBusy.value = true
  accountActionError.value = ''
  try {
    if (accountAction.value === 'reset-password') {
      const response = await adminApi.resetAccountPassword(detail.value.playerId, accountActionReason.value.trim())
      temporaryPassword.value = response.temporaryPassword
    } else if (accountAction.value === 'reset-token') {
      await adminApi.resetAccountToken(detail.value.playerId, accountActionReason.value.trim())
    } else {
      await adminApi.updateAccountStatus(
        detail.value.playerId,
        accountAction.value === 'disable' ? 'disabled' : 'active',
        accountActionReason.value.trim(),
      )
    }
    if (accountAction.value !== 'reset-password') accountAction.value = ''
    await refreshDetail()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else accountActionError.value = errorMessage(caught)
  } finally {
    accountActionBusy.value = false
  }
}

async function copyTemporaryPassword() {
  if (!temporaryPassword.value) return
  try {
    await navigator.clipboard.writeText(temporaryPassword.value)
  } catch {
    // Clipboard may be unavailable in non-secure preview contexts.
  }
}

function openItemRemove(item: WarehouseItem) {
  itemToRemove.value = item
  itemRemoveReason.value = ''
  itemRemoveError.value = ''
}

async function submitItemRemove() {
  if (!detail.value || !itemToRemove.value) return
  if (itemRemoveReason.value.trim().length < 4) {
    itemRemoveError.value = '请填写至少 4 个字的移除原因。'
    return
  }
  itemRemoveBusy.value = true
  itemRemoveError.value = ''
  try {
    await adminApi.removeWarehouseItem(detail.value.playerId, itemToRemove.value.uid, itemRemoveReason.value.trim())
    itemToRemove.value = null
    await refreshDetail()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else itemRemoveError.value = errorMessage(caught)
  } finally {
    itemRemoveBusy.value = false
  }
}

function openLedgerRestore(entry: LedgerEntry) {
  ledgerToRestore.value = entry
  ledgerRestoreReason.value = ''
  ledgerRestoreError.value = ''
}

async function submitLedgerRestore() {
  if (!detail.value || !ledgerToRestore.value) return
  if (ledgerRestoreReason.value.trim().length < 4) {
    ledgerRestoreError.value = '请填写至少 4 个字的恢复原因。'
    return
  }
  ledgerRestoreBusy.value = true
  ledgerRestoreError.value = ''
  try {
    await adminApi.restoreLedgerItem(
      detail.value.playerId,
      ledgerToRestore.value.id,
      ledgerRestoreReason.value.trim(),
    )
    ledgerToRestore.value = null
    await refreshDetail()
    detailTab.value = 'warehouse'
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else ledgerRestoreError.value = errorMessage(caught)
  } finally {
    ledgerRestoreBusy.value = false
  }
}

async function refreshDetail() {
  if (!selectedId.value) return
  const [userDetail, userLedger, userList] = await Promise.all([
    adminApi.getUser(selectedId.value),
    adminApi.getUserLedger(selectedId.value),
    adminApi.getUsers(query.value.trim()),
  ])
  detail.value = userDetail
  ledger.value = userLedger.items
  users.value = userList.items
  total.value = userList.total
}

async function submitCompensation() {
  if (!detail.value || !canAdjust.value) return
  const delta = Math.trunc(Number(currencyDelta.value) || 0)
  const count = Math.trunc(Number(quantity.value) || 0)
  if (!delta && !(selectedItemId.value && count > 0)) {
    compensationError.value = '请填写余额调整或选择需要发放的藏品。'
    return
  }
  if (reason.value.trim().length < 4) {
    compensationError.value = '请填写至少 4 个字的补偿原因。'
    return
  }
  if (selectedItemId.value && (count < 1 || count > 99)) {
    compensationError.value = '藏品数量需为 1-99。'
    return
  }
  compensationBusy.value = true
  compensationError.value = ''
  compensationSuccess.value = ''
  if (!requestId.value) requestId.value = `comp-${crypto.randomUUID()}`
  try {
    const response = await adminApi.compensate(detail.value.playerId, {
      requestId: requestId.value,
      reason: reason.value.trim(),
      currencyDelta: delta,
      itemId: selectedItemId.value || undefined,
      quantity: selectedItemId.value ? count : 0,
    })
    compensationSuccess.value = response.duplicate ? '该请求已处理，未重复发放。' : '补偿已入账并记录资产流水。'
    currencyDelta.value = 0
    selectedItemId.value = ''
    quantity.value = 1
    reason.value = ''
    requestId.value = ''
    await refreshDetail()
  } catch (caught) {
    handleError(caught)
    compensationError.value = errorMessage(caught)
  } finally {
    compensationBusy.value = false
  }
}

onMounted(async () => {
  await Promise.all([loadUsers(), loadCatalog()])
})
</script>

<template>
  <div class="page-head">
    <div>
      <h2>用户与资产</h2>
      <p>查询账号、余额、云仓、结算与资产流水</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="loadUsers"><RefreshCw />刷新</button>
    </div>
  </div>

  <div class="toolbar">
    <div class="search-field">
      <Search />
      <input v-model="query" placeholder="搜索昵称、账号或 playerId" @keyup.enter="loadUsers" />
    </div>
    <button class="button" @click="loadUsers">查询</button>
    <span class="faint">共 {{ total }} 个档案</span>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>

  <div class="split-layout" :class="{ 'users-asset-layout': selectedId }">
    <section class="panel">
      <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
      <div v-else-if="users.length" class="table-wrap">
        <table class="data-table user-asset-table">
          <thead>
            <tr>
              <th>玩家</th>
              <th>账号状态</th>
              <th>余额</th>
              <th>仓库价值</th>
              <th>展柜价值</th>
              <th>战绩<span class="record-order">参与/中/赚/亏</span></th>
              <th>最近在线</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="user in users"
              :key="user.playerId"
              class="clickable"
              :class="{ 'active-row': selectedId === user.playerId }"
              @click="selectUser(user)"
            >
              <td>
                <strong>{{ user.nickname || user.name }}</strong>
                <div class="mono faint">{{ user.username || user.playerId }}</div>
              </td>
              <td>
                <span class="status-pill" :class="user.accountStatus">
                  {{ user.accountStatus === 'disabled' ? '已停用' : user.accountStatus === 'active' ? '正常' : '未绑定' }}
                </span>
              </td>
              <td class="num">{{ money(user.currency) }}</td>
              <td class="num">{{ money(user.inventoryValue) }}</td>
              <td class="num">{{ money(user.exhibitionValue) }}</td>
              <td class="user-record">
                <b>{{ user.record.games }}</b><i>/</i>
                <b class="win">{{ user.record.wins }}</b><i>/</i>
                <b class="profit">{{ user.record.profitable }}</b><i>/</i>
                <b class="loss">{{ user.record.losing }}</b>
              </td>
              <td class="muted" :title="dateTime(user.lastSeenAt)">
                {{ user.lastSeenAt ? relativeTime(user.lastSeenAt) : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty-state">没有匹配的玩家</div>
    </section>

    <aside v-if="selectedId" class="panel drawer-panel">
      <div v-if="detailLoading" class="loading-state"><div class="spinner"></div></div>
      <template v-else-if="detail">
        <div class="drawer-head">
          <div>
            <h3>{{ detail.account?.nickname || detail.name }}</h3>
            <p class="mono">{{ detail.account?.username || '无账号' }} · {{ detail.playerId }}</p>
          </div>
          <button class="icon-button" title="关闭详情" aria-label="关闭详情" @click="closeDetail"><X /></button>
        </div>

        <div class="drawer-body">
          <div class="detail-stats">
            <div class="detail-stat"><span>当前余额</span><strong>{{ money(detail.currency) }}</strong></div>
            <div class="detail-stat"><span>仓库版本</span><strong>r{{ detail.warehouse.revision }}</strong></div>
            <div class="detail-stat"><span>总战绩</span><strong>{{ detail.stats.games || 0 }} / {{ detail.stats.wins || 0 }}</strong></div>
            <div class="detail-stat"><span>累计收益</span><strong>{{ money(detail.stats.totalProfit) }}</strong></div>
          </div>

          <div class="tabs">
            <button class="tab-button" :class="{ active: detailTab === 'warehouse' }" @click="detailTab = 'warehouse'">云仓库</button>
            <button class="tab-button" :class="{ active: detailTab === 'ledger' }" @click="detailTab = 'ledger'">资产流水</button>
            <button class="tab-button" :class="{ active: detailTab === 'account' }" @click="detailTab = 'account'">账号资料</button>
          </div>

          <template v-if="detailTab === 'warehouse'">
            <div class="admin-warehouse-section">
              <div class="admin-warehouse-section-head">
                <span>展柜</span>
                <b>{{ exhibition.length }}</b>
              </div>
              <AdminItemBoard
                v-if="placedExhibition.length"
                :items="placedExhibition"
                :cols="15"
                :rows="8"
              />
              <div v-else class="admin-visual-empty">展柜空置</div>
            </div>

            <div class="admin-warehouse-section">
              <div class="admin-warehouse-section-head">
                <span>仓库</span>
                <b>{{ inventory.length }}</b>
              </div>
              <div v-if="inventory.length" class="admin-inventory-grid">
                <GridCollectionTile
                  v-for="item in inventory.slice(0, 120)"
                  :key="item.uid"
                  class="admin-inventory-card"
                  :icon="adminItemImage(item)"
                  :alt="item.name"
                  :color="qualityColor(item.quality)"
                  :title="`${item.name} · ${qualityLabel(item.quality)} · ${money(item.price)} · ${item.w}×${item.h}`"
                >
                  <template #fallback>
                    <span class="admin-inventory-fallback" :style="{ color: qualityColor(item.quality) }">
                      {{ item.name.slice(0, 1) }}
                    </span>
                  </template>
                  <template #footer>
                    <span class="admin-inventory-caption">
                      <strong>{{ item.name }}</strong>
                      <span>{{ qualityLabel(item.quality) }} · {{ money(item.price) }}</span>
                    </span>
                  </template>
                  <template v-if="canAdjust" #action>
                    <button
                      class="admin-inventory-remove"
                      type="button"
                      :title="`移除 ${item.name}`"
                      :aria-label="`移除 ${item.name}`"
                      @click.stop="openItemRemove(item)"
                    >
                      <Trash2 />
                    </button>
                  </template>
                </GridCollectionTile>
              </div>
              <div v-else class="admin-visual-empty">仓库空置</div>
            </div>
            <div v-if="inventory.length > 120" class="faint" style="margin-top: 8px">
              仅展示前 120 件，共 {{ inventory.length }} 件。
            </div>
          </template>

          <template v-else-if="detailTab === 'ledger'">
            <div v-if="ledger.length" class="ledger-list">
              <article v-for="entry in ledger" :key="entry.id" class="ledger-row">
                <div class="ledger-row-top">
                  <span class="mono">{{ entry.kind }}</span>
                  <strong
                    class="num ledger-delta"
                    :class="{ positive: entry.currencyDelta > 0, negative: entry.currencyDelta < 0 }"
                  >
                    {{ entry.currencyDelta > 0 ? '+' : '' }}{{ money(entry.currencyDelta) }}
                  </strong>
                </div>
                <p>{{ entry.reason || '无备注' }}</p>
                <p class="mono">
                  {{ money(entry.balanceBefore) }} → {{ money(entry.balanceAfter) }}
                  <template v-if="entry.quantity"> · {{ entry.itemName }} × {{ entry.quantity }}</template>
                </p>
                <p>{{ entry.operatorName || '系统' }} · {{ dateTime(entry.createdAt) }} · {{ entry.source }}</p>
                <button
                  v-if="canAdjust && entry.kind === 'admin_item_remove'"
                  class="button small primary"
                  type="button"
                  style="margin-top: 7px"
                  @click="openLedgerRestore(entry)"
                >
                  恢复藏品
                </button>
              </article>
            </div>
            <div v-else class="empty-state">暂无资产流水</div>
          </template>

          <template v-else>
            <div class="detail-stat">
              <span>账号</span>
              <strong>{{ detail.account?.username || '未绑定账号' }}</strong>
            </div>
            <div v-if="detail.account" class="detail-stat" style="margin-top: 8px">
              <span>账号状态</span>
              <strong>
                {{ detail.account.status === 'disabled' ? '已停用' : '正常' }}
                <span v-if="detail.account.mustChangePassword" class="faint" style="font-family: var(--admin-font)">
                  · 临时密码待修改
                </span>
                <span v-if="detail.account.disabledReason" class="faint" style="font-family: var(--admin-font)">
                  · {{ detail.account.disabledReason }}
                </span>
              </strong>
            </div>
            <div class="detail-stat" style="margin-top: 8px">
              <span>档案创建</span>
              <strong>{{ dateTime(detail.createdAt) }}</strong>
            </div>
            <div class="detail-stat" style="margin-top: 8px">
              <span>最近登录</span>
              <strong>{{ dateTime(detail.account?.lastLoginAt) }}</strong>
            </div>
            <div class="detail-stat" style="margin-top: 8px">
              <span>仪器组</span>
              <strong>{{ detail.ownedInstrumentGroups.join('、') || '无' }}</strong>
            </div>
            <div v-if="canWriteAccount && detail.account" class="form-actions" style="justify-content: flex-start; flex-wrap: wrap">
              <button
                class="button small"
                :class="detail.account.status === 'disabled' ? 'primary' : 'danger'"
                @click="openAccountAction(detail.account.status === 'disabled' ? 'enable' : 'disable')"
              >
                <component :is="detail.account.status === 'disabled' ? UserCheck : Ban" />
                {{ detail.account.status === 'disabled' ? '解除停用' : '停用账号' }}
              </button>
              <button class="button small warm" @click="openAccountAction('reset-token')">
                <KeyRound />
                重置登录状态
              </button>
              <button class="button small warm" @click="openAccountAction('reset-password')">
                <KeyRound />
                重置玩家密码
              </button>
            </div>
          </template>

          <section v-if="canAdjust" class="compensation-section">
            <div class="panel-head">
              <h3>资产补偿</h3>
              <PackagePlus style="width: 16px; color: var(--admin-warm)" />
            </div>
            <form class="panel-body" @submit.prevent="submitCompensation">
              <div class="risk-note">补偿会立即修改生产档案，并写入资产流水和管理员审计。</div>
              <div class="form-grid" style="margin-top: 10px">
                <div class="field">
                  <label for="currency-delta">余额增减</label>
                  <input id="currency-delta" v-model.number="currencyDelta" type="number" step="1" />
                </div>
                <div class="field">
                  <label for="grant-quantity">藏品数量</label>
                  <input id="grant-quantity" v-model.number="quantity" type="number" min="1" max="99" step="1" />
                </div>
                <div class="field full">
                  <label for="item-search">搜索藏品</label>
                  <input id="item-search" v-model="itemQuery" placeholder="名称、品类或品级" />
                </div>
                <div class="field full">
                  <label for="item-select">补偿藏品</label>
                  <select id="item-select" v-model="selectedItemId">
                    <option value="">不发放藏品</option>
                    <option v-for="item in filteredCatalog.slice(0, 200)" :key="item.id" :value="item.id">
                      {{ item.name }} · {{ qualityLabel(item.quality) }} · {{ money(item.price) }}
                    </option>
                  </select>
                </div>
                <div v-if="selectedItem" class="field full">
                  <span class="notice">
                    将发放 {{ selectedItem.name }} × {{ quantity }}，基础估价
                    {{ money(selectedItem.price) }} / 件。
                  </span>
                </div>
                <div class="field full">
                  <label for="compensation-reason">操作原因</label>
                  <textarea id="compensation-reason" v-model="reason" maxlength="500" placeholder="说明工单、反馈或补偿依据"></textarea>
                </div>
              </div>
              <div v-if="compensationError" class="notice error" style="margin-top: 10px">{{ compensationError }}</div>
              <div v-if="compensationSuccess" class="notice success" style="margin-top: 10px">{{ compensationSuccess }}</div>
              <div class="form-actions">
                <button class="button warm" type="submit" :disabled="compensationBusy">
                  <Coins />
                  {{ compensationBusy ? '正在入账' : '确认补偿' }}
                </button>
              </div>
            </form>
          </section>
        </div>
      </template>
    </aside>

    <aside v-else class="panel">
      <div class="empty-state">
        <div>
          <UserRound style="width: 28px; height: 28px; margin-bottom: 8px" />
          <div>选择一名玩家查看云仓、资产流水和补偿操作</div>
          <div class="faint" style="margin-top: 8px">
            <Warehouse style="width: 14px; height: 14px" />
            <History style="width: 14px; height: 14px" />
          </div>
        </div>
      </div>
    </aside>
  </div>

  <div v-if="accountAction" class="modal-backdrop" @click.self="closeAccountAction">
    <form class="modal" @submit.prevent="submitAccountAction">
      <div class="modal-head">
        <h3>
          {{
            accountAction === 'disable'
              ? '停用玩家账号'
              : accountAction === 'enable'
                ? '解除账号停用'
                : accountAction === 'reset-password'
                  ? '重置玩家密码'
                  : '重置登录状态'
          }}
        </h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="closeAccountAction"><X /></button>
      </div>
      <div class="modal-body">
        <div class="risk-note">
          {{
            accountAction === 'disable'
              ? '停用后玩家无法登录或恢复房间，当前在线连接会被断开。'
              : accountAction === 'enable'
                ? '解除后玩家可重新登录，历史资产与档案不会变化。'
                : accountAction === 'reset-password'
                  ? '重置后所有设备会下线，玩家必须使用临时密码登录并立即修改密码。临时密码只显示一次。'
                  : '重置后所有设备上的玩家登录状态失效，需要重新登录。'
          }}
        </div>
        <div v-if="temporaryPassword" class="notice success" style="margin-top: 12px">
          临时密码：
          <code style="user-select: all; word-break: break-all">{{ temporaryPassword }}</code>
          <button class="button small" type="button" style="margin-left: 8px" @click="copyTemporaryPassword">复制</button>
        </div>
        <div v-else class="field" style="margin-top: 12px">
          <label for="account-action-reason">操作原因</label>
          <textarea id="account-action-reason" v-model="accountActionReason" maxlength="500" placeholder="填写工单、违规或排查依据"></textarea>
        </div>
        <div v-if="accountActionError" class="notice error" style="margin-top: 10px">{{ accountActionError }}</div>
        <div class="form-actions">
          <button class="button" type="button" @click="closeAccountAction">{{ temporaryPassword ? '完成' : '取消' }}</button>
          <button
            v-if="!temporaryPassword"
            class="button"
            :class="accountAction === 'disable' ? 'danger' : 'primary'"
            type="submit"
            :disabled="accountActionBusy"
          >
            {{ accountActionBusy ? '处理中' : '确认执行' }}
          </button>
        </div>
      </div>
    </form>
  </div>

  <div v-if="itemToRemove" class="modal-backdrop" @click.self="itemToRemove = null">
    <form class="modal" @submit.prevent="submitItemRemove">
      <div class="modal-head">
        <h3>移除云仓库藏品</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="itemToRemove = null"><X /></button>
      </div>
      <div class="modal-body">
        <div class="risk-note">
          将精确移除「{{ itemToRemove.name }}」，UID：{{ itemToRemove.uid }}。此操作会写入资产流水和审计，无法在后台撤销，只能重新补偿。
        </div>
        <div class="field" style="margin-top: 12px">
          <label for="item-remove-reason">移除原因</label>
          <textarea id="item-remove-reason" v-model="itemRemoveReason" maxlength="500" placeholder="填写错误发放、复制藏品或工单依据"></textarea>
        </div>
        <div v-if="itemRemoveError" class="notice error" style="margin-top: 10px">{{ itemRemoveError }}</div>
        <div class="form-actions">
          <button class="button" type="button" @click="itemToRemove = null">取消</button>
          <button class="button danger" type="submit" :disabled="itemRemoveBusy">
            {{ itemRemoveBusy ? '移除中' : '确认移除' }}
          </button>
        </div>
      </div>
    </form>
  </div>

  <div v-if="ledgerToRestore" class="modal-backdrop" @click.self="ledgerToRestore = null">
    <form class="modal" @submit.prevent="submitLedgerRestore">
      <div class="modal-head">
        <h3>从流水恢复藏品</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="ledgerToRestore = null"><X /></button>
      </div>
      <div class="modal-body">
        <div class="risk-note">
          将按原 UID 恢复「{{ ledgerToRestore.itemName || '该藏品' }}」到库存。若 UID 已存在，系统会拒绝重复恢复。
        </div>
        <div class="field" style="margin-top: 12px">
          <label for="ledger-restore-reason">恢复原因</label>
          <textarea id="ledger-restore-reason" v-model="ledgerRestoreReason" maxlength="500" placeholder="填写误删、工单或复核依据"></textarea>
        </div>
        <div v-if="ledgerRestoreError" class="notice error" style="margin-top: 10px">{{ ledgerRestoreError }}</div>
        <div class="form-actions">
          <button class="button" type="button" @click="ledgerToRestore = null">取消</button>
          <button class="button primary" type="submit" :disabled="ledgerRestoreBusy">
            {{ ledgerRestoreBusy ? '恢复中' : '确认恢复' }}
          </button>
        </div>
      </div>
    </form>
  </div>
</template>
