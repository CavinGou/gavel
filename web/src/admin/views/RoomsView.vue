<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Clock3, RadioTower, RefreshCw, Users, X } from '@lucide/vue'
import AdminItemBoard from '../components/AdminItemBoard.vue'
import { adminApi, errorMessage, isUnauthorized, type RoomDetail, type RoomSummary } from '../api'
import { compactNumber, dateTime, money, relativeTime } from '../format'

const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const detailLoading = ref(false)
const error = ref('')
const rooms = ref<RoomSummary[]>([])
const stats = ref<Record<string, number>>({})
const selectedCode = ref('')
const detail = ref<RoomDetail | null>(null)
let timer = 0

function handleError(caught: unknown) {
  if (isUnauthorized(caught)) emit('unauthorized')
  else error.value = errorMessage(caught)
}

async function loadRooms(quiet = false) {
  if (!quiet) loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getRooms()
    rooms.value = response.items
    stats.value = { ...response.stats }
    if (selectedCode.value) {
      const exists = rooms.value.some((room) => room.code === selectedCode.value)
      if (!exists) {
        selectedCode.value = ''
        detail.value = null
      } else {
        detail.value = await adminApi.getRoom(selectedCode.value)
      }
    }
  } catch (caught) {
    handleError(caught)
  } finally {
    loading.value = false
  }
}

async function selectRoom(room: RoomSummary) {
  selectedCode.value = room.code
  detailLoading.value = true
  try {
    detail.value = await adminApi.getRoom(room.code)
  } catch (caught) {
    handleError(caught)
  } finally {
    detailLoading.value = false
  }
}

function closeDetail() {
  selectedCode.value = ''
  detail.value = null
}

onMounted(async () => {
  await loadRooms()
  timer = window.setInterval(() => void loadRooms(true), 10_000)
})

onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <div class="page-head">
    <div>
      <h2>对局监控</h2>
      <p>查看当前房间、席位、轮次、箱体和运行日志</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="loadRooms()"><RefreshCw />刷新</button>
    </div>
  </div>

  <section class="stats-grid" style="grid-template-columns: repeat(5, minmax(0, 1fr))">
    <article class="stat-card">
      <div class="stat-card-top"><span>房间总数</span><span class="stat-icon"><RadioTower /></span></div>
      <strong>{{ stats.activeRooms || 0 }}</strong><small>内存中的房间</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>等待中</span><span class="stat-icon"><Clock3 /></span></div>
      <strong>{{ stats.waitingRooms || 0 }}</strong><small>未开局</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>进行中</span><span class="stat-icon"><RadioTower /></span></div>
      <strong>{{ stats.playingRooms || 0 }}</strong><small>正在竞拍</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>已结算</span><span class="stat-icon"><Clock3 /></span></div>
      <strong>{{ stats.finishedRooms || 0 }}</strong><small>等待返回房间</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>在线玩家</span><span class="stat-icon"><Users /></span></div>
      <strong>{{ stats.connectedPlayers || 0 }}</strong><small>连接中的真人</small>
    </article>
  </section>

  <div v-if="error" class="notice error">{{ error }}</div>

  <div class="split-layout">
    <section>
      <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
      <div v-else-if="rooms.length" class="room-grid">
        <article
          v-for="room in rooms"
          :key="room.code"
          class="room-card"
          :class="{ active: selectedCode === room.code }"
          @click="selectRoom(room)"
        >
          <div class="room-card-head">
            <div>
              <h3>{{ room.code }}</h3>
              <p>{{ room.venueName }} · {{ room.hostName || '无房主' }}</p>
            </div>
            <span class="status-pill" :class="room.status">{{ room.status }}</span>
          </div>
          <div class="room-metrics">
            <div><span>阶段</span><strong>{{ room.phase }}</strong></div>
            <div><span>回合</span><strong>{{ room.round }}</strong></div>
            <div><span>在线/席位</span><strong>{{ room.connectedHumans }}/{{ room.humans }}</strong></div>
          </div>
          <p style="margin-top: 9px">更新于 {{ relativeTime(room.updatedAt) }}</p>
        </article>
      </div>
      <div v-else class="panel empty-state">当前没有房间</div>
    </section>

    <aside v-if="selectedCode" class="panel drawer-panel">
      <div v-if="detailLoading" class="loading-state"><div class="spinner"></div></div>
      <template v-else-if="detail">
        <div class="drawer-head">
          <div>
            <h3>{{ detail.code }}</h3>
            <p>{{ detail.venueName }} · {{ detail.status }} / {{ detail.phase }}</p>
          </div>
          <button class="icon-button" title="关闭详情" aria-label="关闭详情" @click="closeDetail"><X /></button>
        </div>
        <div class="drawer-body">
          <div class="detail-stats">
            <div class="detail-stat"><span>轮次</span><strong>{{ detail.round }}</strong></div>
            <div class="detail-stat"><span>箱体</span><strong>{{ detail.boxType || '未生成' }}</strong></div>
            <div class="detail-stat"><span>藏品</span><strong>{{ detail.boxItemCount }} 件</strong></div>
            <div class="detail-stat"><span>真实价值</span><strong>{{ compactNumber(detail.realTotal) }}</strong></div>
          </div>

          <div class="notice">
            结束时间 {{ detail.deadline ? dateTime(detail.deadline) : '未设置' }} · 特殊规则
            {{ detail.specialRule || '无' }} · 紫翻倍 {{ detail.doubling.purple ? '是' : '否' }} · 金翻倍
            {{ detail.doubling.gold ? '是' : '否' }}
          </div>

          <table class="data-table" style="margin-top: 10px">
            <thead><tr><th>席位</th><th>角色</th><th>仪器组</th><th>上轮出价</th></tr></thead>
            <tbody>
              <tr v-for="seat in detail.seats" :key="seat.id">
                <td>
                  <strong>{{ seat.name }}</strong>
                  <div class="faint">{{ seat.isAI ? 'AI' : seat.connected ? '在线' : '离线' }}{{ seat.isHost ? ' · 房主' : '' }}</div>
                </td>
                <td>{{ seat.characterName || '未选择' }}</td>
                <td>{{ seat.instrumentGroup || '无' }}</td>
                <td class="num">{{ money(seat.lastBid) }}</td>
              </tr>
            </tbody>
          </table>

          <div class="admin-room-board-wrap">
            <AdminItemBoard
              v-if="detail.items.length"
              :items="detail.items"
              :cols="10"
              :rows="25"
              max-width="420px"
            />
            <div v-else class="admin-visual-empty">箱体尚未生成</div>
          </div>

          <div class="panel-head" style="padding-left: 0; padding-right: 0; margin-top: 8px">
            <h3>运行日志</h3>
          </div>
          <div class="log-list">
            <div v-for="(line, index) in detail.logs" :key="index">{{ line }}</div>
          </div>
        </div>
      </template>
    </aside>
  </div>
</template>
