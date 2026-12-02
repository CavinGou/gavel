<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  Boxes,
  Coins,
  Gamepad2,
  RadioTower,
  ReceiptText,
  UserPlus,
  Users,
  WalletCards,
} from '@lucide/vue'
import { adminApi, errorMessage, isUnauthorized, type AuditEntry, type SettlementGame } from '../api'
import { compactNumber, dateTime, money, relativeTime } from '../format'

const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const counts = ref<Record<string, number>>({})
const settlements = ref<SettlementGame[]>([])
const audit = ref<AuditEntry[]>([])

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getDashboard()
    counts.value = { ...response.counts }
    settlements.value = response.recentSettlements
    audit.value = response.recentAudit
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>运营概览</h2>
      <p>账号、资产、对局与后台操作摘要</p>
    </div>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <div v-else-if="loading" class="loading-state"><div class="spinner"></div></div>
  <template v-else>
    <section class="stats-grid">
      <article class="stat-card">
        <div class="stat-card-top"><span>玩家档案</span><span class="stat-icon"><Users /></span></div>
        <strong>{{ compactNumber(counts.players) }}</strong>
        <small>{{ money(counts.accounts) }} 个账号 · 24h 新增 {{ counts.newPlayers24h || 0 }}</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>全服余额</span><span class="stat-icon"><Coins /></span></div>
        <strong>{{ compactNumber(counts.totalCurrency) }}</strong>
        <small>金贝铢总额</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>云仓资产</span><span class="stat-icon"><Boxes /></span></div>
        <strong>{{ compactNumber(counts.inventoryItems) }}</strong>
        <small>库存 {{ money(counts.inventoryItems) }} 件 · 展柜 {{ counts.exhibitionItems || 0 }} 件</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>仓库估值</span><span class="stat-icon"><WalletCards /></span></div>
        <strong>{{ compactNumber(counts.warehouseValue) }}</strong>
        <small>按藏品基础估价汇总</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>活跃对局</span><span class="stat-icon"><RadioTower /></span></div>
        <strong>{{ counts.activeRooms || 0 }}</strong>
        <small>进行中 {{ counts.playingRooms || 0 }} · 在线 {{ counts.connectedPlayers || 0 }}</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>24h 对局结算</span><span class="stat-icon"><ReceiptText /></span></div>
        <strong>{{ counts.settlements24h || 0 }}</strong>
        <small>按对局去重</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>藏品库存</span><span class="stat-icon"><Gamepad2 /></span></div>
        <strong>{{ counts.inventoryItems || 0 }}</strong>
        <small>不含展柜中的 {{ counts.exhibitionItems || 0 }} 件</small>
      </article>
      <article class="stat-card">
        <div class="stat-card-top"><span>新增玩家</span><span class="stat-icon"><UserPlus /></span></div>
        <strong>{{ counts.newPlayers24h || 0 }}</strong>
        <small>最近 24 小时建档</small>
      </article>
    </section>

    <section class="dashboard-grid">
      <article class="panel">
        <div class="panel-head">
          <h3>最近对局结算</h3>
          <span class="faint">按完成时间倒序</span>
        </div>
        <div v-if="settlements.length" class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>房间</th>
                <th>成交者</th>
                <th>参与</th>
                <th>成交价</th>
                <th>真实价值</th>
                <th>成交者盈亏</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="record in settlements" :key="record.settlementId">
                <td class="mono">{{ record.roomCode }}</td>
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
                <td class="muted">{{ relativeTime(record.finishedAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="empty-state">暂无结算记录</div>
      </article>

      <article class="panel">
        <div class="panel-head">
          <h3>最近管理操作</h3>
          <span class="faint">完整记录见操作审计</span>
        </div>
        <div v-if="audit.length" class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>操作人</th>
                <th>动作</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in audit" :key="entry.id">
                <td>{{ entry.adminName || '系统' }}</td>
                <td class="mono">{{ entry.action }}</td>
                <td class="muted">{{ dateTime(entry.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="empty-state">暂无管理操作</div>
      </article>
    </section>
  </template>
</template>
