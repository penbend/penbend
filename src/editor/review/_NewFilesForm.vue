<script setup lang="ts">
import { InputControl, SelectControl, TextareaControl } from '../controls';

import type { CreationDraft } from './useCreationForm';

const { draft } = defineProps<{ draft: CreationDraft; busy: boolean }>();
const {
    components,
    frames,
    reactProject,
    form,
    extension,
    snapshot,
    snapshotId,
    showingSnapshot,
    warning,
    frame,
    problem,
    saved,
} = draft;
</script>
<template>
  <p
    v-if="warning"
    class="muted"
  >
    {{ warning }}
  </p>
  <fieldset :disabled="busy">
    <label v-if="reactProject">
      {{ $t('sourceFiles') }}
      <SelectControl
        v-model="form.extension"
        variant="bare"
        :aria-label="$t('sourceFiles')"
      >
        <option
          v-for="format in ['.tsx', '.jsx']"
          :key="format"
          :value="format"
        >
          {{ format === '.tsx' ? 'TypeScript (.tsx)' : 'JavaScript (.jsx)' }}
        </option>
      </SelectControl>
    </label>
    <div class="paths">
      <label>{{ $t('componentFolder') }}<SelectControl
        v-model="form.componentFolder"
        variant="bare"
        :aria-label="$t('componentFolder')"
      >
        <option
          v-for="p in components"
          :key="p"
        >{{ p }}</option>
      </SelectControl></label>
      <label>{{ $t('componentName') }}<span class="filename"><InputControl
        v-model="form.component"
        variant="bare"
        :aria-label="$t('componentName')"
        maxlength="80"
      /><span>{{ extension }}</span></span></label>
    </div>
    <label>{{ $t('startFrom') }}<SelectControl
      v-model="form.frame"
      variant="bare"
      :aria-label="$t('startFrom')"
    >
      <option value="">{{ $t('titleAndDescription') }}</option>
      <option
        v-if="snapshot"
        :value="snapshotId"
      >
        {{ $t('savedFrame') }} {{ snapshot.nodes[0].name }}
      </option>
      <option
        v-for="n in frames"
        :key="n.id"
        :value="n.id"
      >
        {{ n.name }} {{ $t('dot') }} {{ n.w }} × {{ n.h }}
      </option>
    </SelectControl></label>
    <p
      v-if="frame || showingSnapshot"
      class="muted"
    >
      {{ $t('textLayerNamesBecomePropsSavedProjectComponents') }}
    </p>
    <div
      v-if="! (frame || showingSnapshot)"
      class="title-color"
    >
      <label>{{ $t('title') }}<InputControl
        v-model="form.title"
        variant="bare"
        maxlength="240"
      /></label>
      <label>{{ $t('fill') }}<InputControl
        v-model="form.accent"
        variant="bare"
        type="color"
      /></label>
    </div>
    <label v-if="!frame && !showingSnapshot">{{ $t('description') }}<TextareaControl
      v-model="form.description"
      variant="bare"
      maxlength="2000"
      rows="2"
    />
    </label>
  </fieldset>
  <p
    v-if="problem"
    class="error"
    role="alert"
  >
    {{ problem }}
  </p>
  <p
    v-if="!saved"
    class="error"
  >
    {{ $t('browserStorageUnavailableKeepThisWindowOpen') }}
  </p>
  <p class="muted">
    {{ $t('reviewRunsThisProjectSViteConfigurationAnd') }}
  </p>
</template>
<style scoped>
fieldset {
    display: grid;
    gap: 14px;
    min-width: 0;
}
.paths,
.title-color {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}
.title-color {
    grid-template-columns: 1fr 58px;
}
label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--subtle-ui);
    font-size: 12px;
    min-width: 0;
}
input,
select,
textarea,
.filename {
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
input[type='color'] {
    padding: 4px;
    cursor: pointer;
}
textarea {
    resize: vertical;
    min-height: 50px;
}
.filename {
    display: flex;
    align-items: center;
    padding: 0 10px 0 0;
    color: var(--subtle-ui);
}
.filename input {
    border: 0;
    background: transparent;
    min-height: 32px;
}
@media (max-width: 800px) {
    .paths {
        grid-template-columns: 1fr;
    }
}
</style>
