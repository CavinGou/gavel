<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Database, HardDrive, Power, RefreshCw, ShieldCheck, X } from '@lucide/vue'
import { adminApi, errorMessage, isUnauthorized, type BackupEntry } from '../api'
import { dateTime } from '../format'

const props = defineProps<{ admin: { permissions: string[] } }>()
const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const success = ref('')
const database = ref({ size: 0, walSize: 0, shmSize: 0, integrity: false })
const backups = ref<BackupEntry[]>([])
const adminCount = ref(0)
const rooms = ref({
  activeRooms: 0,
  waitingRooms: 0,
  playingRooms: 0,
  finishedRooms: 0,
  connectedPlayers: 0,
})
const restartAvailable = ref(false)
const restartOpen = ref(false)
const restartReason = ref('发布新内容后安全重启')
const restartBusy = ref(false)
const restartError = ref('')
const canWrite = computed(() => props.admin.permissions.includes('system:write'))

function fileSize(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getSystemStatus()
    database.value = response.database
    backups.value = response.backups
    adminCount.value = response.admins
    rooms.value = response.rooms
    restartAvailable.value = response.restartAvailable
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

async function createBackup() {
  busy.value = true
  error.value = ''
  success.value = ''
  try {
    const response = await adminApi.createBackup()
    backups.value = response.backups
    success.value = `备份已创建：${response.backup.name}`
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    busy.value = false
  }
}

function openRestart() {
  restartReason.value = '发布新内容后安全重启'
  restartError.value = ''
  restartOpen.value = true
}

async function restartServer() {
  if (!canWrite.value) return
  if (restartReason.value.trim().length < 4) {
    restartError.value = '请填写至少 4 个字的操作原因。'
    return
  }
  restartBusy.value = true
  restartError.value = ''
  error.value = ''
  success.value = ''
  try {
    const response = await adminApi.restartServer(restartReason.value.trim())
    rooms.value = response.rooms
    restartOpen.value = false
    success.value = '安全重启指令已提交，服务恢复后页面会自动刷新。'
    const reloadDelay = Math.max(6000, response.restartAfterMs + 5000)
    window.setTimeout(() => window.location.reload(), reloadDelay)
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else restartError.value = errorMessage(caught)
  } finally {
    restartBusy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>系统维护</h2>
      <p>查看 SQLite 状态并创建一致性备份</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
      <button v-if="canWrite" class="button primary" :disabled="busy" @click="createBackup">
        <Database />{{ busy ? '正在备份' : '立即备份' }}
      </button>
      <button
        v-if="canWrite"
        class="button danger"
        :disabled="busy || rooms.activeRooms > 0 || !restartAvailable"
        :title="rooms.activeRooms > 0 ? `当前仍有 ${rooms.activeRooms} 个房间，不能重启` : '仅在没有房间时允许安全重启'"
        @click="openRestart"
      >
        <Power />{{ rooms.activeRooms > 0 ? `安全重启 · 运行中 ${rooms.activeRooms}` : '安全重启' }}
      </button>
    </div>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <div v-if="success" class="notice success" style="margin-bottom: 12px">{{ success }}</div>
  <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
  <template v-else>
    <section class="stats-grid" style="grid-template-columns: repeat(4, minmax(0, 1fr))">
      <article class="stat-card">
        <div class="stat-card-top"><span>主数据库</span><span class="stat-icon"><Database /></span></div>
        <strong>{{ fileSize(database.size) }}</strong>
        <small>SQLite 主文件</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>WAL 日志</span><span class="stat-icon"><HardDrive /></span></div>
        <strong>{{ fileSize(database.walSize) }}</strong>
        <small>当前写入日志</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>管理员</span><span class="stat-icon"><ShieldCheck /></span></div>
        <strong>{{ adminCount }}</strong>
        <small>全部为超级管理员</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>完整性检查</span><span class="stat-icon"><ShieldCheck /></span></div>
        <strong>{{ database.integrity ? '正常' : '异常' }}</strong>
        <small>SQLite quick_check</small>
      </article>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h3>数据库备份</h3>
        <span class="faint">{{ backups.length }} 个文件</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>文件名</th><th>大小</th><th>创建时间</th></tr></thead>
          <tbody>
            <tr v-for="backup in backups" :key="backup.name">
              <td class="mono">{{ backup.name }}</td>
              <td class="num">{{ fileSize(backup.size) }}</td>
              <td class="muted">{{ dateTime(backup.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!backups.length" class="empty-state">暂无备份</div>
    </section>
  </template>

  <div v-if="restartOpen" class="modal-backdrop" @click.self="restartOpen = false">
    <form class="modal" @submit.prevent="restartServer">
      <div class="modal-head">
        <h3>安全重启服务端</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="restartOpen = false"><X /></button>
      </div>
      <div class="modal-body">
        <div class="risk-note">
          服务端会重新加载当前已发布内容。重启期间多人房间会短暂断开，因此只有所有房间都已清空时才允许执行。
        </div>
        <div class="detail-stat" style="margin-top: 12px">
          <span>当前房间</span>
          <strong>{{ rooms.activeRooms }}</strong>
        </div>
        <div class="field" style="margin-top: 12px">
          <label for="restart-reason">操作原因</label>
          <textarea id="restart-reason" v-model="restartReason" maxlength="500" placeholder="说明本次重启用途"></textarea>
        </div>
        <div v-if="restartError" class="notice error" style="margin-top: 10px">{{ restartError }}</div>
        <div class="form-actions">
          <button class="button" type="button" @click="restartOpen = false">取消</button>
          <button class="button danger" type="submit" :disabled="restartBusy">
            <Power />{{ restartBusy ? '正在提交' : '确认安全重启' }}
          </button>
        </div>
      </div>
    </form>
  </div>
</template>
