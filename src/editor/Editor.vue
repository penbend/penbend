<script setup lang="ts">
import {
    ArrowLeftRight,
    ArrowUpRight,
    ChevronLeft,
    Code2,
    Columns2,
    Component as ComponentIcon,
    Diamond,
    Ellipsis,
    FilePlus2,
    GripVertical,
    Layers,
    Link2,
    Monitor,
    MoveVertical,
    Scan,
    Smartphone,
    Tablet,
    Unlink,
    Workflow,
} from '@lucide/vue';
import { computed, defineAsyncComponent, inject, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { browserKey } from '../core/browserStorage.ts';
import { canvasSnapshot } from '../core/canvasFiles';
import { sizeDescription } from '../core/canvasSizing';
import { editInstance } from '../core/instanceChanges';
import { bindMetric, type MetricKey, updateMetric } from '../core/metrics';
import { children, empty, forExport, type Layer, node, viewports } from '../core/model';
import { capabilities } from '../frameworks/adapter.ts';
import { createdComponents, type Step } from '../frameworks/vue/structure';
import { CommandMenu, type DropdownItem, DropdownMenu, SegmentedControl, ToolButton } from '../ui';
import CanvasControls from './_CanvasControls.vue';
import CanvasOverview from './_CanvasOverview.vue';
import InspectorHeader from './_InspectorHeader.vue';
import ResizeCorners from './_ResizeCorners.vue';
import ThemePanel from './_ThemePanel.vue';
import CanvasGuides from './canvas/CanvasGuides.vue';
import CanvasLayer from './canvas/CanvasLayer.vue';
import CanvasList from './canvas/CanvasList.vue';
import CanvasTools from './canvas/CanvasTools.vue';
import FramePresets from './canvas/FramePresets.vue';
import LayoutHandles from './canvas/LayoutHandles.vue';
import { useCanvas } from './canvas/useCanvas';
import { useViewportEditing } from './canvas/useViewportEditing';
import ViewportBar from './canvas/ViewportBar.vue';
import { useProjectFiles } from './catalog/useProjectFiles';
import ComponentBrowser from './components/ComponentBrowser.vue';
import ComponentLab from './components/ComponentLab.vue';
import SwapPicker from './components/SwapPicker.vue';
import { useComponentEditing } from './components/useComponentEditing';
import { fileKey } from './host';
import InspectorToggle from './inspector/InspectorToggle.vue';
import MultiProperties from './inspector/MultiProperties.vue';
import PropEditor from './inspector/PropEditor.vue';
import Properties from './inspector/Properties.vue';
import VueSpacing from './inspector/VueSpacing.vue';
import { definitionsFor } from './interactions/componentFocus';
import { createExploration } from './interactions/explore';
import { frameDropAt, frameStep } from './interactions/frameDrop';
import { useInlineText } from './interactions/useInlineText';
import { useTemplateEditing } from './interactions/useTemplateEditing';
import LayerTree from './layers/LayerTree.vue';
import { setGeometry } from './layers/useSelection';
import ImpactDialog from './preview/ImpactDialog.vue';
import {
    childViews,
    horizontalOverflow,
    keyFor,
    previewFor,
    previews,
    sourceChanges,
} from './preview/session';
import StructureEditor from './preview/StructureEditor.vue';
import { localCatalog } from './preview/vite';
import CompareDrafts from './review/CompareDrafts.vue';
import { listConflicts } from './review/conflictStore';
import ExportDialog from './review/ExportDialog.vue';
import ReviewChanges from './review/ReviewChanges.vue';
import ReviewColors from './review/ReviewColors.vue';
import { useProjectReview } from './review/useProjectReview';
import { useCommands } from './shortcuts/useCommands';
import DrawingTools from './toolbar/DrawingTools.vue';
import EditorHeader from './toolbar/EditorHeader.vue';
import { icons } from './toolbar/tools';

import type { SelectionTarget } from '../core/layerSelection';
import type { Variant } from '../core/model';

interface EditorProps {
    browseProject?: boolean;
}

const startup = defineProps<EditorProps>();
const emit = defineEmits<{ reopen: [] }>();

const SavedConflicts = defineAsyncComponent(() => import('./review/SavedConflicts.vue'));
const RecoverUpdates = defineAsyncComponent(() => import('./review/RecoverUpdates.vue'));
const ProjectChanges = defineAsyncComponent(() => import('./review/ProjectChanges.vue'));
const NewFiles = defineAsyncComponent(() => import('./review/NewFiles.vue'));
const Library = defineAsyncComponent(() => import('./catalog/Library.vue'));

const managedFile = inject(fileKey, null);
const sourceProject = managedFile?.file.project;
const snapshot = inject(canvasSnapshot, null);

if (! snapshot) {
    void listConflicts().catch(() => {});
}

const canvas = useCanvas(duplicateChild, () => emit('reopen'), finishFrameDrop);
const {
    focus,
    context,
    exitFocus,
    backFocus,
    breakpoint,
    clearBreakpoint,
    canvases,
    activeCanvas,
    saveWarning,
    manageCanvas,
    h: history,
    transparentBackdrop,
    stage,
    page,
    basePage,
    selected,
    selection,
    multiple,
    groupBox,
    groupBoxes,
    align,
    toggleLayer,
    guides,
    spacing,
    adjust,
    adjusting,
    measure,
    insertion: flowInsertion,
    activeSlot,
    slotDrop,
    showHandles,
    gaps,
    marquee,
    childId,
    layer,
    layers,
    drawing,
    hand,
    hover,
    canvasHover,
    hoverHint,
    point,
    modal,
    library,
    editing,
    pan,
    box,
    tx,
    ty,
    scale,
    left,
    right,
    tab,
    message,
    change,
    pick,
    tool,
    patch,
    previewStyle,
    createToken,
    duplicate,
    remove,
    order,
    parent,
    undo,
    fit,
    zoom,
    wheel,
    addCentered,
    createFrame,
    previewOrder,
    finishText,
    toast,
} = canvas;

const templateEditing = useTemplateEditing(canvas, (source, focusId, consumedFrame) =>
    structureChanged(source, focusId, consumedFrame),
);
const {
    site,
    options: destinations,
    drag,
    busy,
    failure,
    run,
    pointerDown,
    insertComponent,
    insertion,
} = templateEditing;

const treeHover = ref<SelectionTarget>();
const tokenFilter = ref('');

if (startup.browseProject) {
    void nextTick(() => openTab('Components'));
}

const projectFiles = useProjectFiles(canvas, templateEditing, sourceProject?.connection, openTab);
const {
    indexing,
    componentFilter,
    browserCatalog,
    currentAnchor,
    insertAt,
    newFiles,
    recovered,
    updatesRecovered,
    created,
    insertVue,
    drop,
} = projectFiles;

const {
    child,
    contentHeight,
    peers,
    echoes,
    manualScope,
    activeScope,
    fluidFrame,
    fitHeight,
    responsive,
    fork,
    switchView,
    structureChanged,
} = useViewportEditing(canvas, busy);

const {
    completePage,
    changeDrafts,
    githubAccess,
    githubDrafts,
    pendingTheme,
    themeId,
    initialReview,
    reviewing,
    canReview,
    fromExport,
    reactActive,
    projectActions,
    synced,
    reviewTheme,
    colorsApplied,
    changesApplied,
    openReviewOrExport,
    review,
    applied,
} = useProjectReview(canvas, managedFile, busy, projectFiles);

const {
    opening,
    extracted,
    draftComponent,
    variantFields,
    availablePresets,
    extractInfo,
    editDefinition,
    openComponent,
    extract,
    saveVariants,
    promote,
} = useComponentEditing(canvas, templateEditing, child, openTab, insertVue);

const { activeText, sidebarPage, inspectorLayer, quickText, quickBounds, formatText, doubleClick } =
    useInlineText(canvas, child, activeScope, busy, editDefinition);

function duplicateChild(): void {
    if (! site.value || ! destinations.value?.parent) {
        toast('Select a movable layer in a Local Vite template to duplicate it.');

        return;
    }

    if (site.value.tree?.duplicateBlocked) {
        toast('Cannot duplicate a layer with an ID, key, ref or unknown attributes.');

        return;
    }

    void run({ kind: 'duplicate', id: site.value.id });
}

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

const baseLayer = computed(() => node(basePage.value, selected.value));

const frameDrop = computed(
    () => canvas.movingFrame.value && frameDropAt(history.value.current, canvas.movingFrame.value),
);

function finishFrameDrop(): boolean {
    const hit = frameDrop.value;

    if (! hit) {
        return false;
    }

    const project = localCatalog.value;
    const target = hit.target;

    if (! target) {
        toast('Move over a supported page layer.');
    } else if (! project || project.id !== hit.projectId) {
        toast('Reconnect this page in Local Vite.');
    } else if (busy.value) {
        toast('Wait for the current page change to finish.');
    } else {
        const before = history.value.current;
        // Let pointer capture release its temporary canvas before selecting the destination.
        void nextTick(() => {
            if (history.value.current !== before || modal.value || busy.value) {
                return;
            }

            try {
                const step = frameStep(
                    before,
                    hit.frameId,
                    project,
                    target,
                    node(before, hit.layerId)?.source?.path,
                );
                pick(hit.layerId);
                void run(step, hit.frameId);
            } catch (error) {
                toast(String(error));
            }
        });
    }

    return true;
}

const canvasTarget = computed(() => (! drag.value?.target && drag.value?.frame) || undefined);

const marker = computed(
    () => canvasTarget.value?.marker ?? (frameDrop.value ?? drag.value)?.target?.marker,
);

const markerDirection = computed(() => {
    if (marker.value?.w === 0) {
        return 'vertical';
    }

    return marker.value?.h === 0 ? 'horizontal' : 'inside';
});

const dropDescription = computed(() => {
    const target = drag.value?.target;

    if (target) {
        return target.placement + ' ' + target.name;
    }

    return canvasTarget.value ? 'Inside ' + canvasTarget.value.name : 'No drop here';
});

const markerOrigin = computed(() =>
    canvasTarget.value
        ? { x: 0, y: 0 }
        : (frameDrop.value?.origin ?? drag.value?.origin ?? box.value),
);

const placement = computed(() => {
    if (layer.value?.kind === 'frame' && ! focus.value) {
        return 'Add to ' + layer.value.name;
    }

    if (! insertion.value || layer.value?.source?.vite !== localCatalog.value?.id) {
        return;
    }

    return (
        (insertion.value.placement === 'inside' ? 'Add to ' : 'Add after ') +
        insertion.value.site.name
    );
});

function viewportIcon(width: number): typeof Monitor {
    if (width >= 1024) {
        return Monitor;
    }

    return width >= 600 ? Tablet : Smartphone;
}

const namedFrames = computed(() =>
    layers.value.filter(
        (candidate) =>
            ! candidate.hidden &&
            ! candidate.group &&
            ! candidate.parent &&
            (candidate.kind === 'frame' || candidate.linked || (candidate.source && ! focus.value)),
    ),
);

function openTab(name: string): void {
    treeHover.value = undefined;
    tab.value = name;
    left.value = true;

    if (innerWidth < 900) {
        right.value = false;
    }
}

function showInspector(): void {
    right.value = ! right.value;

    if (innerWidth < 900) {
        left.value = false;
    }
}

const light = ref(false);

try {
    if (! snapshot) {
        light.value = localStorage.getItem(browserKey('appearance')) === 'light';
    }
} catch {
    /* Browser storage is optional. */
}

function toggleAppearance(): void {
    light.value = ! light.value;

    try {
        if (! snapshot) {
            localStorage.setItem(browserKey('appearance'), light.value ? 'light' : 'dark');
        }
    } catch {
        toast('Appearance changed for this session.');
    }
}

function importColor(name: string, value: string): void {
    let key = name;
    let suffix = 2;

    while (key in page.value.tokens) {
        key = name + '-' + suffix++;
    }

    change((draft) => {
        draft.tokens[key] = value;
    });
    library.value = false;
    tokenFilter.value = '';
    openTab('Theme');
    toast('Copied --' + key + ' to ' + activeCanvas.value.name);
}

function bindSelected(key: MetricKey, name: string, value?: number): void {
    change((draft) => {
        const current = node(draft, selected.value);

        if (current) {
            bindMetric(draft, current, key, name, value);
        }
    });
}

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

function goToDraft(id: string): void {
    modal.value = false;
    pick(id);
    fit();
}

function startExploration(name: string): void {
    let id = '';
    change((draft) => {
        id = createExploration(draft, selected.value, name).id;
    });
    goToDraft(id);
    toast('Created ' + name + ' as an independent draft.');
}

const canClear = computed(
    () =>
        page.value.nodes.length > 0 ||
        !! Object.keys(page.value.metrics ?? {}).length ||
        JSON.stringify(page.value.tokens) !== JSON.stringify(empty().tokens) ||
        Object.values(page.value.viteTokens ?? {}).some((tokens) => Object.keys(tokens).length > 0),
);

const hasProjectChanges = computed(() =>
    Boolean(changeDrafts.value.length || githubDrafts.value.length || pendingTheme.value),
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

const draftsOnCanvas = computed(() => definitionsFor(history.value.current));

const activeParent = computed(() =>
    context.value && focus.value ? node(context.value, focus.value.owner) : undefined,
);

const trail = computed(() =>
    canvas.currentPath.value.map((item) => {
        const view =
            item.child &&
            childViews.get(item.layer)?.find((candidate) => candidate.id === item.child);
        const current = node(page.value, item.layer);

        return {
            ...item,
            name: view ? view.name : (current?.name ?? ''),
            component: view ? !! view.componentPath : !! current?.source,
        };
    }),
);

const { t } = useI18n();
const inspecting = ref(false);
const rootSwap = ref<InstanceType<typeof SwapPicker>>();
const nestedSwap = ref<InstanceType<typeof SwapPicker>>();
const componentActions = computed(() => {
    const items: DropdownItem[] = [];
    const source = layer.value?.source;
    const swap = child.value ? nestedSwap.value : rootSwap.value;

    if (swap?.available.length) {
        items.push({ label: t('swapComponent'), icon: ArrowLeftRight, action: swap.show });
    }

    if (child.value?.componentPath && ! draftComponent.value && ! focus.value && ! extracted.value) {
        items.push({
            label: 'Open ' + child.value.componentPath.split('/').at(-1),
            icon: ArrowUpRight,
            disabled: opening.value,
            action: () => openComponent(),
        });
    }

    if (child.value && currentAnchor.value && ! focus.value) {
        items.push({
            label: t('newComponentHere'),
            icon: FilePlus2,
            disabled: indexing.value || busy.value,
            action: () => newFiles(true),
        });
    }

    if (extractInfo.value) {
        items.push({
            label: t('createComponent'),
            icon: ComponentIcon,
            disabled: busy.value,
            action: () => (modal.value = 'extract'),
        });
    }

    if (variantFields.value.length) {
        items.push({
            label: t('exploreVariants'),
            icon: ComponentIcon,
            disabled: busy.value,
            action: () => (modal.value = 'variants'),
        });
    }

    if (
        source?.vite &&
        capabilities(source.path)?.impact &&
        localCatalog.value?.id === source.vite &&
        previewFor(source)?.isPage === false
    ) {
        items.push({
            label: t('checkImpact'),
            icon: Workflow,
            disabled: busy.value,
            action: () => (modal.value = 'impact'),
        });
    }

    if (source && ! layer.value?.parent && ! child.value && previews.has(keyFor(source))) {
        items.push({
            label: t('compareDrafts'),
            icon: Columns2,
            disabled: busy.value,
            action: () => (modal.value = 'compare'),
        });
    }

    return items;
});

const editScope = computed(() => {
    if (focus.value) {
        return {
            name: 'Shared component',
            file: focus.value.path.split('/').at(-1),
            hint: 'Edits update every use in this draft.',
            shared: true,
        };
    }

    const source = layer.value?.source;

    if (! source || multiple.value) {
        return;
    }

    const file = source.path.split('/').at(-1);

    if (! child.value) {
        return {
            name: layer.value?.linked ? 'Linked instance' : 'Canvas instance',
            file,
            hint: layer.value?.linked
                ? 'Props apply across these sizes.'
                : 'Props affect this preview only.',
        };
    }

    if (child.value.componentPath) {
        return {
            name: 'Component instance',
            file: child.value.name,
            hint: 'Props change this usage in ' + file + '.',
        };
    }

    return { name: 'Template draft', file, hint: 'Review changes before applying.' };
});

const scopeIcon = computed(() => {
    if (editScope.value?.shared) {
        return ComponentIcon;
    }

    return child.value?.element ? Code2 : Diamond;
});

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

function useVariant(variant: Variant): void {
    modal.value = false;
    patch({ source: editInstance(layer.value!.source!, child.value?.id, variant.values) });
}

const layerTree = ref<InstanceType<typeof LayerTree>>();
const {
    menu,
    actions,
    palette,
    context: showContext,
    loading: commandLoading,
} = useCommands(canvas, {
    blocked: () =>
        busy.value || opening.value || indexing.value || !! drag.value || !! activeText.value,
    rename: () => {
        openTab('Design');
        void nextTick(() => layerTree.value?.renameActive());
    },
    editDefinition,
    duplicateChild,
    scope: () => activeScope.value,
    adjacent: () => destinations.value,
    reorder: (kind) => {
        if (site.value) {
            void run({ kind, id: site.value.id });
        }
    },
    canExplore: () => !! variantFields.value.length,
    explore: () => (modal.value = 'variants'),
    canExtract: () => !! extractInfo.value,
    extract: () => (modal.value = 'extract'),
    canWrap: () => !! site.value && !! destinations.value?.parent,
    wrapChild: (flex) => {
        if (site.value) {
            void run({ kind: 'wrap', id: site.value.id, layout: flex ? 'flex' : undefined });
        }
    },
    tab: (name, filter = '') => {
        if (name === 'Theme') {
            tokenFilter.value = filter;
        }

        if (name === 'Components') {
            componentFilter.value = filter;
        }

        openTab(name);
    },
    vue: openReviewOrExport,
    toggleTheme: toggleAppearance,
    insert: insertVue,
});
</script>
<template>
  <div
    class="studio"
    :data-appearance="light ? 'light' : 'dark'"
  >
    <CommandMenu
      v-if="menu"
      :menu="menu"
      :actions="actions"
      @close="menu = undefined"
    />
    <aside
      v-if="left"
      class="left"
    >
      <EditorHeader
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
            v-for="name in ['Design', 'Components', 'Theme']"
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
          <CanvasList
            v-if="!focus"
            :can-clear="canClear"
            :index="canvases"
            :current="activeCanvas"
            :manage="manageCanvas"
            :disabled="busy || indexing || opening || !!drag"
          />
        </template>
        <ComponentBrowser
          v-if="tab === 'Components'"
          v-model="componentFilter"
          :browser-catalog="browserCatalog"
          :drafts-on-canvas="draftsOnCanvas"
          :focused="!!focus"
          :busy="busy"
          :blocked="busy || opening || library || !!modal"
          :placement="placement"
          :insert-component="insertComponent"
          :insert-vue="insertVue"
          @library="library = true"
        />
        <ThemePanel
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
      <LayerTree
        v-show="tab === 'Design'"
        ref="layerTree"
        :key="focus?.name ?? activeCanvas.id"
        :active-slot="activeSlot"
        :drop-slot="slotDrop?.dest"
        :focused="!!focus"
        :page="sidebarPage"
        :selected="selected"
        :selection="selection"
        :child-id="childId"
        :pointed="canvasHover"
        @pick-slot="canvas.pickSlot"
        @context="showContext"
        @update-row="canvas.updateRow"
        @move-layers="canvas.moveLayers"
        @move-template="moveTemplate"
        @toggle-layer="toggleLayer"
        @pick="pickTreeLayer"
        @edit="editDefinition"
        @hover="treeHover = $event"
      />
    </aside>
    <DrawingTools
      :left="left"
      :pan="pan"
      :drawing="drawing"
      :light="light"
      @tool="tool"
      @panel="openTab"
      @hand="hand = true"
      @palette="palette"
      @appearance="toggleAppearance"
    />
    <main
      ref="stage"
      class="free-canvas"
      :class="{ pan, draw: drawing && !pan, dragging: drag || frameDrop }"
      @contextmenu="showContext($event)"
      @pointerdown="pointerDown"
      @pointermove="point"
      @pointerup="point"
      @pointerleave="point()"
      @dblclick="doubleClick"
      @wheel.prevent="wheel"
      @drop.prevent="drop"
      @dragover.prevent
    >
      <component
        :is="managedFile.tools"
        v-if="managedFile?.tools"
        :file="managedFile.file"
        :user-id="managedFile.userId"
        :selection="selection"
        :canvas="activeCanvas.id"
        :tx="tx"
        :ty="ty"
        :zoom="scale"
        :paused="!!(focus || editing || drag || frameDrop || busy || modal || library)"
      />
      <div
        v-if="!layers.length && !drawing"
        class="blank-tools"
      >
        <ToolButton @click="addCentered('frame')">
          <Scan />{{ $t('startWithAFrame') }} <kbd>{{ $t('f') }}</kbd>
        </ToolButton>
        <ToolButton @click="openTab('Components')">
          <ComponentIcon />{{ $t('insertComponent') }}
        </ToolButton>
      </div>
      <div
        class="world"
        :style="{
          transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')',
          '--z': scale,
          '--preview-backdrop': transparentBackdrop ? 'transparent' : undefined,
        }"
      >
        <div
          v-if="activeParent && context"
          class="focus-backdrop"
          inert
        >
          <CanvasLayer
            :layer="activeParent"
            :page="context"
            hover=""
          />
        </div>
        <div
          v-for="item in namedFrames"
          v-show="!frameDrop || item.id !== selected"
          :key="item.id"
          class="board-name row"
          :inert="!!item.locked"
          :style="{
            left: item.x + 'px',
            bottom: 'auto',
            top: 'calc(' + item.y + 'px - 26px / var(--z))',
          }"
          :data-layer="item.id"
        >
          <template v-if="item.linked">
            <component :is="viewportIcon(item.w)" />
            <span v-if="item.w * scale > 146">{{ viewports.find((value) => value.w === item.w)?.label ?? item.name }} {{ $t('dot') }} </span>{{ item.w }} {{ $t('px') }}
            <span
              v-if="horizontalOverflow.has(item.id)"
              class="clip-warning"
            >{{ $t('overflow') }}</span>
          </template>
          <template v-if="!item.linked">
            <component :is="icons[item.kind]" />{{ item.name }}
          </template>
        </div>
        <CanvasLayer
          v-for="item in children(page, null).filter((item) => !item.hidden)"
          :key="item.id"
          :layer="item"
          :preview-order="previewOrder"
          :text-edit="editing ? { id: editing, finish: finishText } : undefined"
          :class="{ 'frame-ghost': frameDrop && selected === item.id }"
          :page="page"
          :hover="
            hover ||
              (treeHover && !treeHover.child ? treeHover.layer : '') ||
              (!canvasHover?.child && canvasHover?.layer !== selected
                ? canvasHover?.layer
                : '') ||
              ''
          "
          :hover-site="treeHover ?? canvasHover"
        />
        <div
          v-for="echo in echoes"
          :key="echo.id"
          class="selection linked-outline"
          :style="{
            left: echo.x + 'px',
            top: echo.y + 'px',
            width: echo.w + 'px',
            height: echo.h + 'px',
          }"
        />
        <div
          v-if="box && child && !activeText"
          class="selection"
          :style="{
            left: box.x + child.x + 'px',
            top: box.y + child.y + 'px',
            width: child.w + 'px',
            height: child.h + 'px',
          }"
        >
          <span
            v-if="destinations?.parent && !pan && !drawing"
            class="template-grip"
            :data-layer="box.id"
            :data-child="child.id"
            :title="'Drag ' + child.name + ' to reorder or nest'"
          ><GripVertical />{{ busy ? 'Building…' : child.name }}</span>
          <span v-if="!destinations?.parent || pan || drawing">{{ child.name }}</span>
          <VueSpacing
            v-if="
              child.element &&
                inspectorLayer?.source &&
                showHandles &&
                !busy &&
                !drag &&
                child.w * scale > 44 &&
                child.h * scale > 24
            "
            :key="box.id + child.id"
            :scope="activeScope"
            :view="child"
            :views="childViews.get(box.id) ?? []"
            :source="inspectorLayer.source"
            :zoom="scale"
            @preview="previewStyle($event ? { source: $event } : undefined)"
            @edit="patch({ source: $event })"
          />
        </div>
        <div
          v-if="box && !child && !multiple && !editing && !activeText && !frameDrop"
          class="selection"
          :class="{ blue: box.kind !== 'card' && !box.source }"
          :style="{
            left: box.x + 'px',
            top: box.y + 'px',
            width: box.w + 'px',
            height: box.h + 'px',
          }"
        >
          <ResizeCorners
            :box="box"
            :supports-hug="canvas.supportsHug"
          />
          <LayoutHandles
            v-if="!box.source && !['circle', 'text'].includes(box.kind) && showHandles"
            :key="box.id"
            :box="box"
            :page="page"
            :zoom="scale"
            :active="adjusting"
            :measure="measure"
            @adjust="adjust"
          />
          <span
            v-if="!gaps.length && !spacing.length && !adjusting && !flowInsertion"
            class="size-chip"
            @pointerdown.stop
            @dblclick.stop
          >
            <template
              v-for="axis in ['w', 'h'] as const"
              :key="axis"
            >
              <template v-if="axis === 'h'"> × </template>
              <ToolButton
                v-if="!canvas.resizing.value && canvas.sizeModes(axis).length > 1"
                :aria-label="axis === 'w' ? 'Cycle width sizing' : 'Cycle height sizing'"
                :tooltip="
                  (axis === 'w' ? 'Width' : 'Height') +
                    ' · ' +
                    canvas.sizeModes(axis).join(' → ')
                "
                :data-mode="(axis === 'w' ? box.widthMode : box.heightMode) ?? 'fixed'"
                @click.stop="canvas.cycleSize(axis)"
              >
                {{ Math.round(box[axis] * 10) / 10 }}
              </ToolButton>
              <template v-if="canvas.resizing.value || canvas.sizeModes(axis).length <= 1">{{ Math.round(box[axis] * 10) / 10 }}</template>
            </template>
            <template v-if="canvas.resizing.value"> {{ $t('dot') }} {{ sizeDescription(box) }}</template>
          </span>
        </div>
        <div
          v-if="hoverHint && !activeText && !treeHover"
          class="hover-hint"
          :style="{ left: hoverHint.x + 'px', top: hoverHint.y + 'px' }"
        >
          {{ hoverHint.label }}
        </div>
        <CanvasGuides
          :guides="guides"
          :gaps="spacing.length ? spacing : gaps"
          :insertion="flowInsertion"
          :marquee="marquee"
          :group="groupBox"
          :items="groupBoxes"
        />
        <div
          v-if="slotDrop"
          class="template-marker inside"
          data-direction="inside"
          :style="{
            left: slotDrop.box.x + 'px',
            top: slotDrop.box.y + 'px',
            width: slotDrop.box.w + 'px',
            height: slotDrop.box.h + 'px',
          }"
        />
        <div
          v-if="slotDrop"
          class="template-hint slot-hint"
          :style="{ left: slotDrop.point.x + 'px', top: slotDrop.point.y + 'px' }"
        >
          {{ slotDrop.name }} {{ $t('dot') }} {{ slotDrop.dest.beforeText ? 'Insert first' : 'Add last' }}
        </div>
        <div
          v-if="markerOrigin && marker"
          class="template-marker"
          :data-direction="markerDirection"
          :class="{
            inside: canvasTarget
              ? marker.w > 0 && marker.h > 0
              : (frameDrop ?? drag)?.target?.placement === 'inside',
          }"
          :style="{
            left: markerOrigin.x + marker.x + 'px',
            top: markerOrigin.y + marker.y + 'px',
            width: marker.w + 'px',
            height: marker.h + 'px',
          }"
        />
        <div
          v-if="drag"
          class="template-hint"
          :class="{ invalid: !drag.target && !canvasTarget }"
          :style="{ left: drag.point.x + 'px', top: drag.point.y + 'px' }"
        >
          {{ drag.copy ? 'Copy · ' : '' }}{{ drag.component ? drag.component + ' · ' : ''
          }}{{ dropDescription }}
        </div>
      </div>
      <div
        v-if="frameDrop"
        class="template-hint frame-hint"
        :class="{ invalid: !frameDrop.target }"
        :style="{
          '--pointer-x': tx + frameDrop.point.x * scale + 'px',
          '--pointer-y': ty + frameDrop.point.y * scale + 'px',
        }"
      >
        <template v-if="frameDrop.target">
          {{ $t('place') }} {{ frameDrop.frame }} {{ frameDrop.target.placement }}
          {{ frameDrop.target.name }}
        </template>
        <template v-if="!frameDrop.target">
          {{ $t('moveOverASupportedPageLayer') }}
        </template>
      </div>
      <nav
        v-if="focus"
        class="component-path"
        :aria-label="$t('componentPath')"
      >
        <ToolButton @click="backFocus">
          {{ focus.parent?.name ?? activeParent?.name }}
        </ToolButton><span> / </span>
        <b :title="$t('sharedChangesUpdateThisComponentAcrossTheCanvas')"><Diamond />{{ focus.name }} <small>{{ $t('shared') }}</small></b>
        <ToolButton
          :tooltip="focus.parent ? $t('done') : $t('returnToPageEscape')"
          @click="exitFocus"
        >
          {{ $t('done') }}
        </ToolButton>
      </nav>
      <FramePresets
        v-if="drawing === 'frame' && !pan"
        @create="createFrame"
      />
      <ViewportBar
        v-if="
          !multiple &&
            !focus &&
            layer &&
            ((layer.source && !layer.parent) || fluidFrame) &&
            !drawing
        "
        :width="fluidFrame?.w ?? layer.w"
        :all="!!layer.linked"
        :single="!!fluidFrame"
        :busy="busy || !!drag"
        @select="responsive"
      />
      <CanvasTools
        v-if="
          box &&
            !multiple &&
            !editing &&
            !activeText &&
            !drag &&
            !frameDrop &&
            !busy &&
            !drawing &&
            !pan &&
            showHandles
        "
        :path="trail"
        :text="menu ? undefined : quickText"
        :bounds="quickBounds"
        @pick="pick"
        @edit="formatText"
        @preview="(key, value) => formatText(key, value, true)"
      />
      <CanvasControls
        :can-undo="!!history.past.length"
        :can-redo="!!history.future.length"
        :scale="scale"
        @undo="undo"
        @zoom="zoom"
        @fit="fit"
      />
      <div
        v-if="message"
        class="toast"
      >
        {{ message }}
      </div>
    </main>
    <ComponentLab
      v-if="(modal === 'variants' || modal === 'extract') && layer?.source"
      :mode="modal"
      :layer="layer"
      :source="layer.source"
      :child="child"
      :fields="variantFields"
      :colors="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
      :definitions="history.current.definitions"
      :folder="extractInfo?.folder ?? ''"
      :suggestion="extractInfo?.name ?? ''"
      :details="extractInfo?.details ?? []"
      :presets="availablePresets"
      :can-promote="!draftComponent && !extracted"
      @close="modal = false"
      @extract="extract"
      @promote="promote"
      @save="saveVariants"
      @use="useVariant"
    />
    <CompareDrafts
      v-if="modal === 'compare' && layer?.source"
      :page="page"
      :layer="layer"
      @select="goToDraft"
      @create="startExploration"
      @close="modal = false"
    />
    <ImpactDialog
      v-if="modal === 'impact' && layer?.source?.vite"
      :contexts="forExport(page).nodes"
      :source="layer.source"
      :colors="page.viteTokens?.[layer.source.vite]"
      @close="modal = false"
    />
    <InspectorToggle
      v-if="!right"
      @click="showInspector"
    />
    <aside
      v-if="right"
      class="right"
    >
      <InspectorHeader
        :canvas-name="activeCanvas.name"
        :building="commandLoading || (busy && !child)"
        :busy="busy"
        :show-review="showReview && !sourceChange"
        :can-export="!!(layers.length || changeDrafts.length || pendingTheme)"
        :has-project-changes="hasProjectChanges"
        :react="reactActive"
        @review="review(selected)"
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
      <section
        v-if="editScope && layer?.source && !multiple"
        class="inspector-switch"
      >
        <div class="row">
          <SegmentedControl class="grow">
            <ToolButton
              :aria-label="$t('designProperties')"
              :active="!inspecting"

              @click="inspecting = false"
            >
              {{ $t('designView') }}
            </ToolButton>
            <ToolButton
              :active="inspecting"

              @click="inspecting = true"
            >
              {{ $t('inspectView') }}
            </ToolButton>
          </SegmentedControl>
          <DropdownMenu
            v-if="componentActions.length"
            :items="componentActions"
            :label="$t('componentActions')"
          >
            <Ellipsis />
          </DropdownMenu>
        </div>
      </section>
      <section
        v-if="editScope && inspecting && layer?.source && !multiple"
        class="edit-scope"
        :class="{ shared: editScope.shared }"
      >
        <details
          :key="editScope.name"
          class="scope-details"
        >
          <summary class="row">
            <component
              :is="scopeIcon"
            /><strong>{{ editScope.name }}</strong>
            <span class="truncate ml-auto">{{ editScope.file }}</span><ChevronLeft
              class="disclosure"
            />
          </summary>
          <div class="scope-note">
            {{ editScope.hint
            }}<code>{{ layer?.source?.path
            }}<template v-if="child"> {{ $t('dot') }} {{ child.line }}</template></code>
          </div>
        </details>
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
          :title="$t('dragTheFrameOntoAPageToUse')"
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
        <section v-if="extracted || draftComponent || (child.componentPath && (!focus || focus.saved))">
          <ToolButton
            v-if="child.componentPath && (!focus || (focus.saved && !draftComponent)) && !extracted"
            variant="item"
            :disabled="opening"
            @click="editDefinition"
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
          :inspect="inspecting"
          :source="inspectorLayer?.source ?? layer.source"
          :scope="activeScope"
          :child="child"
          :shared="!!focus"
          :overrides="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
          @scope="manualScope = $event"
          @preview="previewStyle($event ? { source: $event } : undefined)"
          @update="patch({ source: $event })"
          @browse="library = true"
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
      <section v-if="!multiple && layer && !(layer.source && child) && focus?.saved">
        <ToolButton
          v-if="layer.source && previewFor(layer.source)?.entry?.elements[0]"
          variant="item"
          @click="pick(layer.id, previewFor(layer.source!)!.entry!.elements[0].id)"
        >
          <Layers />{{ $t('selectRootLayer') }}
        </ToolButton>
      </section>
      <Properties
        v-if="!multiple && layer && !(layer.source && child) && !focus?.saved"
        :inspect="inspecting && !!layer?.source"
        :breakpoint="breakpoint"
        :root-locked="!!focus && !layer.parent"
        :layer="inspectorLayer ?? layer"
        :rendered="box"
        :page="page"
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
        @browse="library = true"
      />
      <CanvasOverview
        v-if="!multiple && !layer"
        :layer-count="layers.length"
        @insert="addCentered"
      />
    </aside>
    <SavedConflicts
      v-if="modal === 'archive'"
      @close="modal = false"
    />
    <component
      :is="managedFile.review"
      v-if="managedFile?.review && modal === 'github' && githubAccess && githubDrafts.length"
      :access="githubAccess"
      :drafts="githubDrafts"
      :canvas="activeCanvas.id"
      :initial="selected"
      @sync="synced"
      @export="modal = 'export'"
      @close="modal = false"
    />
    <ProjectChanges
      v-if="modal === 'changes'"
      :drafts="changeDrafts"
      :initial="initialReview"
      :preferred="selected"
      :review-instance="canvas.reviewInstance"
      :page="completePage"
      @export="modal = 'export'"
      @applied="changesApplied"
      @close="modal = false"
      @review="review"
    />
    <RecoverUpdates
      v-if="modal === 'create' && localCatalog?.interrupted"
      :catalog="localCatalog"
      @close="modal = false"
      @done="updatesRecovered"
    />
    <NewFiles
      v-if="modal === 'create' && localCatalog && !localCatalog.interrupted"
      :react="reactActive"
      :catalog="localCatalog"
      :page="basePage"
      :selected="baseLayer"
      :anchor="insertAt"
      :canvas-id="activeCanvas.id"
      @created="created"
      @recovered="recovered"
      @close="modal = false"
    />
    <Library
      v-if="library"
      :repository="sourceProject?.repository"
      :github-access="githubAccess"
      :branch="sourceProject?.branch"
      :layers="layers"
      :placement="placement"
      :busy="busy"
      :placing="!!drag?.component"
      @create="newFiles()"
      @place="insertComponent"
      @insert="insertVue"
      @use-color="importColor"
      @close="library = false"
    />
    <ReviewColors
      v-if="modal === 'colors'"
      :project="themeId"
      :overrides="page.viteTokens![themeId]"
      @applied="colorsApplied"
      @export="modal = 'export'"
      @close="modal = false"
    />
    <ReviewChanges
      v-if="modal === 'review' && reviewing"
      :layer="reviewing"
      :instance="canvas.reviewInstance(reviewing)"
      :page="completePage"
      @applied="applied"
      @close="modal = fromExport ? 'export' : false"
    />
    <ExportDialog
      v-if="modal === 'export'"
      :react="reactActive"
      :canvas-name="activeCanvas.name"
      :active="selected"
      :selection="selection"
      :page="basePage"
      :frame="baseLayer?.kind === 'frame' ? baseLayer : undefined"
      @review="review"
      @close="modal = false"
    />
  </div>
</template>
<style src="./editor.css"></style>
