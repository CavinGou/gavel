<script setup lang="ts">
// 局前准备（真实数据版）：9 角色单选 + 17 仪器组（购买/携带）→ 开始竞拍
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CHARACTERS, INSTRUMENT_GROUPS, REAL_VENUES, VENUE_KEYS, getInstrumentByName,
} from '../data/realConfig'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { useRealAuctionStore } from '../stores/realAuctionStore'
import { characterAvatarUrl, instrumentIconUrlByName } from '../data/officialArt'
import { formatMoney } from '../utils/format'
import type { VenueKey } from '../types-game'

const route = useRoute()
const router = useRouter()
const player = useRealPlayerStore()
const auction = useRealAuctionStore()

const venueId = computed<VenueKey>(() => {
  const raw = typeof route.query.venue === 'string' ? route.query.venue : ''
  return (VENUE_KEYS as string[]).includes(raw) ? (raw as VenueKey) : 'shell'
})
const venue = computed(() => REAL_VENUES[venueId.value])

const characters = CHARACTERS
const groups = INSTRUMENT_GROUPS

/* ---------------- 角色单选 ---------------- */
const remembered = player.player.lastCharacterIndex
const validRemembered = characters.some((character) => character.index === remembered)
const characterIndex = ref<number>(validRemembered ? (remembered as number) : characters[0]?.index ?? 1)
const selectedCharacter = computed(() => characters.find((character) => character.index === characterIndex.value) ?? null)

/* ---------------- 仪器组选择 ---------------- */
const ownedGroupNames = computed(() => new Set(player.player.ownedInstrumentGroups))
function isOwned(name: string): boolean {
  return ownedGroupNames.value.has(name)
}

const initialGroup = (() => {
  const owned = groups.find((group) => player.player.ownedInstrumentGroups.includes(group.name))
  return owned?.name ?? groups[0]?.name ?? ''
})()
const selectedGroupName = ref<string>(initialGroup)
const selectedGroup = computed(() => groups.find((group) => group.name === selectedGroupName.value) ?? null)

const notice = ref('')
const noticeKind = ref<'info' | 'ok' | 'error'>('info')

function setNotice(text: string, kind: 'info' | 'ok' | 'error' = 'info'): void {
  notice.value = text
  noticeKind.value = kind
}

const instrumentEffect = (name: string): string => getInstrumentByName(name)?.effect ?? ''

function selectGroup(group: { name: string; price: number }): void {
  if (!isOwned(group.name)) {
    setNotice(`「${group.name}」尚未拥有，请先购买。`, 'info')
    return
  }
  selectedGroupName.value = group.name
  setNotice(`已选择仪器组「${group.name}」。`, 'info')
}

function buyGroup(group: { name: string; price: number }): void {
  if (isOwned(group.name)) return
  if (player.currency < group.price) {
    setNotice(`金贝铢不足，购买「${group.name}」需要 ${formatMoney(group.price)}。`, 'error')
    return
  }
  const ok = player.buyInstrumentGroup(group.name)
  if (!ok) {
    setNotice(`购买「${group.name}」失败。`, 'error')
    return
  }
  selectedGroupName.value = group.name
  setNotice(`已购买并选中仪器组「${group.name}」，花费 ${formatMoney(group.price)}。`, 'ok')
}

/* ---------------- 开始竞拍 ---------------- */
function start(): void {
  const character = selectedCharacter.value
  if (!character) {
    setNotice('请选择一个角色。', 'error')
    return
  }
  if (!selectedGroupName.value || !isOwned(selectedGroupName.value)) {
    setNotice('请选择一组已拥有的仪器组。', 'error')
    return
  }
  auction.clearError()
  let ok = false
  try {
    ok = auction.startGame(venueId.value, character.index, selectedGroupName.value)
  } catch (error) {
    setNotice(`开局失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    return
  }
  if (!ok) {
    setNotice(auction.error || '开局失败，请重试。', 'error')
    return
  }
  player.rememberCharacter(character.index)
  router.push({ name: 'bidding' })
}
</script>

<template>
  <div class="fadein hud-page prep-page">
    <div class="hud-head">
      <div class="prep-title-block">
        <h1 class="page-title">局前准备</h1>
        <p class="page-sub">
          {{ venue.name }} · 选择一名竞拍帮手与一组仪器；入场费已支付，开始后生成真实数据藏品箱。
        </p>
      </div>
      <div class="prep-head-side">
        <span class="venue-pill">{{ venue.name }} <i>{{ venue.tier }}</i></span>
        <span class="faint">入场费已付 {{ formatMoney(venue.entryFee) }}</span>
        <button class="btn" @click="router.push({ name: 'home' })">← 返回主页</button>
      </div>
    </div>

    <div class="prep-body">
      <!-- 角色选择（官方：竞拍帮手列表 3×3 头像） -->
      <section class="hud-panel prep-characters">
        <div class="hud-panel-head">
          竞拍帮手列表
          <span class="accent">AUCTION HELPERS</span>
        </div>
        <div class="hud-panel-body">
          <div class="character-grid">
            <label
              v-for="character in characters"
              :key="character.index"
              class="character-card"
              :class="{ active: characterIndex === character.index }"
            >
              <input v-model="characterIndex" type="radio" name="character" :value="character.index" />
              <span class="character-portrait">
                <img
                  v-if="characterAvatarUrl(character.name)"
                  :src="characterAvatarUrl(character.name) ?? undefined"
                  :alt="character.name"
                  loading="lazy"
                  draggable="false"
                />
                <template v-else>{{ character.name.slice(0, 1) }}</template>
              </span>
              <span class="character-strip">
                <b class="character-name">{{ character.name }}</b>
                <span class="skill-tag">技能 · {{ character.skill }}</span>
              </span>
            </label>
          </div>
        </div>
      </section>

      <!-- 角色 / 仪器详情（官方：浅色详情面板） -->
      <section class="prep-detail">
        <div class="detail-name">{{ selectedCharacter?.name ?? '未选择' }}</div>
        <div class="detail-line">“{{ selectedCharacter?.line ?? '' }}”</div>

        <div class="detail-section-title">技能描述</div>
        <div class="detail-skill">
          <div class="detail-skill-name">{{ selectedCharacter?.skill ?? '—' }}</div>
          <div class="detail-skill-effect">{{ selectedCharacter?.effect ?? '' }}</div>
        </div>

        <div class="detail-section-title">携带仪器组</div>
        <div class="detail-group">
          <div class="detail-group-head">
            <b>{{ selectedGroup?.name ?? '未选择' }}</b>
            <span class="detail-group-tier">{{ selectedGroup?.tier }}</span>
          </div>
          <div class="detail-instruments">
            <span
              v-for="instrument in selectedGroup?.instruments ?? []"
              :key="instrument"
              class="detail-instrument"
              :title="instrumentEffect(instrument)"
            >
              <img
                v-if="instrumentIconUrlByName(instrument)"
                class="detail-instrument-icon"
                :src="instrumentIconUrlByName(instrument) ?? undefined"
                alt=""
                loading="lazy"
                draggable="false"
              />
              {{ instrument }}
            </span>
          </div>
          <div class="detail-group-desc">{{ selectedGroup?.priceNote ?? '' }}</div>
        </div>

        <p v-if="notice" class="detail-notice" :class="noticeKind">{{ notice }}</p>
        <p v-if="auction.error" class="detail-notice error">{{ auction.error }}</p>
      </section>

      <!-- 仪器组合（官方：左侧组列表 + 右侧仪器） -->
      <section class="hud-panel prep-groups">
        <div class="hud-panel-head">
          仪器组合
          <span class="accent">LOADOUT · {{ ownedGroupNames.size }}/{{ groups.length }}</span>
        </div>
        <div class="hud-panel-body">
          <div class="group-list">
            <div
              v-for="group in groups"
              :key="group.name"
              class="group-card"
              :class="{ active: selectedGroupName === group.name, owned: isOwned(group.name) }"
            >
              <div class="group-main">
                <div class="group-title">
                  <span class="group-name">{{ group.name }}</span>
                  <span class="group-tag">{{ group.tier }} · {{ group.type }}</span>
                  <span v-if="isOwned(group.name)" class="owned-badge">已拥有</span>
                </div>
                <div class="group-instruments">
                  <span
                    v-for="instrument in group.instruments"
                    :key="instrument"
                    class="instrument-chip"
                    :title="instrumentEffect(instrument)"
                  >
                    <img
                      v-if="instrumentIconUrlByName(instrument)"
                      class="instrument-chip-icon"
                      :src="instrumentIconUrlByName(instrument) ?? undefined"
                      alt=""
                      loading="lazy"
                      draggable="false"
                    />
                    {{ instrument }}
                  </span>
                </div>
              </div>
              <div class="group-action">
                <div class="group-price">{{ group.price > 0 ? formatMoney(group.price) : '免费' }}</div>
                <button
                  v-if="isOwned(group.name)"
                  class="btn btn-sm"
                  :class="selectedGroupName === group.name ? 'btn-primary' : ''"
                  @click="selectGroup(group)"
                >
                  {{ selectedGroupName === group.name ? '已选择' : '选择' }}
                </button>
                <button
                  v-else
                  class="btn btn-sm"
                  :disabled="player.currency < group.price"
                  @click="buyGroup(group)"
                >
                  {{ player.currency < group.price ? '金贝铢不足' : '购买' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="prep-bottom">
      <div class="prep-summary">
        <span>已选角色：<b>{{ selectedCharacter?.name ?? '—' }}</b></span>
        <span>携带仪器组：<b>{{ selectedGroupName || '—' }}</b></span>
      </div>
      <button class="btn btn-primary prep-start" :disabled="!selectedCharacter || !selectedGroupName" @click="start">
        开始竞拍 →
      </button>
    </div>
  </div>
</template>

<style scoped>
.prep-page {
  overflow: hidden;
}

.prep-title-block .page-sub {
  margin: 2px 0 0;
  font-size: 12px;
}

.prep-head-side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}

.venue-pill {
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 159, 67, 0.12);
  border: 1px solid rgba(255, 159, 67, 0.4);
  color: var(--orange);
  font-weight: 800;
}

.venue-pill i {
  font-style: normal;
  color: var(--text-dim);
  font-weight: 500;
  font-size: 11px;
  margin-left: 4px;
}

.prep-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(300px, 0.85fr) minmax(0, 1.1fr);
  gap: 12px;
}

.prep-characters .hud-panel-body {
  overflow: auto;
}

.character-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.character-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  padding: 0;
  border-radius: 12px;
  overflow: hidden;
  cursor: pointer;
  background: linear-gradient(180deg, #2a2933, #19181f);
  border: 2px solid rgba(255, 255, 255, 0.1);
  transition: 0.15s;
  min-width: 0;
}

.character-card input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.character-card:hover {
  border-color: rgba(255, 159, 67, 0.55);
  transform: translateY(-1px);
}

.character-card.active {
  border-color: var(--orange);
  box-shadow: 0 8px 24px rgba(255, 138, 30, 0.35);
}

.character-portrait {
  display: grid;
  place-items: center;
  aspect-ratio: 1 / 1;
  font-size: 40px;
  font-weight: 900;
  color: #fff;
  overflow: hidden;
  background:
    radial-gradient(120px 90px at 70% 20%, rgba(255, 159, 67, 0.5), transparent 70%),
    linear-gradient(160deg, #4a3f5f 0%, #23222c 70%);
  text-shadow: 0 3px 14px rgba(0, 0, 0, 0.5);
}

.character-portrait img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 18%;
}

.character-card:nth-child(2n) .character-portrait {
  background:
    radial-gradient(120px 90px at 30% 20%, rgba(120, 170, 255, 0.4), transparent 70%),
    linear-gradient(160deg, #3b4557 0%, #1d2029 70%);
}

.character-card:nth-child(3n) .character-portrait {
  background:
    radial-gradient(120px 90px at 70% 20%, rgba(210, 140, 255, 0.4), transparent 70%),
    linear-gradient(160deg, #4a3b52 0%, #221d27 70%);
}

.character-strip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  background: rgba(12, 12, 15, 0.9);
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.character-name {
  font-size: 13px;
  color: #fff;
}

.skill-tag {
  font-size: 10px;
  color: var(--orange);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---- 浅色详情面板（官方角色详情风格） ---- */
.prep-detail {
  min-height: 0;
  overflow: auto;
  border-radius: 16px;
  padding: 16px;
  background: linear-gradient(180deg, #e7e4dd, #cfcbc2);
  color: #1a191c;
  border: 1px solid rgba(255, 255, 255, 0.35);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4);
}

.detail-name {
  font-size: 22px;
  font-weight: 900;
  text-align: center;
  letter-spacing: 2px;
}

.detail-line {
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.08);
  color: #4a4740;
  font-size: 13px;
  text-align: center;
}

.detail-section-title {
  margin: 14px 0 8px;
  text-align: center;
  font-size: 14px;
  font-weight: 900;
  color: #2a2823;
}

.detail-skill {
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.55);
  border: 1px solid rgba(0, 0, 0, 0.08);
  padding: 10px 12px;
}

.detail-skill-name {
  font-size: 13px;
  font-weight: 900;
  margin-bottom: 6px;
}

.detail-skill-effect {
  font-size: 12px;
  line-height: 1.6;
  color: #3d3a33;
}

.detail-group {
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.5);
  border: 1px solid rgba(0, 0, 0, 0.08);
  padding: 10px 12px;
}

.detail-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.detail-group-tier {
  font-size: 11px;
  color: #6a665d;
}

.detail-instruments {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.detail-instrument {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #2b2933;
  color: #f0e9dc;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.detail-instrument-icon {
  width: 16px;
  height: 16px;
  object-fit: contain;
}

.detail-group-desc {
  margin-top: 8px;
  font-size: 11px;
  color: #6a665d;
}

.detail-notice {
  margin: 12px 0 0;
  font-size: 12px;
  color: #6a5a2a;
}

.detail-notice.error {
  color: #b02a2a;
}

.prep-groups .hud-panel-body {
  overflow: auto;
}

.group-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group-card {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding: 9px 10px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid var(--line);
  min-width: 0;
}

.group-card.owned {
  background: linear-gradient(90deg, rgba(255, 159, 67, 0.08), rgba(255, 255, 255, 0.04));
}

.group-card.active {
  border-color: var(--orange);
  box-shadow: inset 0 0 0 1px rgba(255, 159, 67, 0.35);
}

.group-main {
  min-width: 0;
  flex: 1;
}

.group-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.group-name {
  font-size: 13px;
  font-weight: 800;
  color: #fff;
}

.group-tag {
  font-size: 10px;
  color: var(--text-faint);
}

.owned-badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(255, 159, 67, 0.16);
  border: 1px solid rgba(255, 159, 67, 0.4);
  color: var(--orange);
}

.group-instruments {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}

.instrument-chip {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: var(--text-dim);
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.instrument-chip-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
}

.group-action {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: 0 0 auto;
}

.group-price {
  font-size: 11px;
  color: var(--gold);
  font-weight: 800;
}

.btn-sm {
  padding: 5px 12px;
  font-size: 12px;
}

.prep-bottom {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 10px 14px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(32, 31, 38, 0.95), rgba(16, 16, 20, 0.96));
  border: 1px solid var(--line);
}

.prep-summary {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-dim);
}

.prep-summary b {
  color: #fff;
}

.prep-start {
  min-width: 200px;
}

@media (max-width: 1100px) {
  .prep-body {
    grid-template-columns: minmax(0, 1fr) minmax(260px, 0.9fr);
  }
  .prep-detail {
    display: none;
  }
}

@media (max-width: 760px) and (orientation: portrait) {
  .prep-page {
    overflow-y: auto;
  }
  .prep-body {
    display: flex;
    flex-direction: column;
  }
  .prep-detail {
    display: block;
    order: 2;
  }
  .character-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .prep-bottom {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
