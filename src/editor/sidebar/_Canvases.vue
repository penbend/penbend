<script setup lang="ts">
import { Bot, Ellipsis, Files, Layers, Plus, Trash2, X } from '@lucide/vue';
import { computed, nextTick, onMounted, ref } from 'vue';

import { DialogSurface, InputControl, ToolButton } from '../controls';
import { useFileAgents } from '../useFileAgents';

import type { CanvasAction, CanvasIndex } from '../../core/canvasFiles';

const props = defineProps<{
    index: CanvasIndex;
    current?: CanvasIndex['items'][number];
    canClear?: boolean;
    hasPages?: boolean;
    disabled: boolean;
    manage: (action: CanvasAction | { type: 'clear' }) => void;
}>();
const emit = defineEmits<{ import: [] }>();
const list = ref<HTMLElement>();
const { agents } = useFileAgents();
// A mark shows where an agent works. The view of the person stays where it is.
const busyCanvases = computed(
    () => new Set(agents.value.filter(({ design }) => ! design).map(({ canvas }) => canvas)),
);
onMounted(() => {
    const current = list.value?.querySelector<HTMLElement>('[aria-current=page]');

    if (current && list.value && list.value.scrollHeight > list.value.clientHeight) {
        current.scrollIntoView({ block: 'nearest' });
    }
});
const dialog = ref<HTMLDialogElement>();
const input = ref<HTMLInputElement>();
const mode = ref<'new' | 'rename' | 'clear'>('new');
const name = ref('');
const error = ref('');

function show(action: typeof mode.value): void {
    error.value = '';
    mode.value = action;

    if (action === 'new') {
        let currentIndex = 1;

        while (
            props.index.items.some(
                (canvas) => canvas.name.toLowerCase() === 'untitled ' + currentIndex,
            )
        ) {
            currentIndex++;
        }

        name.value = 'Untitled ' + currentIndex;
    } else if (props.current) {
        name.value = props.current.name;
    }

    if (! dialog.value?.open) {
        dialog.value?.showModal();
    }

    nextTick(() => input.value?.select());
}

function run(action: CanvasAction | { type: 'clear' }): void {
    if (props.disabled) {
        return;
    }

    error.value = '';

    try {
        props.manage(action);
        dialog.value?.close();
    } catch (currentError) {
        error.value =
            currentError instanceof Error && ! (currentError instanceof DOMException)
                ? currentError.message
                : 'Could not save this change. Check browser storage and try again.';
    }
}

function submit(): void {
    if (mode.value === 'clear') {
        run({ type: 'clear' });
    } else if (mode.value === 'new') {
        run({ type: 'new', name: name.value });
    } else if (props.current) {
        run({ type: 'rename', name: name.value, id: props.current.id });
    }
}
</script>
<template>
  <div class="row">
    <h4 class="grow">
      {{ $t('canvases') }}
    </h4>
    <ToolButton
      v-if="hasPages"
      variant="icon"
      :aria-label="$t('importPages')"
      :tooltip="$t('importPages')"
      :disabled="disabled"
      @click="emit('import')"
    >
      <Files />
    </ToolButton>
    <ToolButton
      variant="icon"
      :aria-label="$t('newCanvas')"
      :tooltip="$t('newCanvas')"
      :disabled="disabled"
      @click="show('new')"
    >
      <Plus />
    </ToolButton>
  </div>
  <div
    ref="list"
    class="canvases"
  >
    <div
      v-for="item in index.items"
      :key="item.id"
      class="canvas-row"
      :class="{ chosen: item.id === current?.id }"
    >
      <ToolButton
        variant="item"
        :tooltip="item.name"
        :disabled="disabled"
        :aria-current="item.id === current?.id ? 'page' : undefined"
        @click="run({ type: 'open', id: item.id })"
      >
        <Layers /><span class="truncate">{{ item.name }}</span>
        <Bot
          v-if="busyCanvases.has(item.id)"
          class="agent-mark"
          role="img"
          :aria-label="$t('agentWorks')"
        />
      </ToolButton>
      <ToolButton
        v-if="item.id === current?.id"
        variant="icon"
        :tooltip="$t('canvasOptions')"
        :aria-label="$t('canvasOptions')"
        :disabled="disabled"
        @click="show('rename')"
      >
        <Ellipsis />
      </ToolButton>
    </div>
  </div>

  <p
    v-if="error && !dialog?.open"
    class="notice"
    role="alert"
  >
    {{ error }}
  </p>
  <DialogSurface
    ref="dialog"
    class="canvas-dialog"
    aria-labelledby="canvas-heading"
    @keydown.stop
    @close="error = ''"
  >
    <form @submit.prevent="submit">
      <div class="row justify-between">
        <h2 id="canvas-heading">
          {{
            mode === 'new'
              ? 'New canvas'
              : mode === 'rename'
                ? 'Canvas options'
                : 'Clear canvas?'
          }}
        </h2>
        <ToolButton
          type="button"
          :aria-label="$t('close')"
          @click="dialog?.close()"
        >
          <X />
        </ToolButton>
      </div>
      <template v-if="mode === 'clear'">
        <p>
          {{ $t('removeAllLayersDraftEditsAndColorOverrides') }}
          <strong>{{ current?.name }}</strong>{{ $t('youCanUndoThisOtherCanvasesAndProject') }}
        </p>
      </template>
      <template v-if="! (mode === 'clear')">
        <label>{{ $t('canvasName') }}<InputControl
          ref="input"
          v-model="name"
          required
          maxlength="60"
          @input="error = ''"
        /></label>
        <p v-if="mode === 'new'">
          {{ $t('startWithABlankCanvasYourCurrentCanvas') }}
        </p>
        <p v-if="! (mode === 'new')">
          {{ $t('savedInThisBrowserRenamingACanvasLeaves') }}
        </p>
      </template>
      <p
        v-if="error"
        class="notice"
        role="alert"
      >
        {{ error }}
      </p>
      <footer>
        <ToolButton
          v-if="mode === 'rename'"
          type="button"
          class="clear"
          :disabled="!canClear"
          @click="show('clear')"
        >
          <Trash2 />{{ $t('clearCanvas') }}
        </ToolButton>
        <ToolButton
          type="button"
          @click="dialog?.close()"
        >
          {{ $t('cancel') }}
        </ToolButton>
        <ToolButton
          variant="primary"
          type="submit"
          :class="{ danger: mode === 'clear' }"
          :disabled="
            disabled ||
              (mode !== 'clear' && !name.trim()) ||
              (mode === 'rename' && name.trim() === current?.name)
          "
        >
          {{ mode === 'new' ? 'Create canvas' : mode === 'clear' ? 'Clear canvas' : 'Rename' }}
        </ToolButton>
      </footer>
    </form>
  </DialogSurface>
</template>
<style scoped>
.canvases {
    max-height: 180px;
    overflow: auto;
}
.canvas-row {
    display: flex;
    border-radius: 6px;
    align-items: center;
}
.canvas-row .item {
    min-width: 0;
}
.canvas-row .agent-mark {
    margin-left: auto;
    border-radius: 4px;
    background: var(--color-agent);
    color: white;
    padding: 1px;
}
.canvas-dialog {
    padding: 20px;
    width: min(385px, 94vw);
}
form {
    display: grid;
    gap: 14px;
}
h2 {
    font-size: 16px;
    font-weight: 600;
}
label {
    display: grid;
    gap: 6px;
}
.canvas-dialog input {
    width: 100%;
    height: 34px;
    background: var(--surface, var(--color-raised));
    border: 1px solid var(--edge);
    padding: 0 9px;
    border-radius: 6px;
}
.canvas-dialog input:focus {
    outline: 2px solid var(--color-focus);
}
p {
    line-height: 1.55;
    color: var(--subtle-ui, var(--color-muted));
    overflow-wrap: anywhere;
}
footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    flex-wrap: wrap;
    border-top: 1px solid var(--edge);
    padding-top: 14px;
}
.clear,
.notice {
    color: var(--warning, var(--color-critical));
}
.clear {
    margin-right: auto;
}
.danger {
    background: var(--danger-bg);
    color: var(--paper);
}
.danger:hover {
    background: var(--danger-hover);
}
</style>
