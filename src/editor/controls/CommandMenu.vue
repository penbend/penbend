<script setup lang="ts">
import { CornerDownLeft, Search } from '@lucide/vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';

import ColorSwatch from './ColorSwatch.vue';
import { type MenuAction, shortcut } from './commands';
import { DialogSurface } from './DialogSurface';
import { InputControl } from './inputs';
import ToolButton from './ToolButton.vue';

const p = defineProps<{
    menu: { palette: boolean; x: number; y: number };
    actions: MenuAction[];
}>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const input = ref<HTMLInputElement>();
const query = ref('');
const active = ref(0);
const results = computed(() => {
    const words = query.value.trim().toLowerCase().split(/\s+/);
    const all = p.actions.filter((menuAction) =>
        words.every((width) =>
            [menuAction.label, menuAction.group, menuAction.detail]
                .join(' ')
                .toLowerCase()
                .includes(width),
        ),
    );

    if (query.value.trim()) {
        all.sort(
            (first, second) =>
                Number(second.label.toLowerCase().startsWith(words[0])) -
                Number(first.label.toLowerCase().startsWith(words[0])),
        );
    }

    return all.slice(0, 100);
});

function activate(index: number): void {
    const item = results.value[index];

    if (! item || item.disabled) {
        return;
    }

    dialog.value?.close();
    emit('close');
    nextTick(() => item.run());
}

function move(step: number): void {
    const currentLength = results.value.length;

    for (let index = 1; index <= currentLength; index++) {
        const currentIndex = (active.value + step * index + currentLength) % currentLength;

        if (results.value[currentIndex].disabled) {
            continue;
        }

        active.value = currentIndex;
        void nextTick(() =>
            dialog.value
                ?.querySelector('[aria-selected=true]')
                ?.scrollIntoView({ block: 'nearest' }),
        );
        break;
    }
}

watch(results, () => {
    active.value = results.value.findIndex((menuAction) => ! menuAction.disabled);
});

function key(event: KeyboardEvent): void {
    event.stopPropagation();

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
        event.preventDefault();
        activate(active.value);
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        emit('close');
    }
}

onMounted(() => {
    const element = dialog.value!;
    element.showModal();

    if (! p.menu.palette) {
        element.style.left =
            Math.max(8, Math.min(innerWidth - element.offsetWidth - 8, p.menu.x)) + 'px';
        element.style.top =
            Math.max(8, Math.min(innerHeight - element.offsetHeight - 8, p.menu.y)) + 'px';
        element.focus();
        active.value = -1;
    } else {
        input.value?.focus();
        active.value = results.value.findIndex((menuAction) => ! menuAction.disabled);
    }
});
</script>
<template>
  <DialogSurface
    ref="dialog"
    :aria-label="menu.palette ? $t('commandPalette') : $t('contextMenu')"
    :class="{ palette: menu.palette }"
    class="commands"
    tabindex="-1"
    @cancel.prevent="emit('close')"
    @contextmenu.prevent
    @keydown="key"
    @pointerdown.self="emit('close')"
  >
    <label
      v-if="menu.palette"
      class="search"
    ><Search /><InputControl
      ref="input"
      v-model="query"
      :aria-label="$t('searchCommands')"
      :placeholder="$t('searchActionsComponentsPagesAndTokens')"
      autocomplete="off"
      type="text"
      variant="bare"
    /><kbd>{{ $t('esc') }}</kbd></label>
    <div
      :aria-label="$t('commands')"
      class="results"
      role="listbox"
    >
      <p v-if="!results.length">
        {{ $t('noMatchesFor') }}{{ query }}{{ $t('symbol8221') }}
      </p>
      <template
        v-for="(action, i) in results"
        :key="i"
      >
        <div
          v-if="results[i - 1]?.group !== action.group && (i || menu.palette)"
          class="divider"
        >
          <template v-if="menu.palette">
            {{ action.group }}
          </template>
        </div>
        <ToolButton
          :aria-selected="active === i"
          :class="{ danger: action.danger }"
          :disabled="action.disabled"
          role="option"
          tabindex="-1"
          @click="activate(i)"
          @pointermove="active = i"
        >
          <ColorSwatch
            v-if="action.color"
            :color="action.color"
            :size="15"
          /><component
            :is="action.icon"
            v-if="! (action.color)"
          />
          <span class="truncate">{{ action.label }}</span>
          <small
            v-if="action.detail"
            class="truncate"
          >{{ action.detail }}</small>
          <kbd v-if="action.key">{{ shortcut(action.key) }}</kbd>
        </ToolButton>
      </template>
    </div>
    <footer v-if="menu.palette">
      <span>{{ $t('navigate') }}</span><span class="row"><CornerDownLeft /> {{ $t('choose') }}</span>
    </footer>
  </DialogSurface>
</template>
<style scoped>
.commands {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    background: var(--chrome);
    color: var(--ink-ui);
    font: inherit;
    border: 1px solid var(--active);
    border-radius: 12px;
    box-shadow:
        0 12px 40px var(--shadow-raised),
        0 2px 6px var(--shadow-soft);
    width: 226px;
    max-width: calc(100vw - 16px);
    max-height: calc(100dvh - 16px);
    outline: none;
}
.commands::backdrop {
    background: transparent;
}
.commands.palette {
    width: 506px;
    top: min(19vh, 156px);
    left: 50%;
    transform: translateX(-50%);
    max-height: min(65dvh, 520px);
    border-radius: 15px;
}
.palette::backdrop {
    background: var(--shadow-raised);
}
.search,
.results button,
footer {
    display: flex;
    align-items: center;
    gap: 10px;
}
.search {
    padding: 14px 16px;
    border-bottom: 1px solid var(--divider);
}
.search input {
    flex: 1;
    background: none;
    color: inherit;
    font-size: 14px;
}
.search svg {
    width: 18px;
    height: 18px;
}
.results {
    overflow: auto;
    overscroll-behavior: contain;
    padding: 5px;
    scrollbar-width: thin;
}
.results p {
    padding: 20px;
    overflow-wrap: anywhere;
    color: var(--subtle-ui);
}
.results button {
    width: 100%;
    height: 28px;
    justify-content: flex-start;
    padding: 0 9px;
    font-size: 12px;
    gap: 9px;
}
.palette button {
    height: 34px;
    font-size: 13px;
}
.results button[aria-selected='true'] {
    background: var(--active);
}
.results button.danger {
    color: var(--warning);
}
.results button:hover {
    background: var(--active);
}
svg {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    stroke-width: 1.6;
}
kbd,
small,
footer,
.divider {
    color: var(--subtle-ui);
    font: inherit;
    font-size: 11.5px;
}
kbd,
small {
    margin-left: auto;
}
small {
    max-width: 56%;
}
.divider {
    margin: 5px 9px;
    border-top: 1px solid var(--active);
}
.palette .divider {
    border: 0;
    font-size: 11px;
    margin: 10px 10px 5px;
    font-weight: 550;
}
footer {
    padding: 9px 16px;
    justify-content: flex-end;
    gap: 18px;
    border-top: 1px solid var(--divider);
}
</style>
