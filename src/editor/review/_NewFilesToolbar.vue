<script setup lang="ts">
import { Diamond, Download, File } from '@lucide/vue';

import { InputControl, SelectControl, ToolButton } from '../controls';

import type { CreationPlan } from '../preview/vite';
import type { useCreationVersions } from './useCreationVersions';

const props = defineProps<{
    versions: ReturnType<typeof useCreationVersions>;
    plan: CreationPlan;
    busy: boolean;
    comparison: boolean;
    allReady: boolean;
}>();
const active = defineModel<number>('active', { required: true });
const emit = defineEmits<{ compare: []; compareSavedPage: []; showSource: [] }>();
const { label, selectedOption, currentName, option, sameKind, save } = props.versions;

function download(patch = false): void {
    const file = props.plan.files[active.value];

    if (! file) {
        return;
    }

    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([patch ? props.plan.patch : file.code], {
            type: 'text/plain;charset=utf-8',
        }),
    );
    link.download = patch ? 'penbend.patch' : file.path.split('/').at(-1)!;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
</script>
<template>
  <nav>
    <ToolButton
      v-for="(f, i) in plan.files"
      :key="f.path"
      :aria-pressed="active === i"
      :tooltip="f.path"
      @click="active = i"
    >
      <component :is="f.preview.isPage ? File : Diamond" />{{ f.path.split('/').at(-1) }}
    </ToolButton>
    <ToolButton
      v-if="!comparison"
      class="download"
      @click="download(false)"
    >
      <Download />{{ $t('downloadFile') }}
    </ToolButton>
    <ToolButton
      v-if="!comparison && plan.files.length > 1"
      :disabled="!allReady"
      @click="download(true)"
    >
      <Download />{{ $t('downloadPatch') }}
    </ToolButton>
  </nav>
  <div class="versions bar">
    <form
      class="versions"
      @submit.prevent="save"
    >
      <InputControl
        v-model="label"
        variant="bare"
        :aria-label="$t('versionName')"
        :placeholder="$t('nameThisVersion')"
        maxlength="48"
      />
      <ToolButton
        type="submit"
        :disabled="busy || !label.trim()"
      >
        {{ $t('saveVersion') }}
      </ToolButton>
    </form>
    <span
      v-if="currentName !== 'Current draft'"
      class="badge"
    >{{ currentName }} {{ $t('saved') }}</span>
    <ToolButton
      v-if="plan.files[active].patch && plan.baseline && !comparison"
      class="choose"
      :disabled="busy"
      @click="emit('compareSavedPage')"
    >
      {{ $t('compareSavedPage') }}
    </ToolButton>
    <div
      v-if="sameKind.length && !comparison"
      class="versions choose"
    >
      <SelectControl
        v-model="selectedOption"
        variant="bare"
        :aria-label="$t('compareWith')"
        :disabled="busy"
      >
        <option value="">
          {{ $t('compareWith2') }}
        </option>
        <option
          v-for="o in sameKind"
          :key="o.name"
          :value="o.name"
        >
          {{ o.name }}
        </option>
      </SelectControl>
      <ToolButton
        :disabled="busy || !option"
        @click="emit('compare')"
      >
        {{ busy ? 'Checking…' : 'Compare' }}
      </ToolButton>
    </div>
    <ToolButton
      v-if="comparison"
      class="choose"
      @click="emit('showSource')"
    >
      {{ $t('backToSource') }}
    </ToolButton>
  </div>
</template>
<style scoped>
nav {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding: 13px 20px;
    flex-wrap: wrap;
}
.download {
    margin-left: auto;
}
input,
select {
    color: var(--ink-ui);
    border-radius: 6px;
    border: 1px solid var(--divider);
    background: var(--chrome);
    font-size: 13px;
    min-height: 34px;
    padding: 6px 9px;
    width: 100%;
    min-width: 0;
}
nav {
    padding: 12px 18px;
}
nav button[aria-pressed='true'] {
    background: var(--surface);
    font-weight: 500;
}

.versions {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
.versions button {
    white-space: nowrap;
    flex-shrink: 0;
}
.versions.bar {
    padding: 9px 20px;
    flex-wrap: wrap;
    border-top: 1px solid var(--edge);
}
.bar input,
.bar select {
    width: 180px;
}
.choose {
    margin-left: auto;
}
.bar .badge {
    max-width: 180px;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
}
.badge {
    color: var(--success-ui);
    background: var(--added-bg);
    border-radius: 5px;
    padding: 3px 7px;
    font-size: 11px;
}
@media (max-width: 800px) {
    .choose {
        margin-left: 0;
    }
}
</style>
