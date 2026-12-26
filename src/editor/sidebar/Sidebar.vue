<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';

import { updateMetric } from '../../core/metrics';
import { empty } from '../../core/model';
import { type Step } from '../../frameworks/shared/structure';
import AssetList from '../assets/AssetList.vue';
import { definitionsFor } from '../componentFocus';
import { SegmentedControl, ToolButton } from '../controls';
import Canvases from './_Canvases.vue';
import Components from './_Components.vue';
import Header from './_Header.vue';
import Layers from './_Layers.vue';
import Theme from './_Theme.vue';

import type { SelectionTarget } from '../../core/layerSelection';
import type { EditorSession } from '../useEditor';

const { editor } = defineProps<{ editor: EditorSession }>();
const {
    canvas,
    templateEditing,
    projectFiles,
    images,
    projectReview,
    componentEditing,
    text,
    commands,
    managedFile,
    treeHover,
    tokenFilter,
    placement,
    openTab,
    pageImport,
} = editor;
const {
    focus,
    canvases,
    activeCanvas,
    saveWarning,
    manageCanvas,
    h: history,
    page,
    selected,
    selection,
    toggleLayer,
    activeSlot,
    slotDrop,
    childId,
    canvasHover,
    modal,
    library,
    left,
    tab,
    change,
    pick,
} = canvas;
const { drag, busy, run, insertComponent } = templateEditing;
const { indexing, componentFilter, browserCatalog, insertVue } = projectFiles;
const { projectActions, reviewTheme } = projectReview;
const { opening } = componentEditing;
const { sidebarPage, editRow } = text;
const { context: showContext } = commands;
const tabs = ['Design', 'Components', ...(images.available ? ['Assets'] : []), 'Theme'];

function changeMetric(name: string, event: Event): void {
    const input = event.target as HTMLInputElement;

    if (input.validity.valid && Number.isFinite(input.valueAsNumber)) {
        change((draft) => updateMetric(draft, name, input.valueAsNumber));
    }

    input.value = String(page.value.metrics?.[name] ?? '');
}

function addToken(name: string, value: string | number): void {
    change((draft) => {
        if (typeof value === 'number') {
            updateMetric(draft, name, value);
        } else {
            draft.tokens[name] = value;
        }
    });
}

function setToken(key: string, event: Event): void {
    change((draft) => {
        draft.tokens[key] = (event.target as HTMLInputElement).value;
    });
}

function setProjectColor(project: string, name: string, value?: string): void {
    change((draft) => {
        draft.viteTokens ??= {};
        draft.viteTokens[project] ??= {};
        const colors = draft.viteTokens[project];

        if (value) {
            colors[name] = value;
        } else {
            delete colors[name];
        }
    });
}

const canClear = computed(
    () =>
        page.value.nodes.length > 0 ||
        !! Object.keys(page.value.metrics ?? {}).length ||
        JSON.stringify(page.value.tokens) !== JSON.stringify(empty().tokens) ||
        Object.values(page.value.viteTokens ?? {}).some((tokens) => Object.keys(tokens).length > 0),
);

const draftsOnCanvas = computed(() => definitionsFor(history.value.current));

function moveTemplate(target: SelectionTarget, steps: Step[]): void {
    if (! busy.value) {
        pick(target.layer, target.child);
        void run(steps);
    }
}

function pickTreeLayer(id: string, child: string): void {
    activeSlot.value = '';
    pick(id, child);
}

const layerTree = useTemplateRef('layerTree');

function rename(): void {
    layerTree.value?.renameActive();
}

defineExpose({ rename });
</script>
<template>
  <aside
    v-if="left"
    class="left"
  >
    <Header
      :actions="focus ? undefined : projectActions"
      @library="library = true"
      @collapse="left = false"
    />
    <section class="browser-head">
      <div
        v-if="managedFile?.error.value"
        class="file-error"
        role="alert"
      >
        {{ managedFile.error.value }} <ToolButton
          v-if="!managedFile.conflict?.value"
          @click="managedFile.retry"
        >
          {{ $t('retry') }}
        </ToolButton><ToolButton @click="managedFile.saveCopy">
          {{ $t('saveACopy') }}
        </ToolButton>
      </div>
      <p
        v-if="saveWarning"
        role="alert"
        class="px-2 text-red-700"
      >
        {{ saveWarning }}
      </p>
      <SegmentedControl>
        <ToolButton
          v-for="name in tabs"
          :key="name"
          :active="tab === name"
          @click="openTab(name)"
        >
          {{ name }}
        </ToolButton>
      </SegmentedControl>
    </section>
    <section
      v-if="!focus || tab !== 'Design'"
      class="browser-content"
      :class="{ design: tab === 'Design' }"
    >
      <template v-if="tab === 'Design'">
        <Canvases
          v-if="!focus"
          :can-clear="canClear"
          :index="canvases"
          :current="activeCanvas"
          :manage="manageCanvas"
          :has-pages="pageImport.hasPages.value"
          :disabled="busy || indexing || opening || !!drag"
          @import="pageImport.isOpen.value = true"
        />
      </template>
      <Components
        v-if="tab === 'Components'"
        v-model="componentFilter"
        :browser-catalog="browserCatalog"
        :reading="indexing"
        :drafts-on-canvas="draftsOnCanvas"
        :focused="!!focus"
        :busy="busy"
        :blocked="busy || opening || library || !!modal"
        :placement="placement"
        :insert-component="insertComponent"
        :insert-vue="insertVue"
        @library="library = true"
      />
      <AssetList
        v-if="tab === 'Assets'"
        :images="images"
        drag
        :disabled="busy || opening || library || !!modal"
        @pick="images.place"
        @computer="images.fromComputer"
      />
      <Theme
        v-if="tab === 'Theme'"
        v-model:filter="tokenFilter"
        :page="page"
        :project-page="history.current"
        @color="setProjectColor"
        @review="reviewTheme"
        @metric="changeMetric"
        @token="setToken"
        @add="addToken"
      />
    </section>
    <Layers
      v-show="tab === 'Design'"
      ref="layerTree"
      :key="focus?.name ?? activeCanvas.id"
      :active-slot="activeSlot"
      :drop-slot="slotDrop?.dest"
      :focus="focus"
      :page="sidebarPage"
      :selected="selected"
      :selection="selection"
      :child-id="childId"
      :pointed="canvasHover"
      :opening="opening"
      @pick-slot="canvas.pickSlot"
      @context="showContext"
      @update-row="canvas.updateRow"
      @move-layers="canvas.moveLayers"
      @move-template="moveTemplate"
      @toggle-layer="toggleLayer"
      @pick="pickTreeLayer"
      @edit="componentEditing.edit"
      @edit-text="editRow"
      @hover="treeHover = $event"
    />
  </aside>
</template>
