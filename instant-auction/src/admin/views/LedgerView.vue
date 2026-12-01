<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowDownRight, ArrowUpRight, Coins, RefreshCw, Search } from '@lucide/vue'
import { adminApi, errorMessage, isUnauthorized, type LedgerEntry } from '../api'
import { compactNumber, dateTime, money } from '../format'

const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const query = ref('')
const kind = ref('')
const total = ref(0)
const entries = ref<LedgerEntry[]>([])
const summary = ref({ netCurrency: 0, positiveCurrency: 0, negativeCurrency: 0 })

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getGlobalLedger(query.value.trim(), kind.value)
    entries.value = response.items
    total.value = response.total
    summary.value = response.summary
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
      <h2>全局资产流水</h2>
      <p>查询全服余额、成交、云仓和后台修正记录</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
    </div>
  </div>

  <section class="stats-grid" style="grid-template-columns: repeat(3, minmax(0, 1fr))">
    <article class="stat-card">
      <div class="stat-card-top"><span>筛选后净变化</span><span class="stat-icon"><Coins /></span></div>
      <strong>{{ compactNumber(summary.netCurrency) }}</strong>
      <small>{{ money(summary.netCurrency) }} 金贝铢</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>累计增加</span><span class="stat-icon"><ArrowUpRight /></span></div>
      <strong>{{ compactNumber(summary.positiveCurrency) }}</strong>
      <small>{{ money(summary.positiveCurrency) }} 金贝铢</small>
    </article>
    <article class="stat-card">
      <div class="stat-card-top"><span>累计扣减</span><span class="stat-icon"><ArrowDownRight /></span></div>
      <strong>{{ compactNumber(summary.negativeCurrency) }}</strong>
      <small>{{ money(summary.negativeCurrency) }} 金贝铢</small>
    </article>
  </section>

  <div class="toolbar">
    <div class="search-field">
      <Search />
      <input v-model="query" placeholder="玩家、藏品、原因、请求 ID 或来源 ID" @keyup.enter="load" />
    </div>
    <select v-model="kind" style="width: 220px" @change="load">
      <option value="">全部流水类型</option>
      <option value="admin_balance_adjustment">后台余额调整</option>
      <option value="admin_item_grant">后台发放藏品</option>
      <option value="admin_item_remove">后台移除藏品</option>
      <option value="admin_compensation_mixed">后台混合补偿</option>
      <option value="settlement_winner_payment">成交扣款</option>
      <option value="settlement_dividend">亏差分红</option>
      <option value="settlement_item_grant">成交藏品入库</option>
      <option value="venue_entry_fee">入场费</option>
      <option value="instrument_group_purchase">仪器组购买</option>
      <option value="instrument_consumed">仪器消耗</option>
      <option value="warehouse_sync">云仓同步</option>
      <option value="client_currency_sync">客户端余额同步</option>
      <option value="opening_balance_snapshot">迁移初始快照</option>
    </select>
    <button class="button" @click="load">查询</button>
    <span class="faint">共 {{ total }} 条</span>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <section class="panel">
    <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
    <div v-else-if="entries.length" class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>玩家</th>
            <th>类型</th>
            <th>余额变化</th>
            <th>余额前后</th>
            <th>藏品</th>
            <th>原因</th>
            <th>操作者 / 来源</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="entry in entries" :key="entry.id">
            <td class="muted">{{ dateTime(entry.createdAt) }}</td>
            <td>
              <strong>{{ entry.playerName || '未知玩家' }}</strong>
              <div class="mono faint">{{ entry.playerId }}</div>
            </td>
            <td class="mono">{{ entry.kind }}</td>
            <td class="num" :class="entry.currencyDelta > 0 ? 'muted' : entry.currencyDelta < 0 ? 'faint' : ''">
              {{ entry.currencyDelta > 0 ? '+' : '' }}{{ money(entry.currencyDelta) }}
            </td>
            <td class="num">{{ money(entry.balanceBefore) }} → {{ money(entry.balanceAfter) }}</td>
            <td>
              <template v-if="entry.itemName">{{ entry.itemName }} × {{ entry.quantity }}</template>
              <span v-else class="faint">—</span>
            </td>
            <td class="truncate" style="max-width: 260px">{{ entry.reason || '—' }}</td>
            <td>
              {{ entry.operatorName || entry.operatorType }}
              <div class="mono faint">{{ entry.source }}{{ entry.sourceId ? ` / ${entry.sourceId}` : '' }}</div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="empty-state">没有匹配的资产流水</div>
  </section>
</template>
