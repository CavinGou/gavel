<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight, BookOpenText, Coins, Gavel, Warehouse } from '@lucide/vue'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { useMultiplayerStore } from '../stores/multiplayerStore'
import MultiplayerRecordCard from '../components/MultiplayerRecordCard.vue'
import AccountCard from '../components/AccountCard.vue'
import { formatMoney } from '../utils/format'
import { homeBgUrl } from '../data/officialArt'

const player = useRealPlayerStore()
const multiplayer = useMultiplayerStore()

const stats = computed(
  () => multiplayer.profile?.stats ?? { games: 0, wins: 0, totalProfit: 0, bestProfit: 0 },
)
const bookCount = computed(() => Object.keys(player.collectionBook).length)
const inventoryCount = computed(() => player.inventory.length)
const exhibitionCount = computed(() => player.exhibition.length)
</script>

<template>
  <div class="fadein hud-page home-page">
    <div class="home-layout">
      <div class="home-column">
        <section class="home-launch">
          <RouterLink
            class="launch-main"
            to="/rooms"
            :style="{ backgroundImage: `linear-gradient(90deg, rgba(8,8,10,.92), rgba(8,8,10,.28)), url(${homeBgUrl()})` }"
          >
            <span class="launch-icon"><Gavel /></span>
            <span class="launch-copy">
              <b>开始竞拍</b>
              <small>3 个会场 · 4 人房</small>
            </span>
            <ArrowUpRight />
          </RouterLink>
          <div class="launch-split">
            <RouterLink class="launch-mini" to="/book">
              <BookOpenText />
              <span>图鉴</span>
              <b>{{ bookCount }}</b>
            </RouterLink>
            <RouterLink class="launch-mini" to="/warehouse">
              <Warehouse />
              <span>仓库</span>
              <b>{{ inventoryCount }}</b>
            </RouterLink>
          </div>
        </section>

        <section class="hud-panel home-assets">
          <div class="hud-panel-head">资产</div>
          <div class="home-assets-body">
            <div class="balance-main">
              <div>
                <span>可用金贝铢</span>
                <b>{{ formatMoney(player.currency) }}</b>
              </div>
              <Coins />
            </div>
            <div class="asset-grid">
              <div>
                <span>累计盈亏</span>
                <b :class="stats.totalProfit >= 0 ? 'pos' : 'neg'">{{ formatMoney(stats.totalProfit) }}</b>
              </div>
              <div>
                <span>胜场</span>
                <b>{{ stats.wins }} / {{ stats.games }}</b>
              </div>
              <div>
                <span>单次最高</span>
                <b>{{ formatMoney(stats.bestProfit) }}</b>
              </div>
              <div>
                <span>图鉴 / 展柜</span>
                <b>{{ bookCount }} / {{ exhibitionCount }}</b>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="home-column home-column-info">
        <AccountCard />
        <MultiplayerRecordCard />
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-page {
  overflow: auto;
}

.home-layout {
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}

.home-column {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.home-launch {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.launch-main {
  flex: 1;
  min-height: 112px;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  padding: 18px;
  border: 1px solid var(--line-gold);
  border-radius: var(--radius);
  background-position: center;
  background-size: cover;
  overflow: hidden;
  transition: border-color 0.16s ease, filter 0.16s ease;
}

.launch-main:hover {
  border-color: rgba(228, 179, 101, 0.65);
  filter: brightness(1.08);
}

.launch-icon {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line-gold);
  border-radius: 50%;
  color: var(--gold-2);
  background: rgba(8, 8, 10, 0.68);
}

.launch-icon svg {
  width: 20px;
  height: 20px;
  stroke-width: 1.6;
}

.launch-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.launch-copy b {
  color: var(--text);
  font-family: var(--serif);
  font-size: 22px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.launch-copy small {
  color: var(--text-dim);
  font-size: 10px;
}

.launch-main > svg {
  width: 18px;
  height: 18px;
  color: var(--gold);
  stroke-width: 1.5;
}

.launch-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.launch-mini {
  min-height: 45px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.02);
  color: var(--text-dim);
  transition: border-color 0.16s ease, background 0.16s ease;
}

.launch-mini:hover {
  border-color: var(--line-gold);
  background: rgba(228, 179, 101, 0.045);
  color: var(--text);
}

.launch-mini svg {
  width: 15px;
  height: 15px;
  color: var(--gold);
  stroke-width: 1.6;
}

.launch-mini span {
  font-size: 11px;
  font-weight: 650;
}

.launch-mini b {
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 11px;
}

.home-assets {
  flex: 0 0 auto;
}

.home-assets-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 12px;
  padding: 14px;
}

.balance-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.balance-main div {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.balance-main span {
  color: var(--text-faint);
  font-size: 9px;
}

.balance-main b {
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: clamp(25px, 3vw, 36px);
  font-weight: 700;
  letter-spacing: -0.03em;
}

.balance-main svg {
  width: 20px;
  height: 20px;
  color: var(--gold);
  stroke-width: 1.5;
}

.asset-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.asset-grid > div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.018);
}

.asset-grid span {
  color: var(--text-faint);
  font-size: 8px;
}

.asset-grid b {
  overflow: hidden;
  color: var(--text);
  font-family: var(--mono);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home-column-info > :deep(*) {
  min-height: 0;
}

.home-column-info :deep(.account-card) {
  flex: 0 0 auto;
}

.home-column-info :deep(.multiplayer-record-card) {
  flex: 1;
  min-height: 0;
}

@media (max-width: 760px) and (orientation: portrait) {
  .home-layout {
    height: auto;
    grid-template-columns: minmax(0, 1fr);
  }

  .home-column-info :deep(.multiplayer-record-card) {
    min-height: 260px;
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .home-layout {
    gap: 6px;
  }

  .home-column {
    gap: 6px;
  }

  .home-launch {
    gap: 5px;
  }

  .launch-main {
    min-height: 62px;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    gap: 9px;
    padding: 9px 11px;
  }

  .launch-icon {
    width: 32px;
    height: 32px;
  }

  .launch-icon svg {
    width: 16px;
    height: 16px;
  }

  .launch-copy b {
    font-size: 16px;
  }

  .launch-copy small {
    font-size: 8px;
  }

  .launch-mini {
    min-height: 30px;
    padding: 5px 8px;
  }

  .home-assets-body {
    gap: 6px;
    padding: 8px 10px;
  }

  .balance-main {
    padding-bottom: 6px;
  }

  .balance-main b {
    font-size: 23px;
  }

  .asset-grid {
    gap: 4px;
  }

  .asset-grid > div {
    padding: 6px 8px;
  }

  .asset-grid b {
    font-size: 10px;
  }
}
</style>
