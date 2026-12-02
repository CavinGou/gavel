<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshCw, Search, X } from '@lucide/vue'
import AdminItemBoard from '../components/AdminItemBoard.vue'
import { adminApi, errorMessage, isUnauthorized, type SettlementGame } from '../api'
import { dateTime, money } from '../format'

const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const query = ref('')
const total = ref(0)
const records = ref<SettlementGame[]>([])
const selected = ref<SettlementGame | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getSettlements(query.value.trim())
    records.value = response.items
    total.value = response.total
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

function closeDetail() {
  selected.value = null
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>结算查询</h2>
      <p>按对局查询历史成交，详情展示每位玩家的盈亏与成交藏品格子</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
    </div>
  </div>

  <div class="toolbar">
    <div class="search-field">
      <Search />
      <input v-model="query" placeholder="结算 ID、房间码、会场、箱型或玩家昵称" @keyup.enter="load" />
    </div>
    <button class="button" @click="load">查询</button>
    <span class="faint">共 {{ total }} 局</span>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>

  <div class="split-layout">
    <section class="panel">
      <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
      <div v-else-if="records.length" class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>对局</th>
              <th>会场</th>
              <th>成交者</th>
              <th>参与人数</th>
              <th>成交价</th>
              <th>真实价值</th>
              <th>成交者盈亏</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="record in records"
              :key="record.settlementId"
              class="clickable"
              @click="selected = record"
            >
              <td>
                <strong>{{ record.roomCode }}</strong>
                <div class="mono faint">{{ record.settlementId }}</div>
              </td>
              <td>{{ record.venueName }}<div class="faint">{{ record.boxType || '未知箱型' }}</div></td>
              <td>{{ record.winnerName || '流拍' }}</td>
              <td class="num">{{ record.participantCount }}</td>
              <td class="num">{{ money(record.finalPrice) }}</td>
              <td class="num">{{ money(record.realTotal) }}</td>
              <td
                class="num"
                :class="{ positive: (record.winnerProfit ?? 0) > 0, negative: (record.winnerProfit ?? 0) < 0 }"
              >
                {{ record.winnerProfit === null ? '—' : money(record.winnerProfit) }}
              </td>
              <td class="muted">{{ dateTime(record.finishedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty-state">没有匹配的对局结算</div>
    </section>

    <aside v-if="selected" class="panel drawer-panel">
      <div class="drawer-head">
        <div>
          <h3>{{ selected.roomCode }}</h3>
          <p class="mono">{{ selected.settlementId }}</p>
        </div>
        <button class="icon-button" title="关闭详情" aria-label="关闭详情" @click="closeDetail"><X /></button>
      </div>
      <div class="drawer-body">
        <div class="detail-stats">
          <div class="detail-stat"><span>成交者</span><strong>{{ selected.winnerName || '流拍' }}</strong></div>
          <div class="detail-stat"><span>参与人数</span><strong>{{ selected.participantCount }}</strong></div>
          <div class="detail-stat"><span>成交价</span><strong>{{ money(selected.finalPrice) }}</strong></div>
          <div class="detail-stat"><span>真实价值</span><strong>{{ money(selected.realTotal) }}</strong></div>
          <div class="detail-stat">
            <span>成交者盈亏</span>
            <strong :class="{ positive: (selected.winnerProfit ?? 0) > 0, negative: (selected.winnerProfit ?? 0) < 0 }">
              {{ selected.winnerProfit === null ? '—' : money(selected.winnerProfit) }}
            </strong>
          </div>
          <div class="detail-stat"><span>结束时间</span><strong>{{ dateTime(selected.finishedAt) }}</strong></div>
        </div>

        <div class="notice">
          {{ selected.venueName }} · {{ selected.boxType || '未知箱型' }} · 第 {{ selected.round }} 回合
        </div>

        <div class="panel-head" style="padding-left: 0; padding-right: 0; margin-top: 12px">
          <h3>玩家盈亏</h3>
          <span class="faint">{{ selected.participants.length }} 人</span>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>玩家</th><th>身份</th><th>盈亏</th><th>分红</th></tr>
          </thead>
          <tbody>
            <tr v-for="participant in selected.participants" :key="participant.playerId">
              <td>
                <strong>{{ participant.playerName }}</strong>
                <div class="mono faint">{{ participant.playerId }}</div>
              </td>
              <td>{{ participant.isWinner ? '成交者' : '参与者' }}</td>
              <td
                class="num"
                :class="{ positive: participant.profit > 0, negative: participant.profit < 0 }"
              >
                {{ money(participant.profit) }}
              </td>
              <td class="num">{{ money(participant.dividend) }}</td>
            </tr>
          </tbody>
        </table>

        <div class="panel-head" style="padding-left: 0; padding-right: 0; margin-top: 14px">
          <h3>成交藏品</h3>
          <span class="faint">{{ selected.items.length }} 件</span>
        </div>
        <div class="admin-room-board-wrap">
          <AdminItemBoard
            v-if="selected.items.length"
            :items="selected.items"
            :cols="selected.grid.cols"
            :rows="selected.grid.rows"
            max-width="420px"
          />
          <div v-else class="admin-visual-empty">该局未记录成交藏品</div>
        </div>
      </div>
    </aside>
  </div>
</template>
