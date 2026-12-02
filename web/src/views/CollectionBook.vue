<script setup lang="ts">
// 藏品图鉴（真实数据版）：227 件真实藏品，按品质分组/筛选
import { computed, ref } from 'vue'
import type { Ref } from 'vue'
import { Search } from '@lucide/vue'
import { CATEGORIES, CATEGORY_LABEL, QUALITY_KEYS, QUALITY_META, displayQuality } from '../data/realConfig'
import { realGameData } from '../data/realGameData'
import { itemBookIconUrl } from '../data/itemIcons'
import { itemCategoryIconUrl, itemSizeIconUrl } from '../data/itemBadges'
import { useRealPlayerStore } from '../stores/realPlayerStore'
import { formatMoney } from '../utils/format'
import type { RealQuality } from '../types-real'

const player = useRealPlayerStore()

const ITEMS = realGameData.ITEMS

const selectedQualities = ref<RealQuality[]>([])
const selectedCategories = ref<string[]>([])
const selectedSizes = ref<string[]>([])

const unlockedIds = computed(() => new Set(Object.keys(player.collectionBook)))

const qualityFilters = computed(() =>
  QUALITY_KEYS.map((quality) => ({
    key: quality as RealQuality,
    label: QUALITY_META[quality].label,
    color: QUALITY_META[quality].color,
    count: ITEMS.filter((item) => displayQuality(item.quality) === quality).length,
  })),
)

/** 5×5 尺寸阵列：行=高度、列=宽度，左上 1×1，右下 5×5 */
const sizeOptions = computed(() =>
  Array.from({ length: 5 }, (_, row) =>
    Array.from({ length: 5 }, (_, col) => {
      const w = col + 1
      const h = row + 1
      return {
        key: `${w}x${h}`,
        w,
        h,
        count: ITEMS.filter((item) => item.w === w && item.h === h).length,
      }
    }),
  ).flat(),
)

const groups = computed(() =>
  QUALITY_KEYS.filter(
    (quality) => selectedQualities.value.length === 0 || selectedQualities.value.includes(quality),
  )
    .map((quality) => {
      const items = ITEMS.filter(
        (item) =>
          displayQuality(item.quality) === quality &&
          (selectedCategories.value.length === 0 || selectedCategories.value.includes(item.category)) &&
          (selectedSizes.value.length === 0 || selectedSizes.value.includes(`${item.w}x${item.h}`)),
      )
      return { quality, meta: QUALITY_META[quality], items, count: items.length }
    })
    .filter((group) => group.items.length > 0),
)

function toggleIn<T>(listRef: Ref<T[]>, value: T): void {
  const index = listRef.value.indexOf(value)
  if (index >= 0) listRef.value.splice(index, 1)
  else listRef.value.push(value)
}

function toggleQuality(key: 'all' | RealQuality): void {
  if (key === 'all') {
    selectedQualities.value = []
    return
  }
  toggleIn(selectedQualities, key)
}

function toggleCategory(category: string): void {
  if (category === 'all') {
    selectedCategories.value = []
    return
  }
  toggleIn(selectedCategories, category)
}

function toggleSize(w: number, h: number): void {
  toggleIn(selectedSizes, `${w}x${h}`)
}

function resetFilters(): void {
  selectedQualities.value = []
  selectedCategories.value = []
  selectedSizes.value = []
}

function isUnlocked(id: string): boolean {
  return unlockedIds.value.has(id)
}

function categoryLabel(category: string): string {
  return CATEGORY_LABEL[category] ?? category
}
</script>

<template>
  <div class="fadein hud-page book-page">
    <div class="book-body">
      <aside class="hud-panel book-filters">
        <div class="hud-panel-head">筛选</div>
        <div class="hud-panel-body">
          <div class="filter-block">
            <div class="filter-label">品质</div>
            <div class="quality-dots">
              <button
                v-for="filter in qualityFilters"
                :key="filter.key"
                class="quality-dot-btn dot dot-only"
                :class="{ active: selectedQualities.includes(filter.key) }"
                :style="{ '--dot': filter.color }"
                :title="filter.label"
                :aria-label="filter.label"
                @click="toggleQuality(filter.key)"
              >
                <span class="dot-circle"></span>
              </button>
            </div>
          </div>
          <div class="filter-block">
            <div class="filter-label">品类</div>
            <div class="category-icon-grid">
              <button
                v-for="category in CATEGORIES"
                :key="category"
                class="filter-icon-button category-icon-button"
                :class="{ active: selectedCategories.includes(category) }"
                :title="categoryLabel(category)"
                :aria-label="categoryLabel(category)"
                @click="toggleCategory(category)"
              >
                <img
                  v-if="itemCategoryIconUrl(category)"
                  :src="itemCategoryIconUrl(category) ?? undefined"
                  alt=""
                  aria-hidden="true"
                  draggable="false"
                />
              </button>
            </div>
          </div>
          <div class="filter-block">
            <div class="filter-label">尺寸</div>
            <div class="size-matrix">
              <button
                v-for="size in sizeOptions"
                :key="size.key"
                class="filter-icon-button size-icon-button"
                :class="{ active: selectedSizes.includes(size.key), empty: size.count === 0 }"
                :title="`${size.w}×${size.h} · ${size.count} 件`"
                :aria-label="`${size.w}×${size.h}，${size.count} 件`"
                @click="toggleSize(size.w, size.h)"
              >
                <img
                  v-if="itemSizeIconUrl(size.w, size.h)"
                  :src="itemSizeIconUrl(size.w, size.h) ?? undefined"
                  alt=""
                  aria-hidden="true"
                  draggable="false"
                />
              </button>
            </div>
          </div>
          <button class="btn btn-block" @click="resetFilters">清空筛选</button>
        </div>
      </aside>

      <section class="hud-panel book-main">
        <div class="hud-panel-head">
          图鉴列表
          <span class="accent">{{ unlockedIds.size }}/{{ ITEMS.length }} · {{ groups.reduce((sum, group) => sum + group.count, 0) }} 件</span>
        </div>
        <div class="hud-panel-body book-scroll">
          <div v-if="groups.length === 0" class="empty-card">
            <div class="empty-icon"><Search /></div>
            <h3 style="margin: 8px 0">该筛选下暂无藏品</h3>
            <p class="muted">暂无符合条件的藏品。</p>
            <button class="btn btn-primary" @click="resetFilters">重置筛选</button>
          </div>

          <div v-for="group in groups" :key="group.quality" class="quality-group">
            <div class="group-head">
              <h3 class="group-title">
                <span class="q-dot big" :style="{ background: group.meta.color }"></span>
                {{ group.meta.label }}藏品
              </h3>
            </div>

            <div class="book-grid">
              <div
                v-for="item in group.items"
                :key="item.id"
                class="book-item"
                :class="{ locked: !isUnlocked(item.id) }"
                :style="isUnlocked(item.id) ? { borderColor: group.meta.color + '66', background: 'linear-gradient(160deg, ' + group.meta.color + '30, rgba(20,20,24,0.94) 70%)' } : {}"
              >
                <div class="item-visual">
                  <span class="item-name item-visual-name">{{ item.name }}</span>
                  <img
                    v-if="itemBookIconUrl(item.id)"
                    class="item-art"
                    :src="itemBookIconUrl(item.id) ?? undefined"
                    :alt="item.name"
                    loading="lazy"
                    draggable="false"
                  />
                  <span v-else>{{ item.name.slice(0, 1) }}</span>
                  <img
                    v-if="itemCategoryIconUrl(item.category)"
                    class="item-meta-icon item-category-icon"
                    :src="itemCategoryIconUrl(item.category) ?? undefined"
                    alt=""
                    aria-hidden="true"
                  />
                  <img
                    v-if="itemSizeIconUrl(item.w, item.h)"
                    class="item-meta-icon item-size-icon"
                    :src="itemSizeIconUrl(item.w, item.h) ?? undefined"
                    alt=""
                    aria-hidden="true"
                  />
                </div>
                <div class="item-price">{{ formatMoney(item.price) }}</div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.progress-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.progress-count {
  font-size: 22px;
  font-weight: 800;
}

.progress-track {
  height: 10px;
  margin-top: 10px;
  background: var(--bg);
  border-radius: 999px;
  overflow: hidden;
  border: 1px solid var(--line);
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--accent-2), var(--gold));
  transition: width 0.3s;
}

.progress-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
  font-size: 12px;
  margin-top: 8px;
}

.filter-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.filter-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.filter-label {
  flex: 0 0 auto;
  font-size: 12px;
  line-height: 26px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--text-dim);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: 0.15s;
}

.chip:hover {
  color: var(--text);
  border-color: var(--line-2);
}

.chip.active {
  color: #fff;
  border-color: var(--accent);
  background: var(--bg-3);
}

.chip-count {
  font-size: 10px;
  color: var(--text-faint);
  font-weight: 400;
}

.chip.active .chip-count {
  color: inherit;
  opacity: 0.75;
}

.quality-group {
  min-width: 0;
}

.group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.group-title {
  margin: 0;
  font-size: 17px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.q-dot.big {
  width: 12px;
  height: 12px;
  margin-right: 0;
}

.book-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 10px;
}

.book-item {
  min-width: 0;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.book-item.locked {
  opacity: 0.55;
}

.item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.item-name {
  font-weight: 700;
  font-size: 14px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.item-name.masked {
  letter-spacing: 1px;
  color: var(--text-faint);
}


.item-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.badge.ghost {
  background: var(--bg-3);
  color: var(--text-dim);
  border: 1px solid var(--line);
  font-size: 10px;
  font-weight: 500;
}

.item-price {
  margin-top: 2px;
  text-align: center;
  font-size: 15px;
  font-weight: 900;
  color: var(--gold);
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
  .book-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .filter-row {
    flex-direction: column;
    gap: 6px;
  }
  .filter-label {
    line-height: 1.4;
  }
}

/* ---- 图鉴 HUD：左侧筛选栏 + 右侧卡片网格（参考官方） ---- */
.book-page {
  overflow: hidden;
}

.book-sub {
  margin: 2px 0 0;
  font-size: 12px;
}

.book-progress {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 7px 14px;
  border-radius: 999px;
  background: rgba(18, 17, 22, 0.85);
  border: 1px solid var(--line);
  white-space: nowrap;
}

.book-progress .progress-count {
  font-size: 16px;
}

.book-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 250px minmax(0, 1fr);
  gap: 12px;
}

.book-filters .hud-panel-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}

.filter-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.filter-multi {
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--text-faint);
  opacity: 0.8;
}

/* 5×5 尺寸阵列：行=高度，列=宽度，左上 1×1 → 右下 5×5 */
.size-matrix {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 5px;
}

.category-icon-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}

.filter-icon-button {
  position: relative;
  width: 100%;
  display: grid;
  place-items: center;
  padding: 4px;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.025);
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, opacity 0.14s ease;
}

.filter-icon-button:hover {
  border-color: var(--line-gold);
  background: rgba(228, 179, 101, 0.055);
}

.filter-icon-button.active {
  border-color: rgba(228, 179, 101, 0.7);
  background: rgba(228, 179, 101, 0.1);
  box-shadow: inset 0 0 0 1px rgba(228, 179, 101, 0.2);
}

.filter-icon-button img {
  display: block;
  object-fit: contain;
  pointer-events: none;
}

.category-icon-button {
  min-height: 0;
  aspect-ratio: 1;
  padding: 2px;
}

.category-icon-button img {
  width: min(30px, 88%);
  aspect-ratio: 1;
  opacity: 0.86;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.65));
}

.category-icon-button.active img {
  opacity: 1;
}

.size-icon-button {
  aspect-ratio: 1;
}

.size-icon-button img {
  width: min(28px, 84%);
  aspect-ratio: 1;
  opacity: 0.48;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.7));
}

.size-icon-button.active img {
  opacity: 1;
  filter: drop-shadow(0 0 4px rgba(228, 179, 101, 0.42));
}

.size-icon-button.empty {
  opacity: 0.32;
}

.size-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 4px 2px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-dim);
  font-size: 10px;
  cursor: pointer;
  transition: 0.12s;
}

.size-cell:hover {
  border-color: var(--line-2);
  color: #fff;
}

.size-cell.active {
  background: rgba(255, 159, 67, 0.2);
  border-color: rgba(255, 159, 67, 0.75);
  color: #fff;
}

.size-cell.empty {
  opacity: 0.35;
}

.size-cell-label {
  font-weight: 800;
}

.size-cell-count {
  font-size: 8px;
  color: var(--text-faint);
}

.book-filters .filter-label {
  font-size: 11px;
  letter-spacing: 2px;
  color: var(--text-faint);
  font-weight: 800;
}

.quality-dots {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}

.quality-dot-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-dim);
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.quality-dot-btn.active {
  border-color: var(--orange);
  color: #fff;
  background: rgba(255, 159, 67, 0.16);
}

.quality-dot-btn.dot-only {
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  padding: 0;
  justify-content: center;
  border-radius: 50%;
}

.quality-dot-btn.dot-only .dot-circle {
  width: 16px;
  height: 16px;
}

.quality-dot-btn.dot-only.active {
  box-shadow: 0 0 0 2px rgba(255, 159, 67, 0.55);
}

.quality-dot-btn .dot-circle {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--dot, #fff);
}

.book-filters .chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.book-filters .chip {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-dim);
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.book-filters .chip.active {
  border-color: var(--orange);
  color: #fff;
  background: rgba(255, 159, 67, 0.18);
}

.book-filters .progress-track {
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.book-filters .progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--orange-2), var(--orange));
}

.progress-note {
  margin-top: 4px;
}

.book-main .hud-panel-body {
  overflow: auto;
}

.quality-group {
  margin-bottom: 14px;
}

.quality-group:last-child {
  margin-bottom: 0;
}

.book-main .group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}

.book-main .group-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
}

.book-main .book-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 10px;
}

.book-main .book-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.045);
  min-width: 0;
}

.book-main .book-item.locked {
  opacity: 0.45;
  filter: grayscale(0.6);
}

.item-visual {
  position: relative;
  display: grid;
  place-items: center;
  height: 112px;
  border-radius: 8px;
  background: radial-gradient(60% 70% at 50% 40%, rgba(255, 255, 255, 0.1), rgba(0, 0, 0, 0.28));
  color: rgba(255, 255, 255, 0.78);
  font-size: 26px;
  font-weight: 900;
  overflow: hidden;
}

.item-visual .item-art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 6px;
  filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.45));
}

.book-main .book-item.locked .item-visual .item-art {
  filter: grayscale(1) brightness(0.35) opacity(0.75);
}

.item-meta-icon {
  position: absolute;
  z-index: 2;
  display: block;
  object-fit: contain;
  pointer-events: none;
}

.item-category-icon {
  left: 6px;
  bottom: 5px;
  width: clamp(16px, 18%, 24px);
  height: auto;
  aspect-ratio: 1;
  opacity: 0.92;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.75));
}

.item-size-icon {
  right: 6px;
  bottom: 5px;
  width: clamp(14px, 16%, 21px);
  height: auto;
  aspect-ratio: 1;
  opacity: 0.82;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9));
}

.book-main .item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.book-main .item-name {
  font-size: 12px;
  font-weight: 800;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.book-main .item-visual-name {
  position: absolute;
  top: 6px;
  left: 7px;
  right: 7px;
  z-index: 3;
  text-align: left;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
  pointer-events: none;
}

.book-main .item-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.book-main .badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  font-weight: 700;
}

.book-main .badge.ghost {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-dim);
}

.book-main .item-price {
  text-align: center;
  padding-top: 2px;
  font-size: 12px;
  font-weight: 900;
  color: var(--gold);
}

.book-main .empty-card {
  padding: 48px 20px;
  text-align: center;
}

@media (max-width: 900px) and (orientation: portrait) {
  .book-page {
    overflow-y: auto;
  }
  .book-body {
    display: flex;
    flex-direction: column;
  }
  .book-filters .hud-panel-body {
    max-height: 220px;
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .book-body {
    grid-template-columns: 210px minmax(0, 1fr);
  }
  .book-main .book-grid {
    grid-template-columns: repeat(auto-fill, minmax(126px, 1fr));
  }
  .item-visual {
    height: 56px;
  }

  .item-category-icon {
    left: 3px;
    bottom: 2px;
    width: 14px;
  }

  .item-size-icon {
    right: 3px;
    bottom: 2px;
    width: 12px;
  }

  .book-main .item-visual-name {
    top: 3px;
    left: 4px;
    right: 4px;
    font-size: 10px;
    line-height: 1.2;
  }

  .book-main .item-price {
    font-size: 10px;
  }
}

/* ---------- Archive visual pass ---------- */

.archive-bar {
  flex: 0 0 auto;
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 15px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background:
    linear-gradient(90deg, rgba(228, 179, 101, 0.075), transparent 44%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.96), rgba(10, 10, 13, 0.98));
}

.archive-bar h1 {
  margin: 3px 0 0;
  font-family: var(--serif);
  font-size: 25px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.archive-stats {
  display: flex;
  align-items: stretch;
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 6px;
  overflow: hidden;
}

.archive-stats > div {
  min-width: 105px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 12px;
  background: rgba(8, 8, 10, 0.64);
}

.archive-stats span {
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 7px;
  letter-spacing: 0.12em;
}

.archive-stats b {
  color: var(--gold-2);
  font-family: var(--mono);
  font-size: 12px;
}

.book-filters {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.02), transparent 25%),
    var(--panel);
}

.book-main .book-item {
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.02);
  transition: border-color 0.16s ease, background 0.16s ease;
}

.book-main .book-item:hover {
  border-color: var(--line-gold);
  background: rgba(228, 179, 101, 0.035);
}

.item-visual {
  border-radius: 5px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.03), transparent),
    #0b0b0e;
}

.quality-dot-btn.active,
.book-filters .chip.active {
  border-color: var(--line-gold);
  background: rgba(228, 179, 101, 0.1);
}

.quality-dot-btn.dot-only.active {
  box-shadow: 0 0 0 2px rgba(228, 179, 101, 0.42);
}

.book-filters .progress-fill {
  background: linear-gradient(90deg, var(--accent-2), var(--gold));
}

.empty-icon {
  color: var(--gold);
}

.empty-icon svg {
  width: 34px;
  height: 34px;
  stroke-width: 1.3;
}

@media (orientation: landscape) and (max-height: 520px) {
  .archive-bar {
    min-height: 38px;
    padding: 4px 10px;
  }

  .archive-bar h1 {
    font-size: 16px;
  }

  .archive-bar .section-kicker {
    display: none;
  }

  .archive-stats > div {
    min-width: 82px;
    padding: 4px 8px;
  }
}
</style>
