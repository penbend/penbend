<script setup lang="ts">
import {
    Archive,
    ArrowUpRight,
    ChevronLeft,
    Circle,
    Code2,
    Columns2,
    Component as ComponentIcon,
    Diamond,
    File,
    FilePlus2,
    Files,
    FolderOpen,
    GripVertical,
    Hand,
    Image,
    Layers,
    Link2,
    Maximize,
    Minus,
    Monitor,
    Moon,
    MousePointer2,
    MoveVertical,
    Palette,
    PanelLeft,
    Plus,
    Redo2,
    Scan,
    Search,
    Smartphone,
    Square,
    Sun,
    Tablet,
    Type,
    Undo2,
    Unlink,
    Workflow,
} from '@lucide/vue';
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { inject } from 'vue';
import { useI18n } from 'vue-i18n';

import { browserKey } from '../browserStorage.ts';
import { CommandMenu, ControlGroup, type DropdownItem, InputControl, SegmentedControl, shortcut, Toolbar, ToolButton } from '../design-system';
import { fileKey } from '../host';
import { editText, textTarget, type TextTarget } from '../preview/directText';
import ImpactDialog from '../preview/ImpactDialog.vue';
import { startInlineEdit } from '../preview/inlineEdit';
import { editInstance } from '../preview/instanceChanges';
import { type NestedValues, patchEntry, targets } from '../preview/nested';
import ProjectColors from '../preview/ProjectColors.vue';
import PropEditor from '../preview/PropEditor.vue';
import {
    activate,
    childViews,
    fields,
    horizontalOverflow,
    keyFor,
    type Preview,
    previewFor,
    previews,
    slotInitial,
} from '../preview/session';
import { createdComponents, drawnComponents, expandedHeight } from '../preview/structure';
import StructureEditor from '../preview/StructureEditor.vue';
import { usePreviewRestore } from '../preview/usePreviewRestore';
import { activeBreakpoint } from '../preview/utilities';
import { buildVariant, localCatalog, renderVite } from '../preview/vite';
import { loadCatalog, type planCreation, selectedRoot } from '../preview/vite';
import VueSpacing from '../preview/VueSpacing.vue';
import { textStyle, type TypeKey, typePatch } from './appearance';
import { canvasSnapshot } from './canvasFiles';
import CanvasGuides from './CanvasGuides.vue';
import CanvasLayer from './CanvasLayer.vue';
import CanvasList from './CanvasList.vue';
import { sizeDescription } from './canvasSizing';
import CanvasTools from './CanvasTools.vue';
import CompareDrafts from './CompareDrafts.vue';
import { definitionsFor, reviewPage, splitReview } from './componentFocus';
import ComponentLab from './ComponentLab.vue';
import { listConflicts, savedConflicts } from './conflictStore';
import { type Creation, creationName, projectFolders } from './creation';
import EditorHeader from './EditorHeader.vue';
import { explore } from './explore';
import ExportDialog from './ExportDialog.vue';
import { frameDropAt, frameStep } from './frameDrop';
import FramePresets from './FramePresets.vue';
import InspectorToggle from './InspectorToggle.vue';
import LayerTree from './LayerTree.vue';
import LayoutHandles from './LayoutHandles.vue';
import { bindMetric, type MetricKey, updateMetric } from './metrics';
import {
    add,
    children,
    defaultCardPhoto,
    empty,
    forExport,
    type Instance,
    isReact,
    names,
    node,
    photoUrl,
    placePreview,
    removeTree,
    setSource,
    setViewport,
    unlinkView,
    type Viewport,
    viewports,
} from './model';
import MultiProperties from './MultiProperties.vue';
import ProjectEntries from './ProjectEntries.vue';
import Properties from './Properties.vue';
import { rebaseDrafts } from './rebase';
import ReviewChanges from './ReviewChanges.vue';
import ReviewColors from './ReviewColors.vue';
import SwapPicker from './SwapPicker.vue';
import { useCanvas } from './useCanvas';
import { useCommands } from './useCommands';
import { useTemplateEditing } from './useTemplateEditing';
import ViewportBar from './ViewportBar.vue';

import type { SelectionTarget } from './layerSelection';
import type { Variant } from './model';

const managedFile = inject(fileKey, null);
const SavedConflicts = defineAsyncComponent(() => import('./SavedConflicts.vue'));
const snapshot = inject(canvasSnapshot, null);
if (! snapshot) void listConflicts().catch(() => {});
const RecoverUpdates = defineAsyncComponent(() => import('./RecoverUpdates.vue'));

const ProjectChanges = defineAsyncComponent(() => import('./ProjectChanges.vue'));
const completePage = computed(() => reviewPage(h.value.current));
const changeDrafts = computed(() =>
    forExport(completePage.value).nodes.filter(
        (n) => n.source?.vite && (n.source.structure || Object.keys(n.source.nested ?? {}).length),
    ),
);
const NewFiles = defineAsyncComponent(() => import('./NewFiles.vue'));
const Library = defineAsyncComponent(() => import('../catalog/Library.vue'));
const emit = defineEmits<{ reopen: [] }>();
const canvas = useCanvas(duplicateChild, () => emit('reopen'), finishFrameDrop);
const {
    focus,
    context,
    enterFocus,
    exitFocus,
    breakpoint,
    clearBreakpoint,
    canvases,
    activeCanvas,
    saveWarning,
    manageCanvas,
    h,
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
    fitViewport,
    zoom,
    wheel,
    addCentered,
    createFrame,
    previewOrder,
    textEdit,
    finishText,
    toast,
} = canvas;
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
} = useTemplateEditing(canvas, structureChanged);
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
const baseLayer = computed(() => node(basePage.value, selected.value));
const contentHeight = computed(() =>
    layer.value?.source && previewFor(layer.value.source)?.isPage
        ? expandedHeight(layer.value.h, childViews.get(selected.value) ?? [])
        : undefined,
);
function fitHeight() {
    if (! contentHeight.value) return;
    patch({ h: contentHeight.value });
}
const frameDrop = computed(
    () => canvas.movingFrame.value && frameDropAt(h.value.current, canvas.movingFrame.value),
);
function finishFrameDrop(): boolean {
    const hit = frameDrop.value;
    if (! hit) return false;
    const project = localCatalog.value;
    const target = hit.target;
    if (! target) toast('Move over a supported page layer.');
    else if (! project || project.id !== hit.projectId) toast('Reconnect this page in Local Vite.');
    else if (busy.value) toast('Wait for the current page change to finish.');
    else {
        const before = h.value.current;
        // Let pointer capture release its temporary canvas before selecting the destination.
        void nextTick(() => {
            if (h.value.current !== before || modal.value || busy.value) return;
            try {
                const step = frameStep(before, hit.frameId, project, target);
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
const markerOrigin = computed(() =>
    canvasTarget.value ? { x: 0, y: 0 } : (frameDrop.value?.origin ?? drag.value?.origin ?? box.value),
);
const placement = computed(() => {
    if (layer.value?.kind === 'frame' && ! focus.value) return 'Add to ' + layer.value.name;
    if (! insertion.value || layer.value?.source?.vite !== localCatalog.value?.id) return;
    return (
        (insertion.value.placement === 'inside' ? 'Add to ' : 'Add after ') + insertion.value.site.name
    );
});
const componentFilter = ref('');
const openedCatalog = ref('');
async function openProjectCatalog() {
    if (busy.value || indexing.value) return;
    indexing.value = true;
    try {
        const catalog = await loadCatalog();
        if (selectedRoot.value && catalog.id !== selectedRoot.value) return;
        componentFilter.value = '';
        openedCatalog.value = catalog.id;
        localCatalog.value = catalog;
    } catch (error) {
        toast(String(error));
    } finally {
        indexing.value = false;
    }
}
const browserCatalog = computed(() => {
    const catalog = localCatalog.value;
    if (
        catalog &&
        (catalog.id === openedCatalog.value ||
            [...previews.values()].some((p) => p.source.vite === catalog.id))
    )
        return catalog;
        return undefined;
});
function importColor(name: string, value: string) {
    let k = name,
        number = 2;
    while (k in page.value.tokens) k = name + '-' + number ++;
    change((d) => {
        d.tokens[k] = value;
    });
    library.value = false;
    tokenFilter.value = '';
    openTab('Theme');
    toast('Copied --' + k + ' to ' + activeCanvas.value.name);
}
const indexing = ref(false);
watch(selectedRoot, async id => {
    if (! id) return;
    try {
        const catalog = await loadCatalog(id);
        if (selectedRoot.value !== id) return;
        localCatalog.value = catalog;
        openedCatalog.value = id;
        componentFilter.value = '';
        openTab('Components');
    } catch (error) {
        toast(String(error));
    }
});
const startup = defineProps<{ browseProject?: boolean }>();
if (startup.browseProject) nextTick(() => openTab('Components'));
const sourceProject = managedFile?.file.project;
const githubAccess =
    sourceProject?.connection === 'github-app' && managedFile
        ? reactive({
              file: managedFile.file.id,
              repositoryId: sourceProject.repository_id!,
              revision: sourceProject.revision!,
          })
        : undefined;
const githubDrafts = computed(() => githubAccess ? forExport(h.value.current).nodes.filter(
    ({ source }) => source?.github?.repositoryId === githubAccess.repositoryId &&
        source.github.repo === sourceProject?.repository && Object.keys(source.nested ?? {}).length,
) : []);
function synced(revision: string) {
    if (githubAccess && sourceProject) {
        githubAccess.revision = revision;
        sourceProject.revision = revision;
    }
}
if (
    sourceProject &&
    (sourceProject.connection === 'atlas' || sourceProject.connection.startsWith('local-'))
) {
    if (localCatalog.value) openedCatalog.value = localCatalog.value.id;
    else nextTick(() => openProjectCatalog());
}
const insertAt = ref<Creation['insert']>();
const currentAnchor = computed(() => {
    const source = layer.value?.source;
    const location = insertion.value;
    if (! source?.vite || ! location || source.structure || Object.keys(source.nested ?? {}).length) return;
    const preview = previewFor(source);
    if (! preview?.isPage || ! preview.version) return;
    return {
        path: source.path.split('/').slice(1).join('/'),
        id: location.site.id,
        version: preview.version,
        placement: location.placement,
    };
});
async function newFiles(here = false) {
    if (indexing.value || busy.value) return;
    const anchor = here ? currentAnchor.value : undefined;
    const projectId = layer.value?.source?.vite;
    if (here && ! anchor) return;
    indexing.value = true;
    try {
        const project = await loadCatalog();
        if (modal.value) return;
        if (anchor && projectId !== project.id)
            throw Error('The active project changed. Reopen Local Vite.');
        insertAt.value = anchor;
        library.value = false;
        localCatalog.value = project;
        modal.value = 'create';
    } catch (error) {
        toast(String(error));
    } finally {
        indexing.value = false;
    }
}
async function updatesRecovered(restored: boolean) {
    modal.value = false;
    localCatalog.value = undefined;
    try {
        localCatalog.value = await loadCatalog();
        library.value = true;
        toast(
            restored
                ? 'Original files restored. Refresh previews before editing.'
                : 'Recovery released. Project files were kept.',
        );
    } catch (e) {
        toast(String(e));
    }
}
function changesApplied(next: import('./model').Page, updates: Preview[], css = false) {
    h.value = { current: splitReview(next), past: [], future: [] };
    childId.value = '';
    updates.forEach(activate);
    if (updates.some((p) => ! localCatalog.value?.entries.some((e) => e.path === p.source.path))) {
        const previous = localCatalog.value;
        void loadCatalog()
            .then((fresh) => {
                if (localCatalog.value === previous && fresh.id === previous?.id)
                    localCatalog.value = fresh;
            })
            .catch(() => toast('Refresh Local Vite to see new components.'));
    }
    modal.value = false;
    toast('Updated ' + (updates.length + Number(css)) + ' files');
    void (async () => {
        if (css) await refreshConsumers(updates[0], true);
        else for (const update of updates) await refreshConsumers(update);
    })();
}
async function recovered(finished: boolean) {
    modal.value = false;
    try {
        localCatalog.value = await loadCatalog();
        library.value = true;
        toast(
            finished
                ? 'Creation finished. Choose a file to insert.'
                : 'Staging released. Existing files were kept.',
        );
    } catch (e) {
        toast(String(e));
    }
}
function created(result: Awaited<ReturnType<typeof planCreation>>, spec: Creation) {
    const project = localCatalog.value!;
    const files = result.files;
    const entries = project.entries
        .filter((e) => ! files.some((f) => e.path === f.entry.path))
        .concat(files.map((f) => f.entry))
        .sort((a, b) => a.path.localeCompare(b.path));
    localCatalog.value = { ...project, entries };
    modal.value = false;
    openTab('Design');
    for (const file of files) activate(file.preview);
    const existing = layer.value;
    const x = existing && ! existing.parent ? existing.x + existing.w + 48 : 0;
    const y = existing && ! existing.parent ? existing.y : 0;
    let focus = '';
    change((d) => {
        let left = x;
        for (const file of [...files].reverse()) {
            const preview = file.preview;
            if (file.patch) {
                const current = d.nodes.find(
                    (n) => n.source && keyFor(n.source) === keyFor(preview.source),
                );
                if (current) {
                    focus = current.id;
                    continue;
                }
            }
            const item = add(d, 'vue', left, y);
            item.source = { ...preview.source };
            item.name = file.path.split('/').at(- 1)!.slice(0, - 4);
            item.w = preview.isPage ? viewports[0].w : (spec.frame?.nodes[0].w ?? 380);
            item.h = preview.isPage ? viewports[0].h : (spec.frame?.nodes[0].h ?? 240);
            placePreview(d, item);
            left = item.x + item.w + 48;
            if (! focus) focus = item.id;
        }
    });
    pick(focus);
    fit();
    if (spec.insert) {
        h.value = { current: h.value.current, past: [], future: [] };
        const updated = files.find((f) => f.patch);
        if (updated) void refreshConsumers(updated.preview);
        toast(
            'Created ' +
                spec.component?.split('/').at(- 1) +
                ' and updated ' +
                spec.insert.path.split('/').at(- 1),
        );
    } else
        toast(
            'Created ' +
                files.map((f) => f.path.split('/').at(- 1)).join(' and ') +
                ' in ' +
                project.name,
        );
}
function insertVue(source: Instance, isPage: boolean, event?: DragEvent) {
    library.value = false;
    if (! event) openTab('Design');
    const shifted = addCentered('vue', event, {
        source: { ...source, values: {} },
        name: source.path.split('/').at(- 1)!.slice(0, - 4),
        ...(isPage ? { w: viewports[0].w, h: viewports[0].h } : {}),
    });
    if (shifted || (isPage && ! event)) fit();
}
const icons = {
    frame: Scan,
    rect: Square,
    circle: Circle,
    image: Image,
    text: Type,
    card: Diamond,
    vue: Diamond,
};
const shortcuts = { frame: 'F', rect: 'R', circle: 'O', text: 'T', image: 'I' };
const options = Object.keys(shortcuts) as (keyof typeof shortcuts)[];
const frameName = computed(() =>
    layers.value.filter(
        (n) =>
            ! n.hidden &&
            ! n.group &&
            ! n.parent &&
            (n.kind === 'frame' || n.linked || (n.source && ! focus.value)),
    ),
);
function openTab(t: string) {
    treeHover.value = undefined;
    tab.value = t;
    left.value = true;
    if (innerWidth < 900) right.value = false;
}
function showInspector() {
    right.value = ! right.value;
    if (innerWidth < 900) left.value = false;
}
function bindSelected(key: MetricKey, name: string, value?: number) {
    change((d) => {
        const n = node(d, selected.value);
        if (n) bindMetric(d, n, key, name, value);
    });
}
function changeMetric(name: string, event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.validity.valid && Number.isFinite(input.valueAsNumber))
        change((d) => updateMetric(d, name, input.valueAsNumber));
    input.value = String(page.value.metrics?.[name] ?? '');
}
function setToken(k: string, e: Event) {
    change((d) => {
        d.tokens[k] = (e.target as HTMLInputElement).value;
    });
}
function setProjectColor(project: string, name: string, value?: string) {
    change((d) => {
        const colors = ((d.viteTokens ??= {})[project] ??= {});
        if (value) colors[name] = value;
        else delete colors[name];
    });
}
function drop(e: DragEvent) {
    const linked = previews.get(e.dataTransfer?.getData('application/x-playground-vue') || '');
    if (linked) return insertVue(linked.source, linked.isPage, e);
    if (e.dataTransfer?.getData('text/plain') === 'PlaceCard') addCentered('card', e);
}
const child = computed(() => childViews.get(selected.value)?.find((c) => c.id === childId.value));
watch(child, (visible) => {
    if (! visible) childId.value = '';
});
const treeHover = ref<SelectionTarget>();
const tokenFilter = ref('');
const visibleTokens = computed(() =>
    Object.entries(page.value.tokens).filter(([name, value]) =>
        (name + ' ' + value).toLowerCase().includes(tokenFilter.value.toLowerCase().trim()),
    ),
);
const light = ref(false);
try {
    if (! snapshot) light.value = localStorage.getItem(browserKey('appearance')) === 'light';
} catch { /* Browser storage is optional. */ }
function toggleAppearance() {
    light.value = ! light.value;
    try {
        if (! snapshot) localStorage.setItem(browserKey('appearance'), light.value ? 'light' : 'dark');
    } catch {
        toast('Appearance changed for this session.');
    }
}
const peers = computed(() =>
    layer.value?.linked ? page.value.nodes.filter((n) => n.linked === layer.value?.linked) : [],
);
const echoes = computed(() =>
    child.value
        ? peers.value.flatMap((n) => {
              if (n.id === selected.value) return [];
              const hit = childViews.get(n.id)?.find((c) => c.id === childId.value);
              return hit ? [{ id: n.id, x: n.x + hit.x, y: n.y + hit.y, w: hit.w, h: hit.h }] : [];
          })
        : [],
);
function goToDraft(id: string) {
    modal.value = false;
    pick(id);
    fit();
}
function startExploration(name: string) {
    let id = '';
    change((d) => {
        id = explore(d, selected.value, name).id;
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

const manualScope = ref<string>();
watch(
    () => [selected.value, childId.value, layer.value?.w, layer.value?.linked].join('/'),
    () => (manualScope.value = undefined),
    { flush: 'sync' },
);
const activeScope = computed(() => {
    if (manualScope.value !== undefined) return manualScope.value;
    if (! layer.value?.viewportEditing && ! layer.value?.linked) return '';
    return activeBreakpoint(child.value?.element?.utilities ?? []);
});
const fluidFrame = computed(() => {
    let root = layer.value;
    while (root?.parent) root = node(page.value, root.parent);
    return root?.kind === 'frame' && root.widthMode === 'fill' ? root : undefined;
});
function responsive(size: Viewport) {
    if (fluidFrame.value && size !== 'all') {
        const id = fluidFrame.value.id;
        const base = node(canvas.basePage.value, id);
        if (! base) return;
        const scope = size < 640 ? 'mobile' : size < 1024 ? 'tablet' : 'base';
        const currentWidth = scope === 'base' ? base.w : (base.responsive?.[scope]?.w ?? base.w);
        if (currentWidth !== size) {
            change((d) => {
                const n = node(d, id)!;
                if (scope === 'base') n.w = size;
                else ((n.responsive ??= {})[scope] ??= {}).w = size;
            });
        }
        breakpoint.value = scope;
        fitViewport(id);
        return;
    }
    const current = layer.value;
    if (! current?.source || current.parent || busy.value) return;
    if (size === 'all' && page.value.nodes.some((n) => n.parent === current.id && n.slotName))
        return toast('This component contains slot layers. Preview one size at a time.');
    manualScope.value = undefined;
    if (
        ! current.viewportEditing ||
        (size === 'all' ? ! current.linked : current.linked || size !== current.w)
    ) {
        let id = current.id;
        change((d) => {
            id = setViewport(d, current.id, size);
        });
        if (id !== current.id && size === 'all') {
            // The matching width is a new iframe. Wait for its own layer map.
            focusAfterBuild.value = childId.value ? { layer: id, id: childId.value } : undefined;
            pick(id);
        } else if (id !== current.id) switchView(id);
    }
    fitViewport();
}
function fork() {
    change((d) => unlinkView(d, node(d, selected.value)!));
    toast('This view now has an independent draft.');
}
function switchView(id: string) {
    const key = childId.value;
    const found = childViews.get(id)?.some((c) => c.id === key);
    pick(id, found ? key : '');
    if (key && ! found) toast('This layer is not visible at the selected width.');
}
const opening = ref(false);
const { retryPreviews, restoreFailures, restoring } = usePreviewRestore(
    () => h.value.current,
    sourceProject?.repository,
    githubAccess,
);
// Hidden definitions have no mounted LiveView to rebuild their template drafts.
watch(
    () => [h.value.current.definitions, ...previews.values()],
    () => {
        for (const layer of h.value.current.definitions ?? []) {
            const source = layer.source;
            if (! source?.vite || ! source.structure || previewFor(source)) continue;
            const base = previews.get(keyFor(source));
            if (base)
                void buildVariant(base, source.structure).catch(() =>
                    toast('Could not reconnect ' + layer.name + '. Check the source file.'),
                );
        }
    },
    { immediate: true },
);
const draftsOnCanvas = computed(() => definitionsFor(h.value.current));
const activeParent = computed(() =>
    context.value && focus.value ? node(context.value, focus.value.owner) : undefined,
);
async function editDefinition() {
    const parent = layer.value;
    const site = child.value;
    const source = parent?.source;
    if (
        ! parent ||
        ! source?.vite ||
        ! site?.componentPath ||
        ! box.value ||
        focus.value ||
        busy.value ||
        opening.value
    )
        return;
    const path = site.componentPath;
    const target = {
        owner: parent.id,
        site: site.id,
        project: source.vite,
        path,
        name: site.name,
        x: Math.round(box.value.x + site.x),
        y: Math.round(box.value.y + site.y),
        w: Math.ceil(site.w),
        h: Math.ceil(site.h),
    };
    if (extracted.value) return toast('Edit props here. Apply in Vue before opening the new file.');
    if (draftComponent.value) return enterFocus(target);
    const saved: Instance = {
        vite: source.vite,
        stylesheet: source.stylesheet,
        path: source.path.split('/')[0] + '/' + path,
        values: {},
    };
    opening.value = true;
    try {
        const base = previews.get(keyFor(saved)) ?? (await renderVite(saved, false));
        if (layer.value !== parent || child.value?.id !== site.id) return;
        const prior = h.value.current.definitions?.find(
            (n) => n.source?.path === saved.path && n.source?.vite === saved.vite,
        );
        if (prior && prior.definitionVersion !== base.version)
            throw Error('Component changed on disk. Review your draft first.');
        activate(base);
        enterFocus({ ...target, saved, version: base.version });
    } catch (error) {
        toast(String(error));
    } finally {
        opening.value = false;
    }
}
async function openComponent() {
    const parent = layer.value?.source;
    const site = child.value;
    if (! parent?.vite || ! site?.componentPath || opening.value) return;
    const source: Instance = {
        vite: parent.vite,
        stylesheet: parent.stylesheet,
        path: parent.path.split('/')[0] + '/' + site.componentPath,
        values: {},
    };
    const existing = page.value.nodes.find((n) => n.source && keyFor(n.source) === keyFor(source));
    opening.value = true;
    try {
        const key = keyFor(source);
        if (! previews.has(key)) {
            const result = await renderVite(source, false);
            if (childId.value !== site.id || layer.value?.source !== parent) return;
            activate(result);
        }
        if (existing) {
            pick(existing.id);
            openTab('Design');
            fit();
        } else insertVue(source, false);
    } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
    } finally {
        opening.value = false;
    }
}
const focusAfterBuild = ref<{ layer: string; id: string }>();
function structureChanged(source: Instance, focus: string, consumedFrame?: string) {
    const samePreview = layer.value?.source && previewFor(layer.value.source) === previewFor(source);
    if (consumedFrame) {
        change((d) => {
            setSource(d, node(d, selected.value)!, source);
            removeTree(d, consumedFrame);
        });
        toast('Added to draft. Undo to move it back.');
    } else patch({ source });
    if (samePreview) {
        childId.value = focus;
        focusAfterBuild.value = undefined;
        return;
    }
    childId.value = '';
    focusAfterBuild.value = focus ? { layer: selected.value, id: focus } : undefined;
}
watch(
    () => childViews.get(selected.value),
    (rows) => {
        const focus = focusAfterBuild.value;
        if (! focus || ! rows?.length) return;
        const placed = rows.find((c) => c.id === focus.id);
        if (selected.value === focus.layer && placed) {
            childId.value = focus.id;
            if (
                box.value &&
                placed.y + placed.h > box.value.h + 1 &&
                (! contentHeight.value || ! right.value)
            )
                toast('The layer extends below the preview. Increase the frame height to see it.');
        }
        focusAfterBuild.value = undefined;
    },
);
const pendingTheme = computed(
    () =>
        Object.entries(h.value.current.viteTokens ?? {}).find(
            ([, tokens]) => Object.keys(tokens).length,
        )?.[0],
);
const themeId = ref('');
function reviewTheme(id: string) {
    if (focus.value) exitFocus();
    themeId.value = id;
    modal.value = 'colors';
}
function colorsApplied(updates: Preview[], names: string[]) {
    const current = h.value.current;
    const pending = current.viteTokens![themeId.value];
    for (const name of names) delete pending[name];
    if (! Object.keys(pending).length) delete current.viteTokens![themeId.value];
    h.value = { current, past: [], future: [] };
    updates.forEach(activate);
    modal.value = false;
    toast('Updated ' + updates[0].theme!.path);
}
const reviewId = ref('');
const fromExport = ref(false);
const reviewing = computed(() => page.value.nodes.find((n) => n.id === reviewId.value));
const canReview = computed(() => {
    const source = baseLayer.value?.source;
    if (! source || (! source.structure && ! Object.keys(source.nested ?? {}).length)) return false;
    const preview = previewFor(source);
    if (! preview?.writable || ! preview.entry) return false;
    try {
        return !! source.structure || patchEntry(preview.entry, source.nested ?? {}).changes.length > 0;
    } catch {
        return false;
    }
});
const drawnDrafts = computed(() =>
    changeDrafts.value.filter((n) => createdComponents(n.source?.structure).length),
);
const initialReview = ref<string>();
const draftComponent = computed(() =>
    drawnComponents(layer.value?.source?.structure).find((c) => c.path === child.value?.componentPath),
);
function openChanges(id?: string) {
    initialReview.value = id;
    modal.value = 'changes';
}
const reactOnly = computed(() => {
    const files = localCatalog.value?.entries.filter(e => e.type !== 'css') ?? [];
    return files.length > 0 && files.every(file => isReact(file.path));
});
const reactPreview = computed(() =>
    ! changeDrafts.value.length && ! githubDrafts.value.length && ! pendingTheme.value &&
    (layer.value?.source ? isReact(layer.value.source.path) : reactOnly.value && ! layers.value.length),
);
function openVue() {
    if (focus.value) exitFocus();
    if (githubDrafts.value.length && (! changeDrafts.value.length || layer.value?.source?.github)) {
        modal.value = 'github';
        return;
    }
    const active = changeDrafts.value.find(
        (n) => n.id === selected.value || (n.linked && n.linked === layer.value?.linked),
    );
    const draft = active ?? drawnDrafts.value[0];
    if (draft || changeDrafts.value.length) openChanges(draft?.id ?? changeDrafts.value[0].id);
    else if (pendingTheme.value) reviewTheme(pendingTheme.value);
    else modal.value = 'export';
}
function review(id: string) {
    if (createdComponents(node(page.value, id)?.source?.structure).length) {
        const n = node(page.value, id)!;
        return openChanges(
            drawnDrafts.value.find((item) => n.linked && item.linked === n.linked)?.id ?? id,
        );
    }
    reviewId.value = id;
    fromExport.value = modal.value === 'export';
    modal.value = 'review';
}
function applied(preview: Preview, edits: NestedValues) {
    const previous = previewFor(reviewing.value!.source!)!;
    const current = h.value.current;
    rebaseDrafts(
        current,
        reviewId.value,
        edits,
        previous.entry!,
        preview.entry!,
        preview.version,
        previous.version,
    );
    h.value = { current, past: [], future: [] };
    childId.value = '';
    activate(preview);
    modal.value = false;
    toast('Updated ' + preview.source.path);
    void refreshConsumers(preview);
}
async function refreshConsumers(updated: Preview, all = false) {
    const path = updated.source.path.split('/').slice(1).join('/');
    for (const [key, item] of [...previews]) {
        if (
            item === updated ||
            item.source.vite !== updated.source.vite ||
            (! all &&
                ! item.dependencies?.includes(path) &&
                ! item.entry?.sites.some((s) => s.componentPath === path))
        )
            continue;
        try {
            const next = await renderVite(item.source, item.isPage);
            if (previews.get(key) !== item) continue;
            if (next.version !== item.version) throw Error();
            activate(next);
        } catch {
            toast('Saved. Check ' + item.source.path + ' and refresh previews.');
        }
    }
}
const thumbnailFailed = ref(false);
const inlineSlot = shallowRef<{ layer: string; key: string; value: string }>();
const activeText = shallowRef<() => void>();
function startTextEdit(el: Element, source: Instance, target: TextTarget, label: string) {
    const frame = el.closest('[data-layer]')?.querySelector<HTMLIFrameElement>(':scope > iframe');
    const owner = layer.value;
    if (! frame?.contentWindow || ! owner) return;
    activeText.value?.();
    // Remember natural sizing before the first keystroke changes the measured label.
    const id = owner.id;
    const fitted = { ...owner };
    if (target.scope === 'slot') canvas.fitSlot(fitted);
    const sizing = { widthMode: fitted.widthMode, heightMode: fitted.heightMode };
    if (target.scope === 'slot') previewStyle(sizing);
    function finish(value?: string) {
        activeText.value = undefined;
        inlineSlot.value = undefined;
        if (target.scope === 'slot') previewStyle();
        if (! value || node(basePage.value, id)?.source !== source) return;
        try {
            const next = editText(source, target, value);
            if (next !== source) canvas.commitText(id, next, target.scope === 'slot' ? sizing : {});
        } catch (error) {
            toast((error as Error).message);
        }
    }
    function update(value: string) {
        if (target.scope === 'slot') inlineSlot.value = { layer: id, key: target.key, value };
    }
    update(target.value);
    activeText.value = startInlineEdit(frame, target, label, finish, update);
    canvas.point();
}
onBeforeUnmount(() => activeText.value?.());
function doubleClick(e: MouseEvent) {
    if (pan.value || drawing.value || busy.value || e.button !== 0) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const handle = el?.closest<HTMLElement>('.corner')?.dataset.corner;
    if (handle) return canvas.hug(handle);
    if (el?.closest('.template-grip,.board-name')) return;
    const slot = el?.closest<HTMLElement>('[data-slot-name]');
    if (slot && slot.dataset.slotName) {
        const hit = canvas.targetAt(slot, 'deep');
        if (! hit) return;
        const key = slot.dataset.slotName;
        const instance = node(page.value, hit.layer)?.source;
        const entry = instance && previewFor(instance)?.entry;
        const filled = page.value.nodes.some((n) => n.parent === hit.layer && n.slotName === key);
        const initial = slotInitial(entry, key, filled);
        if (initial === undefined || hit.layer.startsWith('definition-')) return;
        pick(hit.layer);
        const source = layer.value?.source;
        if (! source) return;
        const target: TextTarget = {
            scope: 'slot',
            id: hit.layer,
            key,
            initial,
            value: source.slots?.[key] ?? initial,
            x: slot.offsetLeft,
            y: slot.offsetTop,
            w: slot.offsetWidth,
            h: slot.offsetHeight,
            size: Number(slot.dataset.fontSize),
            weight: Number(slot.dataset.fontWeight),
        };
        startTextEdit(slot, source, target, (key === 'default' ? 'Default' : key) + ' slot');
        return;
    }
    const pageSlot = el?.closest<HTMLElement>('[data-page-slot]');
    const hit = canvas.targetAt(el, pageSlot || e.metaKey || e.ctrlKey ? 'deep' : 'deeper');
    if (! hit) return;
    const { layer: id, child: site } = hit;
    if (pageSlot) pick(id, site);
    else if (id !== selected.value || site !== childId.value) return pick(id, site);
    if (! site) return textEdit(id);
    const index = el?.closest<HTMLElement>('[data-text-index]')?.dataset.textIndex;
    const source = layer.value?.source;
    if (index === undefined && child.value?.componentPath && ! focus.value) return void editDefinition();
    if (index === undefined || ! source || ! child.value) return;
    const target = textTarget(
        child.value,
        child.value.texts[Number(index)],
        fields.get(keyFor(source)) ?? [],
    );
    if (! target) return;
    const label = pageSlot
        ? (target.key === '$text' ? 'Default' : target.key.slice(6)) + ' slot'
        : target.scope === 'literal'
          ? 'Text · ' + source.path.split('/').at(- 1)
          : target.scope === 'instance'
            ? target.key + ' · Instance only'
            : child.value.name + ' · ' + target.key;
    if (el) startTextEdit(el, source, target, label);
}
const variantFields = computed(() => {
    const n = layer.value;
    if (! n?.source?.vite || focus.value || multiple.value || ! previewFor(n.source)) return [];
    if (child.value) return child.value.componentPath ? child.value.fields : [];
    return previewFor(n.source)?.isPage ? [] : (fields.get(keyFor(n.source)) ?? []);
});
const variantKey = computed(() => child.value?.componentPath ?? layer.value?.source?.path ?? '');
const availablePresets = computed(() =>
    layer.value?.variations?.[variantKey.value]?.filter((v) =>
        Object.entries(v.values).every(([key, value]) =>
            variantFields.value.some((f) => f.key === key && f.kind === typeof value),
        ),
    ),
);
const extracted = computed(() =>
    layer.value?.source?.structure?.steps.find(
        (s) => s.kind === 'extract' && s.path === child.value?.componentPath,
    ),
);
const extractInfo = computed(() => {
    const source = layer.value?.source;
    const catalog = localCatalog.value;
    const s = site.value;
    if (
        ! source?.vite ||
        catalog?.id !== source.vite ||
        ! s?.element ||
        ! s.tree ||
        ! destinations.value?.parent ||
        focus.value ||
        s.tree.duplicateBlocked ||
        s.slot
    )
        return;
    const folder = projectFolders(catalog.folders, 'component')[0];
    const entry = previewFor(source)?.entry;
    if (! entry || ! folder) return;
    const sites = targets(entry).filter((t) => t.start >= s.start && t.start < s.tree!.end);
    if (sites.some((t) => ! t.element)) return;
    const details = new Set(
        sites.flatMap((t) => (t.element?.text?.kind === 'prop' ? [t.element.text.key] : [])),
    );
    for (const t of sites)
        if (t.element?.text?.kind === 'literal') {
            const stem = /^h[1-6]$/.test(t.name) ? 'title' : t.name === 'p' ? 'description' : 'label';
            let key = stem;
            for (let i = 2; details.has(key); i ++) key = stem + i;
            details.add(key);
        }
    const paths = [
        ...catalog.entries.map((e) => e.path.slice(catalog.name.length + 1)),
        ...page.value.nodes.flatMap((n) => createdComponents(n.source?.structure).map((c) => c.path)),
    ];
    const name = creationName(
        (s.element.text?.kind === 'prop'
            ? layer.value!.name + ' ' + s.element.text.key
            : child.value?.element?.label?.slice(0, 30)) || layer.value!.name + ' ' + s.name,
        folder,
        paths,
    );
    const edits = Object.fromEntries(
        Object.entries(source.nested ?? {}).filter(([id]) => sites.some((t) => t.id === id)),
    );
    return { folder, name, details: [...details], edits, id: s.id };
});
function extract(name: string) {
    const info = extractInfo.value;
    if (! info) return;
    modal.value = false;
    void run({
        kind: 'extract',
        path: info.folder + '/' + name + '.vue',
        edits: info.edits,
        id: info.id,
    });
}
function saveVariants(variants: Variant[]) {
    modal.value = false;
    change((d) => {
        const current = node(d, selected.value)!;
        for (const n of d.nodes)
            if (n === current || (current.linked && current.linked === n.linked)) {
                n.variations = {
                    ...n.variations,
                    [variantKey.value]: JSON.parse(JSON.stringify(variants)),
                };
            }
    });
}
async function promote(v: Variant) {
    modal.value = false;
    if (child.value) {
        await editDefinition();
        if (! focus.value?.saved) return;
    }
    await run({ kind: 'defaults', id: 'defaults', changes: v.values });
    if (failure.value) toast(failure.value.slice(0, 180));
    else toast('Shared defaults updated in draft. Explicit props stay unchanged.');
}
const layerTree = ref<InstanceType<typeof LayerTree>>();
const {
    menu,
    actions,
    palette,
    context: showContext,
    loading: commandLoading,
} = useCommands(canvas, {
    blocked: () => busy.value || opening.value || indexing.value || !! drag.value || !! activeText.value,
    rename: () => {
        openTab('Design');
        void nextTick(() => layerTree.value?.renameActive());
    },
    editDefinition,
    duplicateChild,
    scope: () => activeScope.value,
    adjacent: () => destinations.value,
    reorder: (kind) => {
        if (site.value) void run({ kind, id: site.value.id });
    },
    canExplore: () => !! variantFields.value.length,
    explore: () => (modal.value = 'variants'),
    canExtract: () => !! extractInfo.value,
    extract: () => (modal.value = 'extract'),
    canWrap: () => !! site.value && !! destinations.value?.parent,
    wrapChild: (flex) => {
        if (site.value) void run({ kind: 'wrap', id: site.value.id, layout: flex ? 'flex' : undefined });
    },
    tab: (name, filter = '') => {
        if (name === 'Theme') tokenFilter.value = filter;
        if (name === 'Components') componentFilter.value = filter;
        openTab(name);
    },
    vue: openVue,
    toggleTheme: toggleAppearance,
    insert: insertVue,
});
// Keep the sidebar in sync without sending props back into the live DOM and losing the caret.
const sidebarPage = computed(() => {
    const draft = inlineSlot.value;
    if (! draft) return page.value;
    return {
        ...page.value,
        nodes: page.value.nodes.map((n) => {
            if (n.id !== draft.layer || ! n.source) return n;
            return {
                ...n,
                source: { ...n.source, slots: { ...n.source.slots, [draft.key]: draft.value } },
            };
        }),
    };
});
const inspectorLayer = computed(() =>
    node(inlineSlot.value ? sidebarPage.value : canvas.documentPage.value, selected.value),
);
const trail = computed(() =>
    canvas.currentPath.value.map((item) => {
        const c = item.child && childViews.get(item.layer)?.find((v) => v.id === item.child);
        const n = node(page.value, item.layer);
        return {
            ...item,
            name: c ? c.name : (n?.name ?? ''),
            component: c ? !! c.componentPath : !! n?.source,
        };
    }),
);
const quickText = computed(() => {
    const n = inspectorLayer.value;
    if (n?.kind === 'text') return textStyle(n);
    const el = child.value?.element;
    if (n?.source && el && (el.label || child.value?.texts.length)) return el.style;
        return undefined;
});
const quickBounds = computed(() => {
    const b = box.value,
        c = child.value;
    if (! b || ! quickText.value) return;
    const x = tx.value + (b.x + (c?.x ?? 0)) * scale.value,
        y = ty.value + (b.y + (c?.y ?? 0)) * scale.value,
        w = (c?.w ?? b.w) * scale.value,
        h = (c?.h ?? b.h) * scale.value;
    if (
        x + w < 0 ||
        y + h < 0 ||
        x > (stage.value?.clientWidth ?? 0) ||
        y > (stage.value?.clientHeight ?? 0)
    )
        return;
    const root = node(page.value, canvas.currentPath.value[0]?.layer ?? null);
    const frameTop = root?.kind === 'frame' ? ty.value + root.y * scale.value : undefined;
    return { x, y, w, h, frameTop };
});
function formatText(key: TypeKey, value?: string, live = false) {
    const n = inspectorLayer.value;
    if (! n || ! value) return previewStyle();
    const weight = child.value?.element?.utilities?.find(
        (f) => (f.breakpoint ?? '') === activeScope.value && f.property === 'font-weight',
    );
    const css = n.source?.nested?.[childId.value];
    const utility =
        (activeScope.value ? activeScope.value + ':' : '') +
        (value === '700' ? 'font-bold' : 'font-normal');
    const useClass =
        key === 'font-weight' &&
        weight &&
        ! weight.shadowed &&
        css?.[key] === undefined &&
        weight.choices.includes(utility);
    const changes = n.source
        ? {
              source: editInstance(
                  n.source,
                  childId.value,
                  useClass
                      ? { [weight.key]: utility === weight.current ? undefined : utility }
                      : { [key]: value },
              ),
          }
        : typePatch(key, value);
    if (live) previewStyle(changes);
    else {
        previewStyle();
        patch(changes);
    }
}
const editScope = computed(() => {
    if (focus.value)
        return {
            name: 'Shared component',
            file: focus.value.path.split('/').at(- 1),
            hint: 'Edits update every use in this draft.',
            shared: true,
        };
    const source = layer.value?.source;
    if (! source || multiple.value) return;
    const file = source.path.split('/').at(- 1);
    if (isReact(source.path)) return { name: 'React preview', file, hint: t('reactPreview') };
    if (! child.value)
        return {
            name: layer.value?.linked ? 'Linked instance' : 'Canvas instance',
            file,
            hint: layer.value?.linked
                ? 'Props apply across these sizes.'
                : 'Props affect this preview only.',
        };
    if (child.value.componentPath)
        return {
            name: 'Component instance',
            file: child.value.name,
            hint: 'Props change this usage in ' + file + '.',
        };
    return { name: 'Template draft', file, hint: 'Review changes in Vue before applying.' };
});

const { t } = useI18n();
const projectActions = computed(() => {
    const items: DropdownItem[] = [];
    const project = localCatalog.value;
    if (project?.interrupted)
        items.push({
            label: t('recoverFileUpdates'), icon: Redo2,
            action: () => { modal.value = 'create'; },
        });
    else if (! reactOnly.value || project?.pending)
        items.push({
            label: project?.pending ? t('recoverNewFiles') : indexing.value ? t('readingProject') : t('newVueFiles'),
            icon: project?.pending ? Redo2 : FilePlus2,
            disabled: indexing.value || busy.value, action: () => newFiles(),
        });
    if (changeDrafts.value.length)
        items.push({
            label: t('projectChanges'), icon: Files, count: changeDrafts.value.length,
            disabled: busy.value, action: () => openChanges(),
        });
    if (githubDrafts.value.length)
        items.push({
            label: t('githubReview'), icon: Files, count: githubDrafts.value.length,
            disabled: busy.value, action: () => { modal.value = 'github'; },
        });
    if (savedConflicts.value.length)
        items.push({
            label: t('savedConflicts'), icon: Archive, count: savedConflicts.value.length,
            disabled: busy.value, action: () => { modal.value = 'archive'; },
        });
    if (restoreFailures.size)
        items.push({
            label: t('retryPreviews'), icon: Redo2, disabled: !! restoring.size, action: retryPreviews,
        });
    return items;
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
          {{ managedFile.error.value }} <ToolButton @click="managedFile.retry">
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
            :managed="!!managedFile"
            :can-clear="canClear"
            :index="canvases"
            :current="activeCanvas"
            :manage="manageCanvas"
            :disabled="busy || indexing || opening || !!drag"
          />
        </template>
        <template v-if="tab === 'Components'">
          <ControlGroup
            v-if="browserCatalog"
            class="browser-search"
          >
            <Search /><InputControl
              v-model="componentFilter"
              variant="bare"
              type="search"
              :aria-label="$t('findAComponentOrPage')"
              :placeholder="$t('findAComponentOrPage')"
            />
          </ControlGroup>
          <template v-if="draftsOnCanvas.length && !focus && !componentFilter">
            <h4>{{ $t('draftComponents') }}</h4>
            <ToolButton
              v-for="d in draftsOnCanvas"
              :key="d.project + d.path"
              variant="item"
              class="component-grip"
              :aria-label="'Insert ' + d.path.split('/').at(-1)?.slice(0, -4) + ' draft'"
              :disabled="busy || localCatalog?.id !== d.project"
              @pointerdown.prevent="
                insertComponent(
                  {
                    vite: d.project,
                    path: localCatalog!.name + '/' + d.path,
                    values: {},
                  },
                  $event,
                  d.frame,
                )
              "
              @click="
                !$event.detail &&
                  insertComponent(
                    {
                      vite: d.project,
                      path: localCatalog!.name + '/' + d.path,
                      values: {},
                    },
                    undefined,
                    d.frame,
                  )
              "
            >
              <Diamond class="pink" />{{ d.path.split('/').at(-1)?.slice(0, -4)
              }}<Plus class="ml-auto" />
            </ToolButton>
          </template>
          <template v-if="!browserCatalog">
            <h4>{{ $t('components') }}</h4>
            <ToolButton
              variant="item"
              draggable="true"
              @dragstart="$event.dataTransfer?.setData('text/plain', 'PlaceCard')"
              @click="addCentered('card')"
            >
              <img
                v-if="!thumbnailFailed"
                class="thumb"
                :src="photoUrl(defaultCardPhoto)"
                alt=""
                @error="thumbnailFailed = true"
              ><Diamond
                v-if="! (!thumbnailFailed)"
                class="pink"
              />{{ $t('placeCard') }}<Plus class="ml-auto" />
            </ToolButton>
            <ToolButton
              variant="item"
              @click="library = true"
            >
              <Diamond class="pink" />{{ $t('insertFromVueProject') }}
            </ToolButton>
          </template>
          <ProjectEntries
            v-if="! (!browserCatalog)"
            :key="browserCatalog.id"
            :catalog="browserCatalog"
            :filter="componentFilter"
            :placement="placement"
            :busy="busy || opening || library || !!modal"
            :focused="!!focus"
            @place="insertComponent"
            @insert="insertVue"
          />
          <template v-if="previews.size && !componentFilter">
            <h4>{{ $t('activePreviews') }}</h4>
            <ToolButton
              v-for="[key, preview] in previews"
              :key="key"
              variant="item"
              :tooltip="preview.source.path"
              draggable="true"
              @dragstart="
                $event.dataTransfer?.setData('application/x-playground-vue', key)
              "
              @click="insertVue(preview.source, preview.isPage)"
            >
              <component
                :is="preview.isPage ? File : Diamond"
                class="pink"
              />
              <span class="truncate">{{
                preview.source.path.split('/').at(-1)
              }}</span><Plus class="ml-auto" />
            </ToolButton>
          </template>
        </template>
        <template v-if="tab === 'Theme'">
          <ControlGroup class="browser-search">
            <Search /><InputControl
              v-model="tokenFilter"
              variant="bare"
              type="search"
              :aria-label="$t('filterTokens')"
              :placeholder="$t('findAToken')"
            />
          </ControlGroup>
          <ProjectColors
            :filter="tokenFilter"
            :page="h.current"
            @color="setProjectColor"
            @review="reviewTheme"
          />
          <template
            v-if="
              page.metrics &&
                Object.keys(page.metrics).some((k) =>
                  k.includes(tokenFilter.toLowerCase().trim()),
                )
            "
          >
            <h4>{{ $t('canvasSizes') }}</h4>
            <label
              v-for="[name, value] in Object.entries(page.metrics).filter(([k]) =>
                k.includes(tokenFilter.toLowerCase().trim()),
              )"
              :key="name"
              class="row px-2"
            >
              <span class="truncate grow">{{ name }}</span>
              <InputControl
                style="width: 60px"
                type="number"
                step="any"
                :min="name.startsWith('text-') || name.startsWith('leading-') ? 1 : 0"
                max="9999"
                :aria-label="'Token ' + name"
                :value="value"
                @change="changeMetric(name, $event)"
              />
              <span class="muted">{{ $t('px') }}</span>
            </label>
          </template>
          <h4 v-if="visibleTokens.length">
            {{ $t('canvasTokens') }}
          </h4>
          <label
            v-for="[key, value] in visibleTokens"
            :key="key"
            class="row px-2"
          >
            <InputControl
              variant="bare"
              type="color"
              :value="value"
              @change="setToken(key, $event)"
            /><span
              class="truncate"
            >{{ key }}</span><span class="muted ml-auto">{{ value }}</span>
          </label>
        </template>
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
        @move-template="
          (target, steps) => {
            if (!busy) {
              pick(target.layer, target.child)
              run(steps)
            }
          }
        "
        @toggle-layer="toggleLayer"
        @pick="
          (id, child) => {
            activeSlot = ''
            pick(id, child)
          }
        "
        @edit="editDefinition"
        @hover="treeHover = $event"
      />
    </aside>
    <Toolbar
      vertical
      :aria-label="$t('drawingTools')"
    >
      <ToolButton
        v-if="!left"
        variant="icon"
        :tooltip="$t('openDesignPanel')"
        @click="openTab('Design')"
      >
        <PanelLeft />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('selectV')"
        :active="!drawing && !pan"
        @click="tool()"
      >
        <MousePointer2 />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('panHOrSpace')"
        :active="pan"
        @click="hand = true"
      >
        <Hand />
      </ToolButton>
      <hr>
      <ToolButton
        v-for="kind in options"
        :key="kind"
        variant="icon"
        :tooltip="names[kind] + ' (' + shortcuts[kind] + ')'"
        :active="drawing === kind && !pan"
        @click="tool(kind)"
      >
        <component :is="icons[kind]" />
      </ToolButton>
      <hr>
      <ToolButton
        variant="icon"
        :tooltip="'Search commands (' + shortcut('⌘K') + ')'"
        :aria-label="$t('commandPalette')"
        @click="palette"
      >
        <Search />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('components')"
        @click="openTab('Components')"
      >
        <ComponentIcon />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('theme')"
        @click="openTab('Theme')"
      >
        <Palette />
      </ToolButton>
      <ToolButton
        variant="icon"
        class="mt-auto"
        :tooltip="light ? 'Use dark appearance' : 'Use light appearance'"
        @click="toggleAppearance"
      >
        <Moon v-if="light" /><Sun v-if="! (light)" />
      </ToolButton>
    </Toolbar>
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
          v-for="n in frameName"
          v-show="!frameDrop || n.id !== selected"
          :key="n.id"
          class="board-name row"
          :inert="!!n.locked"
          :style="{
            left: n.x + 'px',
            bottom: 'auto',
            top: 'calc(' + n.y + 'px - 26px / var(--z))',
          }"
          :data-layer="n.id"
        >
          <template v-if="n.linked">
            <component :is="n.w >= 1024 ? Monitor : n.w >= 600 ? Tablet : Smartphone" />
            <span v-if="n.w * scale > 146">{{ viewports.find((v) => v.w === n.w)?.label ?? n.name }} {{ $t('dot') }} </span>{{ n.w }} {{ $t('px') }}
            <span
              v-if="horizontalOverflow.has(n.id)"
              class="clip-warning"
            >{{ $t('overflow') }}</span>
          </template>
          <template v-if="! (n.linked)">
            <component :is="icons[n.kind]" />{{ n.name }}
          </template>
        </div>
        <CanvasLayer
          v-for="n in children(page, null).filter((n) => !n.hidden)"
          :key="n.id"
          :layer="n"
          :preview-order="previewOrder"
          :text-edit="editing ? { id: editing, finish: finishText } : undefined"
          :class="{ 'frame-ghost': frameDrop && selected === n.id }"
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
          <span v-if="! (destinations?.parent && !pan && !drawing)">{{ child.name }}</span>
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
          v-if="! (box && child && !activeText) && (box && !multiple && !editing && !activeText && !frameDrop)"
          class="selection"
          :class="{ blue: box.kind !== 'card' && !box.source }"
          :style="{
            left: box.x + 'px',
            top: box.y + 'px',
            width: box.w + 'px',
            height: box.h + 'px',
          }"
        >
          <div
            v-for="c in ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw']"
            :key="c"
            :class="{ edge: c.length === 1, vertical: c === 'w' || c === 'e' }"
            class="corner"
            :data-corner="c"
            :title="
              canvas.supportsHug(box, c)
                ? 'Double-click to ' +
                  (box.kind === 'frame' && box.layout === 'free'
                    ? 'fit children'
                    : 'hug contents')
                : undefined
            "
            :style="{
              left: c.includes('w') ? '0' : c.includes('e') ? '100%' : '50%',
              top: c.includes('n') ? '0' : c.includes('s') ? '100%' : '50%',
              cursor: c + '-resize',
            }"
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
              <template v-if="! (!canvas.resizing.value && canvas.sizeModes(axis).length > 1)">{{ Math.round(box[axis] * 10) / 10 }}</template>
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
          :data-direction="
            marker.w === 0 ? 'vertical' : marker.h === 0 ? 'horizontal' : 'inside'
          "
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
          }}{{
            drag.target
              ? drag.target.placement + ' ' + drag.target.name
              : canvasTarget
                ? 'Inside ' + canvasTarget.name
                : 'No drop here'
          }}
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
        <template v-if="! (frameDrop.target)">
          {{ $t('moveOverASupportedPageLayer') }}
        </template>
      </div>
      <nav
        v-if="focus"
        class="component-path"
        :aria-label="$t('componentPath')"
      >
        <ToolButton @click="exitFocus">
          {{ activeParent?.name }}
        </ToolButton><span> / </span>
        <b :title="$t('sharedChangesUpdateThisComponentAcrossTheCanvas')"><Diamond />{{ focus.name }} <small>{{ $t('shared') }}</small></b>
        <ToolButton
          :tooltip="$t('returnToPageEscape')"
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
        @preview="(key, v) => formatText(key, v, true)"
      />
      <Toolbar :aria-label="$t('canvasControls')">
        <ToolButton
          variant="icon"
          :tooltip="$t('undo')"
          :disabled="!h.past.length"
          @click="undo(-1)"
        >
          <Undo2 />
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('redo')"
          :disabled="!h.future.length"
          @click="undo(1)"
        >
          <Redo2 />
        </ToolButton><i />
        <ToolButton
          variant="icon"
          :tooltip="$t('zoomOut')"
          @click="zoom(0.83)"
        >
          <Minus />
        </ToolButton>
        <ToolButton
          class="w-14"
          :tooltip="$t('fit')"
          @click="fit"
        >
          {{ Math.round(scale * 100) }}%
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('zoomIn')"
          @click="zoom(1.2)"
        >
          <Plus />
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('fitAll1')"
          @click="fit"
        >
          <Maximize />
        </ToolButton>
      </Toolbar>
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
      :definitions="h.current.definitions"
      :folder="extractInfo?.folder ?? ''"
      :suggestion="extractInfo?.name ?? ''"
      :details="extractInfo?.details ?? []"
      :presets="availablePresets"
      :can-promote="!draftComponent && !extracted"
      @close="modal = false"
      @extract="extract"
      @promote="promote"
      @save="saveVariants"
      @use="
        (v) => {
          modal = false
          patch({ source: editInstance(layer!.source!, child?.id, v.values) })
        }
      "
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
      <header class="row justify-between">
        <div class="row min-w-0">
          <Layers /><span
            class="truncate"
            :title="activeCanvas.name"
          >{{
            activeCanvas.name
          }}</span>
        </div>
        <div class="row">
          <span
            v-if="commandLoading || (busy && !child)"
            class="muted"
          >{{ $t('building') }}</span>
          <ToolButton
            v-if="
              !multiple &&
                !focus &&
                canReview &&
                !createdComponents(layer?.source?.structure).length
            "
            :disabled="busy"
            @click="review(selected)"
          >
            {{ $t('review') }}
          </ToolButton>
          <ToolButton
            variant="primary"
            :disabled="reactPreview || (!layers.length && !changeDrafts.length && !pendingTheme) || busy"
            :tooltip="
              reactPreview ? $t('reactPreview') : changeDrafts.length || githubDrafts.length || pendingTheme ? 'Review project changes' : 'Export Vue'
            "
            @click="openVue"
          >
            <Code2 />{{ reactPreview ? 'React' : $t('vue2') }}<span
              v-if="changeDrafts.length || githubDrafts.length || pendingTheme"
              class="draft-dot"
              aria-hidden="true"
            />
          </ToolButton>
          <InspectorToggle
            open
            @click="showInspector"
          />
        </div>
      </header>
      <section
        v-if="editScope"
        class="edit-scope"
        :class="{ shared: editScope.shared }"
      >
        <details
          :key="editScope.name"
          class="scope-details"
        >
          <summary class="row">
            <component
              :is="editScope.shared ? ComponentIcon : child?.element ? Code2 : Diamond"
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
        <ToolButton
          v-if="extractInfo"
          variant="item"
          :aria-label="$t('createComponent')"
          :disabled="busy"
          @click="modal = 'extract'"
        >
          <ComponentIcon />{{ $t('createComponent') }}
          <span class="ml-auto muted">{{ shortcut('⌘⌥K') }}</span>
        </ToolButton>
        <ToolButton
          v-if="variantFields.length"
          variant="item"
          :aria-label="$t('exploreVariants')"
          :disabled="busy"
          @click="modal = 'variants'"
        >
          <ComponentIcon />{{ $t('exploreVariants') }}<span
            v-if="availablePresets?.length"
            class="ml-auto muted"
          >{{ availablePresets.length }}</span>
        </ToolButton>
      </section>
      <section
        v-if="
          !multiple &&
            layer?.source?.vite &&
            !isReact(layer.source.path) &&
            localCatalog?.id === layer.source.vite &&
            previewFor(layer.source)?.isPage === false
        "
      >
        <ToolButton
          variant="item"
          :disabled="busy"
          @click="modal = 'impact'"
        >
          <Workflow />{{ $t('checkImpact') }}
        </ToolButton>
      </section>
      <section
        v-if="!multiple && layer?.source && !layer.parent && (layer.linked || !child)"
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
              v-for="n in peers"
              :key="n.id"
              :disabled="busy"
              :aria-pressed="n.id === selected"
              @click="switchView(n.id)"
            >
              <component
                :is="n.w >= 1024 ? Monitor : n.w >= 600 ? Tablet : Smartphone"
              />{{ n.w }}
            </ToolButton>
          </SegmentedControl>
        </template>
        <SwapPicker
          v-if="
            !child &&
              !focus &&
              previewFor(layer.source)?.isPage === false &&
              !layer.source.structure &&
              !Object.keys(layer.source.nested ?? {}).length
          "
          :layer="layer"
          :source="layer.source"
          @swap="
            (source) => patch({ source, name: source.path.split('/').at(-1)!.slice(0, -4) })
          "
        />
        <ToolButton
          v-if="!child && previews.has(keyFor(layer.source))"
          variant="item"
          :disabled="busy"
          @click="modal = 'compare'"
        >
          <Columns2 />{{ $t('compareDrafts') }}
        </ToolButton>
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
            layers.some((n) => !n.parent && n.source?.vite && previewFor(n.source)?.isPage)
        "
      >
        <span
          class="row muted"
          :title="$t('dragTheFrameOntoAPageToUse')"
        ><Diamond />{{ $t('dragOntoAPageToInsert') }}</span>
      </section>
      <MultiProperties
        v-if="multiple"
        :count="selection.length"
        @align="align"
        @duplicate="duplicate"
        @remove="remove"
      />
      <template v-if="! (multiple) && (layer?.source && child)">
        <section>
          <div class="row context-actions">
            <ToolButton
              class="min-w-0"
              :tooltip="'Back to ' + layer.name"
              @click="pick(layer.id)"
            >
              <ChevronLeft /><span class="truncate">{{ layer.name }}</span>
            </ToolButton>
            <span class="grow" />
            <SwapPicker
              v-if="
                site?.componentPath &&
                  site.componentEnd &&
                  !focus &&
                  !busy &&
                  !draftComponent &&
                  !extracted
              "
              :key="child.id"
              :site="site"
              :layer="layer"
              :source="layer.source"
              :colors="
                layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined
              "
              @swap="structureChanged"
            />
            <ToolButton
              v-if="child.componentPath && !focus && !extracted"
              :disabled="opening"
              :tooltip="$t('editInPlace')"
              @click="editDefinition"
            >
              <Diamond />{{ $t('editInPlace') }}
            </ToolButton>
            <ToolButton
              v-if="child.componentPath && !draftComponent && !focus && !extracted"
              variant="icon"
              :disabled="opening"
              :tooltip="'Open ' + child.name + '.vue'"
              @click="openComponent"
            >
              <ArrowUpRight />
            </ToolButton>
            <ToolButton
              v-if="currentAnchor && !focus"
              variant="icon"
              :disabled="indexing || busy"
              :tooltip="$t('newComponentHere')"
              @click="newFiles(true)"
            >
              <FilePlus2 />
            </ToolButton>
          </div>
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
      <section v-if="! (multiple) && ! (layer?.source && child) && (focus?.saved && layer)">
        <ToolButton
          v-if="layer.source && previewFor(layer.source)?.entry?.elements[0]"
          variant="item"
          @click="pick(layer.id, previewFor(layer.source!)!.entry!.elements[0].id)"
        >
          <Layers />{{ $t('selectRootLayer') }}
        </ToolButton>
      </section>
      <Properties
        v-if="! (multiple) && ! (layer?.source && child) && ! (focus?.saved && layer) && (layer)"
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
      <template v-if="! (multiple) && ! (layer?.source && child) && ! (focus?.saved && layer) && ! (layer)">
        <section>
          <div class="row justify-between">
            <h4>{{ $t('canvas2') }}</h4>
            <span class="muted">{{ layers.length }} {{ layers.length === 1 ? 'layer' : 'layers' }}</span>
          </div>
          <div
            v-if="localCatalog"
            class="row"
          >
            <FolderOpen /><span class="truncate">{{ localCatalog.name }}</span><span class="muted ml-auto">{{
              localCatalog.writable ? 'Local Vite' : 'Read only'
            }}</span>
          </div>
        </section>
        <section class="tool-guide">
          <h4>{{ $t('insert') }}</h4>
          <ToolButton
            v-for="kind in options"
            :key="kind"
            variant="item"
            @click="addCentered(kind)"
          >
            <component :is="icons[kind]" />{{ names[kind]
            }}<kbd class="ml-auto">{{ shortcuts[kind] }}</kbd>
          </ToolButton>
          <ToolButton
            variant="item"
            @click="addCentered('card')"
          >
            <Diamond class="pink" />{{ $t('placeCard') }}<Plus class="ml-auto" />
          </ToolButton>
        </section>
        <section>
          <h4>{{ $t('shortcuts') }}</h4>
          <div
            v-for="(key, name) in {
              Pan: 'Space',
              Select: 'V',
              'Select multiple': 'Shift + click',
              'Measure gaps': 'Option / Alt',
              'Ignore snapping': '⌘ / Ctrl',
              Commands: shortcut('⌘K'),
              Group: shortcut('⌘G'),
              'Frame selection': shortcut('⇧F'),
              'Wrap in flex': shortcut('⇧A'),
              'Rename layer': 'F2',
              Duplicate: '⌘ D',
              'Next / previous sibling': shortcut('Tab / ⇧Tab'),
              'Fit all': '1',
            }"
            :key="key"
            class="row justify-between muted"
          >
            {{ name }}<kbd>{{ key }}</kbd>
          </div>
        </section>
      </template>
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
      v-if="! (modal === 'create' && localCatalog?.interrupted) && (modal === 'create' && localCatalog)"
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
      playground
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
      :page="page"
      @applied="applied"
      @close="modal = fromExport ? 'export' : false"
    />
    <ExportDialog
      v-if="modal === 'export'"
      :canvas-name="activeCanvas.name"
      :active="selected"
      :page="basePage"
      :frame="baseLayer?.kind === 'frame' ? baseLayer : undefined"
      @review="review"
      @close="modal = false"
    />
  </div>
</template>
<style>
.scope-details summary {
    cursor: pointer;
    list-style: none;
    min-height: 22px;
}
.scope-details summary::-webkit-details-marker {
    display: none;
}
.scope-details .disclosure {
    transform: rotate(-90deg);
    height: 12px;
    width: 12px;
}
.scope-details[open] .disclosure {
    transform: rotate(90deg);
}
.scope-note {
    color: var(--subtle-ui);
    padding: 6px 0;
    line-height: 1.55;
}
.scope-note code {
    display: block;
    font-size: 10px;
    overflow-wrap: anywhere;
}
.studio .right .edit-scope .item {
    color: var(--ink-ui);
    padding: 3px 6px;
    background: var(--surface);
}
.studio .right .edit-scope .item:hover {
    background: var(--active);
}
.studio .right .edit-scope.shared {
    border-left: 2px solid var(--component-ui);
}
.studio .right .edit-scope {
    --scope: var(--signal);
    color: var(--scope);
    background: color-mix(in srgb, var(--scope) 7%, var(--chrome));
    gap: 4px;
    font-size: 11.5px;
}
.edit-scope strong {
    font-weight: 550;
    white-space: nowrap;
}
.edit-scope .truncate {
    font-size: 11px;
}
.studio .right .edit-scope.shared {
    --scope: var(--component-ui);
}
.focus-backdrop {
    pointer-events: none;
    opacity: 0.22;
    filter: grayscale(0.45);
}
.component-path {
    position: absolute;
    z-index: 7;
    display: flex;
    align-items: center;
    gap: 8px;
    top: 14px;
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 7px;
    background: white;
    border-radius: 10px;
    box-shadow:
        0 2px 8px #0001,
        0 0 0 1px #0002;
    white-space: nowrap;
}
.component-path b {
    display: flex;
    align-items: center;
    gap: 5px;
    font-weight: 600;
    color: #a52a69;
}
.component-path button:last-child {
    border-left: 1px solid var(--edge);
    margin-left: 6px;
    padding-left: 12px;
}
.draft-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #ff84c3;
}
.linked-outline {
    outline-style: dashed;
    opacity: 0.72;
}
.view-tabs {
    display: flex;
    gap: 3px;
    margin: 6px 0;
}
.view-tabs button {
    flex: 1;
}
.view-tabs [aria-pressed='true'] {
    background: white;
    box-shadow: 0 1px 3px #0002;
}
.clip-warning {
    color: #8e5410;
}

.veil.placing {
    opacity: 0;
    pointer-events: none;
}
.component-grip {
    cursor: grab;
    touch-action: none;
}
.component-grip:active {
    cursor: grabbing;
}
.page-link,
.rail-link {
    display: inline-flex;
    align-items: center;
    cursor: pointer;
    border-radius: 6px;
    min-height: 28px;
}
.page-link:hover,
.rail-link:hover {
    background: #0000000a;
}
.rail-link {
    justify-content: center;
    width: 34px;
    height: 34px;
}
.free-canvas {
    container-type: inline-size;
}
.free-canvas .world {
    display: block;
    width: 0;
    height: 0;
}
.free-canvas .corner:not(.edge) {
    border-radius: 2px;
}
.free-canvas .corner:not(.edge)::before {
    content: '';
    position: absolute;
    inset: -3px;
}
.free-canvas .corner:not(.edge):hover {
    box-shadow: 0 0 0 2px var(--blue);
}
.free-canvas .corner.edge {
    background: transparent;
    border: none;
    transform: translate(-50%, -50%);
    width: max(0px, calc(100% - 10px / var(--z)));
    height: calc(8px / var(--z));
}
.free-canvas .corner.edge.vertical {
    height: max(0px, calc(100% - 10px / var(--z)));
    width: calc(8px / var(--z));
}
.selection .size-chip:has(button) {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    padding: 1px;
    gap: 2px;
}
.size-chip button {
    min-height: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 3px;
}
.size-chip button:hover,
.size-chip button:focus-visible {
    background: #0003;
}
.size-chip:is(:hover, :focus-within) button::before {
    content: attr(data-mode) ' ';
    text-transform: capitalize;
    font: 500 11px system-ui;
}
.free-canvas .selection.blue {
    --pink: var(--blue);
}
.selection .template-grip {
    display: flex;
    align-items: center;
    gap: 2px;
    pointer-events: auto;
    cursor: grab;
    padding: 4px 7px 4px 3px;
}
.template-grip svg {
    width: 14px;
    height: 14px;
}
.free-canvas.dragging,
.free-canvas.dragging * {
    cursor: grabbing;
}
.free-canvas.dragging .site {
    outline: none;
}
.frame-ghost {
    opacity: 0.28 !important;
    z-index: 2;
    pointer-events: none;
}
.template-hint.frame-hint {
    transform: none;
    left: clamp(10px, calc(var(--pointer-x) + 14px), 100% - 310px);
    top: clamp(10px, calc(var(--pointer-y) + 14px), 100% - 74px);
    width: max-content;
    max-width: min(300px, 100% - 20px);
    white-space: normal;
    overflow-wrap: anywhere;
}
.template-marker,
.template-hint {
    position: absolute;
    pointer-events: none;
    z-index: 3;
}
.template-marker {
    background: var(--blue);
    min-height: calc(3px / var(--z));
    min-width: calc(3px / var(--z));
    border-radius: calc(3px / var(--z));
}
.template-marker:not(.inside)::before,
.template-marker:not(.inside)::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 0;
    transform: translate(-50%, -50%);
    width: calc(7px / var(--z));
    height: calc(7px / var(--z));
    border-radius: 50%;
    background: var(--blue);
    outline: calc(1px / var(--z)) solid var(--chrome);
}
.template-marker:not(.inside)::after {
    left: 100%;
}
.template-marker[data-direction='vertical']::before,
.template-marker[data-direction='vertical']::after {
    left: 50%;
    top: 0;
}
.template-marker[data-direction='vertical']::after {
    top: 100%;
}
.template-marker.inside {
    background: color-mix(in srgb, var(--blue) 12%, transparent);
    outline: calc(2px / var(--z)) solid var(--blue);
}
.template-hint {
    transform-origin: top left;
    transform: scale(calc(1 / var(--z))) translate(14px, 14px);
    padding: 5px 9px;
    background: var(--blue);
    color: white;
    font-weight: 500;
    border-radius: 5px;
    box-shadow: 0 2px 6px #0002;
    white-space: nowrap;
}
.template-hint::first-letter {
    text-transform: uppercase;
}
.template-hint.invalid {
    background: #49494c;
}
.free-canvas.draw {
    cursor: crosshair;
}
.item.pointed:not(.chosen):not(.selected) {
    background: #0000000a;
}
.free-canvas:not(.pan):not(.draw) .board-name {
    cursor: move;
}
.hover-hint {
    position: absolute;
    pointer-events: none;
    transform-origin: top left;
    transform: scale(calc(1 / var(--z))) translateY(calc(-100% - 5px));
    font: 500 11px system-ui;
    background: var(--blue);
    color: white;
    border-radius: 4px;
    white-space: nowrap;
    padding: 2px 6px;
}
.file-error {
    padding: 10px;
    color: #ea785f;
    line-height: 1.55;
}
.free-canvas .hover-layer {
    outline: calc(1.5px / var(--z)) solid var(--blue);
}
.direct-text {
    display: block;
    min-width: 1px;
    min-height: 1em;
    outline: none;
    cursor: text;
    white-space: pre-wrap;
    user-select: text;
    -webkit-user-select: text;
    caret-color: currentColor;
}
.blank-tools {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex-wrap: wrap;
    align-content: center;
    pointer-events: none;
}
.blank-tools button {
    border: 1px solid #0001;
    background: #ffffffc9;
    box-shadow: 0 1px 3px #0001;
    padding: 0 12px;
    min-height: 36px;
    border-radius: 8px;
    pointer-events: auto;
}
.blank-tools button:hover {
    background: white;
}
.blank-tools svg {
    width: 16px;
    height: 16px;
}
.tool-guide {
    gap: 4px;
    padding: 12px 10px;
}
.tool-guide h4 {
    padding-left: 8px;
}
kbd {
    font: 11px system-ui;
    color: #757575;
    padding: 1px 5px;
    border-radius: 4px;
    background: #0000000a;
}
.canvas-copy {
    resize: vertical;
    min-height: 69px;
    padding: 6px 8px;
    user-select: text;
}
.photo-choice {
    height: 44px;
    padding: 2px;
}
.photo-choice.chosen {
    outline: 2px solid #5194fa;
}
.photo-choice img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 5px;
}
.vue-source {
    background: #f6f7f7;
    border: 1px solid #eee;
    padding: 14px;
    overflow: auto;
    max-height: 52vh;
    user-select: text;
    margin: 15px 0;
    font:
        12px/1.6 ui-monospace,
        monospace;
}
.overflow-notice button {
    background: white;
    border: 1px solid var(--edge);
}
.overflow-notice button:hover {
    background: #e8e8ea;
}
</style>
