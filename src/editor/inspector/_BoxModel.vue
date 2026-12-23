<script setup lang="ts">
import { computed, ref } from 'vue';

import { ToolButton } from '../controls';
import { previewFor } from '../preview/session';
import RuleReview from './RuleReview.vue';

import type { Instance } from '../../core/model';
import type { StyleSource } from '../../core/styleSource';
import type { BoxModel } from './boxModel';

const props = defineProps<{
    tool: 'inspectBox' | 'viewCss' | 'inheritedStyles';
    box: BoxModel;
    component: boolean;
    source: Instance;
}>();
const reviewing = ref<{ rule: StyleSource; count?: number }>();

function findSource(item: BoxModel['rules'][number]): StyleSource | undefined {
    const sources = previewFor(props.source)?.styleSources?.filter(
        (rule) => rule.origin === item.origin,
    );
    const exact = sources?.find((rule) => rule.property === item.property);

    if (exact) {
        return exact;
    }

    return sources?.find(
        (rule) =>
            (rule.property === 'border' && item.property === 'border-width') ||
            (rule.property === 'background' && item.property === 'background-color'),
    );
}

const bands = ['margin', 'border', 'padding'] as const;
const sides = ['top', 'right', 'bottom', 'left'];

const groups = computed(() => {
    const bySelector = new Map<
        string,
        Array<BoxModel['rules'][number] & { source?: StyleSource }>
    >();

    for (const rule of props.box.rules) {
        if (
            props.tool === 'inheritedStyles' &&
            (! rule.fromParent || rule.spacing || rule.overridden)
        ) {
            continue;
        }

        const key =
            (rule.fromParent ? 'parent:' : 'self:') + rule.selector + rule.origin + rule.overridden;
        const group = bySelector.get(key) ?? [];
        group.push({ ...rule, source: findSource(rule) });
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
  <div class="box-model">
    <template v-if="tool === 'inspectBox'">
      <span class="muted">
        {{ !component ? box.tag : $t('renderedRoot') + ' · ' + box.tag }}
      </span>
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
            :class="'edge-' + side"
            :data-tooltip="$t(band) + ' ' + side + ' · ' + box[band][index] + 'px'"
          >{{ pixels(box[band][index]) }}</span>
        </div>
        <span
          class="dimensions"
          :data-tooltip="$t('content') + ' (px)'"
        >{{ pixels(box.width) }} × {{ pixels(box.height) }}</span>
      </div>
      <div class="metrics">
        <span v-if="box.gap">{{ $t('gap') }} <b>{{ box.gap }}</b></span>
        <span v-if="visible(box.minHeight)">{{ $t('minHeightReading') }} <b>{{ box.minHeight }}</b></span>
        <span v-if="visible(box.parentGap)">{{ $t('parentGap') }} <b>{{ box.parentGap }}</b></span>
      </div>
    </template>
    <div
      v-if="tool !== 'inspectBox'"
      class="rules"
    >
      <div
        v-for="(group, index) in groups"
        :key="index"
        class="declaration"
      >
        <span class="muted">{{ group[0].fromParent ? $t('parent') + ' · ' : '' }}{{ group[0].source?.selector || group[0].selector || $t('inlineStyle') }}</span>
        <span v-if="group[0].source">{{ group[0].source.path }} {{ group[0].source.scope }}</span>
        <template
          v-for="rule in group"
          :key="rule.property"
        >
          <ToolButton
            v-if="rule.source && !rule.source.reason && !rule.overridden"
            :tooltip="$t('checkImpact')"
            @click="reviewing = {rule: rule.source, count: rule.count}"
          >
            <code>{{ rule.source.line + ' · ' + rule.property }}: {{ rule.source.value }}</code>
          </ToolButton>
          <code
            v-if="!rule.source || rule.source.reason || rule.overridden"
            :data-tooltip="$t(rule.source?.reason || (rule.selector ? 'generatedRule' : 'inlineSource'))"
          >
            {{ rule.property }}: {{ rule.value }}
          </code>
          <small v-if="rule.overridden">{{ $t('overriddenRule') }}</small>
          <small v-if="rule.fromParent && !rule.spacing">{{ $t('inheritedRule') }}</small>
        </template>
      </div>
    </div>
  </div>
  <RuleReview
    v-if="reviewing"
    :source="source"
    :rule="reviewing.rule"
    :count="reviewing.count"
    :width="box.viewport"
    @close="reviewing = undefined"
  />
</template>
<style scoped>
.box-model {
    min-width: 0;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    border-block: 1px solid var(--edge);
    padding-block: 7px;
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
    --tone: var(--box-margin);
    border-style: dashed;
}
.border {
    --tone: var(--box-border);
}
.padding {
    --tone: var(--box-padding);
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
.edge-top, .edge-bottom {
    left: 50%;
    transform: translateX(-50%);
}
.edge-bottom {
    bottom: 0;
}
.edge-left, .edge-right {
    top: 50%;
    transform: translateY(-50%);
    width: 26px;
    font-size: 10px;
}
.edge-right {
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
