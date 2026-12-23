<script setup lang="ts">
import { Archive, X } from '@lucide/vue';
import { ref, shallowRef, watch } from 'vue';

import { errorMessage } from '../../core/utilities';
import { DialogSurface, SelectControl, ToolButton } from '../controls';
import { type ConflictCopy, loadConflict, removeConflict, savedConflicts } from './conflictStore';
import ConflictView from './ConflictView.vue';

const emit = defineEmits<{ close: [] }>();
const id = ref(savedConflicts.value[0]?.id);
const copy = shallowRef<ConflictCopy>();
const error = ref('');
const confirming = ref(false);
const busy = ref(false);
watch(
    id,
    async (selected, _, cleanup) => {
        let stale = false;
        cleanup(() => (stale = true));
        copy.value = undefined;
        confirming.value = false;
        error.value = '';

        try {
            const result = await loadConflict(selected);

            if (! result) {
                throw new Error('This copy is no longer available.');
            }

            if (! stale) {
                copy.value = result;
            }
        } catch (currentError) {
            if (! stale) {
                error.value = errorMessage(currentError);
            }
        }
    },
    { immediate: true },
);

async function remove(): Promise<void> {
    if (! confirming.value || busy.value) {
        return;
    }

    busy.value = true;

    try {
        await removeConflict(id.value);

        if (! savedConflicts.value.length) {
            emit('close');
        } else {
            id.value = savedConflicts.value[0].id;
        }
    } catch (currentError) {
        error.value = errorMessage(currentError);
    } finally {
        busy.value = false;
    }
}
</script>
<template>
  <DialogSurface
    modal
    class="archive"
    aria-labelledby="archive-title"
    @cancel.prevent="emit('close')"
  >
    <header>
      <Archive />
      <h2 id="archive-title">
        {{ $t('savedConflicts') }}
      </h2>
      <ToolButton
        :aria-label="$t('closeSavedConflicts')"
        @click="emit('close')"
      >
        <X />
      </ToolButton>
    </header>
    <SelectControl
      v-model="id"
      variant="bare"
      :aria-label="$t('savedConflict')"
      :disabled="busy"
    >
      <option
        v-for="item in savedConflicts"
        :key="item.id"
        :value="item.id"
      >
        {{ item.path }} {{ $t('dot') }} {{ new Date(item.time).toLocaleString() }} {{ $t('symbol183') }}{{ item.id }}
      </option>
    </SelectControl>
    <ConflictView
      v-if="copy"
      v-bind="copy"
      :key="id"
      archived
    />
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <footer>
      <template v-if="confirming">
        <span>{{ $t('deleteThisBrowserCopyPermanently') }}</span>
        <ToolButton
          :disabled="busy"
          @click="confirming = false"
        >
          {{ $t('keepCopy') }}
        </ToolButton>
        <ToolButton
          class="remove"
          :disabled="busy"
          @click="remove"
        >
          {{ $t('confirmRemoval') }}
        </ToolButton>
      </template>
      <template v-if="! (confirming)">
        <span>{{ $t('savedLocallyInThisBrowserProjectFilesStay') }}</span>
        <ToolButton @click="confirming = true">
          {{ $t('removeSavedCopy') }}
        </ToolButton>
      </template>
    </footer>
  </DialogSurface>
</template>
<style scoped>
dialog {
    padding: 20px;
    width: min(1020px, 94vw);
    max-height: 92dvh;
    overflow: auto;
}
header,
footer {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
h2 {
    font-size: 16px;
    font-weight: 600;
    flex: 1;
}
select {
    max-width: 100%;
    margin: 16px 0 2px;
    background: var(--surface);
    padding: 8px 10px;
    border-radius: 6px;
}
footer {
    padding-top: 14px;
    margin-top: 18px;
    border-top: 1px solid var(--edge);
}
footer span {
    margin-right: auto;
    color: var(--subtle-ui);
    font-size: 12px;
}
.remove,
p[role='alert'] {
    color: var(--warning);
}
</style>
