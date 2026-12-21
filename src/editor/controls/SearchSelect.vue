<script setup lang="ts" generic="T extends { name: string }">
import {
    computed,
    nextTick,
    onBeforeUnmount,
    ref,
    shallowRef,
    useId,
    useTemplateRef,
    watch,
} from 'vue';

import { InputControl } from './inputs';
import Popover from './Popover.vue';
import ToolButton from './ToolButton.vue';

const props = defineProps<{
    label: string;
    current: string;
    placeholder: string;
    empty: string;
    options: () => T[];
    keywords?: (option: T) => string;
}>();
const emit = defineEmits<{
    select: [option: T];
    preview: [option?: T];
    visible: [options: T[]];
}>();
defineOptions({ inheritAttrs: false });
const trigger = useTemplateRef('trigger');
const list = useTemplateRef('list');
const id = useId();
const open = ref(false);
const query = ref('');
const active = ref(-1);
const selected = ref('');
const offset = ref(0);
const rowHeight = 32;
const snapshot = shallowRef<T[]>([]);
const results = computed(() => {
    const search = query.value.trim().toLowerCase();

    if (! search) {
        return snapshot.value;
    }

    const matches = snapshot.value.filter(
        (option) =>
            option.name.toLowerCase().includes(search) ||
            props.keywords?.(option).toLowerCase().includes(search),
    );

    return matches.sort(
        (a, b) => Number(b.name.toLowerCase() === search) - Number(a.name.toLowerCase() === search),
    );
});
const visible = computed(() => {
    if (! open.value) {
        return [];
    }

    const start = Math.max(0, Math.floor(offset.value / rowHeight) - 1);

    return results.value
        .slice(start, start + 11)
        .map((option, index) => ({ option, index: start + index }));
});

function clear(): void {
    if (active.value >= 0) {
        emit('preview');
    }

    active.value = -1;
}

function highlight(index: number): void {
    const option = results.value[index];

    if (option && active.value !== index) {
        active.value = index;
        emit('preview', option);
    }
}

function move(step: number): void {
    const element = list.value;
    const length = results.value.length;

    if (! element || ! length) {
        return;
    }

    const index =
        active.value < 0 && step < 0 ? length - 1 : (active.value + step + length) % length;
    const top = index * rowHeight;

    if (top < element.scrollTop) {
        element.scrollTop = top;
    } else if (top + rowHeight > element.scrollTop + element.clientHeight) {
        element.scrollTop = top + rowHeight - element.clientHeight;
    }

    offset.value = element.scrollTop;
    highlight(index);
}

function close(): void {
    clear();
    open.value = false;
    trigger.value?.$el.focus({ preventScroll: true });
}

function choose(index: number): void {
    const option = results.value[index];

    if (option) {
        close();
        emit('select', option);
    }
}

watch(query, () => {
    clear();
    offset.value = 0;
    list.value?.scrollTo(0, 0);
});

watch(open, async (value) => {
    clear();
    query.value = '';
    offset.value = 0;

    if (value) {
        // A preview can change the caller's options. Keep the list stable until it closes.
        selected.value = props.current;
        snapshot.value = props.options();
        await nextTick();
        list.value?.parentElement?.querySelector('input')?.focus();
    }
});

watch(visible, (rows) =>
    emit(
        'visible',
        rows.map((row) => row.option),
    ),
);

onBeforeUnmount(clear);
</script>
<template>
  <ToolButton
    ref="trigger"
    v-bind="$attrs"
    :aria-expanded="open"
    :aria-label="label"
    aria-haspopup="dialog"
    class="control select-trigger"
    @click="open = !open"
    @keydown.down.prevent.stop="open = true"
  >
    <span class="truncate">{{ current }}</span>
  </ToolButton>
  <Popover
    v-model="open"
    :anchor="trigger?.$el"
    :aria-label="label"
    :gap="4"
    class="select-menu"
    placement="bottom-start"
    @keydown.esc.prevent.stop="close"
    @keydown.tab="close"
    @pointerdown.stop
    @wheel.stop
  >
    <template v-if="open">
      <InputControl
        v-model="query"
        :aria-activedescendant="active >= 0 ? id + '-' + active : undefined"
        :aria-controls="id"
        :aria-label="placeholder"
        :placeholder="placeholder"
        aria-expanded="true"
        role="combobox"
        @keydown.down.prevent="move(1)"
        @keydown.enter.prevent="choose(Math.max(0, active))"
        @keydown.up.prevent="move(-1)"
      />
      <div
        :id="id"
        ref="list"
        :aria-label="label"
        class="select-options"
        role="listbox"
        @pointerleave="clear"
        @scroll="offset = list?.scrollTop ?? 0"
      >
        <div :style="{ height: results.length * rowHeight + 'px' }">
          <ToolButton
            v-for="{ option, index } in visible"
            :id="id + '-' + index"
            :key="option.name"
            :aria-selected="selected === option.name"
            :data-highlighted="index === active || undefined"
            :style="{ position: 'absolute', top: index * rowHeight + 'px', height: rowHeight + 'px' }"
            role="option"
            tabindex="-1"
            @click="choose(index)"
            @pointermove="highlight(index)"
          >
            <slot :option="option">
              {{ option.name }}
            </slot>
          </ToolButton>
        </div>
        <p
          v-if="!results.length"
          class="muted"
        >
          {{ empty }}
        </p>
      </div>
    </template>
  </Popover>
</template>
<style scoped>
.select-trigger {
    justify-content: flex-start;
    min-width: 0;
}
.select-menu {
    width: 256px;
}
.select-options {
    overflow: auto;
    max-height: min(256px, 42vh);
    margin-top: 6px;
    scrollbar-width: thin;
    overscroll-behavior: contain;
}
.select-options > div {
    position: relative;
}
.select-options button {
    width: 100%;
    justify-content: flex-start;
}
</style>
