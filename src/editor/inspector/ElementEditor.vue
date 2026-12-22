<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { type ElementStyle } from '../../core/elementStyle';
import { layoutFields } from '../../core/layout';
import { typeKeys } from '../../core/typography';
import {
    isOverridden,
    minWidth,
    type OverriddenClass,
    type Utility,
    utilityForCascade,
} from '../../core/utilities';
import { ColorField, SelectControl, ToolButton } from '../controls';
import DetailedStyles from './_DetailedStyles.vue';
import ElementEffects from './_ElementEffects.vue';
import StyleConflict from './_StyleConflict.vue';
import { designValues } from './designValues';
import InlineMetrics from './InlineMetrics.vue';
import LayoutEditor from './LayoutEditor.vue';
import {
    loadPreference,
    metricStops,
    planStyles,
    type Preference,
    savePreference,
    type StyleChanges,
} from './styleEdits';
import TypeControls from './TypeControls.vue';
import UtilityEditor from './UtilityEditor.vue';

import type { PropValue } from '../../core/model';
import type { BoxModel } from './boxModel';

const props = defineProps<{
    box?: BoxModel;
    authored?: string;
    state?: string;
    method?: Preference;
    project?: string;
    spacing?: number;
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    links: ElementStyle;
    tokens: Record<string, string>;
    scope?: string;
    utilities?: Utility[];
    overriddenClasses?: OverriddenClass[];
    classStyles?: string[];
    stylesheetProperties?: string[];
    importantProperties?: string[];
}>();
const emit = defineEmits<{
    inline: [];
    state: [name: string];
    scope: [name: string];
    edit: [key: string, value?: string];
    previewMetrics: [changes?: Record<string, string | undefined>];
    layout: [changes: Record<string, string | undefined>];
}>();
const tailwind = computed(() => props.method === 'tailwind');
const inline = computed(() => props.method === 'inline');
const preference = ref<Preference>('inline');
const pending = ref<{ property: string; edits: StyleChanges; canOverride?: boolean }>();
watch(
    () => props.project,
    (project) => {
        preference.value = loadPreference(project);
    },
    { immediate: true },
);

watch([() => props.method, () => props.scope, () => JSON.stringify(props.values)], () => {
    pending.value = undefined;
});

function choosePreference(event: Event): void {
    preference.value =
        (event.target as HTMLSelectElement).value === 'tailwind' ? 'tailwind' : 'inline';

    if (props.project) {
        savePreference(props.project, preference.value);
    }
}

const breakpoints = computed(() => [
    ...new Set(
        props.utilities?.flatMap((utility) => (utility.breakpoint ? [utility.breakpoint] : [])),
    ),
]);
const currentScope = computed(() =>
    props.scope && breakpoints.value.includes(props.scope) ? props.scope : '',
);
const hasResponsiveStyles = computed(() =>
    props.utilities?.some(
        (field) => field.breakpoint && (props.values[field.key] ?? field.current),
    ),
);
const design = computed(() => {
    if (props.method) {
        return undefined;
    }

    return designValues(props.box, props.utilities ?? [], currentScope.value, props.values);
});
const styleContext = computed(() => ({
    ...props,
    utilities: props.utilities?.filter((field) => ! field.state),
    scope: currentScope.value,
    preference: preference.value,
}));

const conflict = computed(() => {
    const plan = pending.value;

    if (! plan) {
        return;
    }

    return {
        property: plan.property,
        requested: plan.edits[plan.property],
        applied: props.styleValues[plan.property as keyof ElementStyle],
        canOverride: plan.canOverride,
    };
});
const metricConflict = computed(
    () =>
        conflict.value &&
        /^(width|height|gap|row-gap|column-gap|margin-.+|padding-.+|border-radius|opacity)$/.test(
            conflict.value.property,
        ),
);

function stops(property: string): number[] {
    return props.method ? [] : metricStops(styleContext.value, property);
}

function scopeLabel(name: string): string {
    const field = props.utilities?.find((utility) => utility.breakpoint === name);
    const width = field && minWidth(field);

    return width && width > 0 ? name + ' · ≥ ' + width + ' px' : name;
}

const visualValues = computed(() => {
    const values = { ...props.values };

    if (! props.method) {
        for (const field of props.utilities ?? []) {
            if (
                ! field.state &&
                (field.breakpoint ?? '') === currentScope.value &&
                field.key in values &&
                ! (field.property in values)
            ) {
                values[field.property] =
                    props.styleValues[field.property as keyof ElementStyle] ?? '';
            }
        }
    }

    return values;
});

function applyStyles(edits?: StyleChanges, preview = false): void {
    if (! edits) {
        emit('previewMetrics');

        return;
    }

    const plan = props.method ? { changes: edits } : planStyles(styleContext.value, edits);

    if (preview) {
        emit('previewMetrics', plan.changes);

        return;
    }

    if (plan.conflict) {
        pending.value = { property: plan.conflict, edits, canOverride: plan.canOverride };
        emit('previewMetrics');

        return;
    }

    pending.value = undefined;
    emit('layout', plan.changes!);
}

function useInline(): void {
    if (pending.value) {
        emit('layout', pending.value.edits);
        pending.value = undefined;
    }
}

const blocked = computed(() => {
    return (
        props.utilities?.flatMap((field) => {
            if (
                (field.state ?? '') !== (props.state ?? '') ||
                (field.breakpoint ?? '') !== currentScope.value ||
                field.matches === false
            ) {
                return [];
            }

            const name = String(props.values[field.key] ?? field.current);

            return isOverridden(props.overriddenClasses, name, field.property) ? [name] : [];
        }) ?? []
    );
});

const otherFields = computed(
    () =>
        props.utilities
            ?.filter((utility) => (utility.state ?? '') === (props.state ?? ''))
            .filter((utility) =>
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
    const source = design.value?.source[key];

    if (
        (key === 'color' || key === 'background-color') &&
        source &&
        /^var\(--[\w-]+\)$/.test(source)
    ) {
        return source;
    }

    return String(props.values[key] ?? props.links[key] ?? props.styleValues[key] ?? '');
}
</script>
<template>
  <label
    v-if="method && project && utilities?.length"
    class="row breakpoint"
  >
    <span class="muted">{{ $t('newStyles') }}</span>
    <SelectControl
      class="grow"
      :value="preference"
      @change="choosePreference"
    >
      <option value="inline">{{ $t('styleInline') }}</option>
      <option value="tailwind">{{ $t('styleTailwind') }}</option>
    </SelectControl>
  </label>
  <label
    v-if="method"
    class="row breakpoint"
  >
    <span class="muted">{{ $t('statePreview') }}</span>
    <SelectControl
      class="grow"
      :aria-label="$t('statePreview')"
      :value="state"
      @change="emit('state', ($event.target as HTMLSelectElement).value)"
    >
      <option value="">{{ $t('normalState') }}</option>
      <option
        v-for="name in ['hover', 'focus', 'disabled']"
        :key="name"
        :value="name"
      >{{ ':' + name }}</option>
    </SelectControl>
  </label>
  <span
    v-if="state && (!tailwind || !otherFields.length)"
    class="muted"
  >{{ $t('stateReadOnly') }}</span>
  <label
    v-if="!inline && breakpoints.length && (tailwind || currentScope || hasResponsiveStyles)"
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
      <option value="">{{ method ? $t('base') : $t('baseScope') }}</option>
      <option
        v-for="name in breakpoints"
        :key="name"
        :value="name"
      >{{ method ? name : scopeLabel(name) }}</option>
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
      @click="emit('inline')"
    >
      {{ $t('useInlineCSS') }}
    </ToolButton>
  </div>
  <StyleConflict
    v-if="conflict && !metricConflict"
    v-bind="conflict"
    @apply="useInline"
    @dismiss="pending = undefined"
  />
  <LayoutEditor
    v-if="!state && !(tailwind && currentScope)"
    :fields="tailwind ? utilities : undefined"
    :style-values="styleValues"
    :values="visualValues"
    :design="design"
    @preview="applyStyles($event, true)"
    @change="applyStyles($event)"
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
    v-if="!tailwind && !state"
    class="element-fields"
    @keydown.enter="finishInput"
  >
    <InlineMetrics
      :design="design"
      :values="visualValues"
      :style-values="styleValues"
      :stops="stops"
      :conflict="conflict?.property"
      @preview="applyStyles($event, true)"
      @edit="applyStyles($event)"
    >
      <template
        v-if="!method"
        #limits
      >
        <DetailedStyles
          limits-only
          :values="visualValues"
          :computed-style="styleValues"
          :specified="design?.source"
          @edit="(key, value) => applyStyles({ [key]: value })"
        />
      </template>
      <StyleConflict
        v-if="conflict"
        v-bind="conflict"
        @apply="useInline"
        @dismiss="pending = undefined"
      />
    </InlineMetrics>
    <TypeControls
      class="after-layout"
      :design="design"
      :values="typeValues"
      :overrides="visualValues"
      @edit="(key, value) => applyStyles({ [key]: value })"
      @preview="(key, value) => applyStyles(value === undefined ? undefined : { [key]: value }, true)"
      @reset="(keys) => applyStyles(Object.fromEntries(keys.map((k) => [k, undefined])))"
    />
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
        :reset="key in visualValues"
        @edit="applyStyles({ [key]: $event })"
        @preview="applyStyles($event === undefined ? undefined : { [key]: $event }, true)"
        @reset="applyStyles({ [key]: undefined })"
      />
    </div>
    <ElementEffects
      v-if="!method"
      :values="visualValues"
      :style-values="styleValues"
      :tokens="tokens"
      @edit="applyStyles($event)"
      @preview="applyStyles($event, true)"
    />
    <DetailedStyles
      v-if="method"
      :authored="authored"
      :values="values"
      :computed-style="styleValues"
      @edit="(key, value) => emit('edit', key, value)"
    />
    <span
      v-if="inline && scope"
      class="muted"
    >{{ $t('inlineCSSAppliesAtAllWidths') }}</span>
  </div>
</template>
<style scoped>
.cascade-note {
    background: var(--chrome);
    display: grid;
    gap: 5px;
    color: var(--subtle-ui);
    font-size: 11px;
}
.pending {
    border: 1px solid var(--edge);
    padding: 8px;
    background: var(--surface);
    border-radius: 6px;
}
.cascade-note button {
    justify-self: start;
    color: var(--signal);
}
.after-layout {
    padding-top: 10px;
    margin-top: 4px;
    border-top: 1px solid var(--edge);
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
    width: 24px;
    padding: 0;
    color: var(--signal);
}
</style>
