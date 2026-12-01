<script setup lang="ts">
// 会场选择：选择会场后直接创建真人房间（不再走单人流程）
import { VENUES } from '../data/realConfig'
import { venueArtUrl } from '../data/officialArt'
import { formatMoney } from '../utils/format'
</script>

<template>
  <div class="fadein hud-page venue-page">
    <div class="hud-head">
      <div>
        <h1 class="page-title">选择拍卖场</h1>
        <p class="page-sub venue-sub">选择会场后直接创建房间；等待其他玩家加入并准备。</p>
      </div>
      <div class="venue-assets">
        选择会场 → 创建四人房间
      </div>
    </div>

    <div class="venue-grid">
      <div
        v-for="venue in VENUES"
        :key="venue.id"
        class="card venue-card"
      >
        <div
          class="venue-visual"
          :style="venueArtUrl(venue.id) ? { backgroundImage: `linear-gradient(180deg, rgba(0, 0, 0, 0.05) 35%, rgba(12, 12, 16, 0.92) 100%), url(${venueArtUrl(venue.id)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}"
        >
          <span class="venue-visual-kicker">AUCTION HOUSE</span>
          <span class="venue-visual-name">{{ venue.name }}</span>
        </div>
        <div class="venue-head">
          <div class="head-main">
            <h3 class="venue-name">{{ venue.name }}</h3>
            <span class="venue-tier">{{ venue.tier }}</span>
          </div>
        </div>

        <div class="venue-info">
          <div class="info-row">
            <span class="faint">箱子平均</span>
            <span class="info-value">{{ venue.avgItems.toFixed(1) }} 件 · {{ venue.avgCells.toFixed(1) }} 格</span>
          </div>
          <div class="info-row">
            <span class="faint">平均价值</span>
            <span class="info-value gold">{{ formatMoney(venue.avgValue) }}</span>
          </div>
          <div class="info-row">
            <span class="faint">常见箱型</span>
            <span class="info-value box-types">{{ venue.boxTypes.slice(0, 3).join(' / ') }}{{ venue.boxTypes.length > 3 ? ' 等' : '' }}</span>
          </div>
        </div>

        <div class="rule-hint">
          <span class="rule-icon">⚡</span>
          <span>{{ venue.specialRuleHint }}</span>
        </div>

        <RouterLink
          class="btn btn-block btn-primary venue-enter"
          :to="{ name: 'rooms', query: { venue: venue.id } }"
        >
          进入房间
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.venue-page .venue-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  align-items: stretch;
}

.venue-sub {
  margin: 2px 0 0;
  font-size: 12px;
}

.venue-assets {
  font-size: 13px;
  color: var(--text-dim);
  background: rgba(18, 17, 22, 0.85);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 7px 14px;
  white-space: nowrap;
}

.venue-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  border: 2px solid rgba(255, 159, 67, 0.7);
  padding: 10px;
  border-radius: 16px;
}

.venue-card.locked {
  border-color: var(--line);
  opacity: 0.75;
}

.venue-visual {
  position: relative;
  flex: 0 0 auto;
  height: clamp(90px, 26vh, 170px);
  margin-bottom: 10px;
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 12px;
  background:
    linear-gradient(180deg, rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.72)),
    linear-gradient(135deg, #3c4148 0%, #9aa0a6 55%, #d8d4cc 100%);
  border: 1px solid rgba(255, 255, 255, 0.18);
}

.venue-card:nth-child(2) .venue-visual {
  background:
    linear-gradient(180deg, rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.78)),
    linear-gradient(135deg, #2b2f36 0%, #5b6068 60%, #8d939a 100%);
}

.venue-card:nth-child(3) .venue-visual {
  background:
    linear-gradient(180deg, rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.82)),
    linear-gradient(135deg, #23262c 0%, #464a52 60%, #6e737a 100%);
}

.venue-visual.locked {
  filter: grayscale(0.7) brightness(0.6);
}

.venue-visual-kicker {
  position: absolute;
  top: 10px;
  left: 12px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 2px;
  color: rgba(255, 214, 160, 0.85);
}

.venue-visual-name {
  font-size: 20px;
  font-weight: 900;
  color: #fff;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
}

.venue-locked {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-6deg);
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 4px;
  color: rgba(255, 255, 255, 0.45);
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  padding: 2px 10px;
}

.venue-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.head-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.venue-card .venue-name {
  margin: 0;
  color: #fff;
  font-size: 17px;
  font-weight: 800;
}

.venue-tier {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 159, 67, 0.14);
  border: 1px solid rgba(255, 159, 67, 0.4);
  color: var(--orange);
  white-space: nowrap;
}

.lock-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 95, 109, 0.14);
  border: 1px solid rgba(255, 95, 109, 0.45);
  color: var(--red);
  white-space: nowrap;
}

.venue-info {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 13px;
  margin-top: 8px;
}

.info-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px dashed rgba(255, 255, 255, 0.08);
  padding-bottom: 4px;
}

.info-row:last-child {
  border-bottom: 0;
}

.info-value {
  text-align: right;
  min-width: 0;
  overflow-wrap: anywhere;
}

.box-types {
  font-size: 12px;
  color: var(--text-dim);
}

.rule-hint {
  display: flex;
  gap: 8px;
  margin-top: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(255, 159, 67, 0.08);
  border: 1px solid rgba(255, 159, 67, 0.24);
  color: var(--orange);
  font-size: 12px;
  line-height: 1.5;
}

.rule-icon {
  flex: 0 0 auto;
}

.venue-enter {
  margin-top: 10px;
  padding-top: 10px;
}

.venue-hint {
  flex: 0 0 auto;
  margin: 0;
  text-align: center;
  color: var(--text-faint);
  font-size: 12px;
}

.venue-hint.error {
  color: var(--red);
}

.gold {
  color: var(--gold);
}

@media (max-width: 900px) and (orientation: portrait) {
  .venue-page .venue-grid {
    grid-template-columns: 1fr;
  }
  .venue-visual {
    height: 120px;
  }
}

/* 手机横屏：三会场同排，压缩卡片高度 */
@media (orientation: landscape) and (max-height: 520px) {
  .venue-page .venue-grid {
    gap: 10px;
  }
  .venue-card {
    padding: 8px;
  }
  .venue-visual {
    height: 64px;
    padding: 8px;
    margin-bottom: 8px;
  }
  .venue-visual-name {
    font-size: 16px;
  }
  .venue-card .venue-name {
    font-size: 14px;
  }
  .venue-info {
    gap: 3px;
    font-size: 11.5px;
    margin-top: 4px;
  }
  .rule-hint {
    display: none;
  }
  .venue-enter {
    padding-top: 6px;
    margin-top: 6px;
  }
  .venue-hint {
    display: none;
  }
}
</style>
