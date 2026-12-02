<script setup lang="ts">
/**
 * ItemGridDemo — ItemGrid 组件演示/验收页
 *
 * 内置一组模拟 PlacedItem + rows，覆盖 4 种 knowledge 状态与选中态：
 *   hidden（不绘制）/ outline（灰色轮廓）/ color（仅品质色锚点格）/
 *   color+outline（品质色形状+发光）/ full（+名称价格标签）。
 *
 * Lead 接入路由后即可截图验收（例如把 ItemGridDemo 挂到 /demo/grid）。
 * 无 props、无新依赖；点击物品切换选中，可切换 readonly 验证不响应点击。
 */
import { computed, ref } from 'vue'
import ItemGrid from './ItemGrid.vue'
import { realGameData } from '../data/realGameData'
import { formatMoney } from '../utils/format'
import type { ItemKnowledge, PlacedItem } from '../types-game'
import type { RealItem } from '../types-real'

/** 从真实藏品表按 id 取 def（模拟箱内物品） */
function def(id: string): RealItem {
  const found = realGameData.ITEMS.find((it) => it.id === id)
  if (!found) throw new Error(`ItemGridDemo: 未知藏品 id ${id}`)
  return found
}

function qualityLabel(key: RealItem['quality']): string {
  return realGameData.QUALITY_META.find((m) => m.key === key)?.label ?? key
}

/** 5 种 knowledge 组合 */
const K = {
  hidden: { quality: false, outline: false, category: false, full: false },
  outline: { quality: false, outline: true, category: false, full: false },
  color: { quality: true, outline: false, category: false, full: false },
  glow: { quality: true, outline: true, category: false, full: false },
  full: { quality: true, outline: true, category: true, full: true },
} satisfies Record<string, ItemKnowledge>

/** 演示用行数（1..25，取 16 行便于整屏截图） */
const ROWS = 16

/** 演示用箱内摆放（10×16，互不重叠；hidden 物品占格但不可见） */
const demoItems: PlacedItem[] = [
  { uid: 'd01', def: def('item-141'), x: 0, y: 0, knowledge: K.full },
  { uid: 'd02', def: def('item-091'), x: 4, y: 0, knowledge: K.glow },
  { uid: 'd03', def: def('item-099'), x: 7, y: 0, knowledge: K.full },
  { uid: 'd04', def: def('item-052'), x: 8, y: 0, knowledge: K.outline },
  { uid: 'd05', def: def('item-108'), x: 4, y: 2, knowledge: K.glow },
  { uid: 'd06', def: def('item-137'), x: 7, y: 2, knowledge: K.color },
  { uid: 'd07', def: def('item-097'), x: 7, y: 3, knowledge: K.outline },
  { uid: 'd08', def: def('item-116'), x: 9, y: 2, knowledge: K.full },
  { uid: 'd09', def: def('item-160'), x: 0, y: 5, knowledge: K.hidden },
  { uid: 'd10', def: def('item-165'), x: 5, y: 5, knowledge: K.color },
  { uid: 'd11', def: def('item-169'), x: 6, y: 5, knowledge: K.full },
  { uid: 'd12', def: def('item-147'), x: 8, y: 5, knowledge: K.outline },
  { uid: 'd13', def: def('item-151'), x: 9, y: 5, knowledge: K.glow },
  { uid: 'd14', def: def('item-156'), x: 9, y: 7, knowledge: K.full },
  { uid: 'd15', def: def('item-125'), x: 0, y: 10, knowledge: K.full },
  { uid: 'd16', def: def('item-067'), x: 4, y: 10, knowledge: K.glow },
  { uid: 'd17', def: def('item-064'), x: 7, y: 10, knowledge: K.full },
  { uid: 'd18', def: def('item-003'), x: 9, y: 10, knowledge: K.outline },
  { uid: 'd19', def: def('item-032'), x: 8, y: 4, knowledge: K.color },
  { uid: 'd20', def: def('item-045'), x: 4, y: 12, knowledge: K.full },
  { uid: 'd21', def: def('item-041'), x: 5, y: 12, knowledge: K.full },
  { uid: 'd22', def: def('item-016'), x: 9, y: 12, knowledge: K.outline },
  { uid: 'd23', def: def('item-021'), x: 0, y: 13, knowledge: K.glow },
  { uid: 'd24', def: def('item-017'), x: 2, y: 13, knowledge: K.hidden },
  { uid: 'd25', def: def('item-155'), x: 3, y: 15, knowledge: K.full },
  { uid: 'd26', def: def('item-012'), x: 4, y: 15, knowledge: K.hidden },
]

const selectedUid = ref<string | null>('d01')
const readonly = ref(false)
const hint = ref('初始选中：乔望尼金雕像（完整信息）')

const selectedText = computed(() => {
  const it = demoItems.find((i) => i.uid === selectedUid.value)
  if (!it) return '未选中'
  return `${it.def.name} · ${qualityLabel(it.def.quality)} · ${formatMoney(it.def.price)}`
})

/** 各状态数量，便于核对 4 种状态都覆盖 */
const counts = computed(() => {
  const c = { hidden: 0, outline: 0, color: 0, glow: 0, full: 0 }
  for (const it of demoItems) {
    const k = it.knowledge
    if (k.full) c.full += 1
    else if (k.outline) {
      if (k.quality) c.glow += 1
      else c.outline += 1
    } else if (k.quality) c.color += 1
    else c.hidden += 1
  }
  return c
})

function onSelect(uid: string) {
  selectedUid.value = uid
  const it = demoItems.find((i) => i.uid === uid)
  hint.value = it
    ? `已选中：${it.def.name}（${qualityLabel(it.def.quality)} · ${formatMoney(it.def.price)}）`
    : `已选中：${uid}`
}

function clearSelection() {
  selectedUid.value = null
  hint.value = '已清除选中（readonly=' + String(readonly.value) + '）'
}
</script>

<template>
  <div class="demo">
    <div class="demo-head">
      <h2>ItemGrid · 箱子棋盘演示</h2>
      <p>
        10 列 × {{ ROWS }} 行 · 基于真实藏品数据（QUALITY_META 品质色）· 点击已显示的藏品切换选中
      </p>
    </div>

    <div class="controls">
      <button class="chip" :class="{ on: readonly }" @click="readonly = !readonly">
        readonly：{{ readonly ? '开' : '关' }}
      </button>
      <button class="chip" @click="clearSelection">清除选中</button>
      <span class="selected-line">当前选中：{{ selectedText }}</span>
    </div>

    <div class="board-card">
      <ItemGrid
        :items="demoItems"
        :rows="ROWS"
        :selected-uid="selectedUid"
        :readonly="readonly"
        known-flow
        @select="onSelect"
      />
    </div>

    <div class="legend">
      <div class="legend-item">
        <span class="sw sw-hidden">？</span>
        <div>
          <b>hidden</b>（{{ counts.hidden }} 件）· 完全未知，不绘制，但占据格位
        </div>
      </div>
      <div class="legend-item">
        <span class="sw sw-outline"></span>
        <div><b>outline</b>（{{ counts.outline }} 件）· 灰色半透明圆角块（只知道轮廓）</div>
      </div>
      <div class="legend-item">
        <span class="sw sw-color"><i></i></span>
        <div><b>color</b>（{{ counts.color }} 件）· 只在锚点格 (x, y) 画品质色</div>
      </div>
      <div class="legend-item">
        <span class="sw sw-glow"></span>
        <div><b>color + outline</b>（{{ counts.glow }} 件）· 品质色形状 + 发光边</div>
      </div>
      <div class="legend-item">
        <span class="sw sw-full"><em>名</em><em>价</em></span>
        <div><b>full</b>（{{ counts.full }} 件）· 品质色形状 + 名称/价格标签 + 发光边</div>
      </div>
    </div>

    <p class="hint">{{ hint }}</p>
    <p class="hint faint">
      验收要点：宽屏棋盘 342px（每格 34px），390px 视口按容器收窄（约 32~34px/格）且不横向溢出；readonly 开关下点击不再 emit select。
    </p>
  </div>
</template>

<style scoped>
.demo {
  width: 100%;
  max-width: 420px;
  margin: 0 auto;
}

.demo-head h2 {
  margin: 0 0 4px;
  font-size: 18px;
}

.demo-head p {
  margin: 0 0 14px;
  color: var(--text-dim);
  font-size: 13px;
  line-height: 1.5;
}

.controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.chip {
  border: 1px solid var(--line-2);
  background: var(--bg-3);
  color: var(--text);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.chip.on {
  border-color: var(--gold);
  color: var(--gold);
  background: rgba(240, 200, 103, 0.1);
}

.selected-line {
  font-size: 12px;
  color: var(--text-dim);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.board-card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 8px;
  max-width: 100%;
}

.legend {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
  font-size: 13px;
  color: var(--text-dim);
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 10px;
}

.legend-item b {
  color: var(--text);
}

.sw {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 8px;
  color: #fff;
  overflow: hidden;
}

.sw-hidden {
  border: 1px dashed var(--line-2);
  color: var(--text-faint);
  font-size: 13px;
  background: rgba(255, 255, 255, 0.02);
}

.sw-outline {
  background: rgba(167, 162, 196, 0.14);
  border: 1px solid rgba(167, 162, 196, 0.42);
}

.sw-color {
  background: rgba(255, 255, 255, 0.02);
  border: 1px dashed var(--line-2);
}

.sw-color i {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  background: #b58aff;
}

.sw-glow {
  background: rgba(181, 138, 255, 0.22);
  border: 1px solid #b58aff;
  box-shadow: 0 0 9px rgba(181, 138, 255, 0.55);
}

.sw-full {
  background: rgba(181, 138, 255, 0.45);
  border: 1px solid #b58aff;
  box-shadow: 0 0 9px rgba(181, 138, 255, 0.55);
}

.sw-full em {
  font-style: normal;
  font-size: 7px;
  line-height: 1.1;
}

.hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-dim);
}

.faint {
  color: var(--text-faint);
}
</style>
