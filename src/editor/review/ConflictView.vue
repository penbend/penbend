<script setup lang="ts">
import { Download, FileWarning } from '@lucide/vue';
import { computed, ref } from 'vue';

import { ToolButton } from '../controls';
import { type ConflictCopy, saveConflict } from './conflictStore';
import { conflictRegion } from './recovery';

const props = defineProps<ConflictCopy & { archived?: boolean }>();
const saved = ref(false);
const busy = ref(false);
const error = ref('');

async function save(): Promise<void> {
    if (busy.value || saved.value) {
        return;
    }

    busy.value = true;
    error.value = '';
    const { path, loaded, disk, proposed, draft } = props;

    try {
        await saveConflict({ path, loaded, disk, proposed, draft });
        saved.value = true;
    } catch {
        error.value = 'Could not save this copy. Download the files before closing.';
    } finally {
        busy.value = false;
    }
}

const area = computed(() => conflictRegion(props.loaded, props.disk, props.proposed));
const versions = {
    loaded: 'Loaded source',
    disk: 'On disk at conflict',
    proposed: 'Selected changes',
};

function download(contents: string, suffix: string): void {
    const element = document.createElement('a');
    element.href = URL.createObjectURL(new Blob([contents], { type: 'text/plain;charset=utf-8' }));
    element.download = props.path
        .split('/')
        .at(-1)!
        .replace(/\.(vue|jsx|tsx)$/, suffix + '.$1');
    element.click();
    setTimeout(() => URL.revokeObjectURL(element.href), 2000);
}
</script>
<template>
  <div class="conflict">
    <strong class="row"><FileWarning />{{ $t('sourceChangedOnDisk') }}</strong>
    <p v-if="archived">
      {{ $t('theseAreSnapshotsFromTheTimeOfThe') }}
    </p>
    <p
      v-if="! (archived)"
      role="alert"
    >
      {{ $t('noFileWasWrittenSaveYourProposalBefore') }}
    </p>
    <div class="versions">
      <div
        v-for="(label, key) in versions"
        :key="key"
      >
        <div class="row justify-between">
          <strong>{{ label }}</strong><span>{{ $t('fromLine') }} {{ area.line }}</span>
        </div>
        <pre>{{ area[key] || '·' }}</pre>
      </div>
    </div>
    <div class="row actions">
      <ToolButton
        variant="primary"
        @click="download(proposed, 'Proposal')"
      >
        <Download />{{ $t('downloadProposal') }}
      </ToolButton>
      <ToolButton
        v-if="draft !== proposed"
        @click="download(draft, 'Draft')"
      >
        <Download />{{ $t('downloadFullDraft') }}
      </ToolButton>
      <ToolButton @click="download(loaded, 'Base')">
        <Download />{{ $t('downloadBase') }}
      </ToolButton>
      <ToolButton @click="download(disk, 'Disk')">
        <Download />{{ $t('downloadDiskCopy') }}
      </ToolButton>
    </div>
    <div
      v-if="!archived"
      class="save"
    >
      <p
        v-if="saved"
        role="status"
      >
        {{ $t('savedInThisBrowserOpenSavedConflictsIn') }}
      </p>
      <template v-if="! (saved)">
        <ToolButton
          :disabled="busy"
          @click="save"
        >
          {{ $t('saveConflictInBrowser') }}
        </ToolButton>
        <span class="muted">{{ $t('keepsAllVersionsOfThisFileOnThis') }}</span>
      </template>
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
    <p class="muted">
      {{ $t('theProposalAndFullDraftStartFromThe') }}
    </p>
  </div>
</template>
<style scoped>
.conflict {
    margin-top: 16px;
}
.conflict > strong {
    color: var(--warn);
}
.conflict p {
    margin: 8px 0;
    line-height: 1.55;
}
.versions {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin: 20px 0 15px;
}
.versions .row {
    font-size: 12px;
    margin-bottom: 8px;
    flex-wrap: wrap;
}
.versions span {
    color: var(--subtle-ui);
}
pre {
    background: var(--surface);
    user-select: text;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    padding: 12px;
    border-radius: 8px;
    font:
        12px/1.6 ui-monospace,
        monospace;
    max-height: 36vh;
    overflow: auto;
}
.versions > div:nth-child(2) pre {
    background: var(--notice-bg);
}
.versions > div:last-child pre {
    background: var(--added-bg);
}
.save {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-block: 14px;
    flex-wrap: wrap;
}
.save button {
    background: var(--surface);
}
.save span {
    flex: 1;
    min-width: 170px;
}
.actions {
    flex-wrap: wrap;
}
@media (max-width: 850px) {
    .versions {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
