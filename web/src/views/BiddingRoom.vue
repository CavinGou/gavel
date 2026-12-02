<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import ItemGrid from '../components/ItemGrid.vue'
import { useRealAuctionStore } from '../stores/realAuctionStore'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { GAME_RULES, MIN_BID, QUALITY_META, getInstrumentByName } from '../data/realConfig'
import { itemGridIconUrl } from '../data/itemIcons'
import { characterAvatarUrl, instrumentIconUrlByName } from '../data/officialArt'
import { computeBidRanks, formatMaskedBid } from '../services/darkRule'
import { formatMoney } from '../utils/format'
import type { PlacedItem } from '../types-game'

const router = useRouter()
const auction = useRealAuctionStore()
const player = useRealPlayerStore()

const selectedUid = ref<string | null>(null)
const bidInput = ref<number>(MIN_BID)
const showRule = ref(false)

const state = computed(() => auction.state)
const box = computed(() => auction.box)
const venue = computed(() => auction.venue)
const round = computed(() => auction.round)
const character = computed(() => auction.character)
const group = computed(() => auction.instrumentGroup)
const seats = computed(() => auction.seats)
const logs = computed(() => state.value?.logs ?? [])
const clues = computed(() => state.value?.clues ?? [])
const roundClue = computed(() => auction.roundClue)
const outcome = computed(() => auction.outcome)
const finished = computed(() => Boolean(outcome.value))
const isOvertime = computed(() => auction.isOvertime)
const spectating = computed(() => isOvertime.value && !auction.isPlayerEligibleForOvertime)
const canAct = computed(() => auction.canAct && !finished.value && !spectating.value)
const errorText = computed(() => auction.error)

const lastRoundRecord = computed(() => {
  const rounds = state.value?.rounds ?? []
  for (let index = rounds.length - 1; index >= 0; index -= 1) {
    const record = rounds[index]
    if (Object.keys(record.bids).length > 0) return record
  }
  return null
})

const lastBids = computed<Record<string, number | null>>(() => lastRoundRecord.value?.bids ?? {})
const lastRoundRanks = computed(() => computeBidRanks(lastBids.value))
const darkBids = computed(() => auction.darkBids)
const highestBid = computed(() => {
  const amounts = Object.values(lastBids.value).filter((amount): amount is number => typeof amount === 'number' && amount > 0)
  return amounts.length ? Math.max(...amounts) : 0
})
const playerLastBid = computed(() => lastBids.value.player ?? null)
const playerSeat = computed(() => seats.value.find((seat) => seat.isPlayer))
const playerLastBidText = computed(() => {
  if (!darkBids.value || finished.value) return playerLastBid.value ? formatMoney(playerLastBid.value) : '未出价'
  return formatMaskedBid(
    lastRoundRanks.value.player ?? null,
    typeof lastBids.value.player === 'number' && lastBids.value.player > 0,
    playerSeat.value?.active ?? true,
  )
})

function seatBidText(seat: { id: string; isPlayer?: boolean; active: boolean }): string {
  if (!darkBids.value || finished.value) {
    return lastBids.value[seat.id] ? formatMoney(lastBids.value[seat.id] as number) : '—'
  }
  const rank = lastRoundRanks.value[seat.id] ?? null
  const hasBid = typeof lastBids.value[seat.id] === 'number' && (lastBids.value[seat.id] as number) > 0
  return formatMaskedBid(rank, hasBid, seat.active)
}

const revealed = computed(() => {
  const items = box.value?.items ?? []
  return {
    quality: items.filter((item) => item.knowledge.quality || item.knowledge.full).length,
    outline: items.filter((item) => item.knowledge.outline || item.knowledge.full).length,
    full: items.filter((item) => item.knowledge.full).length,
  }
})

const selectedItem = computed<PlacedItem | null>(() => {
  if (!box.value || !selectedUid.value) return null
  return box.value.items.find((item) => item.uid === selectedUid.value) ?? null
})

const selectedDetail = computed(() => {
  const item = selectedItem.value
  if (!item) return null
  const meta = QUALITY_META[item.def.quality]
  return {
    known: item.knowledge.quality || item.knowledge.outline || item.knowledge.full,
    full: item.knowledge.full,
    name: item.knowledge.full ? item.def.name : null,
    qualityLabel: item.knowledge.quality || item.knowledge.full ? meta.label : null,
    qualityColor: meta.color,
    category: item.knowledge.full ? item.def.category : null,
    price: item.knowledge.full ? item.def.price : null,
    shape: item.knowledge.outline || item.knowledge.full ? item.def.shape : null,
    icon: item.knowledge.full ? itemGridIconUrl(item.def.id) : null,
  }
})

const bidFloor = computed(() => (isOvertime.value ? Math.max(MIN_BID, auction.bidFloor) : MIN_BID))

const instruments = computed(() =>
  (group.value?.instruments ?? []).map((name) => {
    const def = getInstrumentByName(name)
    return {
      name,
      effect: def?.effect ?? '',
      available: (state.value?.availableInstruments ?? []).includes(name),
    }
  }),
)

const roundLabel = computed(() => {
  if (!state.value) return ''
  if (isOvertime.value) return '第 6 回合（加赛）'
  return `第 ${round.value} / ${GAME_RULES.rounds} 回合`
})

const progressPercent = computed(() => {
  if (!state.value) return 0
  return Math.min(100, Math.round((round.value / GAME_RULES.rounds) * 100))
})

onMounted(() => {
  if (!state.value) router.replace({ name: 'rooms' })
})

watch(
  () => round.value,
  () => {
    bidInput.value = Math.max(MIN_BID, isOvertime.value ? auction.bidFloor : MIN_BID)
    selectedUid.value = null
  },
)

function selectItem(uid: string): void {
  selectedUid.value = uid
}

function adjustBid(delta: number): void {
  bidInput.value = Math.max(MIN_BID, bidInput.value + delta)
}

function submitBid(): void {
  const ok = auction.placePlayerBid(bidInput.value)
  if (ok) bidInput.value = MIN_BID
}

function passRound(): void {
  auction.playerPass()
}

function useInstrument(name: string): void {
  auction.useInstrument(name)
}

function goSettlement(): void {
  router.push({ name: 'settlement' })
}

function goHome(): void {
  auction.resetState()
  router.push({ name: 'home' })
}

function toggleRules(): void {
  showRule.value = !showRule.value
}

const qualityLegend = computed(() =>
  Object.values(QUALITY_META)
    .filter((meta) => meta.key !== 'red_special')
    .map((meta) => ({ ...meta })),
)
</script>

<template>
  <div v-if="state" class="fadein hud-page bidding-page">
    <div class="room-titlebar">
      <div>
        <h1 class="page-title">竞拍进行中</h1>
        <p class="page-sub">
          {{ venue?.name }} · {{ box?.boxType }} · {{ box?.items.length }} 件藏品 / {{ box?.totalCells }} 格
          <span v-if="box?.doubling.purple" class="rule-tag">紫翻倍</span>
          <span v-if="box?.doubling.gold" class="rule-tag gold">金翻倍</span>
          <span v-if="box?.specialRule" class="rule-tag dark">{{ box.specialRule }}</span>
          <span v-if="box?.shining" class="rule-tag">闪耀之心</span>
        </p>
      </div>
      <div class="header-actions">
        <button class="mini" @click="toggleRules">{{ showRule ? '收起规则' : '玩法规则' }}</button>
        <button class="mini" @click="goHome">放弃本局</button>
      </div>
    </div>

    <div v-if="showRule" class="card rules-card">
      <p>
        每回合对整箱藏品出价一次，共 5 回合。第 1~4 回合出价高于第 2 名的
        <b class="gold">2.0 / 1.6 / 1.3 / 1.1 倍</b> 可直接买断成交；第 5 回合价高者得。
        第 5 回合若最高价并列，进入第 6 回合加赛：仅并列者可出价且不得低于自己第 5 回合出价，仍并列则本场作废。
        成交价高于真实价值会亏损，低于则盈利；买家亏损时其余玩家分得亏损额 10%。
      </p>
    </div>

    <div class="status-strip card">
      <div>
        <span class="faint">回合</span>
        <strong>{{ roundLabel }}</strong>
      </div>
      <div>
        <span class="faint">上一回合最高价</span>
        <strong v-if="darkBids && !finished" class="faint">不可见（天黑了）</strong>
        <strong v-else class="gold">{{ highestBid ? formatMoney(highestBid) : '—' }}</strong>
      </div>
      <div>
        <span class="faint">你的上一回合出价</span>
        <strong>{{ playerLastBidText }}</strong>
      </div>
      <div>
        <span class="faint">当前资产</span>
        <strong class="gold">{{ formatMoney(player.currency) }}</strong>
      </div>
    </div>
    <div class="round-progress"><i :style="{ width: progressPercent + '%' }"></i></div>
    <p v-if="darkBids && !finished" class="dark-hint">天黑了：无法看到具体出价金额，只能看到出价高低名次。</p>

    <div class="play-layout">
      <section class="card grid-card">
        <div class="row space-between">
          <h3>箱子（10 × 25）</h3>
          <span class="faint">
            已揭示：品质 {{ revealed.quality }}/{{ box?.items.length }} · 轮廓 {{ revealed.outline }}/{{ box?.items.length }} · 完整 {{ revealed.full }}/{{ box?.items.length }}
          </span>
        </div>
        <ItemGrid
          :items="box?.items ?? []"
          :rows="box?.rows ?? 10"
          :selected-uid="selectedUid"
          :dark="box?.specialRule === '天黑了'"
          known-flow
          @select="selectItem"
        />
        <div class="legend">
          <span class="legend-item"><i class="dot hidden"></i>未知</span>
          <span class="legend-item"><i class="dot outline"></i>仅轮廓</span>
          <span class="legend-item"><i class="dot color" :style="{ background: qualityLegend[2]?.color }"></i>仅颜色（单格）</span>
          <span class="legend-item"><i class="dot glow" :style="{ borderColor: qualityLegend[2]?.color }"></i>颜色+轮廓</span>
          <span class="legend-item"><i class="dot full" :style="{ background: qualityLegend[3]?.color }"></i>完整信息</span>
        </div>
        <div v-if="selectedDetail" class="item-detail">
          <div class="item-detail-head">
            <img
              v-if="selectedDetail.icon"
              class="item-detail-icon"
              :src="selectedDetail.icon"
              :alt="selectedDetail.name ?? ''"
              loading="lazy"
              draggable="false"
            />
            <b>{{ selectedDetail.full ? selectedDetail.name : selectedDetail.known ? '部分信息' : '未知藏品' }}</b>
            <span v-if="selectedDetail.qualityLabel" class="quality-pill" :style="{ color: selectedDetail.qualityColor, borderColor: selectedDetail.qualityColor }">
              {{ selectedDetail.qualityLabel }}
            </span>
          </div>
          <div class="item-detail-body">
            <span v-if="selectedDetail.full">价格：<b class="gold">{{ formatMoney(selectedDetail.price ?? 0) }}</b></span>
            <span v-if="selectedDetail.full">品类：{{ selectedDetail.category }}</span>
            <span v-if="selectedDetail.shape">尺寸：{{ selectedDetail.shape }}</span>
            <span v-if="!selectedDetail.known" class="faint">尚未掌握这件藏品的信息，可使用仪器/技能或等待情报。</span>
          </div>
        </div>
      </section>

      <aside class="side">
        <section class="card clue-card">
          <div class="row space-between">
            <h3>拍卖师情报</h3>
            <span class="faint">第 {{ GAME_RULES.clueRounds.join('、') }} 回合</span>
          </div>
          <div v-if="roundClue" class="clue-current">
            <span class="clue-badge">本回合</span>
            <p>{{ roundClue.text }}</p>
          </div>
          <div v-for="clue in clues.slice().reverse()" :key="clue.id" class="clue-row">
            <span class="faint">R{{ clue.round }}</span>
            <span>{{ clue.text }}</span>
          </div>
        </section>

        <section class="card bid-card">
          <div class="row space-between">
            <h3>你的出价</h3>
            <span class="faint">最低 {{ formatMoney(bidFloor) }}</span>
          </div>
          <div v-if="spectating" class="spectate-box">
            你在第 5 回合未并列领先，第 6 回合加赛只能观战，机器人将完成结算。
          </div>
          <template v-else-if="!finished">
            <div class="bid-input-row">
              <button class="mini" @click="adjustBid(-MIN_BID)">−</button>
              <input v-model.number="bidInput" type="number" class="bid-input" :min="MIN_BID" :step="1000" />
              <button class="mini" @click="adjustBid(MIN_BID)">＋</button>
            </div>
            <div class="quick-row">
              <button class="mini" @click="adjustBid(5000)">+5,000</button>
              <button class="mini" @click="adjustBid(10000)">+10,000</button>
              <button class="mini" @click="adjustBid(50000)">+50,000</button>
              <button class="mini" @click="adjustBid(100000)">+100,000</button>
            </div>
            <p v-if="isOvertime" class="faint overtime-hint">加赛下限：你第 5 回合的出价 {{ formatMoney(auction.bidFloor) }}</p>
            <div class="row mt">
              <button class="btn btn-primary" :disabled="!canAct" @click="submitBid">提交出价</button>
              <button class="btn btn-danger" :disabled="!canAct" @click="passRound">弃权</button>
            </div>
          </template>
          <div v-else class="result-box">
            <b>{{ outcome?.result === 'void' ? '本场作废' : `${outcome?.winnerName} 成交` }}</b>
            <p v-if="outcome?.finalPrice" class="gold">{{ formatMoney(outcome.finalPrice) }}</p>
            <p class="faint">真实总价值 {{ formatMoney(outcome?.realTotal ?? 0) }}</p>
            <button class="btn btn-primary btn-block mt" @click="goSettlement">查看结算</button>
          </div>
          <p v-if="errorText" class="error-text">{{ errorText }}</p>
        </section>

        <section class="card instrument-card">
          <div class="row space-between">
            <h3>仪器</h3>
            <span class="faint">{{ group?.name || '未携带仪器组' }}</span>
          </div>
          <p class="faint instrument-tip">每回合限用 1 件；同组仪器本局各能用一次。</p>
          <div v-if="instruments.length" class="instrument-list">
            <button
              v-for="item in instruments"
              :key="item.name"
              class="instrument-item"
              :class="{ used: !item.available }"
              :disabled="!item.available || auction.usedInstrumentThisRound || !canAct"
              :title="item.effect"
              @click="useInstrument(item.name)"
            >
              <span class="instrument-head">
                <img
                  v-if="instrumentIconUrlByName(item.name)"
                  class="instrument-icon"
                  :src="instrumentIconUrlByName(item.name) ?? undefined"
                  alt=""
                  loading="lazy"
                  draggable="false"
                />
                <b>{{ item.name }}</b>
              </span>
              <small>{{ item.effect }}</small>
            </button>
          </div>
          <p v-else class="faint">本局未携带仪器组。</p>
        </section>

        <section class="card">
          <div class="row space-between">
            <h3>席位</h3>
            <span class="faint seat-char">
              <img
                v-if="characterAvatarUrl(character?.name)"
                class="seat-char-avatar"
                :src="characterAvatarUrl(character?.name) ?? undefined"
                :alt="character?.name ?? ''"
                loading="lazy"
                draggable="false"
              />
              角色：{{ character?.name }} · {{ character?.skill }}
            </span>
          </div>
          <div class="seat-list">
            <div v-for="seat in seats" :key="seat.id" class="seat-row" :class="{ you: seat.isPlayer, inactive: !seat.active }">
              <span class="mini-avatar">{{ seat.name.slice(0, 1) }}</span>
              <span class="seat-name">
                {{ seat.name }}
                <small v-if="seat.isPlayer">你</small>
                <small v-else>机器人</small>
              </span>
              <span class="seat-bid">{{ seatBidText(seat) }}</span>
            </div>
          </div>
        </section>
      </aside>
    </div>

    <section class="card log-card">
      <div class="row space-between">
        <h3>对局日志</h3>
        <span class="faint">{{ logs.length }} 条</span>
      </div>
      <div class="room-log">
        <div v-for="(entry, index) in logs.slice().reverse()" :key="index">› {{ entry }}</div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.bidding-page { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 10px; overflow: hidden; padding-bottom: 0; }
.bidding-page .room-titlebar { flex: 0 0 auto; }
.bidding-page .status-strip { flex: 0 0 auto; margin-bottom: 0; }
.bidding-page .round-progress { flex: 0 0 auto; margin-bottom: 0; }
.bidding-page .play-layout { flex: 1; min-height: 0; align-items: stretch; }
.bidding-page .grid-card { min-height: 0; overflow-y: auto; }
.bidding-page .side { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.bidding-page .bid-card { order: -1; }
.bidding-page .log-card { flex: 0 0 auto; max-height: 120px; min-height: 0; display: flex; flex-direction: column; }
.bidding-page .room-log { flex: 1; min-height: 0; max-height: none; overflow-y: auto; }
.room-titlebar { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; }
.header-actions { display: flex; gap: 8px; }
.rule-tag { margin-left: 6px; padding: 2px 7px; border-radius: 999px; background: rgba(180, 140, 255, 0.14); color: var(--accent); font-size: 11px; }
.rule-tag.gold { background: rgba(240, 200, 103, 0.14); color: var(--gold); }
.rule-tag.dark { background: rgba(70, 182, 255, 0.14); color: var(--blue); }
.rules-card { margin-bottom: 14px; color: var(--text-dim); font-size: 13px; line-height: 1.7; }
.dark-hint { margin: 0 0 14px; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(70, 120, 200, 0.35); background: rgba(10, 14, 26, 0.6); color: #9fb6d8; font-size: 12px; }
.status-strip { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid var(--line); border-radius: 12px; background: var(--panel); margin-bottom: 10px; overflow: hidden; }
.status-strip div { display: flex; flex-direction: column; gap: 5px; padding: 12px 14px; border-right: 1px solid var(--line); }
.status-strip div:last-child { border-right: 0; }
.status-strip span { color: var(--text-faint); font-size: 10px; }
.status-strip strong { font-size: 16px; }
.round-progress { height: 4px; border-radius: 999px; background: var(--bg-3); margin-bottom: 16px; overflow: hidden; }
.round-progress i { display: block; height: 100%; background: linear-gradient(90deg, var(--accent-2), var(--accent)); transition: width 0.3s; }
.play-layout { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(300px, 0.85fr); gap: 16px; align-items: start; }
.grid-card h3, .side h3 { margin: 0; }
.legend { display: flex; flex-wrap: wrap; gap: 12px; margin: 10px 0 0; color: var(--text-faint); font-size: 11px; }
.legend-item { display: inline-flex; align-items: center; gap: 5px; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 3px; }
.dot.hidden { border: 1px dashed var(--line-2); }
.dot.outline { background: rgba(167, 162, 196, 0.25); }
.dot.color { border-radius: 2px; }
.dot.glow { background: rgba(180, 140, 255, 0.25); border: 1px solid var(--accent); box-shadow: 0 0 6px rgba(180, 140, 255, 0.5); }
.dot.full { border-radius: 2px; }
.item-detail { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); }
.item-detail-icon { width: 46px; height: 46px; object-fit: contain; filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.5)); }
.item-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.quality-pill { padding: 2px 8px; border: 1px solid currentColor; border-radius: 999px; font-size: 11px; }
.item-detail-body { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 6px; color: var(--text-dim); font-size: 12px; }
.side { display: flex; flex-direction: column; gap: 14px; }
.clue-current { margin-top: 8px; padding: 10px; border-radius: 10px; background: rgba(240, 200, 103, 0.08); border: 1px solid rgba(240, 200, 103, 0.25); }
.clue-current p { margin: 6px 0 0; color: var(--gold); font-size: 13px; }
.clue-badge { font-size: 10px; color: var(--gold); letter-spacing: 0.1em; }
.clue-row { display: flex; gap: 8px; margin-top: 7px; color: var(--text-dim); font-size: 12px; }
.clue-row .faint { flex: none; }
.bid-input-row { display: flex; align-items: center; gap: 8px; margin: 10px 0 8px; }
.bid-input { flex: 1; padding: 10px 12px; border: 1px solid var(--line-2); border-radius: 10px; background: var(--bg); color: var(--text); font-size: 18px; font-weight: 800; text-align: center; }
.quick-row { display: flex; gap: 6px; flex-wrap: wrap; }
.overtime-hint { margin-top: 8px; }
.spectate-box { padding: 12px; border-radius: 10px; background: var(--bg-2); color: var(--text-dim); font-size: 12px; }
.result-box { text-align: center; padding: 6px 0; }
.result-box p { margin: 6px 0; }
.error-text { margin: 8px 0 0; color: #ff9aa3; font-size: 12px; }
.instrument-tip { margin: 6px 0 10px; font-size: 11px; }
.instrument-list { display: flex; flex-direction: column; gap: 8px; max-height: 260px; overflow-y: auto; }
.instrument-item { display: flex; flex-direction: column; gap: 3px; padding: 9px 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); color: var(--text); text-align: left; cursor: pointer; }
.instrument-head { display: flex; align-items: center; gap: 6px; }
.instrument-icon { width: 22px; height: 22px; object-fit: contain; flex: 0 0 auto; }
.seat-char { display: inline-flex; align-items: center; gap: 5px; }
.seat-char-avatar { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; object-position: center 18%; }
.instrument-item b { font-size: 12px; }
.instrument-item small { color: var(--text-faint); font-size: 11px; line-height: 1.4; }
.instrument-item:hover:not(:disabled) { border-color: var(--accent); }
.instrument-item.used, .instrument-item:disabled { opacity: 0.45; cursor: default; }
.seat-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.seat-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); }
.seat-row.you { border-color: rgba(180, 140, 255, 0.45); }
.seat-row.inactive { opacity: 0.5; }
.mini-avatar { display: grid; width: 28px; height: 28px; place-items: center; border-radius: 50%; background: linear-gradient(135deg, var(--accent-2), var(--accent)); color: #fff; font-size: 13px; font-weight: 800; }
.seat-name { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.seat-name small { color: var(--text-faint); font-size: 10px; }
.seat-bid { margin-left: auto; color: var(--gold); font-size: 13px; }
.room-log { display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto; color: var(--text-dim); font-size: 12px; }
.log-card { margin-top: 16px; }
@media (max-width: 900px) and (orientation: portrait) {
  .play-layout { grid-template-columns: minmax(0, 1fr); }
  .grid-card, .side { min-width: 0; }
  .status-strip { grid-template-columns: 1fr 1fr; }
  .status-strip div:nth-child(2) { border-right: 0; }
  .status-strip div:nth-child(3), .status-strip div:nth-child(4) { border-top: 1px solid var(--line); }
  .bid-input-row { flex-wrap: wrap; }
  .quick-row button { flex: 1 1 auto; }
  .clue-row { flex-wrap: wrap; }
}
</style>
