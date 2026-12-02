<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { History, Trophy } from '@lucide/vue'
import { useMultiplayerStore } from '../stores/multiplayerStore'
import { formatMoney } from '../utils/format'

const multiplayer = useMultiplayerStore()

const stats = computed(
  () => multiplayer.profile?.stats ?? { games: 0, wins: 0, totalProfit: 0, bestProfit: 0 },
)
const recentRecords = computed(() => (multiplayer.profile?.history ?? []).slice(0, 3))

onMounted(() => {
  void multiplayer.refreshProfile()
})

function profitClass(value: number): string {
  if (value > 0) return 'pos'
  if (value < 0) return 'neg'
  return 'faint'
}

function recordResultLabel(record: (typeof recentRecords.value)[number]): string {
  if (record.isWinner) return '成交 · 你购得'
  if (record.finalPrice === null) return '流拍'
  return '被他人购得'
}

function formatRecordTime(timestamp: number): string {
  const date = new Date(timestamp || Date.now())
  return `${date.getMonth() + 1}-${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
</script>

<template>
  <section class="hud-panel multiplayer-record-card">
    <div class="record-head">
      <h3>竞拍记录</h3>
      <span class="record-icon"><History /></span>
    </div>

    <div class="record-stats">
      <div class="record-stat">
        <span>场次</span>
        <strong>{{ stats.games }}</strong>
      </div>
      <div class="record-stat">
        <span>胜场</span>
        <strong>{{ stats.wins }}</strong>
      </div>
      <div class="record-stat wide">
        <span>累计盈亏</span>
        <strong :class="profitClass(stats.totalProfit)">{{ formatMoney(stats.totalProfit) }}</strong>
      </div>
      <div class="record-stat wide">
        <span>最高单场</span>
        <strong :class="profitClass(stats.bestProfit)">{{ formatMoney(stats.bestProfit) }}</strong>
      </div>
    </div>

    <div class="record-list-head">
      <span>最近场次</span>
      <span>{{ recentRecords.length }} / 3</span>
    </div>
    <div v-if="recentRecords.length === 0" class="record-empty">
      <Trophy />
      <span>{{ multiplayer.profile ? '第一场竞拍，等你落槌。' : '正在读取记录...' }}</span>
    </div>
    <div v-else class="record-list">
      <div v-for="record in recentRecords" :key="record.settlementId" class="record-row">
        <div class="record-main">
          <b class="record-room">{{ record.roomCode }}</b>
          <span class="record-meta">{{ record.venueName }} · {{ record.boxType || '未知箱型' }} · {{ record.items.length }} 件 · {{ formatRecordTime(record.finishedAt) }}</span>
          <span class="record-result" :class="{ winner: record.isWinner }">{{ recordResultLabel(record) }}</span>
        </div>
        <span class="record-profit" :class="profitClass(record.profit)">{{ formatMoney(record.profit) }}</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.multiplayer-record-card {
  margin-top: 0;
  padding: 15px;
  background:
    linear-gradient(145deg, rgba(126, 166, 200, 0.06), transparent 46%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.97), rgba(10, 10, 13, 0.99));
}

.record-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.record-head h3 {
  margin: 0;
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.record-icon {
  width: 31px;
  height: 31px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--text-faint);
}

.record-icon svg {
  width: 13px;
  height: 13px;
}

.record-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-top: 10px;
}

.record-stat {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.018);
}

.record-stat span {
  display: block;
  color: var(--text-faint);
  font-size: 8px;
  letter-spacing: 0.06em;
}

.record-stat strong {
  display: block;
  overflow: hidden;
  margin-top: 4px;
  color: var(--text);
  font-family: var(--mono);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.record-list-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
  letter-spacing: 0.12em;
}

.record-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 6px;
  overflow-y: auto;
}

.record-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.018);
}

.record-main {
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 7px;
}

.record-room {
  color: var(--gold);
  font-family: var(--mono);
  font-size: 10px;
}

.record-meta,
.record-result {
  color: var(--text-faint);
  font-size: 8px;
}

.record-result.winner {
  color: var(--gold);
}

.record-profit {
  flex: 0 0 auto;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 800;
}

.record-empty {
  flex: 1;
  min-height: 80px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-faint);
  font-size: 10px;
}

.record-empty svg {
  width: 22px;
  height: 22px;
  stroke-width: 1.2;
  color: rgba(228, 179, 101, 0.45);
}

@media (orientation: landscape) and (max-height: 520px) {
  .multiplayer-record-card {
    padding: 10px;
  }

  .record-head {
    padding-bottom: 7px;
  }

  .record-head h3 {
    font-size: 15px;
  }

  .record-stats {
    margin-top: 6px;
  }

  .record-stat {
    padding: 6px 8px;
  }

  .record-list-head {
    margin-top: 7px;
  }

  .record-row {
    padding: 5px 6px;
  }
}
</style>
