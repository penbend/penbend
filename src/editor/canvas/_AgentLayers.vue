<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';

import { Shimmer } from '../controls';
import { useFileAgents } from '../useFileAgents';

import type { AgentChange } from '../../core/agentWork';
import type { Box } from '../../core/model';

// Show the layers that an agent changed, above the canvas. The layers themselves stay the same.
const props = defineProps<{
    canvas?: string;
    parentOf: (id: string) => string | null | undefined;
    measure: (id: string) => Box | undefined;
}>();

interface Shown {
    id: string;
    since: number;
    // The time when the layer was on the canvas for the first time.
    visible?: number;
    box?: Box;
}

const shownTime = 1800;
// The editor waits with the change of an agent while the person types.
const longestWait = 60_000;
const { agents } = useFileAgents();
const shown = ref<Shown[]>([]);
const known = new Set<string>();
let timer: number | undefined;

function measureLayers(): void {
    const now = performance.now();
    shown.value = shown.value
        .map((item) => {
            const box = props.measure(item.id);

            return { ...item, box, visible: item.visible ?? (box && now) };
        })
        .filter(({ since, visible }) =>
            visible === undefined ? now - since < longestWait : now - visible < shownTime,
        );

    if (! shown.value.length) {
        window.clearInterval(timer);
        timer = undefined;
    }
}

// One light over a changed frame also covers the layers inside it.
const lights = computed(() => {
    const ids = new Set(shown.value.filter(({ box }) => box).map(({ id }) => id));

    return shown.value.filter(({ id }) => {
        for (let parent = props.parentOf(id); parent; parent = props.parentOf(parent)) {
            if (ids.has(parent)) {
                return false;
            }
        }

        return ids.has(id);
    });
});

function show({ canvas, layers }: AgentChange): void {
    if (canvas !== props.canvas) {
        return;
    }

    const since = performance.now();
    shown.value = [
        ...shown.value.filter(({ id }) => ! layers.includes(id)),
        ...layers.map((id) => ({ id, since })),
    ];
    timer ??= window.setInterval(measureLayers, 100);
    measureLayers();
}

watch(
    agents,
    (list) => {
        for (const { id, design, changes } of list) {
            for (const change of changes) {
                const key = id + ' ' + change.time;

                if (! design && ! known.has(key)) {
                    known.add(key);
                    show(change);
                }
            }
        }
    },
    { immediate: true },
);
onUnmounted(() => window.clearInterval(timer));
</script>

<template>
  <TransitionGroup
    leave-active-class="transition-opacity duration-500 motion-reduce:duration-0"
    leave-to-class="opacity-0"
  >
    <div
      v-for="{ id, box } in lights"
      :key="id"
      class="agent-layer"
      :data-agent-layer="id"
      :style="{
        left: box!.x + 'px',
        top: box!.y + 'px',
        width: box!.w + 'px',
        height: box!.h + 'px',
      }"
    >
      <Shimmer />
    </div>
  </TransitionGroup>
</template>

<style scoped>
.agent-layer {
    --shimmer-light: color-mix(in srgb, var(--color-agent) 32%, transparent);
    position: absolute;
    z-index: 6;
    outline: calc(2px / var(--z)) solid var(--color-agent);
    pointer-events: none;
}
</style>
