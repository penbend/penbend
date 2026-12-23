<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { colorLiteral, type StyleSource, supportedDeclaration } from '../../core/styleSource';
import { DialogSurface, InputControl, SelectControl, ToolButton } from '../controls';
import { previewFor, previews } from '../preview/session';
import { inspectDeclaration, writeDeclaration } from '../preview/vite';
import ImpactFrame from '../review/ImpactFrame.vue';

import type { Instance } from '../../core/model';

const props = defineProps<{
    source: Instance;
    rule: StyleSource;
    count?: number;
    scope?: string;
    width?: number;
}>();
const emit = defineEmits<{ close: [] }>();
const value = ref(props.rule.value);
const selected = ref(props.source.path);
const consumers = computed(() => {
    const matches = new Map([[props.source.path, props.source]]);

    for (const preview of previews.values()) {
        if (
            preview.source.vite === props.source.vite &&
            preview.styleSources?.some((item) => item.origin === props.rule.origin) &&
            ! matches.has(preview.source.path)
        ) {
            matches.set(preview.source.path, preview.source);
        }
    }

    return matches;
});
const active = computed(() => consumers.value.get(selected.value) ?? props.source);
const page = computed(() => previewFor(active.value)?.isPage);
const frameWidth = computed(() => props.width || (page.value ? 1024 : 380));
const actualSize = ref(! page.value);

const writable = computed(() => previewFor(active.value)?.writable);
const valid = computed(() => {
    const name = props.rule.property;

    if (! supportedDeclaration(name, value.value)) {
        return false;
    }

    if (name.startsWith('--')) {
        return colorLiteral(props.rule.value)
            ? CSS.supports('color', value.value)
            : ! colorLiteral(value.value);
    }

    return CSS.supports(name, value.value);
});
const review = ref<Awaited<ReturnType<typeof inspectDeclaration>>>();
const busy = ref(false);
const ready = ref(false);
const error = ref('');

watch([value, selected], () => {
    review.value = undefined;
    ready.value = false;
    error.value = '';
});

async function preview(): Promise<void> {
    busy.value = true;

    try {
        review.value = await inspectDeclaration(
            active.value,
            props.rule,
            value.value,
            props.scope ?? '',
        );
    } catch (failure) {
        error.value = String(failure);
    } finally {
        busy.value = false;
    }
}

async function apply(): Promise<void> {
    if (! review.value || busy.value || ! ready.value) {
        return;
    }

    busy.value = true;

    try {
        await writeDeclaration(active.value, props.rule, value.value, review.value.fingerprint);
        emit('close');
    } catch (failure) {
        error.value = String(failure);
        review.value = undefined;
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <DialogSurface
    modal
    class="impact"
    :aria-label="$t('checkImpact')"
    @cancel.prevent="!busy && emit('close')"
  >
    <div class="bar">
      <strong>{{ $t('checkImpact') }}</strong>
      <span class="filename">{{ rule.path }}:{{ rule.line + ' · ' + rule.selector }} {{ rule.scope }}</span>
      <ToolButton
        v-if="review && frameWidth > 380"
        @click="actualSize = !actualSize"
      >
        {{ $t(actualSize ? 'fit' : 'actualSize') }}
      </ToolButton>
      <ToolButton
        :disabled="busy"
        @click="emit('close')"
      >
        {{ $t('close') }}
      </ToolButton>
    </div>
    <div class="controls">
      <span v-if="count && selected === source.path">{{ $t('sourceMatches', {count}) }}</span>
      <span v-if="scope && scope !== ':root' && rule.selector !== scope">{{ $t('inheritedScope') }}</span>
      <label v-if="consumers.size > 1">
        {{ $t('styleConsumers') }}
        <SelectControl
          v-model="selected"
          :disabled="busy"
        >
          <option
            v-for="path in consumers.keys()"
            :key="path"
            :value="path"
          >{{ path }}</option>
        </SelectControl>
      </label>
      <div class="row">
        <label>{{ rule.property }}
          <InputControl
            v-model.trim="value"
            :aria-label="$t('sourceLiteral')"
            :disabled="busy"
            @keydown.enter.prevent="valid && value !== rule.value && preview()"
          />
        </label>
        <ToolButton
          :disabled="busy"
          @click="value = rule.value"
        >
          {{ $t('reset') }}
        </ToolButton>
        <ToolButton
          :disabled="busy || !valid || value === rule.value"
          @click="preview"
        >
          {{ $t('review') }}
        </ToolButton>
        <ToolButton
          v-if="writable"
          variant="primary"
          :disabled="busy || !review || !ready"
          @click="apply"
        >
          {{ $t('ruleApply') }}
        </ToolButton>
        <span v-if="!writable">{{ $t('sourceReadOnly') }}</span>
      </div>
      <span v-if="!valid">{{ $t('invalidLiteral') }}</span>
      <span
        v-if="error"
        role="alert"
      >{{ error }}</span>
      <code>{{ '− ' + rule.property }}: {{ rule.value }}</code>
      <code v-if="valid && value !== rule.value">+ {{ rule.property }}: {{ value }}</code>
    </div>
    <div
      v-if="review"
      :key="review.fingerprint"
      class="frames"
    >
      <ImpactFrame
        v-for="side in (['before', 'after'] as const)"
        :key="side"
        :label="$t(side)"
        :doc="review[side]"
        :values="active.values"
        :slots="active.slots"
        :address="active.address"
        :width="frameWidth"
        :actual-size="actualSize"
        :component-preview="!page"
        standalone
        @ready="side === 'after' && (ready = $event)"
      />
    </div>
  </DialogSurface>
</template>
<style scoped>
.impact {
    --preview-ink: var(--ink-ui);
    --preview-label: var(--surface);
    --preview-muted: var(--subtle-ui);
    margin: auto;
    padding: 0;
    width: min(940px, 94vw);
    max-height: 90vh;
    background: var(--panel);
    border: 1px solid var(--edge);
    border-radius: 14px;
    color: var(--ink-ui);
    font-size: 13px;
}
.impact::backdrop {
    background: var(--modal-shade);
}
.bar, .row, label {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}
.bar {
    padding: 12px 16px;
    border-bottom: 1px solid var(--edge);
}
.filename {
    flex: 1;
    color: var(--subtle-ui);
    overflow-wrap: anywhere;
}
code + code {
    color: var(--signal);
}
.frames :deep(.pane) {
    overflow: auto;
}
.frames :deep(.component .paper) {
    align-self: flex-start;
}
.frames :deep(.component iframe) {
    color-scheme: light;
    background: transparent;
}
.frames :deep(.component) {
    padding-bottom: 0;
}
.frames :deep(.component .caption) {
    margin-bottom: 0;
}
.controls label {
    width: auto;
    flex-direction: row;
}
.controls input {
    width: 220px;
}
.controls {
    display: grid;
    gap: 10px;
    padding: 16px;
}
.frames {
    --preview-label: var(--panel);
    background: var(--surface);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    min-height: 0;
    overflow: auto;
    gap: 16px;
    padding: 16px;
}
.impact[open] {
    height: fit-content;
    overflow: auto;
}
</style>
