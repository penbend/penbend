<script setup lang="ts">
import { Monitor, Plus, Scan, Smartphone, Tablet } from '@lucide/vue';
import { ref } from 'vue';

import { viewports } from '../../core/model';
import { InputControl, Toolbar, ToolButton } from '../controls';

const emit = defineEmits<{ create: [name: string, w: number, h: number] }>();
const icons = [Monitor, Tablet, Smartphone];
const custom = ref(false);
const width = ref(600);
const height = ref(440);
</script>
<template>
  <Toolbar
    class="frame-presets"
    role="group"
    :aria-label="$t('framePresets')"
    @pointerdown.stop
    @dblclick.stop
    @wheel.stop
  >
    <template v-if="!custom">
      <ToolButton
        v-for="(preset, i) in viewports"
        :key="preset.label"
        :aria-label="$t('createNameFrame', { name: preset.label })"
        @click="emit('create', preset.label, preset.w, preset.h)"
      >
        <component :is="icons[i]" /> {{ preset.label }}
        <small>{{ preset.w }} × {{ preset.h }}</small>
      </ToolButton>
      <i />
      <ToolButton @click="custom = true">
        <Scan />{{ $t('custom') }}
      </ToolButton>
    </template>
    <form
      v-if="! (!custom)"
      class="row"
      @submit.prevent="emit('create', 'Frame', width, height)"
    >
      <ToolButton
        type="button"
        @click="custom = false"
      >
        <Scan />{{ $t('presets') }}
      </ToolButton>
      <label>{{ $t('w') }}<InputControl
        v-model.number="width"
        variant="bare"
        type="number"
        :aria-label="$t('frameWidth')"
        min="8"
        max="9999"
        required
        @focus="($event.target as HTMLInputElement).select()"
      /></label>
      <label>{{ $t('h') }}<InputControl
        v-model.number="height"
        variant="bare"
        type="number"
        :aria-label="$t('frameHeight')"
        min="8"
        max="9999"
        required
        @focus="($event.target as HTMLInputElement).select()"
      /></label>
      <ToolButton type="submit">
        <Plus />{{ $t('createFrame') }}
      </ToolButton>
    </form>
  </Toolbar>
</template>
<style scoped>
.frame-presets {
    top: 15px;
    bottom: auto;
    cursor: default;
    width: max-content;
    max-width: calc(100% - 12px);
    flex-wrap: wrap;
    justify-content: center;
    gap: 2px;
}
.frame-presets button {
    padding: 0 9px;
    width: auto;
    gap: 6px;
    white-space: nowrap;
}
small {
    font-size: 10px;
    color: var(--subtle-ui);
    font-variant-numeric: tabular-nums;
}
label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--subtle-ui);
}
input {
    width: 50px;
    height: 24px;
    color: var(--ink-ui);
    background: var(--surface);
    text-align: center;
    border-radius: 4px;
}
form {
    flex-wrap: wrap;
}
@media (max-width: 1220px) {
    small {
        display: none;
    }
}
</style>
