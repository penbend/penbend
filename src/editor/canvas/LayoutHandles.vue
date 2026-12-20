<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';

import { gripValue, type Handle, propertyFor } from '../../core/directLayout';
import { type Box, children, type Layer, type Page } from '../../core/model';

const props = defineProps<{
    box: Layer
    page: Page
    zoom: number
    active?: { handle: Handle; index: number }
    measure: (id: string) => Box | undefined
}>();
const emit = defineEmits<{ adjust: [event: PointerEvent, handle: Handle, index: number] }>();
type Grip = { handle: Handle; x: number; y: number; zone?: Box }
const root = ref<HTMLElement>();
const gaps = ref<Grip[]>([]);
const flow = computed(() => props.box.kind === 'frame' && props.box.layout !== 'free');
// Read the browser's flex placement after layout, including fill, hug and alignment.
watchPostEffect(() => {
    const b = props.box;
    const list: Grip[] = [];
    if (b.layout === 'grid') {
        // Computed tracks include spans and implicit rows, even when children
        // are smaller than their cells.
        const layer = root.value
            ?.closest('.world')
            ?.querySelector<HTMLElement>(
                '[data-layer="' + CSS.escape(b.id) + '"]:not(.board-name):not(.focus-backdrop *)',
            );
        if (layer) {
            const css = getComputedStyle(layer);
            const spans = children(props.page, b.id)
                .filter((n) => ! n.hidden && ((n.columnSpan ?? 1) > 1 || (n.rowSpan ?? 1) > 1))
                .map((n) => ({ n, rect: props.measure(n.id) }));
            const [t, r, bottom, l] = b.insets ?? Array(4).fill(b.padding);
            for (const column of [true, false]) {
                const sizes = (column ? css.gridTemplateColumns : css.gridTemplateRows)
                    .split(' ')
                    .map(parseFloat);
                const gap = column ? b.gap : (b.rowGap ?? b.gap);
                let pos = column ? l : t;
                for (const size of sizes.slice(0, - 1)) {
                    if (! Number.isFinite(size)) break;
                    pos += size;
                    const zone = column
                        ? { x: pos, y: t, w: gap, h: b.h - t - bottom }
                        : { x: l, y: pos, w: b.w - l - r, h: gap };
                    // A spanning tile occupies part of the track boundary.
                    // Subtract it so the visible grip stays in empty space.
                    let runs = [[column ? zone.y : zone.x, column ? zone.y + zone.h : zone.x + zone.w]];
                    for (const { n, rect } of spans) {
                        if (! rect || ((column ? n.columnSpan : n.rowSpan) ?? 1) < 2) continue;
                        const start = column ? rect.x - b.x : rect.y - b.y;
                        if (start >= pos || start + (column ? rect.w : rect.h) <= pos + gap) continue;
                        const a = column ? rect.y - b.y : rect.x - b.x;
                        const end = a + (column ? rect.h : rect.w);
                        runs = runs.flatMap(([l, r]) =>
                            [
                                [l, Math.min(r, a)],
                                [Math.max(l, end), r],
                            ].filter(([x, y]) => y > x),
                        );
                    }
                    for (const [a, end] of runs) {
                        const strip = column
                            ? { ...zone, y: a, h: end - a }
                            : { ...zone, x: a, w: end - a };
                        list.push({
                            handle: column ? 'gap-x' : 'gap-y',
                            zone: strip,
                            x: strip.x + strip.w * (column ? 0.5 : 0.32),
                            y: strip.y + strip.h * (column ? 0.32 : 0.5),
                        });
                    }
                    pos += gap;
                }
            }
        }
    } else if (flow.value) {
        const row = b.layout !== 'column';
        const cells = children(props.page, b.id)
            .filter((n) => ! n.hidden)
            .map((n) => props.measure(n.id));
        for (let i = 1; i < cells.length; i ++) {
            const a = cells[i - 1],
                next = cells[i];
            if (! a || ! next) continue;
            const zone = row
                ? {
                      x: a.x + a.w - b.x,
                      y: Math.min(a.y, next.y) - b.y,
                      w: next.x - a.x - a.w,
                      h: Math.max(a.y + a.h, next.y + next.h) - Math.min(a.y, next.y),
                  }
                : {
                      x: Math.min(a.x, next.x) - b.x,
                      y: a.y + a.h - b.y,
                      w: Math.max(a.x + a.w, next.x + next.w) - Math.min(a.x, next.x),
                      h: next.y - a.y - a.h,
                  };
            // Distributed free space is controlled by justify-content, not gap.
            if (Math.abs((row ? zone.w : zone.h) - b.gap) > 0.1) continue;
            list.push({
                handle: row ? 'gap-x' : 'gap-y',
                x: zone.x + zone.w / 2,
                y: zone.y + zone.h / 2,
                zone,
            });
        }
    }
    gaps.value = list;
});
const grips = computed(() => {
    const { w, h, padding } = props.box;
    const radius = gripValue(props.box, 'radius');
    const list: Grip[] = [];
    const pixel = 1 / props.zoom;
    if (Math.min(w, h) < 42 * pixel && ! props.active) return list;
    if (flow.value) {
        const [top, right, bottom, left] = props.box.insets ?? [padding, padding, padding, padding];
        const inset = (n: number) => Math.max(n, 11 * pixel);
        const innerH = Math.max(0, h - top - bottom);
        list.push(
            { handle: 'top', x: w / 2, y: inset(top), zone: { x: 0, y: 0, w, h: top } },
            {
                handle: 'bottom',
                x: w / 2,
                y: h - inset(bottom),
                zone: { x: 0, y: h - bottom, w, h: bottom },
            },
            { handle: 'left', x: inset(left), y: h / 2, zone: { x: 0, y: top, w: left, h: innerH } },
            {
                handle: 'right',
                x: w - inset(right),
                y: h / 2,
                zone: { x: w - right, y: top, w: right, h: innerH },
            },
            ...gaps.value,
        );
    }
    const offset = Math.min(w / 2, h / 2, 18 * pixel + radius * 0.5);
    list.push({ handle: 'radius', x: offset, y: offset });
    return list;
});
const hovered = ref<number>();
const current = computed(() => props.active?.index ?? hovered.value);
const hot = computed(() => (current.value === undefined ? undefined : grips.value[current.value]));
function zoneStyle(b: Box) {
    return { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' };
}
function start(e: PointerEvent, grip: Grip, index: number) {
    hovered.value = undefined;
    emit('adjust', e, grip.handle, index);
}
</script>
<template>
  <div
    ref="root"
    class="layout-handles"
  >
    <template
      v-for="(grip, index) in grips"
      :key="grip.handle + index"
    >
      <div
        v-if="
          grip.zone &&
            hot &&
            ((box.insets && propertyFor(hot.handle) === 'padding') ||
              (box.layout === 'grid' && propertyFor(hot.handle) === 'gap')
              ? hot.handle === grip.handle
              : propertyFor(hot.handle) === propertyFor(grip.handle))
        "
        class="spacing-zone"
        :style="zoneStyle(grip.zone)"
      />
      <div
        v-show="!active || active.index === index"
        class="layout-grip"
        :data-handle="grip.handle"
        :title="
          propertyFor(grip.handle) === 'padding'
            ? 'Drag for padding · Alt for one edge · Shift for opposite edges'
            : undefined
        "
        :class="{
          hot: current === index,
          round: grip.handle === 'radius',
          horizontal: ['top', 'bottom', 'gap-y'].includes(grip.handle),
        }"
        :style="{ left: grip.x + 'px', top: grip.y + 'px' }"
        @pointerenter="hovered = index"
        @pointerleave="hovered = undefined"
        @pointerdown.left.stop.prevent="start($event, grip, index)"
        @dblclick.stop
      >
        <div
          v-if="current === index"
          class="layout-value"
        >
          {{
            grip.handle === 'gap-y' && box.layout === 'grid'
              ? 'Row gap'
              : grip.handle === 'gap-x' && box.layout === 'grid'
                ? 'Column gap'
                : box.insets && propertyFor(grip.handle) === 'padding'
                  ? grip.handle
                  : propertyFor(grip.handle)
          }}
          {{ gripValue(box, grip.handle) }}{{ $t('px') }}
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
.layout-handles {
    --grip: #337bef;
    pointer-events: none;
}
.spacing-zone {
    position: absolute;
    background: rgb(238 73 121 / 15%);
    background-image: repeating-linear-gradient(
        135deg,
        transparent 0,
        transparent calc(5px / var(--z)),
        rgb(233 60 112 / 16%) calc(5px / var(--z)),
        rgb(233 60 112 / 16%) calc(6px / var(--z))
    );
}
.layout-grip {
    position: absolute;
    width: 14px;
    height: 24px;
    display: grid;
    place-items: center;
    pointer-events: auto;
    transform: translate(-50%, -50%) scale(calc(1 / var(--z)));
    cursor: ew-resize;
    z-index: 1;
    touch-action: none;
}
.layout-grip::after {
    content: '';
    width: 5px;
    height: 18px;
    border-radius: 4px;
    background: var(--grip);
    border: 1px solid white;
    box-shadow: 0 0 2px #0003;
}
.horizontal {
    width: 24px;
    height: 14px;
    cursor: ns-resize;
}
.horizontal::after {
    width: 18px;
    height: 5px;
}
.round {
    width: 14px;
    height: 14px;
    cursor: nwse-resize;
}
.round::after {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: white;
    border: 1.5px solid var(--grip);
}
.hot {
    --grip: #e33164;
    z-index: 2;
}
.hot.round::after {
    background: var(--grip);
    border-color: white;
}
.layout-value {
    position: absolute;
    bottom: calc(100% + 5px);
    left: 50%;
    transform: translateX(-50%);
    border-radius: 5px;
    background: #d62d59;
    color: white;
    padding: 3px 6px;
    font:
        11px/15px ui-monospace,
        monospace;
    text-transform: capitalize;
    white-space: nowrap;
    pointer-events: none;
}
</style>
