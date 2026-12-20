<script setup lang="ts">
import { ChevronDown, ChevronRight } from '@lucide/vue';
import { computed, ref } from 'vue';

import { typeKeys } from '../../core/appearance';
import { type ElementStyle } from '../../core/elementStyle';
import { layoutFields } from '../../core/layout';
import { type Utility, utilityForCascade } from '../../core/utilities';
import { ColorField, SegmentedControl, SelectControl, ToolButton } from '../../ui';
import InlineMetrics from './InlineMetrics.vue';
import LayoutEditor from './LayoutEditor.vue';
import TypeControls from './TypeControls.vue';
import UtilityEditor from './UtilityEditor.vue';

import type { PropValue } from '../../core/model';

const props = defineProps<{
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    links: ElementStyle;
    tokens: Record<string, string>;
    scope?: string;
    utilities?: Utility[];
    overriddenClasses?: string[];
    stylesheetProperties?: string[];
    container?: boolean;
    textLayer?: boolean;
}>();
const emit = defineEmits<{
    scope: [name: string];
    edit: [key: string, value?: string];
    preview: [key: string, value?: string];
    previewMetrics: [changes?: Record<string, string | undefined>];
    layout: [changes: Record<string, string | undefined>];
}>();
// The compiler also offers candidate classes on plain elements in Tailwind
// projects. Prefer the editing mode the source actually uses.
const hasUtilities = props.utilities?.some((field) => field.current);
const mode = ref(hasUtilities || props.scope ? 'Tailwind' : 'Inline CSS');
const tailwind = computed(() => !! props.utilities?.length && mode.value === 'Tailwind');
const expanded = ref(! props.textLayer);

const breakpoints = computed(() => [
    ...new Set(
        props.utilities?.flatMap((utility) => (utility.breakpoint ? [utility.breakpoint] : [])),
    ),
]);
const currentScope = computed(() =>
    props.scope && breakpoints.value.includes(props.scope) ? props.scope : '',
);
const blocked = computed(() => {
    const classes = props.overriddenClasses ?? [];

    return (
        props.utilities?.flatMap((field) => {
            if ((field.breakpoint ?? '') !== currentScope.value || field.matches === false) {
                return [];
            }

            const name = String(props.values[field.key] ?? field.current);

            return classes.includes(name) ? [name] : [];
        }) ?? []
    );
});

const otherFields = computed(
    () =>
        props.utilities
            ?.filter((utility) =>
                currentScope.value
                    ? utility.breakpoint === currentScope.value
                    : ! utility.breakpoint &&
                      ! layoutFields.some((def) => 'tw-' + def.key === utility.key),
            )
            .map((field) => utilityForCascade(field, props.values, props.stylesheetProperties)) ??
        [],
);

// Older drafts can already contain several ineffective choices. Repair only
// those the compiler verified and keep the whole action undoable in one step.
const overrides = computed(() => {
    const changes: Record<string, string> = {};

    for (const field of otherFields.value) {
        const name = String(props.values[field.key] ?? field.current);

        if (blocked.value.includes(name) && field.choices.includes(name + '!')) {
            changes[field.key] = name + '!';
        }
    }

    return changes;
});

const layout = computed(
    () =>
        props.container ||
        props.styleValues.display?.endsWith('flex') ||
        props.styleValues.display?.endsWith('grid') ||
        'display' in props.values,
);
const labels = {
    color: 'Text color',
    'background-color': 'Fill',
};
const colors = ['color', 'background-color'] as const;
const typeValues = computed(() => Object.fromEntries(typeKeys.map((key) => [key, display(key)])));

function finishInput(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement) {
        event.target.blur();
    }
}

function display(key: keyof ElementStyle): string {
    return String(props.values[key] ?? props.links[key] ?? props.styleValues[key] ?? '');
}
</script>
<template>
  <SegmentedControl
    v-if="utilities?.length"
  >
    <ToolButton
      v-for="tab in ['Tailwind', 'Inline CSS']"
      :key="tab"
      :class="{ on: mode === tab }"
      :aria-pressed="mode === tab"
      @click="mode = tab"
    >
      {{ tab }}
    </ToolButton>
  </SegmentedControl>
  <label
    v-if="tailwind && breakpoints.length"
    class="row breakpoint"
    :title="
      currentScope
        ? 'Only this breakpoint changes.'
        : 'Base edits preserve responsive and state variants.'
    "
  >
    <span class="muted">{{ $t('breakpoint') }}</span>
    <SelectControl
      class="grow"
      :aria-label="$t('tailwindBreakpoint')"
      :value="currentScope"
      @change="emit('scope', ($event.target as HTMLSelectElement).value)"
    >
      <option value="">{{ $t('base') }}</option>
      <option
        v-for="name in breakpoints"
        :key="name"
        :value="name"
      >{{ name }}</option>
    </SelectControl>
  </label>
  <div
    v-if="tailwind && blocked.length"
    class="cascade-note"
    role="status"
  >
    <span>{{ $t('cssOverrides', { classes: blocked.join(', ') }) }}</span>
    <ToolButton
      v-if="Object.keys(overrides).length"
      :tooltip="$t('importantUtilityHint')"
      @click="emit('layout', overrides)"
    >
      {{ $t('applyOverrides') }}
    </ToolButton>
    <ToolButton
      v-if="!Object.keys(overrides).length"
      @click="mode = 'Inline CSS'"
    >
      {{ $t('useInlineCSS') }}
    </ToolButton>
  </div>
  <LayoutEditor
    v-if="tailwind && !currentScope"
    :fields="tailwind ? utilities : undefined"
    :style-values="styleValues"
    :values="values"
    @preview="emit('previewMetrics', $event)"
    @change="emit('layout', $event)"
  />
  <UtilityEditor
    v-if="tailwind"
    :all="utilities"
    :fields="otherFields"
    :values="values"
    :style-values="styleValues"
    @preview="
      (key, v) =>
        emit(
          'previewMetrics',
          v === undefined
            ? undefined
            : {
              [key]:
                v === utilities?.find((f) => f.key === key)?.current ? undefined : v,
            },
        )
    "
    @edit="(key, value) => emit('edit', key, value)"
  />
  <div
    v-if="! (tailwind)"
    class="element-fields"
    @keydown.enter="finishInput"
  >
    <div
      class="inline-layout"
      :class="{ afterType: textLayer }"
    >
      <ToolButton
        class="layout-toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <component :is="expanded ? ChevronDown : ChevronRight" />{{ $t('layoutAndSpacing') }}
      </ToolButton>
      <template v-if="expanded">
        <LayoutEditor
          v-if="layout"
          :style-values="styleValues"
          :values="values"
          @preview="emit('previewMetrics', $event)"
          @change="emit('layout', $event)"
        />
        <InlineMetrics
          :values="values"
          :style-values="styleValues"
          :container="!!layout"
          @preview="emit('previewMetrics', $event)"
          @edit="emit('layout', $event)"
        />
      </template>
    </div>
    <TypeControls
      :class="{ 'after-layout': !textLayer }"
      :values="typeValues"
      :overrides="values"
      @edit="(key, value) => emit('edit', key, value)"
      @preview="(key, value) => emit('preview', key, value)"
      @reset="(keys) => emit('layout', Object.fromEntries(keys.map((k) => [k, undefined])))"
    />
    <h4>{{ $t('colors') }}</h4>
    <div
      v-for="key in colors"
      :key="key"
      class="prop"
    >
      {{ labels[key] }}
      <ColorField
        project
        :label="labels[key]"
        :value="display(key)"
        :resolved="styleValues[key]"
        :tokens="tokens"
        :reset="key in values"
        @edit="emit('edit', key, $event)"
        @preview="emit('preview', key, $event)"
        @reset="emit('edit', key)"
      />
    </div>
    <span
      v-if="scope"
      class="muted"
    >{{ $t('inlineCSSAppliesAtAllWidths') }}</span>
  </div>
</template>
<style scoped>
.cascade-note {
    display: grid;
    gap: 5px;
    color: var(--subtle-ui);
    font-size: 11px;
}
.cascade-note button {
    justify-self: start;
    color: var(--signal);
}
.inline-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
}
.after-layout {
    padding-top: 10px;
    margin-top: 4px;
    border-top: 1px solid var(--edge);
}
.inline-layout.afterType {
    order: 1;
    border-top: 1px solid var(--divider);
    padding-top: 6px;
    margin-top: 5px;
}
.layout-toggle {
    padding: 0;
    justify-content: flex-start;
    font-weight: 550;
}
.hint {
    order: 2;
}

.element-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
}
h4 {
    border-top: 1px solid var(--edge);
    padding-top: 12px;
    margin-top: 3px;
}
.row {
    gap: 4px;
}
.row span {
    width: 72px;
    flex-shrink: 0;
}
.breakpoint select {
    min-width: 0;
    width: auto;
}
.row button {
    flex-shrink: 0;
    width: 18px;
    padding: 0;
    color: var(--signal, #1858b1);
}
</style>
