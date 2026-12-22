<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronRight, CopyPlus, Group, Plus, Trash2 } from '@lucide/vue';
import { computed, ref } from 'vue';

import { type destinations, type Step, tags } from '../../frameworks/shared/structure';
import { InputControl, SelectControl, ToolButton } from '../controls';

import type { Site } from '../../frameworks/shared/nested';

const expanded = ref(false);
const props = defineProps<{
    site: Site;
    options: NonNullable<ReturnType<typeof destinations>>;
    busy: boolean;
    failure: string;
}>();
const emit = defineEmits<{ run: [step: Step] }>();
const id = computed(() => props.site.id);

function run(step: Step): void {
    emit('run', step);
}

const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘D' : 'Ctrl+D';
const adding = ref(false);
const tag = ref<(typeof tags)[number]>('p');
const text = ref('');

function label(node: Site): string {
    return node.name + ' · line ' + node.line;
}

function reparent(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const parent = select.value;
    select.value = props.options.parent?.id ?? '';

    if (parent) {
        run({ kind: 'nest', id: id.value, parent });
    }
}

function insert(): void {
    if (text.value.trim()) {
        run({ kind: 'insert', id: id.value, tag: tag.value, text: text.value });
    }
}
</script>
<template>
  <section v-if="site?.tree && options && (options.parent || site.tree.close !== undefined)">
    <div class="row">
      <ToolButton
        class="structure-toggle grow"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronRight />{{ $t('structure') }}
      </ToolButton>
      <span
        v-if="busy"
        class="muted"
      >{{ $t('building') }}</span>
    </div>
    <fieldset
      v-if="expanded"
      :disabled="busy"
      class="structure"
    >
      <template v-if="options.parent">
        <label class="prop">{{ $t('parent') }}
          <SelectControl
            :value="options.parent.id"
            @change="reparent"
          >
            <option
              v-for="container in options.containers"
              :key="container.id"
              :value="container.id"
            >
              {{ label(container) }}
            </option>
          </SelectControl>
        </label>
        <ToolButton
          variant="item"
          class="duplicate"
          :disabled="site.tree.duplicateBlocked"
          :tooltip="$t('duplicateLayer')"
          @click="run({ kind: 'duplicate', id })"
        >
          <CopyPlus /> {{ $t('duplicateLayer') }} <kbd class="muted ml-auto">{{ shortcut }}</kbd>
        </ToolButton>
        <p
          v-if="site.tree.duplicateBlocked"
          class="muted"
        >
          {{ $t('checkIDsKeysRefsOrDynamicAttributesBefore') }}
        </p>
        <div class="row tools">
          <ToolButton
            variant="icon"
            :disabled="!options.up"
            :tooltip="$t('moveUpInTemplate')"
            @click="run({ kind: 'up', id })"
          >
            <ArrowUp />
          </ToolButton>
          <ToolButton
            variant="icon"
            :disabled="!options.down"
            :tooltip="$t('moveDownInTemplate')"
            @click="run({ kind: 'down', id })"
          >
            <ArrowDown />
          </ToolButton>
          <ToolButton
            :tooltip="$t('wrapInADiv')"
            @click="run({ kind: 'wrap', id })"
          >
            <Group />{{ $t('wrap') }}
          </ToolButton>
          <ToolButton
            variant="icon"
            class="remove"
            :tooltip="$t('deleteLayer')"
            @click="run({ kind: 'remove', id })"
          >
            <Trash2 />
          </ToolButton>
        </div>
      </template>
      <template v-if="site.tree.close !== undefined">
        <ToolButton
          v-if="!adding"
          variant="item"
          @click="adding = true"
        >
          <Plus />{{ $t('insertElement') }}
        </ToolButton>
        <template v-if="! (!adding)">
          <label class="prop">{{ $t('element') }}
            <SelectControl
              v-model="tag"
            >
              <option
                v-for="t in tags"
                :key="t"
                :value="t"
              >{{ t }}</option>
            </SelectControl>
          </label>
          <InputControl
            v-model="text"
            :aria-label="$t('elementText')"
            :placeholder="$t('elementText')"
            maxlength="500"
            @keydown.enter.prevent="insert"
          />
          <div class="row justify-end">
            <ToolButton @click="adding = false">
              {{ $t('cancel') }}
            </ToolButton><ToolButton
              variant="primary"
              :disabled="!text.trim()"
              @click="insert"
            >
              {{ $t('insert') }}
            </ToolButton>
          </div>
        </template>
      </template>
    </fieldset>
    <p
      v-if="failure"
      class="error break-words"
      role="alert"
    >
      {{ failure }}
    </p>
  </section>
</template>
<style scoped>
.structure {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    min-width: 0;
}
.tools {
    gap: 4px;
}
.tools button {
    flex-grow: 1;
    background: var(--surface);
    border: 1px solid var(--edge);
}
.tools button:hover,
.item:hover {
    background: var(--over);
}
.remove {
    color: var(--warning, var(--color-critical));
}
.item {
    border: 1px solid var(--edge);
    justify-content: center;
}
.item.duplicate {
    justify-content: flex-start;
    background: var(--surface);
}
.item.duplicate:hover {
    background: var(--over);
}
</style>
