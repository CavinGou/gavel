<script setup lang="ts">
/**
 * ItemGrid — 10 列箱子棋盘（真实数据版）
 *
 * API
 *   props:  items: PlacedItem[]      物品（含 x/y 与 knowledge）
 *           rows: number             棋盘行数（1..25）
 *           selectedUid?: string|null 当前选中物品
 *           readonly?: boolean        只读（不响应点击）
 *   emits:  select(uid)
 *
 * knowledge 渲染规则（4 种显示状态）：
 *   hidden               不绘制（什么都不画）
 *   outline              灰色半透明圆角块（只知道轮廓）
 *   color                只在锚点格 (x, y) 画品质色（只知道品质）
 *   color + outline      品质色形状 + 发光边（轮廓与品质都知道）
 *   full                 形状 + 名称/价格小标签 + 发光边（含 color+outline+
 *                        完整信息，full=true 时全显示）
 *
 * 布局：10 列固定；每格 = min(34px, (容器宽 - 2) / 10)；物品用绝对定位按
 * x/y/w/h 的百分比铺满矩形，纯 CSS，无新依赖；390px 视口不横向溢出。
 */
import { computed } from 'vue'
import type { CSSProperties } from 'vue'
import type { PlacedItem } from '../types-game'
import type { RealQuality } from '../types-real'
import { realGameData } from '../data/realGameData'
import { itemGridIconUrl, itemGridIconUrlByName } from '../data/itemIcons'
import { formatMoney } from '../utils/format'
import GridCollectionTile from './GridCollectionTile.vue'

const COLS = 10
const MAX_ROWS = 25

type TileState = 'outline' | 'color' | 'glow' | 'full'

interface Tile {
  uid: string
  state: TileState
  style: CSSProperties
  title: string
  name: string
  price: string
  icon: string | null
  tiny: boolean
  selected: boolean
}

const props = withDefaults(
  defineProps<{
    items: PlacedItem[]
    rows: number
    selectedUid?: string | null
    readonly?: boolean
    /** 「天黑了」特殊规则：棋盘整体压暗（氛围表现，不改变信息） */
    dark?: boolean
    /** 只显示图标：完全已知的藏品不显示名称/价格 */
    iconOnly?: boolean
    /** 对局中：轮廓与品质均已确定的藏品显示白色动态流光边框 */
    knownFlow?: boolean
  }>(),
  { selectedUid: null, readonly: false, dark: false, iconOnly: false, knownFlow: false },
)

const emit = defineEmits<{ select: [uid: string] }>()

/* ---------- 品质颜色 / 品质名 ---------- */
const QUALITY_COLORS = new Map<RealQuality, string>(
  realGameData.QUALITY_META.map((m) => [m.key, m.color]),
)
const QUALITY_LABELS = new Map<RealQuality, string>(
  realGameData.QUALITY_META.map((m) => [m.key, m.label]),
)

function qualityColor(quality: RealQuality): string {
  return QUALITY_COLORS.get(quality) ?? '#a7a2c4'
}

function qualityLabel(quality: RealQuality): string {
  return QUALITY_LABELS.get(quality) ?? '未知'
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

/* ---------- 行数 / 底色棋盘格 ---------- */
const safeRows = computed(() => {
  const n = Math.round(Number(props.rows) || 0)
  return clamp(n, 1, MAX_ROWS)
})

const cells = computed(() =>
  Array.from({ length: COLS * safeRows.value }, (_, i) => ({
    key: i,
    alt: (Math.floor(i / COLS) + (i % COLS)) % 2 === 1,
  })),
)

/* ---------- 状态判定 ---------- */
function stateOf(item: PlacedItem): TileState | null {
  const k = item.knowledge
  // full 隐含另外两者
  if (k.full) return 'full'
  if (k.outline) return k.quality ? 'glow' : 'outline'
  if (k.quality) return 'color'
  return null
}

function tileTitle(item: PlacedItem, state: TileState): string {
  const q = qualityLabel(item.def.quality)
  if (state === 'full') return `${item.def.name}（${q}）· ${formatMoney(item.def.price)}`
  if (state === 'glow') return `${q}藏品 · 已知轮廓`
  if (state === 'color') return `品质：${q}（形状未知）`
  return '藏品轮廓（品质/名称未知）'
}

/* ---------- 渲染列表 ---------- */
const tiles = computed<Tile[]>(() => {
  const rows = safeRows.value
  const selectedUid = props.selectedUid ?? null
  const out: Tile[] = []

  for (const item of props.items) {
    const state = stateOf(item)
    if (state === null) continue // hidden：不绘制

    const w = clamp(Math.round(item.def.w) || 1, 1, COLS)
    const h = clamp(Math.round(item.def.h) || 1, 1, rows)
    const x = clamp(Math.round(item.x) || 0, 0, COLS - 1)
    const y = clamp(Math.round(item.y) || 0, 0, rows - 1)

    const color = qualityColor(item.def.quality)
    // color 状态只画锚点所在的一格
    const isAnchorOnly = state === 'color'

    const markerX = clamp(Math.round(item.knowledge.markerX ?? x), 0, COLS - 1)
    const markerY = clamp(Math.round(item.knowledge.markerY ?? y), 0, rows - 1)

    const style: CSSProperties = {
      left: `${((isAnchorOnly ? markerX : x) / COLS) * 100}%`,
      top: `${((isAnchorOnly ? markerY : y) / rows) * 100}%`,
      width: isAnchorOnly ? `${100 / COLS}%` : `${(Math.min(w, COLS - x) / COLS) * 100}%`,
      height: isAnchorOnly ? `${100 / rows}%` : `${(Math.min(h, rows - y) / rows) * 100}%`,
      '--qc': color,
    }

    out.push({
      uid: item.uid,
      state,
      style,
      title: tileTitle(item, state),
      name: state === 'full' ? item.def.name : '',
      price: state === 'full' ? formatMoney(item.def.price) : '',
      icon: state === 'full'
        ? itemGridIconUrl(item.def.id) ?? itemGridIconUrlByName(item.def.name)
        : null,
      tiny: w === 1 && h === 1,
      selected: selectedUid === item.uid,
    })
  }

  return out
})

function onSelect(tile: Tile) {
  if (props.readonly) return
  emit('select', tile.uid)
}
</script>

<template>
  <div class="item-grid" :class="{ 'is-readonly': props.readonly, 'is-dark': props.dark }">
    <div class="board" role="group" aria-label="藏品箱棋盘">
      <!-- 暗色棋盘格底纹（纯装饰） -->
      <div class="cells" aria-hidden="true">
        <div v-for="c in cells" :key="c.key" class="cell" :class="{ alt: c.alt }"></div>
      </div>

      <!-- 物品层：绝对定位铺满其矩形；hidden 状态不进入 DOM -->
      <GridCollectionTile
        v-for="tile in tiles"
        :key="tile.uid"
        class="tile"
        :class="[
          `state-${tile.state}`,
          {
            selected: tile.selected,
            tiny: tile.tiny,
            'icon-only': props.iconOnly,
            'known-flow': props.knownFlow && (tile.state === 'glow' || tile.state === 'full'),
          },
        ]"
        :style="tile.style"
        :icon="tile.icon"
        :alt="tile.name"
        :color="String(tile.style['--qc'] ?? '#8a8f98')"
        :selected="tile.selected"
        :title="tile.title"
        :role="props.readonly ? undefined : 'button'"
        :tabindex="props.readonly ? undefined : 0"
        :aria-label="tile.title"
        :aria-pressed="tile.selected"
        @click="onSelect(tile)"
        @keydown.enter.prevent="onSelect(tile)"
        @keydown.space.prevent="onSelect(tile)"
      >
        <template v-if="tile.state === 'full' && !props.iconOnly" #footer>
          <span class="tile-labels">
            <span class="tile-name">{{ tile.name }}</span>
            <span class="tile-price">{{ tile.price }}</span>
          </span>
        </template>
      </GridCollectionTile>
    </div>
  </div>
</template>

<style scoped>
.item-grid {
  width: 100%;
  display: flex;
  justify-content: center;
}

/* 「天黑了」：棋盘压暗 + 弱化格线（仅氛围，不影响信息） */
.item-grid.is-dark .board {
  background: #05050a;
  border-color: rgba(120, 120, 160, 0.25);
  box-shadow:
    inset 0 0 40px rgba(0, 0, 0, 0.75),
    0 10px 30px rgba(0, 0, 0, 0.45);
}

.item-grid.is-dark .cell {
  border-color: rgba(255, 255, 255, 0.025) !important;
}

/* 10 列固定；342 = 10 * 34 + 2 边框 → 每格 34px（窄屏按容器收窄） */
.board {
  position: relative;
  flex: 0 0 auto;
  width: min(100%, 342px);
  max-width: 100%;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--bg);
  overflow: hidden;
  box-shadow:
    inset 0 0 0 1px rgba(0, 0, 0, 0.35),
    0 10px 30px rgba(0, 0, 0, 0.35);
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
}

.cells {
  display: grid;
  grid-template-columns: repeat(10, 1fr);
  width: 100%;
}

.cell {
  aspect-ratio: 1 / 1;
  background: rgba(255, 255, 255, 0.012);
  box-shadow: inset -0.5px -0.5px 0 rgba(255, 255, 255, 0.035);
}

.cell.alt {
  background: rgba(124, 92, 255, 0.055);
}

.tile {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 2px;
  border-radius: 6px;
  text-align: center;
  line-height: 1.1;
  cursor: pointer;
  outline: none;
  transition:
    filter 0.15s ease,
    box-shadow 0.15s ease;
}

.is-readonly .tile {
  cursor: default;
}

.tile:hover {
  filter: brightness(1.18);
  z-index: 4;
}

.is-readonly .tile:hover {
  filter: none;
}

.tile:focus-visible {
  outline: 2px solid var(--gold);
  outline-offset: 1px;
  z-index: 7;
}

/* ---- 状态：outline（只知道轮廓） ---- */
.tile.state-outline {
  background: rgba(167, 162, 196, 0.14);
  border: 1px solid rgba(167, 162, 196, 0.42);
  backdrop-filter: blur(1px);
}

/* ---- 状态：color（只知道品质，只画锚点格） ---- */
.tile.state-color {
  border: 1px solid var(--qc);
  border-radius: 5px;
  opacity: 0.9;
}

/* ---- 状态：品质 + 轮廓（形状 + 发光边） ---- */
.tile.state-glow {
  border: 1px solid var(--qc);
  box-shadow: none;
}

/* ---- state：full（官方图标 + 名称/价格 + 发光边） ---- */
.tile.state-full {
  border: 1px solid var(--qc);
  box-shadow: none;
  padding: 0;
}

@property --known-flow-angle {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

.tile.known-flow::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 5;
  padding: 1px;
  border-radius: 6px;
  background: conic-gradient(
    from var(--known-flow-angle),
    transparent 0deg,
    rgba(255, 255, 255, 0.08) 28deg,
    rgba(255, 255, 255, 0.52) 76deg,
    rgba(255, 255, 255, 0.98) 124deg,
    rgba(255, 255, 255, 0.82) 190deg,
    rgba(255, 255, 255, 0.34) 250deg,
    rgba(255, 255, 255, 0.08) 292deg,
    transparent 320deg,
    transparent 360deg
  );
  filter: drop-shadow(0 0 3px rgba(255, 255, 255, 0.72));
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  mask-composite: exclude;
  animation: known-border-flow 2.2s linear infinite;
  pointer-events: none;
}

@keyframes known-border-flow {
  to {
    --known-flow-angle: 360deg;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tile.known-flow::after {
    animation: none;
  }
}

.tile-labels {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2px 3px 3px;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.72) 55%, rgba(0, 0, 0, 0.85) 100%);
}

/* ---- 选中高亮 ---- */
.tile.selected {
  z-index: 6;
}

/* ---- full 状态的名称/价格小标签 ---- */
.tile-name {
  max-width: 100%;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  word-break: break-all;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
}

.tile-price {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 9px;
  font-weight: 700;
  color: var(--gold-2);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
}

.tile.tiny .tile-name {
  font-size: 8.5px;
  line-height: 1.05;
}

.tile.tiny .tile-price {
  margin-top: 1px;
  font-size: 8px;
}

</style>
