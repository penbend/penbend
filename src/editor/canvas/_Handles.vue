<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';

import { gripValue, type Handle, propertyFor } from '../../core/directLayout';
import { type Box, children, type Layer, type Page } from '../../core/model';

const props = defineProps<{
    box: Layer;
    page: Page;
    zoom: number;
    active?: { handle: Handle; index: number };
    measure: (id: string) => Box | undefined;
}>();
const emit = defineEmits<{ adjust: [event: PointerEvent, handle: Handle, index: number] }>();

interface Grip {
    handle: Handle;
    x: number;
    y: number;
    zone?: Box;
}

const root = ref<HTMLElement>();
const gaps = ref<Grip[]>([]);
const flow = computed(() => props.box.kind === 'frame' && props.box.layout !== 'free');
// Read the browser's flex placement after layout, including fill, hug and alignment.
watchPostEffect(() => {
    const currentLayer = props.box;
    const list: Grip[] = [];

    if (currentLayer.layout === 'grid') {
        // Computed tracks include spans and implicit rows, even when children
        // are smaller than their cells.
        const layer = root.value
            ?.closest('.world')
            ?.querySelector<HTMLElement>(
                '[data-layer="' +
                    CSS.escape(currentLayer.id) +
                    '"]:not(.board-name):not(.focus-backdrop *)',
            );

        if (layer) {
            const css = getComputedStyle(layer);
            const spans = children(props.page, currentLayer.id)
                .filter(
                    (layer) =>
                        ! layer.hidden && ((layer.columnSpan ?? 1) > 1 || (layer.rowSpan ?? 1) > 1),
                )
                .map((layer) => ({ n: layer, rect: props.measure(layer.id) }));
            const [top, right, bottom, left] =
                currentLayer.insets ?? Array(4).fill(currentLayer.padding);

            for (const column of [true, false]) {
                const sizes = (column ? css.gridTemplateColumns : css.gridTemplateRows)
                    .split(' ')
                    .map(parseFloat);
                const gap = column ? currentLayer.gap : (currentLayer.rowGap ?? currentLayer.gap);
                let position = column ? left : top;

                for (const size of sizes.slice(0, -1)) {
                    if (! Number.isFinite(size)) {
                        break;
                    }

                    position += size;
                    const zone = column
                        ? { x: position, y: top, w: gap, h: currentLayer.h - top - bottom }
                        : { x: left, y: position, w: currentLayer.w - left - right, h: gap };
                    // A spanning tile occupies part of the track boundary.
                    // Subtract it so the visible grip stays in empty space.
                    let runs = [
                        [column ? zone.y : zone.x, column ? zone.y + zone.h : zone.x + zone.w],
                    ];

                    for (const { n, rect: bounds } of spans) {
                        if (! bounds || ((column ? n.columnSpan : n.rowSpan) ?? 1) < 2) {
                            continue;
                        }

                        const start = column
                            ? bounds.x - currentLayer.x
                            : bounds.y - currentLayer.y;

                        if (
                            start >= position ||
                            start + (column ? bounds.w : bounds.h) <= position + gap
                        ) {
                            continue;
                        }

                        const currentStart = column
                            ? bounds.y - currentLayer.y
                            : bounds.x - currentLayer.x;
                        const end = currentStart + (column ? bounds.h : bounds.w);
                        runs = runs.flatMap(([currentLeft, currentRight]) =>
                            [
                                [currentLeft, Math.min(currentRight, currentStart)],
                                [Math.max(currentLeft, end), currentRight],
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

                    position += gap;
                }
            }
        }
    } else if (flow.value) {
        const row = currentLayer.layout !== 'column';
        const cells = children(props.page, currentLayer.id)
            .filter((layer) => ! layer.hidden)
            .map((layer) => props.measure(layer.id));

        for (let index = 1; index < cells.length; index++) {
            const currentBounds = cells[index - 1];
            const next = cells[index];

            if (! currentBounds || ! next) {
                continue;
            }

            const zone = row
                ? {
                      x: currentBounds.x + currentBounds.w - currentLayer.x,
                      y: Math.min(currentBounds.y, next.y) - currentLayer.y,
                      w: next.x - currentBounds.x - currentBounds.w,
                      h:
                          Math.max(currentBounds.y + currentBounds.h, next.y + next.h) -
                          Math.min(currentBounds.y, next.y),
                  }
                : {
                      x: Math.min(currentBounds.x, next.x) - currentLayer.x,
                      y: currentBounds.y + currentBounds.h - currentLayer.y,
                      w:
                          Math.max(currentBounds.x + currentBounds.w, next.x + next.w) -
                          Math.min(currentBounds.x, next.x),
                      h: next.y - currentBounds.y - currentBounds.h,
                  };

            // Distributed free space is controlled by justify-content, not gap.
            if (Math.abs((row ? zone.w : zone.h) - currentLayer.gap) > 0.1) {
                continue;
            }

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
    const { w: width, h: height, padding } = props.box;
    const radius = gripValue(props.box, 'radius');
    const list: Grip[] = [];
    const pixel = 1 / props.zoom;

    if (Math.min(width, height) < 42 * pixel && ! props.active) {
        return list;
    }

    if (flow.value) {
        const [top, right, bottom, left] = props.box.insets ?? [padding, padding, padding, padding];

        function inset(value: number): number {
            return Math.max(value, 11 * pixel);
        }

        const innerH = Math.max(0, height - top - bottom);
        list.push(
            { handle: 'top', x: width / 2, y: inset(top), zone: { x: 0, y: 0, w: width, h: top } },
            {
                handle: 'bottom',
                x: width / 2,
                y: height - inset(bottom),
                zone: { x: 0, y: height - bottom, w: width, h: bottom },
            },
            {
                handle: 'left',
                x: inset(left),
                y: height / 2,
                zone: { x: 0, y: top, w: left, h: innerH },
            },
            {
                handle: 'right',
                x: width - inset(right),
                y: height / 2,
                zone: { x: width - right, y: top, w: right, h: innerH },
            },
            ...gaps.value,
        );
    }

    const offset = Math.min(width / 2, height / 2, 18 * pixel + radius * 0.5);
    list.push({ handle: 'radius', x: offset, y: offset });

    return list;
});
const hovered = ref<number>();
const current = computed(() => props.active?.index ?? hovered.value);
const hot = computed(() => (current.value === undefined ? undefined : grips.value[current.value]));

function zoneStyle(bounds: Box): { left: string; top: string; width: string; height: string } {
    return {
        left: bounds.x + 'px',
        top: bounds.y + 'px',
        width: bounds.w + 'px',
        height: bounds.h + 'px',
    };
}

function start(event: PointerEvent, grip: Grip, index: number): void {
    hovered.value = undefined;
    emit('adjust', event, grip.handle, index);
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
    --grip: var(--grip-color);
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
    box-shadow: 0 0 2px var(--shadow-raised);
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
    background: var(--paper);
    border: 1.5px solid var(--grip);
}
.hot {
    --grip: var(--guide-active);
    z-index: 2;
}
.hot.round::after {
    background: var(--grip);
    border-color: var(--paper);
}
.layout-value {
    position: absolute;
    bottom: calc(100% + 5px);
    left: 50%;
    transform: translateX(-50%);
    border-radius: 5px;
    background: var(--guide-label);
    color: var(--paper);
    padding: 3px 6px;
    font:
        11px/15px ui-monospace,
        monospace;
    text-transform: capitalize;
    white-space: nowrap;
    pointer-events: none;
}
</style>
