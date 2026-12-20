<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';

import { type BoxModel, inspectBox } from '../preview/boxModel';

import type { ChildView } from '../preview/session';

const props = defineProps<{ target: ChildView }>();
const box = shallowRef<BoxModel>();
const bands = ['margin', 'border', 'padding'] as const;
const sides = ['top', 'right', 'bottom', 'left'];

watch(
    () => props.target,
    (target, previous, onCleanup) => {
        if (target.id !== previous?.id) {
            box.value = undefined;
        }

        onCleanup(
            inspectBox(target, (measurement) => {
                box.value = measurement;
            }),
        );
    },
    { immediate: true },
);

const groups = computed(() => {
    const bySelector = new Map<string, BoxModel['rules']>();

    for (const rule of box.value?.rules ?? []) {
        const key = (rule.fromParent ? 'parent:' : 'self:') + rule.selector;
        const group = bySelector.get(key) ?? [];
        group.push(rule);
        bySelector.set(key, group);
    }

    return [...bySelector.values()].sort(
        (first, second) => Number(first[0].selector === '*') - Number(second[0].selector === '*'),
    );
});

function pixels(value: number): number {
    return Math.round(value * 100) / 100;
}

function visible(value: string): boolean {
    return !! value && ! ['normal', 'auto', '0px'].includes(value);
}
</script>
<template>
  <details
    v-if="box"
    class="box-model"
    open
  >
    <summary>
      {{ $t('boxModel') }}
      <span class="muted">
        {{ target.element ? box.tag : $t('renderedRoot') + ' · ' + box.tag }}
      </span>
    </summary>
    <div class="diagram">
      <div
        v-for="(band, depth) in bands"
        :key="band"
        class="band"
        :class="band"
        :style="{ gridArea: [depth + 1, depth + 1, 8 - depth, 8 - depth].join(' / ') }"
      >
        <span class="caption">{{ $t(band) }}</span>
        <span
          v-for="(side, index) in sides"
          :key="side"
          :class="side"
          :title="$t(band) + ' ' + side + ' · ' + box[band][index] + 'px'"
        >{{ pixels(box[band][index]) }}</span>
      </div>
      <span
        class="dimensions"
        :title="$t('content') + ' (px)'"
      >{{ pixels(box.width) }} × {{ pixels(box.height) }}</span>
    </div>
    <div class="metrics">
      <span v-if="visible(box.gap)">{{ $t('gap') }} <b>{{ box.gap }}</b></span>
      <span v-if="visible(box.minHeight)">{{ $t('minHeightReading') }} <b>{{ box.minHeight }}</b></span>
      <span v-if="visible(box.parentGap)">{{ $t('parentGap') }} <b>{{ box.parentGap }}</b></span>
    </div>
    <details
      v-if="box.rules.length"
      class="rules"
    >
      <summary :title="$t('matchingRulesHint')">
        {{ $t('matchingRules') }}
      </summary>
      <div
        v-for="(group, index) in groups"
        :key="index"
        class="declaration"
      >
        <span class="muted">{{ group[0].fromParent ? $t('parent') + ' · ' : '' }}{{ group[0].selector || $t('inlineStyle') }}</span>
        <code
          v-for="rule in group"
          :key="rule.property"
        >{{ rule.property }}: {{ rule.value }}</code>
      </div>
    </details>
  </details>
</template>
<style scoped>
.box-model {
    min-width: 0;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    border-block: 1px solid var(--edge);
    padding-block: 7px;
}
summary {
    cursor: pointer;
    line-height: 20px;
    font-weight: 550;
}
summary span {
    float: right;
    font-weight: 400;
}
.diagram {
    display: grid;
    grid-template-columns: repeat(3, 10.5%) minmax(0, 1fr) repeat(3, 10.5%);
    grid-template-rows: repeat(3, 19px) 30px repeat(3, 19px);
    margin-block: 6px;
}
.band {
    position: relative;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: color-mix(in srgb, var(--tone) 12%, transparent);
    border-radius: 5px;
}
.margin {
    --tone: #df9c50;
    border-style: dashed;
}
.border {
    --tone: #edcc68;
}
.padding {
    --tone: #46bd99;
}
.band span {
    position: absolute;
    line-height: 17px;
    text-align: center;
}
.caption {
    left: 5px;
    font-size: 10px;
}
.top, .bottom {
    left: 50%;
    transform: translateX(-50%);
}
.bottom {
    bottom: 0;
}
.left, .right {
    top: 50%;
    transform: translateY(-50%);
    width: 26px;
    font-size: 10px;
}
.right {
    right: 0;
}
.dimensions {
    grid-area: 4 / 4 / 5 / 5;
    background: color-mix(in srgb, var(--signal) 23%, transparent);
    border-radius: 4px;
    display: grid;
    place-items: center;
    text-align: center;
    z-index: 1;
}
.metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--subtle-ui);
}
.metrics b {
    color: var(--signal);
    font-weight: 500;
}
.rules {
    margin-top: 5px;
}
.declaration {
    display: grid;
    gap: 3px;
    padding-block: 5px;
    border-top: 1px solid var(--edge);
    overflow-wrap: anywhere;
    user-select: text;
}
</style>
