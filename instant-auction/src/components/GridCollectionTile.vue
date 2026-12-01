<script setup lang="ts">
import { computed } from 'vue'
import type { CSSProperties } from 'vue'

const props = withDefaults(
  defineProps<{
    icon?: string | null
    alt?: string
    color?: string
    selected?: boolean
    showCheck?: boolean
    dimmed?: boolean
    grabbable?: boolean
  }>(),
  {
    icon: null,
    alt: '',
    color: '#8a8f98',
    selected: false,
    showCheck: true,
    dimmed: false,
    grabbable: false,
  },
)

function alpha(color: string, opacity: number): string {
  const matched = /^#?([0-9a-f]{6})$/i.exec(color)
  if (!matched) return color
  const value = Number.parseInt(matched[1], 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`
}

const tileStyle = computed<CSSProperties>(() => ({
  '--tile-color': props.color,
  '--tile-color-center': alpha(props.color, 0.3),
  '--tile-color-edge': alpha(props.color, 0.55),
}))
</script>

<template>
  <div
    class="grid-collection-tile"
    :class="{
      selected: props.selected,
      dimmed: props.dimmed,
      grabbable: props.grabbable,
    }"
    :style="tileStyle"
  >
    <img
      v-if="props.icon"
      class="grid-collection-art"
      :src="props.icon"
      :alt="props.alt"
      loading="lazy"
      draggable="false"
    />
    <slot v-else name="fallback"></slot>

    <slot name="badge"></slot>
    <slot name="footer"></slot>
    <slot name="action"></slot>

    <span v-if="props.selected && props.showCheck" class="grid-collection-mask" aria-hidden="true">
      <span class="grid-collection-check">✓</span>
    </span>
  </div>
</template>

<style scoped>
.grid-collection-tile {
  position: relative;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 1px solid var(--tile-color);
  border-radius: 6px;
  overflow: hidden;
  background: #151318;
  box-shadow: none;
  user-select: none;
  -webkit-user-select: none;
}

.grid-collection-tile::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  background: radial-gradient(
    ellipse at center,
    var(--tile-color-center) 0%,
    var(--tile-color-edge) 100%
  );
  pointer-events: none;
}

.grid-collection-tile.grabbable,
.grid-collection-tile.grabbable .grid-collection-art {
  cursor: grab;
}

.grid-collection-tile.grabbable:active {
  cursor: grabbing;
}

.grid-collection-tile.dimmed {
  opacity: 0.34;
}

.grid-collection-art {
  position: absolute;
  inset: 10%;
  z-index: 1;
  display: block;
  width: 80%;
  height: 80%;
  object-fit: contain;
  object-position: center;
  pointer-events: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.5));
}

.grid-collection-mask {
  position: absolute;
  inset: 0;
  z-index: 7;
  display: grid;
  place-items: center;
  background: transparent;
  pointer-events: none;
}

.grid-collection-check {
  width: auto;
  height: auto;
  display: grid;
  place-items: center;
  background: transparent;
  color: #ff5fa2;
  font-size: 20px;
  font-weight: 900;
  line-height: 1;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
  box-shadow: none;
}

@media (max-width: 817px), (max-height: 480px) {
  .grid-collection-check {
    font-size: 17px;
  }
}
</style>
