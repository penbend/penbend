<script setup lang="ts">
import { Download, FileWarning } from '@lucide/vue';
import { ref } from 'vue';

import { errorMessage } from '../../core/utilities';
import { DialogSurface, ToolButton } from '../controls';
import { type Catalog, restoreChanges } from '../preview/vite';

const props = defineProps<{ catalog: Catalog }>();
const emit = defineEmits<{ close: []; done: [restored: boolean] }>();
const record = props.catalog.interrupted!;
const states = { original: 'Original', updated: 'Updated', conflict: 'Changed or unavailable' };
const blocked = record.files.some((file) => file.state === 'conflict');
const busy = ref(false);
const error = ref('');
const release = ref(false);

function close(): void {
    if (! busy.value) {
        emit('close');
    }
}

async function resolve(operation: 'release' | 'restore'): Promise<void> {
    if (busy.value || ! props.catalog.writable) {
        return;
    }

    busy.value = true;

    try {
        const result = await restoreChanges(props.catalog, operation);
        emit('done', result.restored);
    } catch (currentError) {
        error.value = errorMessage(currentError);
    } finally {
        busy.value = false;
    }
}

function download(file: (typeof record.files)[number]): void {
    if (file.before === null) {
        return;
    }

    const element = document.createElement('a');
    element.href = URL.createObjectURL(
        new Blob([file.before], { type: 'text/plain;charset=utf-8' }),
    );
    element.download = file.path
        .split('/')
        .at(-1)!
        .replace(/\.(vue|jsx|tsx)$/, 'Original.$1');
    element.click();
    setTimeout(() => URL.revokeObjectURL(element.href), 2000);
}
</script>
<template>
  <DialogSurface
    modal
    class="update-recovery"
    aria-labelledby="recover-title"
    @cancel.prevent="close"
  >
    <h2
      id="recover-title"
      class="row"
    >
      <FileWarning />{{ $t('interruptedFileUpdate') }}
    </h2>
    <p>
      {{ catalog.name }} {{ $t('restoreChecksAllSelectedFilesAndReplacesOnly') }}
    </p>
    <p v-if="record.files.some((f) => f.before === null)">
      {{ $t('restoringAlsoRemovesTheNewComponentIfIt') }}
    </p>
    <div
      v-for="f in record.files"
      :key="f.path"
      class="file"
    >
      <div>
        <strong>{{ f.path }}</strong>
        <p :class="{ warn: f.state === 'conflict' }">
          {{
            f.before === null && f.state !== 'conflict'
              ? f.state === 'original'
                ? 'Not created'
                : 'New component'
              : states[f.state]
          }}
        </p>
      </div>
      <ToolButton
        v-if="f.before !== null"
        @click="download(f)"
      >
        <Download />{{ $t('original') }}
      </ToolButton>
    </div>
    <p
      v-if="blocked"
      class="warn"
    >
      {{ $t('aFileChangedOrIsMissingDownloadThe') }}
    </p>
    <p
      v-if="!catalog.writable"
      class="warn"
    >
      {{ $t('reconnectWithWritesEnabledToRestoreOrRelease') }}
    </p>
    <p
      v-if="error"
      role="alert"
      class="warn"
    >
      {{ error }}
    </p>
    <p
      v-if="release"
      class="warn"
    >
      {{ $t('releasePermanentlyDeletesTheseRecoveryCopiesFilesIn') }}
    </p>
    <footer v-if="release">
      <ToolButton
        :disabled="busy"
        @click="release = false"
      >
        {{ $t('cancel') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="busy"
        @click="resolve('release')"
      >
        {{ $t('releaseCopies') }}
      </ToolButton>
    </footer>
    <footer v-if="! (release)">
      <ToolButton
        :disabled="busy"
        @click="close"
      >
        {{ $t('close') }}
      </ToolButton>
      <ToolButton
        :disabled="busy || !catalog.writable"
        @click="release = true"
      >
        {{ $t('keepCurrentFiles') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="busy || blocked || !catalog.writable"
        @click="resolve('restore')"
      >
        {{ $t('restoreOriginals') }}
      </ToolButton>
    </footer>
  </DialogSurface>
</template>
<style scoped>
dialog {
    padding: 20px;
    width: min(560px, 96vw);
    max-height: 92dvh;
    overflow: auto;
}
h2 {
    font-size: 16px;
    font-weight: 600;
}
p {
    color: var(--subtle-ui);
    line-height: 1.55;
    margin: 12px 0;
}
.file,
footer {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.file {
    padding: 10px 12px;
    background: var(--surface);
    border-radius: 7px;
    justify-content: space-between;
    margin-bottom: 8px;
    overflow-wrap: anywhere;
}
.file p {
    margin: 4px 0 0;
}
footer {
    padding-top: 14px;
    margin-top: 18px;
    border-top: 1px solid var(--edge);
}
footer button:first-child {
    margin-right: auto;
}
.warn {
    color: var(--warning);
}
</style>
