<script setup lang="ts">
import {
    InputControl,
    SegmentedControl,
    SelectControl,
    TextareaControl,
    ToolButton,
} from '../controls';

import type { CreationDraft } from './useCreationForm';

const { draft } = defineProps<{ draft: CreationDraft; busy: boolean; projectName: string }>();
const {
    pages,
    components,
    available,
    frames,
    reactProject,
    form,
    extension,
    inputs,
    values,
    slots,
    snapshot,
    snapshotId,
    showingSnapshot,
    warning,
    hasPage,
    hasComponent,
    frame,
    problem,
    saved,
    toggleProp,
    setSlot,
    clearInputs,
} = draft;
const {
    insertion,
    layer: targetLayer,
    layers: targetLayers,
    pagePaths,
    chooseLayer,
    choosePage,
} = draft.target;
</script>
<template>
  <p
    v-if="warning"
    class="muted"
  >
    {{ warning }}
  </p>
  <SegmentedControl class="modes">
    <ToolButton
      v-for="mode in ['Page', 'Component', 'Both']"
      :key="mode"
      :disabled="
        busy ||
          (mode !== 'Page' && !components.length) ||
          (mode !== 'Component' && !pages.length)
      "
      :class="{ on: form.mode === mode }"
      :aria-pressed="form.mode === mode"
      @click="form.mode = mode"
    >
      {{ mode === 'Both' ? 'Page + component' : mode }}
    </ToolButton>
  </SegmentedControl>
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
    <template v-if="hasPage">
      <div class="paths">
        <label>{{ $t('pageFolder') }}<SelectControl
          v-model="form.pageFolder"
          variant="bare"
          :aria-label="$t('pageFolder')"
        >
          <option
            v-for="p in pages"
            :key="p"
          >{{ p }}</option>
        </SelectControl></label>
        <label>{{ $t('pageName') }}<span class="filename"><InputControl
          v-model="form.page"
          variant="bare"
          :aria-label="$t('pageName')"
          maxlength="80"
        /><span>{{ extension }}</span></span></label>
      </div>
      <label>{{ $t('pageHeading') }}<InputControl
        v-model="form.heading"
        variant="bare"
        maxlength="240"
      /></label>
      <label>{{ $t('existingComponent') }}<SelectControl
        v-model="form.include"
        variant="bare"
        :aria-label="$t('existingComponent')"
        @change="clearInputs"
      >
        <option value="">{{ $t('none') }}</option>
        <option
          v-for="item in available"
          :key="item.path"
          :value="item.path.slice(projectName.length + 1)"
        >
          {{ item.path.slice(projectName.length + 1) }}
        </option>
      </SelectControl></label>
      <details
        v-if="inputs && (Object.keys(inputs.props).length || inputs.slots.length)"
        :open="!!inputs.required.length"
      >
        <summary>{{ reactProject ? 'Component props and children' : $t('componentPropsAndSlots') }}</summary>
        <div
          v-for="(type, key) in inputs.props"
          :key="key"
          class="instance-input"
        >
          <label><InputControl
            variant="bare"
            type="checkbox"
            :aria-label="$t('setName', { name: key })"
            :checked="key in values"
            @change="
              toggleProp(
                key,
                type,
                ($event.target as HTMLInputElement).checked,
              )
            "
          />{{ key }}{{ inputs.required.includes(key) ? ' *' : '' }}</label>
          <template v-if="key in values">
            <SelectControl
              v-if="type === 'boolean'"
              v-model="values[key]"
              variant="bare"
              :aria-label="$t('propName', { name: key })"
            >
              <option :value="true">
                {{ $t('true') }}
              </option>
              <option :value="false">
                {{ $t('false') }}
              </option>
            </SelectControl>
            <InputControl
              v-if="! (type === 'boolean') && (type === 'number')"
              v-model.number="values[key]"
              variant="bare"
              :aria-label="$t('propName', { name: key })"
              type="number"
              step="any"
            />
            <InputControl
              v-if="! (type === 'boolean') && ! (type === 'number')"
              v-model="values[key]"
              variant="bare"
              :aria-label="$t('propName', { name: key })"
              maxlength="2000"
            />
          </template>
          <span
            v-if="! (key in values)"
            class="muted"
          >{{
            inputs.required.includes(key) ? 'Required' : 'Use default'
          }}</span>
        </div>
        <div
          v-for="key in inputs.slots"
          :key="'slot-' + key"
          class="instance-input"
        >
          <label>{{ reactProject ? 'Children' : $t('slot') + ' ' + key }}</label>
          <InputControl
            variant="bare"
            :placeholder="$t('useFallback')"
            :aria-label="reactProject ? $t('children') : $t('slotName', { name: key })"
            maxlength="2000"
            :value="slots[key]"
            @input="setSlot(key, ($event.target as HTMLInputElement).value)"
          />
        </div>
      </details>
    </template>
    <hr v-if="hasPage && hasComponent">
    <template v-if="hasComponent">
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
    </template>
    <label v-if="hasComponent ? !frame && !showingSnapshot : !form.include">{{ $t('description') }}<TextareaControl
      v-model="form.description"
      variant="bare"
      maxlength="2000"
      rows="2"
    />
    </label>
    <template v-if="form.mode === 'Component' && (pagePaths.length || form.intoPage)">
      <hr>
      <label>{{ $t('addToPage') }}<SelectControl
        variant="bare"
        :aria-label="$t('addToPage')"
        :value="form.intoPage"
        @change="choosePage(($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ $t('noneCreateComponentOnly') }}</option>
        <option
          v-for="path in pagePaths"
          :key="path"
          :value="path"
        >
          {{ path }}
        </option>
      </SelectControl></label>
      <div
        v-if="form.intoPage && targetLayers.length"
        class="paths insert-at"
      >
        <label>{{ $t('pageLayer') }}<SelectControl
          variant="bare"
          :aria-label="$t('pageLayer')"
          :value="targetLayer?.id ?? ''"
          @change="chooseLayer(($event.target as HTMLSelectElement).value)"
        >
          <option value="">{{ $t('chooseALayer') }}</option>
          <option
            v-for="target in targetLayers"
            :key="target.id"
            :value="target.id"
          >
            {{ target.name }} {{ $t('line3') }} {{ target.line }}
          </option>
        </SelectControl></label>
        <label>{{ $t('position') }}<SelectControl
          v-model="form.placement"
          variant="bare"
          :aria-label="$t('position')"
          :disabled="!targetLayer"
        >
          <option
            v-if="targetLayer?.inside"
            value="inside"
          >{{ $t('insideAtEnd') }}</option>
          <option
            v-if="targetLayer?.sibling"
            value="before"
          >{{ $t('before') }}</option>
          <option
            v-if="targetLayer?.sibling"
            value="after"
          >{{ $t('after') }}</option>
        </SelectControl></label>
      </div>
    </template>
  </fieldset>
  <p
    v-if="insertion && !problem"
    class="muted"
  >
    {{ $t('reviewTheImportAndPlacementIn') }} {{ insertion.path }} {{ $t('beforeUpdatingThePage') }}
  </p>
  <p
    v-if="problem"
    :class="problem === 'Choose a layer on the existing page.' ? 'muted' : 'error'"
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
details {
    border-radius: 8px;
    background: var(--surface);
    padding: 11px 12px;
}
summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
}
.instance-input {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    margin-top: 8px;
    gap: 7px;
    min-height: 26px;
}
.instance-input label {
    align-items: center;
    flex-direction: row;
    overflow-wrap: anywhere;
}
.instance-input input[type='checkbox'] {
    width: 14px;
    min-height: 14px;
}
.instance-input select,
.instance-input input:not([type='checkbox']) {
    background: var(--chrome);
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
hr {
    margin: 2px 0;
    border-color: var(--edge);
}
.tabs {
    padding: 3px;
    display: flex;
}
.tabs button {
    flex: 1;
}
.modes button:last-child {
    flex: 1.55;
}
@media (max-width: 800px) {
    .paths {
        grid-template-columns: 1fr;
    }
    .modes {
        height: auto;
        flex-wrap: wrap;
    }
}
</style>
