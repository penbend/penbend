<script setup lang="ts">
import { RotateCcw } from '@lucide/vue';
import { computed, ref } from 'vue';

import { detailedStyles, type ElementStyle, validStyle } from '../../core/elementStyle';
import { InputControl, ToolButton } from '../controls';

import type { PropValue } from '../../core/model';

const props = defineProps<{
    authored?: string;
    limitsOnly?: boolean;
    specified?: ElementStyle;
    computedStyle: ElementStyle;
    values: Record<string, PropValue>;
}>();
const emit = defineEmits<{ edit: [key: string, value?: string] }>();
const invalid = ref('');
const limits = ['min-width', 'min-height', 'max-width', 'max-height'] as const;
const properties = computed(() =>
    props.limitsOnly ? limits : (['width', 'height', ...detailedStyles] as const),
);

function literal(key: keyof ElementStyle): string {
    if (props.limitsOnly) {
        return String(props.values[key] ?? props.specified?.[key] ?? '');
    }

    const declaration = props.authored
        ?.split(';')
        .find((item) => item.split(':')[0].trim() === key);

    return String(props.values[key] ?? declaration?.split(':')[1]?.trim() ?? '');
}

function change(key: keyof ElementStyle, event: Event): void {
    const field = event.target as HTMLInputElement;
    const raw = field.value.trim();
    const value = props.limitsOnly && /^\d+(?:\.\d+)?$/.test(raw) ? raw + 'px' : raw;

    if (value && (! validStyle(key, value) || ! CSS.supports(key, value))) {
        invalid.value = key;
        field.value = literal(key);

        return;
    }

    invalid.value = '';
    emit('edit', key, value || undefined);
}
</script>
<template>
  <details :class="{ limits: limitsOnly }">
    <summary>{{ $t(limitsOnly ? 'sizeLimits' : 'detailedStyles') }}</summary>
    <label
      v-for="key in properties"
      :key="key"
      class="detail"
    >
      <span>{{ limitsOnly ? $t(key) : key }}</span>
      <span
        v-if="!limitsOnly"
        class="muted"
        :data-tooltip="$t('actualValue') + ' · ' + computedStyle[key]"
      >{{ computedStyle[key] }}</span>
      <InputControl
        :aria-label="limitsOnly ? $t(key) : key"
        :value="literal(key)"
        :placeholder="limitsOnly ? $t('none') : computedStyle[key]"
        @change="change(key, $event)"
      />
      <ToolButton
        v-if="key in values"
        variant="icon"
        :tooltip="$t('reset')"
        @click.prevent="emit('edit', key)"
      >
        <RotateCcw />
      </ToolButton>
      <small v-if="invalid === key">{{ $t('invalidLiteral') }}</small>
    </label>
  </details>
</template>
<style scoped>
.detail {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 4px;
    margin-top: 8px;
}
.limits summary {
    font-size: 11px;
    color: var(--subtle-ui);
    cursor: pointer;
}
.limits .detail {
    grid-template-columns: 72px 1fr auto;
    align-items: center;
}
.limits input {
    grid-column: 2;
}
.muted {
    grid-column: 2 / -1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-align: right;
}
input {
    grid-column: 1 / 3;
    min-width: 0;
}
small {
    grid-column: 1 / -1;
}
</style>
