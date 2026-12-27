<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';

import { type ElementStyle } from '../../core/elementStyle';
import { ratioOf } from '../../core/imageSize';
import { layoutFields } from '../../core/layout';
import { typeKeys } from '../../core/typography';
import {
    isOverridden,
    minWidth,
    type OverriddenClass,
    type Utility,
    utilityForCascade,
} from '../../core/utilities';
import { ColorField, PanelSection, SelectControl, ToolButton } from '../controls';
import DetailedStyles from './_DetailedStyles.vue';
import StyleConflict from './_StyleConflict.vue';
import Appearance from './Appearance.vue';
import { designValues } from './designValues';
import ImageSection from './ImageSection.vue';
import InlineMetrics from './InlineMetrics.vue';
import LayoutEditor from './LayoutEditor.vue';
import {
    canonical,
    isFixed,
    isToken,
    loadPreference,
    metricStops,
    planStyles,
    type Preference,
    savePreference,
    type StyleChanges,
} from './styleEdits';
import TypeControls from './TypeControls.vue';
import { useElementTokens } from './useElementTokens';
import UtilityEditor from './UtilityEditor.vue';

import type { PropValue } from '../../core/model';
import type { Picture } from '../../core/preview';
import type { DesignToken } from '../../core/theme';
import type { Styles } from './appearance';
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
    // The other tokens of the project, such as a radius or a distance.
    measures?: Record<string, DesignToken>;
    scope?: string;
    utilities?: Utility[];
    overriddenClasses?: OverriddenClass[];
    classStyles?: string[];
    stylesheetProperties?: string[];
    importantProperties?: string[];
    // An image has no text of its own, but it has a picture.
    picture?: Picture;
    replaceable?: boolean;
}>();
const emit = defineEmits<{
    chooseImage: [];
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
const pending = ref<{ property: string; edits: StyleChanges }>();
watch(
    () => props.project,
    (project) => {
        preference.value = loadPreference(project);
    },
    { immediate: true },
);

// The page needs a moment to show an edit. Until then, the fields show what the user gave.
const given = shallowRef<ElementStyle>({});
let isOwnEdit = false;
const shownStyles = computed<ElementStyle>(() => ({ ...props.styleValues, ...given.value }));

watch([() => props.method, () => props.scope, () => JSON.stringify(props.values)], () => {
    pending.value = undefined;

    if (! isOwnEdit) {
        given.value = {};
    }
});

watch(
    () => props.styleValues,
    (styles) => {
        given.value = Object.fromEntries(
            Object.entries(given.value).filter(
                ([key, value]) =>
                    canonical(key, styles[key as keyof ElementStyle] ?? '') !==
                    canonical(key, value),
            ),
        );
    },
);

function showGiven(edits: StyleChanges): void {
    const next: Record<string, string | undefined> = { ...given.value };

    for (const [key, value] of Object.entries(edits)) {
        const code = props.box?.code?.[key];
        const style = value ?? (code?.depends ? undefined : code?.value);
        delete next[key];

        if (key in props.styleValues && style && isFixed(style)) {
            next[key] = style;
        }
    }

    given.value = next;
    isOwnEdit = true;
    void nextTick(() => (isOwnEdit = false));
}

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
    };
});
// The part with this property shows the message.
const placedConflict = computed(
    () =>
        conflict.value &&
        /^(?:width|height|gap|(?:row|column)-gap|visibility|opacity|filter|scale|aspect-ratio|(?:margin|padding|border|outline|box|mix|background|object)-.+)$/.test(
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
                    shownStyles.value[field.property as keyof ElementStyle] ?? '';
            }
        }
    }

    // A field shows what a token gives. Its button shows the name.
    for (const [key, value] of Object.entries(values)) {
        if (isToken(value) && ! key.endsWith('color')) {
            values[key] = shownStyles.value[key as keyof ElementStyle] ?? '';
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
    // A value without a class goes on the element itself. The review shows it before Apply.
    const changes = plan.canOverride ? edits : plan.changes;

    if (preview) {
        emit('previewMetrics', changes);

        return;
    }

    if (! changes) {
        pending.value = { property: plan.conflict!, edits };
        emit('previewMetrics');

        return;
    }

    pending.value = undefined;
    showGiven(edits);
    emit('layout', changes);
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

const typeValues = computed(() => Object.fromEntries(typeKeys.map((key) => [key, display(key)])));

function finishInput(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement) {
        event.target.blur();
    }
}

const look = computed<Styles>(() => ({
    ...shownStyles.value,
    ...Object.fromEntries(
        Object.entries(visualValues.value).map(([key, value]) => [key, String(value)]),
    ),
    // The browser reports pixels for the sides, also for a value from a class.
    'border-width': String(props.values['border-width'] ?? shownStyles.value['border-width'] ?? ''),
    'background-color': display('background-color'),
}));

const ratio = computed(() => {
    const { width = '', height = '', 'aspect-ratio': kept = 'auto' } = shownStyles.value;
    const free = design.value?.source.height ?? props.values.height ?? 'auto';

    if (kept !== 'auto') {
        return ratioOf(kept.replace(/^auto /, ''));
    }

    return free === 'auto' ? parseFloat(width) / parseFloat(height) : undefined;
});

// A box with another ratio than the file cuts the picture. It never changes its form.
function keepRatio(ratio?: string): void {
    const cut = shownStyles.value['object-fit'] === 'fill' ? { 'object-fit': 'cover' } : {};
    applyStyles(
        ratio
            ? { 'aspect-ratio': ratio, height: 'auto', ...cut }
            : { 'aspect-ratio': 'auto', height: shownStyles.value.height },
    );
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

    return String(visualValues.value[key] ?? props.links[key] ?? shownStyles.value[key] ?? '');
}

useElementTokens({
    tokens: () => props.measures ?? {},
    fieldOf: (property) =>
        styleContext.value.utilities?.find(
            (field) =>
                field.property === property &&
                (field.breakpoint ?? '') === currentScope.value &&
                ! field.shadowed &&
                field.matches !== false,
        ),
    sourceOf(property) {
        const value = props.values[property];

        return isToken(value) ? value : design.value?.source[property as keyof ElementStyle];
    },
    values: () => props.values,
    spacing: () => props.spacing,
    save: applyStyles,
    saveClass(changes, preview) {
        if (preview) {
            emit('previewMetrics', changes);
        } else {
            emit('layout', changes!);
        }
    },
});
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
    :data-tooltip="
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
    v-if="conflict && !placedConflict"
    v-bind="conflict"
    @dismiss="pending = undefined"
  />
  <LayoutEditor
    v-if="!state && !(tailwind && currentScope)"
    :fields="tailwind ? utilities : undefined"
    :style-values="shownStyles"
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
    :style-values="shownStyles"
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
      :style-values="shownStyles"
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
          :computed-style="shownStyles"
          :specified="design?.source"
          @edit="(key, value) => applyStyles({ [key]: value })"
        />
      </template>
      <StyleConflict
        v-if="conflict"
        v-bind="conflict"
        @dismiss="pending = undefined"
      />
    </InlineMetrics>
    <section v-if="!picture">
      <TypeControls
        :design="design"
        :values="typeValues"
        :overrides="visualValues"
        @edit="(key, value) => applyStyles({ [key]: value })"
        @preview="(key, value) => applyStyles(value === undefined ? undefined : { [key]: value }, true)"
        @reset="(keys) => applyStyles(Object.fromEntries(keys.map((k) => [k, undefined])))"
      />
    </section>
    <PanelSection
      v-if="!picture"
      :label="$t('textColor')"
      :changed="'color' in visualValues"
      @reset="applyStyles({ color: undefined })"
    >
      <ColorField
        project
        :label="$t('textColor')"
        :value="display('color')"
        :resolved="shownStyles.color"
        :tokens="tokens"
        @edit="applyStyles({ color: $event })"
        @preview="applyStyles($event === undefined ? undefined : { color: $event }, true)"
        @reset="applyStyles({ color: undefined })"
      />
    </PanelSection>
    <Appearance
      project
      rounded
      :fill="$t(picture ? 'background' : 'fill')"
      :values="look"
      :changed="visualValues"
      :tokens="tokens"
      :conflict="conflict?.property"
      @edit="applyStyles($event)"
      @preview="applyStyles($event, true)"
    >
      <template
        v-if="picture"
        #image
      >
        <ImageSection
          :values="look"
          :changed="values"
          :name="picture.name"
          :url="picture.url"
          :natural="picture.natural"
          :box="{ w: parseFloat(shownStyles.width ?? '0'), h: parseFloat(shownStyles.height ?? '0') }"
          :ratio="ratio"
          :alt="picture.alt"
          :fixed-alt="picture.fixedAlt"
          :replaceable="replaceable"
          @edit="applyStyles($event)"
          @preview="applyStyles($event, true)"
          @alt="emit('edit', 'alt', $event)"
          @choose="emit('chooseImage')"
          @resize="applyStyles({ width: 'auto', height: 'auto', 'aspect-ratio': 'auto' })"
          @ratio="keepRatio"
        >
          <StyleConflict
            v-if="conflict && /^(object-|aspect-ratio)/.test(conflict.property)"
            v-bind="conflict"
            @dismiss="pending = undefined"
          />
        </ImageSection>
      </template>
      <StyleConflict
        v-if="conflict"
        v-bind="conflict"
        @dismiss="pending = undefined"
      />
    </Appearance>
    <DetailedStyles
      v-if="method"
      :authored="authored"
      :values="values"
      :computed-style="shownStyles"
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
