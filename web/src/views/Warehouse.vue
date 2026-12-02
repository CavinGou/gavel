<script setup lang="ts">
// 藏品仓库（独立路由）：15×8 展柜自由摆放 + 库存；仅红色品质可入展
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  EXHIBITION_COLS,
  EXHIBITION_ROWS,
  QUALITY_META,
  canExhibitQuality,
} from '../data/realConfig'
import { itemGridIconUrl } from '../data/itemIcons'
import GridCollectionTile from '../components/GridCollectionTile.vue'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { formatMoney } from '../utils/format'
import type { OwnedItem } from '../types-save'
import type { RealQuality } from '../types-real'

const player = useRealPlayerStore()

const notice = ref('')
const noticeKind = ref<'info' | 'ok' | 'error'>('info')
const sortMode = ref<'quality' | 'price'>('quality')
const selectedInventoryUids = ref<string[]>([])
const hoverCell = ref<{ x: number; y: number } | null>(null)
const dragOverInventory = ref(false)
const caseRef = ref<HTMLElement | null>(null)
const stageRef = ref<HTMLElement | null>(null)
const inventoryPanelRef = ref<HTMLElement | null>(null)
const casePixel = ref({ w: 0, h: 0 })
let resizeObserver: ResizeObserver | null = null
const nowTick = ref(Date.now())
let incomeTimer: ReturnType<typeof setInterval> | null = null

function resizeCase(): void {
  const stage = stageRef.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  const cell = Math.max(8, Math.floor(Math.min(rect.width / EXHIBITION_COLS, rect.height / EXHIBITION_ROWS)))
  casePixel.value = { w: cell * EXHIBITION_COLS, h: cell * EXHIBITION_ROWS }
}

onMounted(() => {
  resizeCase()
  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    resizeObserver = new ResizeObserver(() => resizeCase())
    resizeObserver.observe(stageRef.value)
  }
  window.addEventListener('resize', resizeCase)
  incomeTimer = setInterval(() => {
    nowTick.value = Date.now()
  }, 5_000)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  window.removeEventListener('resize', resizeCase)
  if (incomeTimer) clearInterval(incomeTimer)
})

type DragState = { uid: string; from: 'inventory' | 'case'; item: OwnedItem; w: number; h: number } | null
const dragState = ref<DragState>(null)
const dragPoint = ref<{ x: number; y: number } | null>(null)
type PointerDragState = {
  item: OwnedItem
  from: 'inventory' | 'case'
  pointerId: number
  startX: number
  startY: number
  active: boolean
}
const pointerDrag = ref<PointerDragState | null>(null)
let suppressInventoryClickUid: string | null = null

/** 拖拽时按藏品实际尺寸（w×h）预览占位，而不是只亮一格 */
const dragPreviewCells = computed(() => {
  const drag = dragState.value
  const hover = hoverCell.value
  const cells = new Set<string>()
  if (!drag || !hover) return cells
  for (let dy = 0; dy < drag.h; dy += 1) {
    for (let dx = 0; dx < drag.w; dx += 1) {
      const x = hover.x + dx
      const y = hover.y + dy
      if (x >= 0 && x < EXHIBITION_COLS && y >= 0 && y < EXHIBITION_ROWS) cells.add(`${x},${y}`)
    }
  }
  return cells
})
const dragPlacementValid = computed(() => {
  const drag = dragState.value
  const hover = hoverCell.value
  if (!drag || !hover) return false
  return player.canPlaceExhibitionItem(
    drag.item,
    hover.x,
    hover.y,
    drag.from === 'case' ? drag.uid : undefined,
  )
})
const dragGhost = computed(() => {
  const drag = dragState.value
  const point = dragPoint.value
  if (!drag || !point) return null
  const color = QUALITY_META[drag.item.quality]?.color ?? '#999'
  const width = Math.min(116, Math.max(52, drag.w * 23))
  const height = Math.min(116, Math.max(52, drag.h * 23))
  return {
    icon: itemGridIconUrl(drag.item.itemId),
    name: drag.item.name,
    size: `${drag.w}×${drag.h}`,
    color,
    style: {
      left: `${Math.min(window.innerWidth - width - 8, point.x + 14)}px`,
      top: `${Math.min(window.innerHeight - height - 8, point.y + 14)}px`,
      width: `${width}px`,
      height: `${height}px`,
    },
  }
})

function setNotice(text: string, kind: 'info' | 'ok' | 'error' = 'info'): void {
  notice.value = text
  noticeKind.value = kind
}

const inventory = computed(() => player.inventory)
const exhibition = computed(() => player.exhibition)
const exhibitionPlaced = computed(() => exhibition.value.filter((item) => typeof item.x === 'number' && typeof item.y === 'number'))

function qualityLabel(item: OwnedItem): string {
  return QUALITY_META[item.quality]?.label ?? String(item.quality)
}

function qualityOrder(item: OwnedItem): number {
  return QUALITY_META[item.quality]?.order ?? 0
}

function sortItems(items: OwnedItem[]): OwnedItem[] {
  return [...items].sort((a, b) => {
    if (sortMode.value === 'price') return b.price - a.price
    return qualityOrder(b) - qualityOrder(a) || b.price - a.price
  })
}

const sortedInventory = computed(() => sortItems(inventory.value))
const selectedInventoryItems = computed(() =>
  inventory.value.filter((item) => selectedInventoryUids.value.includes(item.uid)),
)
const selectedInventoryValue = computed(() =>
  selectedInventoryItems.value.reduce((sum, item) => sum + item.price, 0),
)
const SELL_QUALITY_KEYS: RealQuality[] = ['white', 'green', 'blue', 'purple', 'gold', 'red']
function matchesSellQuality(item: OwnedItem, quality: RealQuality): boolean {
  if (quality === 'red') return item.quality === 'red' || item.quality === 'red_special'
  return item.quality === quality
}
const sellQualityOptions = computed(() =>
  SELL_QUALITY_KEYS.map((quality) => {
    const items = inventory.value.filter((item) => matchesSellQuality(item, quality))
    return {
      quality,
      count: items.length,
      label: QUALITY_META[quality]?.label ?? quality,
      color: QUALITY_META[quality]?.color ?? '#999',
    }
  }),
)
const inventoryValue = computed(() => inventory.value.reduce((sum, item) => sum + item.price, 0))
const exhibitionValue = computed(() => exhibition.value.reduce((sum, item) => sum + item.price, 0))
const pendingIncome = computed(() => player.exhibitionPending(nowTick.value))
const cycleIncome = computed(() => pendingIncome.value.cycleIncome)

function claimIncome(): void {
  const result = player.claimExhibitionIncome()
  nowTick.value = Date.now()
  setNotice(result.message, result.ok ? 'ok' : 'error')
}

/* 库存按尺寸铺成 10 列格子（与拍卖箱子一致的占格逻辑） */
const INV_COLS = 10
const inventoryPack = computed(() => {
  const occupied = new Set<string>()
  const placed: Array<{ item: OwnedItem; x: number; y: number; w: number; h: number }> = []
  let maxRow = 1
  const fits = (x: number, y: number, w: number, h: number): boolean => {
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        if (occupied.has(`${x + dx},${y + dy}`)) return false
      }
    }
    return true
  }
  for (const item of sortedInventory.value) {
    const w = Math.min(Math.max(1, item.w), INV_COLS)
    const h = Math.max(1, item.h)
    let found: { x: number; y: number } | null = null
    for (let y = 0; y < 400 && !found; y += 1) {
      for (let x = 0; x <= INV_COLS - w; x += 1) {
        if (fits(x, y, w, h)) {
          found = { x, y }
          break
        }
      }
    }
    if (!found) continue
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) occupied.add(`${found.x + dx},${found.y + dy}`)
    }
    placed.push({ item, x: found.x, y: found.y, w, h })
    maxRow = Math.max(maxRow, found.y + h)
  }
  return {
    placed,
    rows: maxRow,
    cells: Array.from({ length: INV_COLS * maxRow }, (_, index) => index),
  }
})

function invTileStyle(entry: { item: OwnedItem; x: number; y: number; w: number; h: number }): Record<string, string> {
  const rows = inventoryPack.value.rows
  return {
    left: `${(entry.x / INV_COLS) * 100}%`,
    top: `${(entry.y / rows) * 100}%`,
    width: `${(entry.w / INV_COLS) * 100}%`,
    height: `${(entry.h / rows) * 100}%`,
  }
}

const cells = computed(() =>
  Array.from({ length: EXHIBITION_COLS * EXHIBITION_ROWS }, (_, index) => ({
    x: index % EXHIBITION_COLS,
    y: Math.floor(index / EXHIBITION_COLS),
    key: `cell-${index}`,
  })),
)

function caseItemStyle(item: OwnedItem): Record<string, string> {
  const x = item.x ?? 0
  const y = item.y ?? 0
  const w = Math.max(1, item.w)
  const h = Math.max(1, item.h)
  return {
    left: `calc(${(x / EXHIBITION_COLS) * 100}% + 2px)`,
    top: `calc(${(y / EXHIBITION_ROWS) * 100}% + 2px)`,
    width: `calc(${(w / EXHIBITION_COLS) * 100}% - 4px)`,
    height: `calc(${(h / EXHIBITION_ROWS) * 100}% - 4px)`,
  }
}

function toggleSort(): void {
  sortMode.value = sortMode.value === 'quality' ? 'price' : 'quality'
  setNotice(sortMode.value === 'price' ? '已按价值从高到低整理。' : '已按品质整理。', 'info')
}

function sellSelected(): void {
  const items = selectedInventoryItems.value
  if (!items.length) return
  const soldUids: string[] = []
  let amount = 0
  for (const item of items) {
    if (player.sellOwned(item.uid)) {
      soldUids.push(item.uid)
      amount += item.price
    }
  }
  selectedInventoryUids.value = selectedInventoryUids.value.filter((uid) => !soldUids.includes(uid))
  if (!soldUids.length) {
    setNotice('所选藏品已出售或不在库存中。', 'error')
    return
  }
  setNotice(`已出售 ${soldUids.length} 件藏品，获得 ${formatMoney(amount)}。`, 'ok')
}

function isSellQualityFullySelected(quality: RealQuality): boolean {
  const items = inventory.value.filter((item) => matchesSellQuality(item, quality))
  return items.length > 0 && items.every((item) => selectedInventoryUids.value.includes(item.uid))
}

function toggleSellQuality(quality: RealQuality): void {
  const items = inventory.value.filter((item) => matchesSellQuality(item, quality))
  if (!items.length) return
  const selected = new Set(selectedInventoryUids.value)
  const allSelected = items.every((item) => selected.has(item.uid))
  for (const item of items) {
    if (allSelected) selected.delete(item.uid)
    else selected.add(item.uid)
  }
  selectedInventoryUids.value = [...selected]
}

/** 从鼠标/指针位置换算出展柜格子坐标（0-based） */
function cellFromPointer(event: MouseEvent): { x: number; y: number } | null {
  const el = caseRef.value
  if (!el) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const x = Math.floor(((event.clientX - rect.left) / rect.width) * EXHIBITION_COLS)
  const y = Math.floor(((event.clientY - rect.top) / rect.height) * EXHIBITION_ROWS)
  if (x < 0 || y < 0 || x >= EXHIBITION_COLS || y >= EXHIBITION_ROWS) return null
  return { x, y }
}

function isOverInventory(event: PointerEvent): boolean {
  const el = inventoryPanelRef.value
  if (!el) return false
  const rect = el.getBoundingClientRect()
  return event.clientX >= rect.left
    && event.clientX <= rect.right
    && event.clientY >= rect.top
    && event.clientY <= rect.bottom
}

function startPointerDrag(item: OwnedItem, from: 'inventory' | 'case', event: PointerEvent): void {
  if (from === 'inventory' && !canExhibitQuality(item.quality)) return
  dragOverInventory.value = false
  pointerDrag.value = {
    item,
    from,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    active: false,
  }
  try {
    (event.currentTarget as HTMLElement | null)?.setPointerCapture(event.pointerId)
  } catch {
    // Synthetic events and some mobile browsers do not expose an active pointer capture.
  }
}

function movePointerDrag(event: PointerEvent): void {
  const drag = pointerDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return
    drag.active = true
    dragState.value = { uid: drag.item.uid, from: drag.from, item: drag.item, w: drag.item.w, h: drag.item.h }
  }
  event.preventDefault()
  dragPoint.value = { x: event.clientX, y: event.clientY }
  dragOverInventory.value = drag.from === 'case' && isOverInventory(event)
  hoverCell.value = dragOverInventory.value ? null : cellFromPointer(event)
}

function finishPointerDrag(event: PointerEvent): void {
  const drag = pointerDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  if (drag.active) {
    event.preventDefault()
    if (drag.from === 'case' && isOverInventory(event)) {
      if (player.takeFromExhibition(drag.item.uid)) {
        setNotice(`「${drag.item.name}」已收回仓库。`, 'ok')
      }
    } else {
      const cell = cellFromPointer(event)
      if (cell) {
        const result = drag.from === 'inventory'
          ? player.exhibitItemAt(drag.item.uid, cell.x, cell.y)
          : player.moveExhibitionItem(drag.item.uid, cell.x, cell.y)
        setNotice(result.message, result.ok ? 'ok' : 'error')
      }
    }
    if (drag.from === 'inventory') {
      suppressInventoryClickUid = drag.item.uid
      window.setTimeout(() => {
        if (suppressInventoryClickUid === drag.item.uid) suppressInventoryClickUid = null
      }, 50)
    }
  }
  pointerDrag.value = null
  dragState.value = null
  dragPoint.value = null
  hoverCell.value = null
  dragOverInventory.value = false
}

function cancelPointerDrag(): void {
  pointerDrag.value = null
  dragState.value = null
  dragPoint.value = null
  hoverCell.value = null
  dragOverInventory.value = false
}

function selectInventory(item: OwnedItem): void {
  if (suppressInventoryClickUid === item.uid) return
  const selected = new Set(selectedInventoryUids.value)
  if (selected.has(item.uid)) selected.delete(item.uid)
  else selected.add(item.uid)
  selectedInventoryUids.value = [...selected]
}

</script>

<template>
  <div class="fadein hud-page warehouse-page">
    <div class="warehouse-body">
      <section class="hud-panel case-panel">
        <div class="hud-panel-head case-head warehouse-panel-head">
          <div class="case-head-title">
            <span class="case-metric-label">展柜价值</span>
            <b class="gold">{{ formatMoney(exhibitionValue) }}</b>
          </div>
          <div class="case-head-income">
            <span class="case-metric-label">待领取</span>
            <b class="gold">{{ formatMoney(pendingIncome.shells) }}</b>
            <span class="case-unit">金贝铢</span>
            <span class="case-rate">+{{ formatMoney(cycleIncome) }}/5分钟</span>
            <button class="btn btn-xs warehouse-head-action" :disabled="pendingIncome.shells < 1" @click="claimIncome">领取</button>
          </div>
        </div>
        <div class="hud-panel-body case-body">
          <div ref="stageRef" class="case-stage">
            <div
              ref="caseRef"
              class="case-grid"
              :style="{ width: casePixel.w ? casePixel.w + 'px' : undefined, height: casePixel.h ? casePixel.h + 'px' : undefined }"
            >
            <div
              v-for="cell in cells"
              :key="cell.key"
              class="case-cell"
              :class="{
                'cell-hot': dragPreviewCells.has(`${cell.x},${cell.y}`),
                'cell-invalid': dragPreviewCells.has(`${cell.x},${cell.y}`) && !dragPlacementValid,
              }"
            ></div>
            <GridCollectionTile
              v-for="item in exhibitionPlaced"
              :key="item.uid"
              class="case-item"
              :style="caseItemStyle(item)"
              :icon="itemGridIconUrl(item.itemId)"
              :alt="item.name"
              :color="QUALITY_META[item.quality]?.color"
              :dimmed="dragState?.uid === item.uid"
              grabbable
              :title="`${item.name} · ${qualityLabel(item)} · ${formatMoney(item.price)} · ${item.w}×${item.h}`"
              @pointerdown="startPointerDrag(item, 'case', $event)"
              @pointermove="movePointerDrag"
              @pointerup="finishPointerDrag"
              @pointercancel="cancelPointerDrag"
            >
              <template #fallback>
                <span class="case-glyph" :style="{ color: QUALITY_META[item.quality]?.color }">{{ item.name.slice(0, 1) }}</span>
              </template>
            </GridCollectionTile>
            <div v-if="exhibitionPlaced.length === 0" class="case-empty">
              <span>展柜空置</span>
            </div>
          </div>
        </div>
        </div>
      </section>

      <section
        ref="inventoryPanelRef"
        class="hud-panel inventory-panel"
        :class="{ 'drop-target': dragOverInventory }"
      >
        <div class="hud-panel-head warehouse-panel-head">
          <span class="accent">仓库价值 <b class="gold">{{ formatMoney(inventoryValue) }}</b></span>
          <button class="btn btn-xs sort-btn warehouse-head-action" @click="toggleSort">
            一键整理 · {{ sortMode === 'quality' ? '品质' : '价值' }}
          </button>
        </div>
        <div class="hud-panel-body">
          <div v-if="sortedInventory.length === 0" class="empty-line">仓库空空如也。</div>
          <template v-else>
            <div class="inv-pack" :style="{ aspectRatio: `${INV_COLS} / ${inventoryPack.rows}` }">
              <div class="inv-pack-cells">
                <div v-for="cell in inventoryPack.cells" :key="`inv-cell-${cell}`" class="inv-pack-cell"></div>
              </div>
              <GridCollectionTile
                v-for="entry in inventoryPack.placed"
                :key="entry.item.uid"
                class="inv-tile"
                :class="{
                  'touch-draggable': canExhibitQuality(entry.item.quality),
                }"
                :style="invTileStyle(entry)"
                :icon="itemGridIconUrl(entry.item.itemId)"
                :alt="entry.item.name"
                :color="QUALITY_META[entry.item.quality]?.color"
                :selected="selectedInventoryUids.includes(entry.item.uid)"
                :dimmed="dragState?.uid === entry.item.uid"
                :grabbable="canExhibitQuality(entry.item.quality)"
                :title="`${entry.item.name} · ${qualityLabel(entry.item)} · ${entry.item.w}×${entry.item.h} · ${formatMoney(entry.item.price)}`"
                @pointerdown="startPointerDrag(entry.item, 'inventory', $event)"
                @pointermove="movePointerDrag"
                @pointerup="finishPointerDrag"
                @pointercancel="cancelPointerDrag"
                @click="selectInventory(entry.item)"
              >
                <template #fallback>
                  <span class="inv-tile-glyph" :style="{ color: QUALITY_META[entry.item.quality]?.color }">{{ entry.item.name.slice(0, 1) }}</span>
                </template>
              </GridCollectionTile>
            </div>
          </template>
        </div>
      </section>

      <section class="hud-panel warehouse-sell-panel">
        <div class="sell-quality-block">
          <span class="sell-label">品级</span>
          <div class="sell-quality-list">
            <button
              v-for="option in sellQualityOptions"
              :key="option.quality"
              class="warehouse-quality-chip"
              :class="{ active: isSellQualityFullySelected(option.quality) }"
              :data-quality="option.quality"
              :style="{ '--quality-color': option.color }"
              :disabled="option.count === 0"
              :title="`${option.label} · ${option.count} 件`"
              :aria-label="`${option.label} · ${option.count} 件`"
              @click="toggleSellQuality(option.quality)"
            >
              <span class="quality-dot"></span>
            </button>
          </div>
        </div>
        <div class="sell-action-row">
          <span class="sell-selection-summary">
            <template v-if="selectedInventoryItems.length">
              已选 {{ selectedInventoryItems.length }} 件 · 总价值 <b>{{ formatMoney(selectedInventoryValue) }}</b>
            </template>
            <template v-else>未勾选藏品</template>
          </span>
          <button class="btn warehouse-sell-btn" :disabled="!selectedInventoryItems.length" @click="sellSelected">出售</button>
        </div>
      </section>
    </div>
    <Teleport to="body">
      <GridCollectionTile
        v-if="dragGhost"
        class="warehouse-drag-ghost"
        :class="{ invalid: hoverCell && !dragPlacementValid }"
        :style="dragGhost.style"
        :icon="dragGhost.icon"
        :alt="dragGhost.name"
        :color="dragGhost.color"
      >
        <template #fallback>
          <span class="warehouse-drag-glyph">{{ dragGhost.name.slice(0, 1) }}</span>
        </template>
        <template #footer>
          <span class="warehouse-drag-size">{{ dragGhost.size }}</span>
        </template>
      </GridCollectionTile>
    </Teleport>
  </div>
</template>

<style scoped>
.warehouse-page {
  overflow: hidden;
}

.warehouse-sub {
  margin: 2px 0 0;
  font-size: 12px;
}

.warehouse-head-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.wh-pill {
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(18, 17, 22, 0.85);
  border: 1px solid var(--line);
  color: var(--text-dim);
  white-space: nowrap;
}

.wh-pill b {
  color: var(--gold);
  margin-left: 4px;
}

.warehouse-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 0.85fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 12px;
}

.case-panel {
  grid-column: 1;
  grid-row: 1 / 3;
}

.inventory-panel {
  grid-column: 2;
  grid-row: 1;
}

.case-head {
  gap: 8px;
  flex-wrap: nowrap;
}

.warehouse-panel-head {
  height: 42px;
  min-height: 42px;
  padding: 0 10px;
  gap: 8px;
  flex-wrap: nowrap;
  overflow: hidden;
}

.warehouse-head-action {
  height: 26px;
  min-height: 26px;
  padding: 0 8px;
  font-size: 10px;
  flex: 0 0 auto;
}

.case-head-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}

.case-head-income {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  min-width: 0;
  white-space: nowrap;
  font-weight: 500;
}

.case-metric-label {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.case-head-title b,
.case-head-income b {
  font-family: var(--mono);
  font-size: 11px;
}

.case-unit {
  color: var(--text-faint);
  font-size: 8px;
}

.case-rate {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
}

.case-head-income .btn {
  height: 26px;
  min-height: 26px;
  padding: 0 8px;
  font-size: 10px;
}

.case-panel .case-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background:
    radial-gradient(700px 300px at 50% 0%, rgba(255, 120, 120, 0.16), transparent 70%),
    linear-gradient(180deg, #3a1218, #1d0a0e 70%);
}

.case-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.case-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(15, 1fr);
  grid-template-rows: repeat(8, 1fr);
  border: 3px solid #b98a4a;
  border-radius: 6px;
  box-shadow:
    inset 0 0 40px rgba(0, 0, 0, 0.65),
    0 10px 26px rgba(0, 0, 0, 0.45);
  background:
    radial-gradient(60% 60% at 50% 40%, rgba(160, 40, 55, 0.55), rgba(60, 14, 22, 0.9)),
    repeating-linear-gradient(90deg, rgba(255, 200, 160, 0.05) 0 1px, transparent 1px calc(100% / 15)),
    repeating-linear-gradient(0deg, rgba(255, 200, 160, 0.05) 0 1px, transparent 1px calc(100% / 8));
  overflow: hidden;
}

.case-cell {
  border: 1px solid rgba(255, 210, 170, 0.07);
}

.case-cell.cell-hot {
  background: rgba(255, 210, 120, 0.22);
  box-shadow: inset 0 0 0 1px rgba(255, 220, 150, 0.7);
}

.case-cell.cell-hot.cell-invalid {
  background: rgba(255, 78, 92, 0.22);
  box-shadow: inset 0 0 0 1px rgba(255, 110, 120, 0.8);
}

.case-item {
  position: absolute;
  min-width: 0;
  min-height: 0;
  touch-action: none;
  -webkit-touch-callout: none;
}

.case-glyph {
  font-size: 18px;
  font-weight: 900;
  line-height: 1;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.7);
}

.case-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: rgba(255, 235, 220, 0.6);
  font-size: 13px;
  pointer-events: none;
}

.case-hint {
  margin: 0;
  font-size: 11px;
}

.inventory-panel .hud-panel-head {
  gap: 8px;
}

.inventory-panel.drop-target {
  border-color: var(--line-gold);
  box-shadow:
    inset 0 0 0 1px rgba(228, 179, 101, 0.45),
    0 0 18px rgba(228, 179, 101, 0.14);
}

.inventory-panel.drop-target .hud-panel-body {
  background: rgba(228, 179, 101, 0.045);
}

.sort-btn {
  margin-left: auto;
  padding: 4px 10px;
  font-size: 11px;
}

.inventory-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}

/* 库存按 10 列格子铺开（与拍卖箱子一致的占格逻辑） */
.inventory-panel .hud-panel-body {
  overflow-y: auto;
}

.warehouse-sell-panel {
  grid-column: 2;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  gap: 6px;
  min-height: 0;
  padding: 6px 8px;
}

.sell-quality-block {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
}

.sell-label {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 800;
  color: var(--text-dim);
}

.sell-quality-list {
  display: grid;
  grid-template-columns: repeat(6, 24px);
  justify-content: end;
  gap: 4px;
}

.warehouse-quality-chip {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.045);
  cursor: pointer;
}

.warehouse-quality-chip .quality-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--quality-color);
}

.warehouse-quality-chip:disabled {
  opacity: 0.25;
  cursor: default;
}

.warehouse-quality-chip.active {
  border-color: #f0f0f2;
  box-shadow: 0 0 0 2px rgba(230, 230, 235, 0.2);
}

.sell-action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sell-selection-summary {
  flex: 1;
  min-width: 0;
  text-align: left;
  color: var(--text-faint);
  font-size: 11px;
  white-space: nowrap;
}

.sell-selection-summary b {
  color: var(--gold);
}

.warehouse-sell-btn {
  min-width: 72px;
  min-height: 38px;
  margin: 0;
  padding: 6px 16px;
  border-radius: 8px;
}

.inv-pack {
  position: relative;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  background:
    radial-gradient(70% 60% at 50% 20%, rgba(60, 52, 90, 0.35), transparent 70%),
    #121117;
}

.inv-pack-cells {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  grid-auto-rows: 1fr;
}

.inv-pack-cell {
  border: 1px solid rgba(255, 255, 255, 0.04);
  background: rgba(255, 255, 255, 0.012);
}

.inv-tile {
  position: absolute;
  transition: filter 0.12s ease, box-shadow 0.12s ease;
}

.inv-tile.touch-draggable {
  touch-action: none;
  -webkit-touch-callout: none;
}

.inv-tile:hover {
  filter: brightness(1.16);
  z-index: 2;
}

.inv-tile-glyph {
  font-size: 18px;
  font-weight: 900;
  line-height: 1;
}

.warehouse-drag-ghost {
  position: fixed;
  z-index: 10000;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55), 0 0 18px rgba(255, 255, 255, 0.12);
  pointer-events: none;
  opacity: 0.92;
}

.warehouse-drag-ghost.invalid {
  filter: sepia(1) saturate(3) hue-rotate(315deg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55), 0 0 0 2px rgba(255, 78, 92, 0.8);
}

.warehouse-drag-glyph {
  font-size: 24px;
  font-weight: 900;
}

.warehouse-drag-size {
  position: absolute;
  right: 4px;
  bottom: 3px;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.62);
  color: rgba(255, 255, 255, 0.86);
  font-size: 9px;
  line-height: 1.5;
}

.inv-tile-size {
  position: absolute;
  right: 2px;
  bottom: 1px;
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.45);
  color: rgba(255, 255, 255, 0.75);
  font-size: 8px;
  line-height: 1.5;
}

.inv-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  min-width: 0;
  cursor: pointer;
  transition: 0.15s;
}

.inv-item.inv-red {
  border-color: rgba(255, 120, 120, 0.45);
  cursor: grab;
}

.inv-item.selected {
  outline: 2px solid var(--gold);
  outline-offset: 1px;
}

.inv-item.inv-disabled {
  cursor: not-allowed;
  opacity: 0.72;
}

.inv-visual {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.inv-glyph {
  font-size: 22px;
  font-weight: 900;
  line-height: 1;
}

.inv-icon {
  width: 56px;
  height: 56px;
  object-fit: contain;
  align-self: center;
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.45));
}

.inv-size {
  font-size: 9px;
  color: var(--text-faint);
}

.inv-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.inv-name {
  font-size: 12px;
  font-weight: 800;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inv-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--text-faint);
  min-width: 0;
}

.q-badge {
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(255, 95, 109, 0.18);
  border: 1px solid rgba(255, 95, 109, 0.5);
  color: #ff8a95;
  font-size: 9px;
  white-space: nowrap;
}

.q-badge.special {
  background: linear-gradient(90deg, rgba(255, 214, 110, 0.24), rgba(255, 45, 85, 0.2));
  border-color: rgba(255, 214, 110, 0.75);
  color: #ffd76e;
  font-weight: 800;
}

.inv-price {
  font-size: 11px;
  color: var(--gold);
  font-weight: 800;
}

.inv-actions {
  display: flex;
  gap: 4px;
  margin-top: 2px;
}

.inv-actions .btn {
  padding: 3px 8px;
  font-size: 10px;
}

.empty-line {
  color: var(--text-faint);
  font-size: 13px;
  padding: 14px 4px;
}

@media (max-width: 900px) and (orientation: portrait) {
  .warehouse-page {
    overflow-y: auto;
  }
  .warehouse-body {
    display: flex;
    flex-direction: column;
  }
  .warehouse-sell-panel {
    flex-wrap: nowrap;
  }
  .sell-selection-summary {
    flex: 1;
    text-align: left;
  }
  .case-grid {
    max-height: none;
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .warehouse-body {
    grid-template-columns: minmax(0, 1.6fr) minmax(0, 0.85fr);
  }
  .case-grid {
    min-height: 120px;
  }
}
@media (orientation: landscape) and (max-height: 480px) {
  .warehouse-page .case-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 7px;
    font-size: 10px;
  }

  .warehouse-panel-head {
    height: 34px;
    min-height: 34px;
    padding: 0 7px;
    gap: 6px;
  }

  .case-head-title,
  .case-head-income {
    gap: 3px;
    min-width: 0;
  }

  .case-head-income {
    flex-wrap: nowrap;
  }

  .case-metric-label {
    font-size: 8px;
  }

  .case-head-title b,
  .case-head-income b {
    font-size: 11px;
  }

  .case-unit,
  .case-rate {
    font-size: 8px;
  }

  .case-head-income .btn {
    height: 22px;
    min-height: 22px;
    padding: 0 6px;
    font-size: 9px;
  }

  .warehouse-head-action {
    height: 22px;
    min-height: 22px;
    padding: 0 6px;
    font-size: 9px;
  }

  .case-hint {
    display: none;
  }
  .case-body {
    gap: 0;
  }

}

/* ---------- Private storage visual pass ---------- */

.warehouse-bar {
  flex: 0 0 auto;
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 13px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background:
    linear-gradient(90deg, rgba(121, 187, 164, 0.06), transparent 42%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.96), rgba(10, 10, 13, 0.98));
}

.warehouse-bar-title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.warehouse-bar-icon {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line-gold);
  border-radius: 50%;
  color: var(--gold);
  background: rgba(228, 179, 101, 0.06);
}

.warehouse-bar-icon svg {
  width: 16px;
  height: 16px;
  stroke-width: 1.5;
}

.warehouse-bar h1 {
  margin: 3px 0 0;
  font-family: var(--serif);
  font-size: 25px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.warehouse-bar-stats {
  display: flex;
  align-items: stretch;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--line);
}

.warehouse-bar-stats > div {
  min-width: 102px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 11px;
  background: rgba(8, 8, 10, 0.66);
}

.warehouse-bar-stats span {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.11em;
}

.warehouse-bar-stats b {
  color: var(--text);
  font-family: var(--mono);
  font-size: 11px;
}

.warehouse-bar-stats b svg {
  width: 10px;
  height: 10px;
  margin-right: 4px;
  vertical-align: -1px;
}

.case-panel,
.inventory-panel,
.warehouse-sell-panel {
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.28);
}

.case-panel .case-body {
  background:
    linear-gradient(180deg, rgba(85, 25, 34, 0.5), rgba(22, 9, 12, 0.95)),
    #160c0e;
}

.case-grid {
  border-color: #9e7650;
  box-shadow:
    inset 0 0 46px rgba(0, 0, 0, 0.62),
    0 18px 36px rgba(0, 0, 0, 0.3);
}

.inv-pack {
  border-radius: 6px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.025), transparent 25%),
    #0b0b0e;
}

.warehouse-sell-btn {
  color: #1b130a;
  border-color: rgba(255, 231, 191, 0.35);
  background: linear-gradient(180deg, var(--gold-2), var(--gold));
}

@media (orientation: landscape) and (max-height: 520px) {
  .warehouse-bar {
    min-height: 38px;
    padding: 4px 9px;
  }

  .warehouse-bar-icon {
    width: 27px;
    height: 27px;
  }

  .warehouse-bar h1 {
    font-size: 16px;
  }

  .warehouse-bar .section-kicker,
  .warehouse-bar-stats span {
    display: none;
  }

  .warehouse-bar-stats > div {
    min-width: 84px;
    padding: 4px 7px;
  }
}
</style>
