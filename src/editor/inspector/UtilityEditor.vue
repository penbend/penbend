<script setup lang="ts">
import { ChevronRight, RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { covers } from '../../core/cssProperties';
import { paddingReading } from '../../core/elementStyle';
import { layoutFields } from '../../core/layout';
import { inheritedUtility, type Utility } from '../../core/utilities';
import { ColorSwatch, SelectControl, ToolButton } from '../controls';
import { vOptionPreview } from '../review/optionPreview';

import type { ElementStyle } from '../../core/elementStyle';
import type { PropValue } from '../../core/model';

const { t } = useI18n();
const props = defineProps<{
    all?: Utility[];
    fields: Utility[];
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
}>();
const emit = defineEmits<{
    preview: [key: string, value?: string];
    edit: [key: string, value?: string];
}>();
// Assign known CSS properties once and keep any future utilities reachable.
const folded = ref<Record<string, boolean>>({ Other: true });
const groups = computed(() => {
    const sections = new Map<string, Utility[]>();

    for (const field of props.fields) {
        // Design can split a shorthand. Show an individual side here once it
        // exists in the source or draft.
        const splits = props.fields.some(
            (other) =>
                other.property !== field.property &&
                other.current &&
                covers(other.property, field.property),
        );

        if (splits && ! field.current && ! props.values[field.key]) {
            continue;
        }

        const name = groupName(field.property);

        if (! sections.has(name)) {
            sections.set(name, []);
        }

        sections.get(name)!.push(field);
    }

    return ['Layout', 'Size', 'Spacing', 'Typography', 'Appearance', 'Other'].flatMap((name) => {
        const items = sections.get(name);

        if (! items) {
            return [];
        }

        const pair =
            items.length === 2 &&
            ['Size', 'Spacing', 'Typography'].includes(name) &&
            items.every((field) => computedValue(field) && ! overridden(field));

        return [{ name, items, pair }];
    });
});

function groupName(
    property: string,
): 'Layout' | 'Size' | 'Spacing' | 'Typography' | 'Appearance' | 'Other' {
    if (layoutFields.some((field) => field.property === property)) {
        return 'Layout';
    }

    if (property === 'width' || property === 'height') {
        return 'Size';
    }

    if (/^(padding|margin|gap|row-gap|column-gap)/.test(property)) {
        return 'Spacing';
    }

    if (/^(font-|text-|line-height$|letter-spacing$)/.test(property)) {
        return 'Typography';
    }

    if (['border-radius', 'color', 'background-color', 'opacity'].includes(property)) {
        return 'Appearance';
    }

    return 'Other';
}

function select(field: Utility, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    emit('edit', field.key, value === field.current ? undefined : value);
}

function overridden(field: Utility): boolean {
    const property = field.property;

    if (field.shadowed || property in props.values) {
        return true;
    }

    if (property === 'padding') {
        return Object.keys(props.values).some((key) => key.startsWith('padding-'));
    }

    if (property === 'padding-inline') {
        return 'padding-left' in props.values || 'padding-right' in props.values;
    }

    if (property === 'padding-block') {
        return 'padding-top' in props.values || 'padding-bottom' in props.values;
    }

    return false;
}

function computedValue(field: Utility): string | undefined {
    const style = props.styleValues;

    if (field.breakpoint && ! field.matches) {
        return;
    }

    if (['padding', 'padding-block', 'padding-inline'].includes(field.property)) {
        return paddingReading(style, field.property);
    }

    return style[field.property as keyof ElementStyle];
}

function currentClass(field: Utility): string {
    return String(props.values[field.key] ?? field.current);
}

// The empty option removes a draft or inherits the cascade. Its label is
// informational. Never pass measured pixels back as a class name.
function emptyLabel(field: Utility): string {
    if (field.breakpoint || field.state) {
        const inherited = inheritedUtility(field, props.all ?? [], props.values);

        return inherited ? '↳ ' + inherited : t('inherited');
    }

    if (currentClass(field)) {
        return t('reset');
    }

    return computedValue(field) || t('fromCSS');
}
</script>
<template>
  <div class="utilities">
    <div
      v-if="fields[0]?.media"
      class="query"
      :class="{ matched: fields[0].matches }"
    >
      <span v-if="fields[0].matches !== undefined">{{
        fields[0].matches ? 'Active' : 'Inactive at this width'
      }}</span>
      <code>{{ fields[0].media }}</code><span
        class="ml-auto"
        :data-tooltip="$t('valuesMarkedWithAnArrowComeFromSmaller')"
      >{{ $t('inherited') }}</span>
    </div>
    <div
      v-for="group in groups"
      :key="group.name"
      class="utility-group"
      :class="{ pair: group.pair }"
      role="group"
      :aria-label="group.name"
    >
      <h4 v-if="group.name !== 'Other'">
        <ToolButton
          class="fold"
          :aria-expanded="!folded[group.name]"
          @click="folded[group.name] = !folded[group.name]"
        >
          {{ group.name }}<ChevronRight />
        </ToolButton>
      </h4>
      <ToolButton
        v-if="group.name === 'Other'"
        class="fold"
        :aria-expanded="!folded.Other"
        @click="folded.Other = !folded.Other"
      >
        {{ $t('detailedStyles') }}<ChevronRight />
      </ToolButton>
      <div
        v-for="field in folded[group.name] ? [] : group.items"
        :key="field.key"
        class="utility"
      >
        <div
          class="utility-name"
          :class="{ local: field.breakpoint && (values[field.key] ?? field.current) }"
        >
          <span :data-tooltip="field.label">{{ field.label.split(' · ').at(-1) }}</span>
          <ToolButton
            v-if="field.key in values || ((field.breakpoint || field.state) && field.current)"
            variant="icon"
            :tooltip="$t('resetName', { name: (field.current || field.label) })"
            @click="emit('edit', field.key, field.key in values ? undefined : '')"
          >
            <RotateCcw />
          </ToolButton>
        </div>
        <div class="utility-value">
          <ColorSwatch
            v-if="computedValue(field)?.startsWith('#')"
            :color="computedValue(field)"
            :size="14"
          />
          <SelectControl
            v-option-preview="(v) => emit('preview', field.key, v)"
            :class="{ changed: field.key in values }"
            :aria-label="$t('tailwindName', { name: field.label })"
            :aria-description="field.choices[0]?.endsWith('!') ? $t('importantUtilityHint') : currentClass(field) || emptyLabel(field)"
            :data-tooltip="field.choices[0]?.endsWith('!') ? $t('importantUtilityHint') : currentClass(field) || emptyLabel(field)"
            :value="values[field.key] ?? field.current"
            @change="select(field, $event)"
          >
            <option
              v-if="field.breakpoint || field.state || !field.current"
              value=""
            >
              {{ emptyLabel(field) }}
            </option>
            <option
              v-if="currentClass(field) && !field.choices.includes(currentClass(field))"
              :value="currentClass(field)"
            >
              {{ currentClass(field) }}
            </option>
            <option
              v-for="name in field.choices"
              :key="name"
              :data-divider="
                ['rounded-none', 'rounded-4xl', 'font-light', 'font-semibold'].includes(
                  name,
                )
                  ? ''
                  : undefined
              "
              :value="name"
            >
              {{ field.state ? name.split(':').at(-1) : name }}
            </option>
          </SelectControl>
        </div>
        <span
          v-if="computedValue(field) && (currentClass(field) || field.breakpoint)"
          class="muted reading truncate"
          :data-tooltip="computedValue(field)"
        >
          {{ computedValue(field) }}
        </span>
        <span
          v-if="overridden(field)"
          class="muted override"
        >{{ $t('inlineCSSOverridesThisUtility') }}</span>
      </div>
    </div>
  </div>
</template>
<style scoped>
.fold {
    display: flex;
    width: 100%;
    justify-content: space-between;
    font-weight: 550;
    padding: 0;
    min-height: 20px;
}
.fold svg {
    width: 12px;
    height: 12px;
    color: var(--subtle-ui);
}
.fold[aria-expanded='true'] svg {
    transform: rotate(90deg);
}

.utility-name.local {
    color: var(--signal);
    font-weight: 550;
}


.utilities,
.utility-group {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
}
.utilities {
    container-type: inline-size;
}
.utility-group {
    border-top: 1px solid var(--edge);
    padding-top: 10px;
    margin-top: 4px;
}
.utility-group h4 {
    margin-bottom: 2px;
}
.query {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 11px;
}
.query span {
    font-weight: 550;
}
.query.matched span {
    color: var(--signal);
}
.utility {
    display: grid;
    align-items: center;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    gap: 5px 6px;
}
.utility-name,
.utility-value {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
}
.utility-name {
    color: var(--subtle-ui);
    justify-content: space-between;
    font-size: 11.5px;
}
.utility-name button {
    flex: none;
    padding: 0;
    width: 15px;
    color: var(--signal);
}
.utility-value:last-child,
.utility-value:has(+ .override) {
    grid-column: 2/-1;
}
.reading {
    min-width: 55px;
    max-width: 94px;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: end;
    font-variant-numeric: tabular-nums;
}
.override {
    grid-column: 1/-1;
}
.utility-value select.control {
    font-size: 11.5px;
    font-family: ui-monospace, monospace;
}
.utility-value .control.changed {
    color: var(--signal);
}
@container (max-width: 257px) {
    .pair {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: end;
        column-gap: 14px;
    }
    .pair h4 {
        grid-column: 1/-1;
    }
    .pair .reading {
        width: auto;
        max-width: 47px;
    }
    .pair .utility-name button {
        min-height: 16px;
    }
    .pair .utility:has(.reading) {
        column-gap: 2px;
    }
    .pair .utility-name {
        gap: 0;
    }
    .pair .utility,
    .utility:has(.reading) {
        grid-template-columns: minmax(0, 1fr) auto;
    }
    .pair .utility .utility-value,
    .utility:has(.reading) .utility-value {
        grid-row: 2;
        grid-column: 1/-1;
    }
}
</style>
