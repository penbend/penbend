<script setup lang="ts">
import { Monitor, PanelsTopLeft, Smartphone, Tablet } from '@lucide/vue';

import { type Viewport, viewports } from '../../core/model';
import { InputControl, Toolbar, ToolButton } from '../controls';

const props = defineProps<{ width: number; all: boolean; single?: boolean; busy: boolean }>();
const emit = defineEmits<{ select: [size: Viewport, explicit?: boolean] }>();
const icons = [Monitor, Tablet, Smartphone];

function resize(event: Event): void {
    const field = event.target as HTMLInputElement;
    const width = field.valueAsNumber;

    if (field.validity.valid && Number.isInteger(width)) {
        emit('select', width, true);
    } else {
        field.value = String(props.width);
    }
}

function cancel(event: KeyboardEvent): void {
    const field = event.target as HTMLInputElement;
    field.value = String(props.width);
    field.blur();
}
</script>
<template>
  <Toolbar
    class="viewport-bar"
    role="group"
    :aria-label="$t('responsivePreview')"
    @pointerdown.stop
    @dblclick.stop
    @wheel.stop
  >
    <ToolButton
      v-for="(preset, i) in viewports"
      :key="preset.w"
      :disabled="busy"
      :aria-pressed="!all && width === preset.w"
      :aria-label="preset.label"
      :tooltip="preset.label + ' · ' + preset.w + ' px'"
      @click="emit('select', preset.w)"
    >
      <component :is="icons[i]" /><span>{{ preset.label }}</span>
    </ToolButton>
    <i v-if="!single" />
    <ToolButton
      v-if="!single"
      :disabled="busy"
      :aria-pressed="all"
      :aria-label="$t('allSizes')"
      :tooltip="$t('allSizes')"
      @click="emit('select', 'all')"
    >
      <PanelsTopLeft /><span>{{ $t('allSizes') }}</span>
    </ToolButton>
    <template v-if="!all">
      <i />
      <label>
        <InputControl
          variant="bare"
          type="number"
          :aria-label="$t('viewportWidth')"
          min="8"
          max="9999"
          step="1"
          :value="width"
          :disabled="busy"
          @focus="($event.target as HTMLInputElement).select()"
          @change="resize"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent.stop="cancel"
        />
        {{ $t('px') }}
      </label>
    </template>
  </Toolbar>
</template>
<style scoped>
.viewport-bar {
    top: 15px;
    bottom: auto;
    cursor: default;
    gap: 2px;
    width: max-content;
    max-width: calc(100% - 12px);
    flex-wrap: wrap;
    justify-content: center;
}
.viewport-bar button {
    padding: 0 9px;
    color: #555558;
}
.viewport-bar button[aria-pressed='true'] {
    background: #262628;
    color: #fff;
}
.viewport-bar label {
    font-size: 12px;
    display: flex;
    align-items: center;
    color: #747478;
    padding: 0 6px 0 2px;
    gap: 4px;
}
.viewport-bar input {
    width: 36px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    background: transparent;
}
.viewport-bar input:focus-visible {
    outline: 2px solid #78abfa;
    border-radius: 3px;
}
@container (max-width: 485px) {
    .viewport-bar button span {
        display: none;
    }
}
@container (max-width: 248px) {
    .viewport-bar label,
    .viewport-bar i:last-of-type {
        display: none;
    }
}
</style>
