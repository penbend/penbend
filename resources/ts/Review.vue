<script setup lang="ts">
import { FileCode2, X } from '@lucide/vue';
import { computed, ref } from 'vue';

import { encode, type FileName, files, type Values } from '../../engine/types.ts';
import { InputControl, Overlay, ToolButton } from './design-system';

import type { Draft } from './drafts';

const props = defineProps<{ draft: Draft; busy: boolean; error: string }>();
const emit = defineEmits<{ close: []; apply: [file: FileName, edits: Values]; discard: [] }>();
const keys = computed(() => Object.keys(props.draft.edits));
const checked = ref([...keys.value]);
const keysFor = (file: FileName) =>
    keys.value.filter((key) => props.draft.base.fields[key]?.file === file);
const picked = (file: FileName) =>
    Object.fromEntries(
        keysFor(file)
            .filter((k) => checked.value.includes(k))
            .map((k) => [k, props.draft.edits[k]]),
    );
function lines(file: FileName) {
    const result = new Map<number, { before: string; after: string }>();
    const entries = Object.entries(picked(file))
        .map(([k, v]) => ({ ...props.draft.base.fields[k], value: v }))
        .sort((a, b) => b.start - a.start);
    for (const field of entries) {
        const row = result.get(field.line) ?? { before: field.source, after: field.source };
        row.after = row.after.slice(0, field.start) + encode(field.value) + row.after.slice(field.end);
        result.set(field.line, row);
    }
    return [...result.entries()].sort(([a], [b]) => a - b);
}
const confirm = ref(false);
</script>
<template>
  <Overlay
    @click.self="!busy && emit('close')"
  >
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="$t('reviewDraft')"
      class="review"
    >
      <div class="flex items-center justify-between">
        <h2>{{ $t('reviewDraft') }}</h2>
        <ToolButton
          :aria-label="$t('close')"
          :disabled="busy"
          @click="emit('close')"
        >
          <X />
        </ToolButton>
      </div>
      <p class="muted mt-2">
        {{ $t('onlySelectedChangesInTheNamedExampleFile') }}
      </p>
      <p
        v-if="error"
        role="alert"
        class="error mt-3"
      >
        {{ error }}
      </p>
      <p
        v-if="!keys.length"
        class="mt-6"
      >
        {{ $t('noChangesInThisDraft') }}
      </p>
      <template
        v-for="file in files"
        :key="file"
      >
        <div
          v-if="keysFor(file).length"
          class="border-t border-neutral-200 mt-5 pt-4"
        >
          <div class="row">
            <FileCode2 /><b>{{ $t('example') }}{{ file }}</b>
          </div>
          <div
            v-if="draft.conflicts.includes(file)"
            class="error mt-2"
          >
            {{ $t('thisFileChangedOnDiskKeepYourDraft') }}
          </div>
          <label
            v-for="k in keysFor(file)"
            :key="k"
            class="row my-2"
          >
            <InputControl
              v-model="checked"
              variant="bare"
              type="checkbox"
              :value="k"
              :disabled="busy"
            /> {{ k }}
            <span class="muted">{{ draft.base.fields[k].value }} {{ $t('arrowRight') }} {{ draft.edits[k] }}</span>
          </label>
          <div
            v-for="[line, row] in lines(file)"
            :key="line"
            class="diff my-2"
          >
            <pre class="removed">{{ line }} {{ $t('subtract') }} {{ row.before.trim() }}</pre>
            <pre class="added">{{ line }} + {{ row.after.trim() }}</pre>
          </div>
          <div class="flex justify-end">
            <ToolButton
              variant="primary"
              :disabled="
                busy ||
                  draft.conflicts.includes(file) ||
                  !Object.keys(picked(file)).length
              "
              @click="emit('apply', file, picked(file))"
            >
              {{ $t('applyTo') }} {{ file }}
            </ToolButton>
          </div>
        </div>
      </template>
      <div class="flex items-center justify-between mt-6">
        <ToolButton
          v-if="keys.length"
          :disabled="busy"
          class="error"
          @click="confirm ? emit('discard') : (confirm = true)"
        >
          {{ confirm ? 'Confirm discard draft' : 'Discard draft' }}
        </ToolButton>
        <ToolButton
          class="ml-auto"
          :disabled="busy"
          @click="emit('close')"
        >
          {{ $t('backToCanvas') }}
        </ToolButton>
      </div>
    </div>
  </Overlay>
</template>
