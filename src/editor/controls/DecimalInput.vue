<script setup lang="ts">
import { InputControl } from './inputs';

const props = defineProps<{
    value: string | number;
    min?: number;
    max?: number;
    step?: number;
}>();
const emit = defineEmits<{ keydown: [event: KeyboardEvent] }>();

let original = '';

function remember(event: Event): void {
    original = (event.target as HTMLInputElement).value;
}

function normalize(event: Event): void {
    const field = event.target as HTMLInputElement;

    if (field.value.includes(',')) {
        const caret = field.selectionStart;
        field.value = field.value.replace(',', '.');
        field.setSelectionRange(caret, caret);
    }
}

function validate(event: Event): void {
    const field = event.target as HTMLInputElement;
    const text = field.value.trim();

    if (text && (! /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) || ! Number.isFinite(Number(text)))) {
        event.stopImmediatePropagation();
        field.value = original;
        field.dispatchEvent(new Event('input', { bubbles: true }));

        return;
    }

    field.value = text;
}

function nudge(event: KeyboardEvent): void {
    emit('keydown', event);

    if (event.defaultPrevented || ! ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        return;
    }

    event.preventDefault();
    const field = event.target as HTMLInputElement;
    const step = props.step ?? 1;
    const value = Number(field.value) || 0;
    const next = value + (event.key === 'ArrowUp' ? step : -step);
    const bounded = Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, next));

    field.value = String(Number(bounded.toPrecision(14)));
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
}
</script>
<template>
  <InputControl
    :aria-valuemax="max"
    :aria-valuemin="min"
    :aria-valuenow="value !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined"
    :value="value"
    inputmode="decimal"
    role="spinbutton"
    type="text"
    @change.capture="validate"
    @focus="remember"
    @input.capture="normalize"
    @keydown="nudge"
  />
</template>
