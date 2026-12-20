<script setup lang="ts">
import { type Component, nextTick, ref, useId, useTemplateRef, watch } from 'vue';

import Popover from './Popover.vue';
import ToolButton from './ToolButton.vue';

export type DropdownItem = {
    label: string
    icon: Component
    danger?: boolean
    disabled?: boolean
    separator?: boolean
    count?: number
    action?: () => void
}

defineProps<{
    label: string
    items: DropdownItem[]
    placement?: 'bottom-start' | 'bottom-end'
}>();
const emit = defineEmits<{ select: [label: string] }>();
const id = useId();
const open = ref(false);
const trigger = useTemplateRef('trigger');
const menu = useTemplateRef('menu');
let last = false;

function focusItem(key: string) {
    const buttons = Array.from(menu.value?.panel?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? []);
    if (! buttons.length) return;
    const index = buttons.findIndex((button) => button === document.activeElement);
    const step = key === 'ArrowUp' ? - 1 : 1;
    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
        : (index + step + buttons.length) % buttons.length;
    buttons[next]?.focus({ preventScroll: true });
    buttons[next]?.scrollIntoView({ block: 'nearest' });
}
watch(open, async (visible) => {
    if (! visible) return;
    await nextTick();
    if (open.value) focusItem(last ? 'End' : 'Home');
    last = false;
});
function show(fromEnd: boolean) {
    last = fromEnd;
    open.value = true;
}
function close() {
    open.value = false;
    trigger.value?.$el.focus({ preventScroll: true });
}
function keydown(event: KeyboardEvent) {
    if (event.key === 'Tab') {
        close();
        return;
    }
    if (event.key === 'Escape') {
        event.preventDefault();
        close();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        focusItem(event.key);
    }
}
function select(item: DropdownItem) {
    close();
    item.action?.();
    emit('select', item.label);
}
</script>

<template>
  <ToolButton
    ref="trigger"
    :aria-controls="id"
    :aria-expanded="open"
    :class="{ on: open }"
    :popovertarget="id"
    :tooltip="label"
    aria-haspopup="menu"
    variant="icon"
    @click.prevent="open = !open"
    @keydown.down.prevent.stop="show(false)"
    @keydown.up.prevent.stop="show(true)"
  >
    <slot />
  </ToolButton>
  <Popover
    :id="id"
    ref="menu"
    v-model="open"
    :anchor="trigger?.$el"
    :aria-label="label"
    :gap="4"
    :placement="placement ?? 'bottom-end'"
    class="w-60"
    role="menu"
    @keydown="keydown"
  >
    <template v-if="open">
      <template
        v-for="(item,index) in items"
        :key="item.label"
      >
        <div
          v-if="(item.danger || item.separator) && index"
          class="mx-1.5 my-1 h-px bg-line"
          role="separator"
        />
        <ToolButton
          :disabled="item.disabled"
          class="w-full justify-start focus-visible:bg-selected"
          role="menuitem"
          tabindex="-1"
          variant="item"
          @click="select(item)"
        >
          <component
            :is="item.icon"
            :class="item.danger ? 'text-critical' : 'text-muted'"
          />
          <span :class="{ 'text-critical': item.danger }">{{ item.label }}</span>
          <span
            v-if="item.count !== undefined"
            class="muted ml-auto tabular-nums"
          >{{ item.count }}</span>
        </ToolButton>
      </template>
    </template>
  </Popover>
</template>
