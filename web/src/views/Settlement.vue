<script setup lang="ts">
// 结算（真实数据版）：结果 / 真实价值 / 盈亏 / 分红 + 藏品处置
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import ItemGrid from '../components/ItemGrid.vue'
import { QUALITY_META, canExhibitQuality, itemActualValue } from '../data/realConfig'
import { itemGridIconUrl } from '../data/itemIcons'
import { useRealAuctionStore } from '../stores/realAuctionStore'
import { formatMoney } from '../utils/format'
import type { PlacedItem } from '../types-game'

const router = useRouter()
const auction = useRealAuctionStore()

const outcome = computed(() => auction.outcome)
const settled = computed(() => auction.settled)

const sellFlags = ref<boolean[]>([])

/** 展示全部藏品：玩家获胜时 outcome.items 即全部藏品；机器人成交/流拍时取箱子全部藏品 */
const displayItems = computed<PlacedItem[]>(() => {
  const o = outcome.value
  if (!o) return []
  const source = o.items.length ? o.items : o.box.items
  return source.map((item) => ({
    uid: item.uid,
    def: item.def,
    x: item.x,
    y: item.y,
    knowledge: { quality: true, outline: true, category: true, full: true },
  }))
})

const rows = computed(() => outcome.value?.box.rows ?? 1)

const doubling = computed(() => outcome.value?.box.doubling ?? { purple: false, gold: false })

function itemValue(item: PlacedItem): number {
  return itemActualValue(item.def, doubling.value)
}

/** 可处置藏品（仅玩家获胜时才有） */
const disposables = computed<PlacedItem[]>(() => (outcome.value?.winnerIsPlayer ? displayItems.value : []))

function canExhibitItem(item: PlacedItem): boolean {
  return canExhibitQuality(item.def.quality)
}

function isSpecialRedItem(item: PlacedItem): boolean {
  return item.def.quality === 'red_special'
}

watch(
  () => disposables.value.length,
  (length) => {
    sellFlags.value = Array.from({ length }, () => true)
  },
  { immediate: true },
)

onMounted(() => {
  sellFlags.value = Array.from({ length: disposables.value.length }, () => true)
})

const sellTotal = computed(() =>
  disposables.value.reduce((sum, item, index) => sum + (sellFlags.value[index] ? itemValue(item) : 0), 0),
)
const exhibitCount = computed(
  () => disposables.value.filter((_, index) => !sellFlags.value[index]).length,
)

function toggle(index: number, sell: boolean): void {
  if (settled.value) return
  const next = [...sellFlags.value]
  next[index] = sell
  sellFlags.value = next
}

const bannerText = computed(() => {
  const o = outcome.value
  if (!o) return ''
  if (o.result === 'void') return '⚖️ 本场流拍 · 作废'
  if (o.winnerIsPlayer) return '🏆 你赢下了本场拍品'
  return `🎩 藏品被「${o.winnerName}」购得`
})

const bannerSub = computed(() => {
  const o = outcome.value
  if (!o) return ''
  if (o.result === 'void') return '无人出价或第 6 回合加赛仍然并列，本场无人获得藏品，入场费不予退还。'
  if (o.winnerIsPlayer) {
    return `你以 ${formatMoney(o.finalPrice ?? 0)} 金贝铢购得全部 ${o.box.items.length} 件藏品（含真实价值 ${formatMoney(o.realTotal)}）。`
  }
  return `买家「${o.winnerName}」以 ${formatMoney(o.finalPrice ?? 0)} 金贝铢成交，真实总价值 ${formatMoney(o.realTotal)}。`
})

const profitClass = computed(() => ((outcome.value?.playerProfit ?? 0) >= 0 ? 'pos' : 'neg'))

function confirm(): void {
  const o = outcome.value
  if (!o || settled.value) return
  const flags = o.winnerIsPlayer ? sellFlags.value : []
  auction.confirmSettlement(flags)
  router.push({ name: 'home' })
}

function goHome(): void {
  router.push({ name: 'home' })
}
</script>

<template>
  <div v-if="outcome" class="fadein hud-page settlement-page">
    <h1 class="page-title">结算</h1>
    <p class="page-sub">
      {{ auction.venue?.name ?? '' }} · {{ outcome.box.boxType }} · 共 {{ outcome.box.items.length }} 件藏品 / {{ outcome.box.totalCells }} 格
    </p>

    <!-- 结果横幅 -->
    <div class="card mb result-banner" :class="outcome.result === 'void' ? 'void' : outcome.winnerIsPlayer ? 'win' : 'lose'">
      <div class="big-amount">{{ bannerText }}</div>
      <div class="muted banner-sub">{{ bannerSub }}</div>
      <div v-if="settled" class="faint">本场已完成结算并写入存档。</div>
    </div>

    <!-- 关键数字 -->
    <div class="stat-grid mb">
      <div class="stat">
        <div class="label">真实总价值</div>
        <div class="value gold">{{ formatMoney(outcome.realTotal) }}</div>
      </div>
      <div class="stat">
        <div class="label">成交价</div>
        <div class="value">{{ outcome.finalPrice !== null ? formatMoney(outcome.finalPrice) : '—' }}</div>
      </div>
      <div class="stat">
        <div class="label">入场费（沉没）</div>
        <div class="value">{{ formatMoney(outcome.entryFee) }}</div>
      </div>
      <div class="stat">
        <div class="label">本场盈亏（含入场费）</div>
        <div class="value" :class="profitClass">{{ formatMoney(outcome.playerProfit) }}</div>
      </div>
    </div>

    <!-- 分红 -->
    <div v-if="outcome.dividend > 0" class="card mb dividend-card">
      <b>💰 亏损分红</b>
      <p class="muted dividend-text">
        买家本场亏损，作为其余玩家你获得亏损额 10% 的分红：<b class="pos">+{{ formatMoney(outcome.dividend) }}</b> 金贝铢。
      </p>
    </div>

    <!-- 真实箱子（只读，全部完整信息） -->
    <div class="card mb">
      <div class="section-head">
        <h3 style="margin: 0">本场藏品箱</h3>
        <span class="faint">10 列 × {{ rows }} 行 · 结算时全部信息已公开</span>
      </div>
      <div class="board-wrap">
        <ItemGrid :items="displayItems" :rows="rows" readonly :dark="outcome.box.specialRule === '天黑了'" />
      </div>
      <div v-if="outcome.box.specialRule || outcome.box.doubling.purple || outcome.box.doubling.gold || outcome.box.shining" class="rule-tags">
        <span v-if="outcome.box.specialRule" class="rule-tag">特殊规则：{{ outcome.box.specialRule }}</span>
        <span v-if="outcome.box.doubling.purple" class="rule-tag">紫翻倍</span>
        <span v-if="outcome.box.doubling.gold" class="rule-tag">金翻倍</span>
        <span v-if="outcome.box.shining" class="rule-tag">闪耀之心</span>
      </div>
    </div>

    <!-- 玩家获胜：逐件出售 / 入展 -->
    <div v-if="outcome.winnerIsPlayer" class="card mb">
      <div class="section-head">
        <h3 style="margin: 0">藏品处置</h3>
        <span class="faint">逐件选择：出售变现，或保留（红色藏品入展柜 / 其他放入仓库）</span>
      </div>

      <div class="dispose-list">
        <div
          v-for="(item, index) in disposables"
          :key="item.uid"
          class="dispose-row"
          :class="{ exhibit: !sellFlags[index] }"
        >
          <span class="q-dot" :style="{ background: QUALITY_META[item.def.quality]?.color }"></span>
          <img
            v-if="itemGridIconUrl(item.def.id)"
            class="dispose-icon"
            :src="itemGridIconUrl(item.def.id) ?? undefined"
            :alt="item.def.name"
            loading="lazy"
            draggable="false"
          />
          <div class="dispose-info">
            <div class="dispose-name">
              {{ item.def.name }}
              <span class="badge" :class="{ special: isSpecialRedItem(item) }" :style="{ background: QUALITY_META[item.def.quality]?.color, color: '#111' }">
                {{ QUALITY_META[item.def.quality]?.label }}
              </span>
              <span class="faint tiny">{{ item.def.category }} · {{ item.def.shape }}</span>
            </div>
            <div class="faint tiny">{{ sellFlags[index] ? '出售可得' : canExhibitItem(item) ? '放入展柜' : '放入仓库' }} · 价值 {{ formatMoney(itemValue(item)) }}</div>
          </div>
          <div class="dispose-actions">
            <button
              class="btn btn-xs"
              :class="{ 'btn-primary': sellFlags[index] }"
              :disabled="settled"
              @click="toggle(index, true)"
            >
              出售
            </button>
            <button
              class="btn btn-xs"
              :class="{ 'btn-gold': !sellFlags[index] }"
              :disabled="settled"
              @click="toggle(index, false)"
            >
              {{ canExhibitItem(item) ? '入展' : '入库存' }}
            </button>
          </div>
        </div>
      </div>

      <hr class="divider" />
      <div class="dispose-summary">
        <span class="muted">
          出售变现合计：<b class="gold">{{ formatMoney(sellTotal) }}</b>
          <span class="faint">（{{ disposables.length - exhibitCount }} 件）</span>
        </span>
        <span class="muted">
          保留（展柜/仓库）：<b>{{ exhibitCount }}</b> 件
        </span>
      </div>
    </div>

    <!-- 确认 -->
    <div class="card confirm-bar">
      <div class="confirm-text">
        <template v-if="outcome.winnerIsPlayer">确认后藏品将按上方选择处置：出售计入资产，入展进入展览柜。</template>
        <template v-else-if="outcome.result === 'void'">本场流拍，确认后仅记录战绩（入场费与分红按规则结算）。</template>
        <template v-else>本场由他人成交，确认后分红与战绩将写入存档。</template>
      </div>
      <div class="confirm-actions">
        <button class="btn btn-gold" :disabled="settled" @click="confirm">
          {{ settled ? '已结算' : '确认结算并返回主页' }}
        </button>
      </div>
    </div>
  </div>

  <div v-else class="fadein hud-page settlement-page">
    <h1 class="page-title">结算</h1>
    <div class="card empty-card">
      <div class="empty-icon">🃏</div>
      <h3 style="margin: 8px 0">暂无结算数据</h3>
      <p class="muted">可能已经完成结算，或页面被直接刷新。请回到主页开始新的对局。</p>
      <button class="btn btn-primary" @click="goHome">返回主页</button>
    </div>
  </div>
</template>

<style scoped>
.settlement-page {
  overflow-y: auto;
}

.settlement-page .dispose-list {
  max-height: 280px;
  overflow-y: auto;
}

.settlement-page .board-wrap {
  max-height: 340px;
  overflow: auto;
}

.result-banner {
  text-align: center;
  padding: 26px 18px;
}

.result-banner.win {
  border-color: rgba(70, 217, 160, 0.5);
  background: linear-gradient(180deg, rgba(70, 217, 160, 0.1), transparent);
}

.result-banner.lose {
  border-color: rgba(255, 95, 109, 0.4);
  background: linear-gradient(180deg, rgba(255, 95, 109, 0.08), transparent);
}

.result-banner.void {
  border-color: rgba(167, 162, 196, 0.4);
  background: linear-gradient(180deg, rgba(167, 162, 196, 0.08), transparent);
}

.banner-sub {
  font-size: 13px;
  margin-top: 6px;
  line-height: 1.6;
}

.dividend-card {
  border-color: rgba(240, 200, 103, 0.4);
  background: rgba(240, 200, 103, 0.06);
}

.dividend-text {
  font-size: 13px;
  margin: 6px 0 0;
  line-height: 1.6;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.board-wrap {
  display: flex;
  justify-content: center;
}

.rule-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  justify-content: center;
}

.rule-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(240, 200, 103, 0.1);
  border: 1px solid rgba(240, 200, 103, 0.35);
  color: var(--gold);
}

.dispose-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 2px;
}

.dispose-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-2);
  min-width: 0;
}

.dispose-icon {
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  object-fit: contain;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.45));
}

.dispose-row.exhibit {
  border-color: rgba(240, 200, 103, 0.45);
  background: rgba(240, 200, 103, 0.06);
}

.dispose-info {
  flex: 1;
  min-width: 0;
}

.dispose-name {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-weight: 600;
  font-size: 14px;
}

.dispose-actions {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
}

.btn-xs {
  padding: 6px 12px;
  font-size: 12px;
}

.tiny {
  font-size: 11px;
}

.dispose-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  font-size: 14px;
}

.confirm-bar {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.confirm-text {
  font-size: 13px;
  color: var(--text-dim);
  line-height: 1.6;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}

.notice {
  margin: 0;
  font-size: 13px;
  color: var(--text-dim);
}

.empty-card {
  text-align: center;
  padding: 40px 20px;
}

.empty-icon {
  font-size: 40px;
  line-height: 1;
}

.gold {
  color: var(--gold);
}

@media (max-width: 480px) {
  .dispose-row {
    flex-wrap: wrap;
  }
  .dispose-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
