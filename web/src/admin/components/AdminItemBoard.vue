<script setup lang="ts">
import { computed } from 'vue'
import type { CSSProperties } from 'vue'
import GridCollectionTile from '../../components/GridCollectionTile.vue'
import { adminItemImage, qualityColor } from '../itemVisual'
import { money, qualityLabel } from '../format'

export interface AdminBoardItem {
  uid: string
  itemId?: string | null
  name: string
  quality: string
  category?: string | null
  shape?: string | null
  w: number
  h: number
  x: number
  y: number
  image?: string | null
  price?: number | null
  realPrice?: number | null
}

const props = withDefaults(
  defineProps<{
    items: AdminBoardItem[]
    cols: number
    rows: number
    maxWidth?: string
  }>(),
  {
    maxWidth: '100%',
  },
)

const safeCols = computed(() => Math.max(1, Math.round(props.cols)))
const safeRows = computed(() => Math.max(1, Math.round(props.rows)))
const cells = computed(() => Array.from(
  { length: safeCols.value * safeRows.value },
  (_, index) => ({
    key: index,
    alt: (Math.floor(index / safeCols.value) + index % safeCols.value) % 2 === 1,
  }),
))

const boardStyle = computed<CSSProperties>(() => ({
  '--admin-board-cols': safeCols.value,
  '--admin-board-rows': safeRows.value,
  aspectRatio: `${safeCols.value} / ${safeRows.value}`,
  maxWidth: props.maxWidth,
}))

function tileStyle(item: AdminBoardItem): CSSProperties {
  const x = Math.min(safeCols.value - 1, Math.max(0, Math.round(item.x)))
  const y = Math.min(safeRows.value - 1, Math.max(0, Math.round(item.y)))
  const w = Math.min(Math.max(1, Math.round(item.w)), safeCols.value - x)
  const h = Math.min(Math.max(1, Math.round(item.h)), safeRows.value - y)
  return {
    position: 'absolute',
    left: `${(x / safeCols.value) * 100}%`,
    top: `${(y / safeRows.value) * 100}%`,
    '--admin-tile-width': `${(w / safeCols.value) * 100}%`,
    '--admin-tile-height': `${(h / safeRows.value) * 100}%`,
  }
}

function tileTitle(item: AdminBoardItem): string {
  const value = item.realPrice ?? item.price
  return [
    item.name,
    qualityLabel(item.quality),
    `${item.w}×${item.h}`,
    value == null ? '' : money(value),
  ].filter(Boolean).join(' · ')
}
</script>

<template>
  <div class="admin-item-board" :style="boardStyle" role="img" :aria-label="`${safeCols}×${safeRows} 藏品格位`">
    <div class="admin-item-board-cells" aria-hidden="true">
      <span
        v-for="cell in cells"
        :key="cell.key"
        class="admin-item-board-cell"
        :class="{ alt: cell.alt }"
      ></span>
    </div>
    <GridCollectionTile
      v-for="item in items"
      :key="item.uid"
      class="admin-item-board-tile"
      :style="tileStyle(item)"
      :icon="adminItemImage(item)"
      :alt="item.name"
      :color="qualityColor(item.quality)"
      :title="tileTitle(item)"
    >
      <template #fallback>
        <span class="admin-item-board-fallback" :style="{ color: qualityColor(item.quality) }">
          {{ item.name.slice(0, 1) }}
        </span>
      </template>
    </GridCollectionTile>
  </div>
</template>

<style scoped>
.admin-item-board {
  position: relative;
  width: 100%;
  overflow: hidden;
  border: 1px solid var(--admin-line-strong);
  border-radius: 8px;
  background: #0e1214;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.35);
}

.admin-item-board-cells {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(var(--admin-board-cols), minmax(0, 1fr));
  grid-template-rows: repeat(var(--admin-board-rows), minmax(0, 1fr));
}

.admin-item-board-cell {
  min-width: 0;
  min-height: 0;
  border-right: 1px solid rgba(255, 255, 255, 0.035);
  border-bottom: 1px solid rgba(255, 255, 255, 0.035);
  background: rgba(255, 255, 255, 0.012);
}

.admin-item-board-cell.alt {
  background: rgba(124, 92, 255, 0.045);
}

.admin-item-board-tile {
  position: absolute;
  width: var(--admin-tile-width) !important;
  height: var(--admin-tile-height) !important;
}

.admin-item-board-fallback {
  position: relative;
  z-index: 1;
  font-size: 12px;
  font-weight: 800;
}
</style>
