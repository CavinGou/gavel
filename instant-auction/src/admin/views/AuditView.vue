<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Download, RefreshCw, Search, ShieldAlert } from '@lucide/vue'
import { adminApi, errorMessage, isUnauthorized, type AuditEntry } from '../api'
import { dateTime } from '../format'

const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const action = ref('')
const total = ref(0)
const entries = ref<AuditEntry[]>([])
const selected = ref<AuditEntry | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getAudit(action.value.trim())
    entries.value = response.items
    total.value = response.total
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

function exportCsv() {
  const rows = [
    ['时间', '操作人', '动作', '对象类型', '对象ID', '结果', '原因', '请求ID', 'IP'],
    ...entries.value.map((entry) => [
      dateTime(entry.createdAt),
      entry.adminName || '系统',
      entry.action,
      entry.targetType,
      entry.targetId || '',
      entry.success ? '成功' : '失败',
      entry.reason || entry.error || '',
      entry.requestId || '',
      entry.ip || '',
    ]),
  ]
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `gavel-admin-audit-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>操作审计</h2>
      <p>记录管理员、动作、对象、原因、请求 ID 和操作前后值</p>
    </div>
    <div class="page-actions">
      <button class="button small" :disabled="!entries.length" @click="exportCsv"><Download />导出 CSV</button>
      <button class="button small" @click="load"><RefreshCw />刷新</button>
    </div>
  </div>

  <div class="toolbar">
    <div class="search-field">
      <Search />
      <input v-model="action" placeholder="按动作筛选，例如 user.compensate" @keyup.enter="load" />
    </div>
    <button class="button" @click="load">筛选</button>
    <span class="faint">共 {{ total }} 条</span>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>

  <div class="split-layout">
    <section class="panel">
      <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
      <div v-else-if="entries.length" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>操作人</th>
              <th>动作</th>
              <th>对象</th>
              <th>结果</th>
              <th>原因</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in entries" :key="entry.id" class="clickable" @click="selected = entry">
              <td class="muted">{{ dateTime(entry.createdAt) }}</td>
              <td>{{ entry.adminName || '系统' }}</td>
              <td class="mono">{{ entry.action }}</td>
              <td class="mono">{{ entry.targetType }} / {{ entry.targetId || '—' }}</td>
              <td><span class="status-pill" :class="entry.success ? 'success' : 'failed'">{{ entry.success ? '成功' : '失败' }}</span></td>
              <td class="muted truncate" style="max-width: 240px">{{ entry.reason || entry.error || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty-state">没有匹配的审计记录</div>
    </section>

    <aside v-if="selected" class="panel drawer-panel">
      <div class="drawer-head">
        <div>
          <h3>{{ selected.action }}</h3>
          <p class="mono">{{ selected.id }}</p>
        </div>
        <ShieldAlert style="width: 19px; color: var(--admin-warn, #e7a75b)" />
      </div>
      <div class="drawer-body">
        <div class="detail-stats">
          <div class="detail-stat"><span>操作人</span><strong>{{ selected.adminName || '系统' }}</strong></div>
          <div class="detail-stat"><span>结果</span><strong>{{ selected.success ? '成功' : '失败' }}</strong></div>
          <div class="detail-stat"><span>对象</span><strong>{{ selected.targetType }}</strong></div>
          <div class="detail-stat"><span>请求 ID</span><strong>{{ selected.requestId || '—' }}</strong></div>
        </div>
        <div class="notice">IP {{ selected.ip || '—' }} · {{ dateTime(selected.createdAt) }}</div>
        <div class="notice" style="margin-top: 8px">{{ selected.reason || selected.error || '无备注' }}</div>
        <div class="field" style="margin-top: 12px">
          <label>操作前</label>
          <pre class="audit-detail">{{ JSON.stringify(selected.before, null, 2) }}</pre>
        </div>
        <div class="field" style="margin-top: 12px">
          <label>操作后</label>
          <pre class="audit-detail">{{ JSON.stringify(selected.after, null, 2) }}</pre>
        </div>
      </div>
    </aside>
  </div>
</template>
