<script setup lang="ts">
import { Diamond, Layers, Link2, MoveVertical, Unlink } from '@lucide/vue';
import { computed, ref, useTemplateRef } from 'vue';

import { bindMetric, type MetricKey } from '../../core/metrics';
import { type Layer, node } from '../../core/model';
import { createdComponents } from '../../frameworks/shared/structure';
import { setGeometry } from '../canvas/useSelection';
import { editable } from '../componentFocus';
import { SegmentedControl, ToolButton } from '../controls';
import {
    childViews,
    horizontalOverflow,
    keyFor,
    previewFor,
    sourceChanges,
} from '../preview/session';
import { viewportIcon } from '../toolbar/tools';
import Header from './_Header.vue';
import Overview from './_Overview.vue';
import InspectorToggle from './InspectorToggle.vue';
import MultiProperties from './MultiProperties.vue';
import PropEditor from './PropEditor.vue';
import Properties from './Properties.vue';
import StructureEditor from './StructureEditor.vue';
import SwapPicker from './SwapPicker.vue';
import { useComponentActions } from './useComponentActions';

import type { EditorSession } from '../useEditor';

const { editor } = defineProps<{ editor: EditorSession }>();
const {
    canvas,
    templateEditing,
    projectFiles,
    images,
    viewport,
    projectReview,
    componentEditing,
    text,
    commands,
} = editor;
const {
    focus,
    breakpoint,
    clearBreakpoint,
    activeCanvas,
    documentPage,
    page,
    selected,
    selection,
    multiple,
    align,
    layer,
    layers,
    library,
    box,
    left,
    right,
    change,
    pick,
    patch,
    previewStyle,
    createToken,
    duplicate,
    remove,
    order,
    parent,
    addCentered,
} = canvas;
const { site, options: destinations, busy, failure, run } = templateEditing;
const {
    child,
    contentHeight,
    peers,
    manualScope,
    activeScope,
    fitHeight,
    fork,
    switchView,
    structureChanged,
} = viewport;
const {
    changeDrafts,
    remoteDrafts,
    pendingTheme,
    canReview,
    count,
    reactActive,
    openReviewOrExport,
    review,
} = projectReview;
const { opening, extracted, draftComponent } = componentEditing;
const { inspectorLayer } = text;
const { loading: commandLoading } = commands;

const selectedLayers = computed(() => selection.value.map((id) => node(page.value, id)!));

function editSelection(style: Partial<Layer>): void {
    change((draft) => {
        for (const id of selection.value) {
            const item = node(draft, id)!;

            if (style.opacity !== undefined) {
                item.opacity = style.opacity;
            } else {
                setGeometry(item, breakpoint.value, style);
            }
        }
    });
}

function showInspector(): void {
    right.value = ! right.value;

    if (innerWidth < 900) {
        left.value = false;
    }
}

function bindSelected(key: MetricKey, name: string, value?: number): void {
    change((draft) => {
        const current = node(draft, selected.value);

        if (current) {
            bindMetric(draft, current, key, name, value);
        }
    });
}

const hasProjectChanges = computed(() =>
    Boolean(changeDrafts.value.length || remoteDrafts.value.length || pendingTheme.value),
);

const sourceChange = computed(
    () => layer.value?.source && sourceChanges.get(keyFor(layer.value.source)),
);

const showReview = computed(
    () =>
        ! multiple.value &&
        ! focus.value &&
        canReview.value &&
        ! createdComponents(layer.value?.source?.structure).length,
);

const canEditChild = computed(() =>
    editable(layer.value?.source, child.value?.componentPath, focus.value),
);

// The layers of the opened component, as long as none of them is selected.
const openedLayers = computed(() =>
    focus.value?.saved && layer.value && ! child.value ? childViews.get(layer.value.id) : undefined,
);

const childEditor = useTemplateRef('childEditor');
const properties = useTemplateRef('properties');
const rootSwap = ref<InstanceType<typeof SwapPicker>>();
const nestedSwap = ref<InstanceType<typeof SwapPicker>>();
const componentActions = useComponentActions(canvas, componentEditing, projectFiles, {
    child,
    busy,
    swap: () => (child.value ? nestedSwap.value : rootSwap.value),
    tools: () => (childEditor.value ?? properties.value?.componentEditor)?.tools ?? [],
});
</script>
<template>
  <InspectorToggle
    v-if="!right"
    @click="showInspector"
  />
  <aside
    v-if="right"
    class="right"
  >
    <Header
      :canvas-name="activeCanvas.name"
      :actions="componentActions"
      :building="commandLoading || (busy && !child)"
      :busy="busy"
      :count="count"
      :can-export="!!(layers.length || changeDrafts.length || pendingTheme)"
      :has-project-changes="hasProjectChanges"
      :react="reactActive"
      @export="openReviewOrExport"
      @collapse="showInspector"
    />
    <section
      v-if="sourceChange"
      role="status"
    >
      <p>{{ sourceChange.failure ? $t('lastWorkingPreview') : $t('draftPreserved') }}</p>
      <p class="text-muted break-all">
        {{ sourceChange.files.join(', ') }}
      </p>
      <ToolButton
        v-if="!sourceChange.failure && showReview"
        @click="review(selected)"
      >
        {{ $t('resolveSource') }}
      </ToolButton>
    </section>
    <SwapPicker
      v-if="
        !multiple && layer?.source && !layer.parent && !child &&
          !focus &&
          previewFor(layer.source)?.isPage === false &&
          !layer.source.structure &&
          !Object.keys(layer.source.nested ?? {}).length
      "
      ref="rootSwap"
      :layer="layer"
      :source="layer.source"
      @swap="
        (source) => patch({ source, name: source.path.split('/').at(-1)!.slice(0, -4) })
      "
    />
    <section
      v-if="!multiple && layer?.source && !layer.parent && (layer.linked || (!child && horizontalOverflow.has(layer.id)))"
      class="view-panel"
    >
      <template v-if="layer.linked">
        <div class="row justify-between">
          <strong class="row"><Link2 /> {{ $t('activeViewport') }}</strong>
          <ToolButton
            :disabled="busy"
            :tooltip="$t('makeThisViewAnIndependentDraft')"
            @click="fork"
          >
            <Unlink />{{ $t('fork') }}
          </ToolButton>
        </div>
        <SegmentedControl class="view-tabs">
          <ToolButton
            v-for="item in peers"
            :key="item.id"
            :disabled="busy"
            :aria-pressed="item.id === selected"
            @click="switchView(item.id)"
          >
            <component
              :is="viewportIcon(item.w)"
            />{{ item.w }}
          </ToolButton>
        </SegmentedControl>
      </template>
      <p
        v-if="horizontalOverflow.has(layer.id)"
        class="clip-warning"
      >
        {{ $t('contentExtendsBeyondThisWidth') }}
      </p>
    </section>
    <section
      v-if="!multiple && contentHeight"
      class="overflow-notice"
    >
      <div class="row justify-between">
        <span>{{ $t('contentBelowFrame') }}</span>
        <ToolButton
          :disabled="busy"
          :tooltip="$t('expandThePreviewToFitItsContent')"
          @click="fitHeight"
        >
          <MoveVertical /> {{ $t('fitHeight') }}
        </ToolButton>
      </div>
      <p class="muted">
        {{ $t('previewHeight') }} {{ layer?.h }} {{ $t('arrowRight') }} {{ contentHeight }} {{ $t('px') }}
      </p>
    </section>
    <section
      v-if="
        !multiple &&
          layer?.kind === 'frame' &&
          !layer.group &&
          !layer.parent &&
          layers.some((item) => !item.parent && item.source?.vite && previewFor(item.source)?.isPage)
      "
    >
      <span
        class="row muted"
        :data-tooltip="$t('dragTheFrameOntoAPageToUse')"
      ><Diamond />{{ $t('dragOntoAPageToInsert') }}</span>
    </section>
    <MultiProperties
      v-if="multiple"
      :layers="selectedLayers"
      @edit="editSelection"
      @preview="previewStyle"
      @align="align"
      @duplicate="duplicate"
      @remove="remove"
    />
    <template v-if="!multiple && layer?.source && child">
      <SwapPicker
        v-if="
          site?.componentPath &&
            site.componentEnd &&
            !focus &&
            !busy &&
            !draftComponent &&
            !extracted
        "
        ref="nestedSwap"
        :key="child.id"
        :site="site"
        :layer="layer"
        :source="layer.source"
        :colors="
          layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined
        "
        @swap="structureChanged"
      />
      <section v-if="extracted || draftComponent || canEditChild">
        <ToolButton
          v-if="canEditChild"
          variant="item"
          :disabled="opening"
          @click="componentEditing.edit"
        >
          <Diamond />{{ $t('editComponent') }}
        </ToolButton>
        <p
          v-if="extracted"
          class="muted"
        >
          {{ $t('newComponentDraft') }}
        </p>
        <p
          v-if="draftComponent"
          class="muted truncate"
        >
          {{ $t('draft2') }} {{ draftComponent.path.split('/').at(-1) }}
        </p>
      </section>
      <PropEditor
        :key="layer.id + child.id"
        ref="childEditor"
        :source="inspectorLayer?.source ?? layer.source"
        :scope="activeScope"
        :child="child"
        :shared="!!focus?.saved"
        :replaceable="images.available && !!site?.element?.image && !busy"
        :overrides="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
        @scope="manualScope = $event"
        @preview="previewStyle($event ? { source: $event } : undefined)"
        @update="patch({ source: $event })"
        @browse="library = true"
        @choose-image="images.choose(true)"
      />
      <StructureEditor
        v-if="site && destinations"
        :key="'structure' + layer.id + child.id"
        :site="site"
        :options="destinations"
        :busy="busy"
        :failure="failure"
        @run="run"
      />
    </template>
    <section v-if="!multiple && layer && openedLayers">
      <ToolButton
        v-if="openedLayers.length"
        variant="item"
        @click="pick(layer.id, openedLayers[0].id)"
      >
        <Layers />{{ $t('selectRootLayer') }}
      </ToolButton>
      <p
        v-if="!openedLayers.length"
        class="muted"
      >
        {{ $t('noLayersInComponent') }}
      </p>
    </section>
    <Properties
      v-if="!multiple && layer && !(layer.source && child) && !focus?.saved"
      ref="properties"
      :breakpoint="breakpoint"
      :root-locked="!!focus && !layer.parent"
      :layer="inspectorLayer ?? layer"
      :rendered="box"
      :page="documentPage"
      @scope="breakpoint = $event"
      @bind-metric="bindSelected"
      @reset-scope="clearBreakpoint"
      @reset-slot="canvas.resetSlot(layer!.id, $event)"
      @patch="patch"
      @preview="previewStyle"
      @create-token="createToken"
      @duplicate="duplicate"
      @remove="remove"
      @order="order"
      @parent="parent"
      @wrap="commands.wrap"
      @browse="library = true"
      @choose-image="images.choose(true)"
    />
    <Overview
      v-if="!multiple && !layer"
      :layer-count="layers.length"
      @insert="addCentered"
    />
  </aside>
</template>
