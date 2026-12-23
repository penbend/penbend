<script setup lang="ts">
import ToolButton from './ToolButton.vue';

defineProps<{ active: number; disabled?: boolean[]; label?: string }>();
defineEmits<{ place: [index: number] }>();
const positions = [
    'Top left',
    'Top center',
    'Top right',
    'Middle left',
    'Center',
    'Middle right',
    'Bottom left',
    'Bottom center',
    'Bottom right',
];
</script>
<template>
  <div
    :aria-label="label ?? $t('flexAlignment')"
    class="points"
    role="group"
  >
    <ToolButton
      v-for="(place, index) in positions"
      :key="place"
      :aria-label="$t('alignName', { name: place.toLowerCase() })"
      :aria-pressed="active === index"
      :disabled="disabled?.[index]"
      :tooltip="place"
      @click="$emit('place', index)"
    >
      <i />
    </ToolButton>
  </div>
</template>
<style scoped>
.points {
    display: grid;
    grid-template: repeat(3, 1fr) / repeat(3, 1fr);
    padding: 3px;
    background: var(--surface, var(--color-raised));
    border-radius: 7px;
    box-shadow: 0 0 0 1px var(--shadow-soft);
}
.points button {
    min-height: 0;
    width: 21px;
    height: 26px;
    padding: 0;
}
.points i {
    display: block;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--subtle-ui, var(--color-muted));
}
.points button:hover i,
.points button[aria-pressed='true'] i {
    background: var(--blue);
    width: 9px;
    height: 9px;
    border-radius: 3px;
}
</style>
