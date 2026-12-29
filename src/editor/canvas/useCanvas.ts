import {
    computed,
    type ComputedRef,
    inject,
    onUnmounted,
    type Ref,
    ref,
    useTemplateRef,
    watch,
} from 'vue';
import { useI18n } from 'vue-i18n';

import { canvasSnapshot } from '../../core/canvasFiles';
import { componentHeight } from '../../core/canvasSizing';
import { detachEdits } from '../../core/metrics';
import {
    atBreakpoint,
    blockedLayer,
    type Box,
    type Breakpoint,
    commit,
    copy,
    history,
    type History,
    type Kind,
    type Layer,
    layoutKeys,
    node,
    type Page,
    travel,
    viewports,
} from '../../core/model';
import { type ComponentFocus, focusPage, mergeFocus, mounted, openedPath } from '../componentFocus';
import { fileKey } from '../host';
import { componentHeights } from '../preview/session';
import { type CanvasCapture, useCapture } from './useCapture';
import { type CanvasDrag, useDrag } from './useDrag';
import { type CanvasEdits, useEdits } from './useEdits';
import { type CanvasGestures, useGestures } from './useGestures';
import { type CanvasHover, useHover } from './useHover';
import { useKeyboard } from './useKeyboard';
import { type CanvasPlacement, usePlacement } from './usePlacement';
import { useSelection } from './useSelection';
import { type CanvasStorage, useStorage } from './useStorage';
import {
    type CanvasMeasurements,
    type CanvasViewport,
    createCanvasMeasurements,
    useViewport,
} from './useViewport';

import type { CanvasModal, CanvasSelection, CanvasSession, CanvasTools } from './session';

interface PreviewWidth {
    width: number;
    original: number;
    height: number;
    scope: string;
}

// Switching canvases remounts the editor. Keep the camera state for the
// lifetime of the open file without writing it into the saved document.
const fileWidths = new WeakMap<object, Map<string, Map<string, PreviewWidth>>>();
const localSession = {};

interface StylePreview {
    ids: string[];
    style: Partial<Layer>;
}

export interface Canvas
    extends
        Omit<CanvasSession, 'live' | 'working' | 'saveEdit' | 'complete'>,
        Omit<CanvasSelection, 'free' | 'rect' | 'nudge'>,
        Omit<CanvasTools, 'space'>,
        CanvasStorage,
        CanvasViewport,
        Pick<CanvasMeasurements, 'measure'>,
        Omit<CanvasPlacement, 'findSlot' | 'flowTarget' | 'flowGeometry'>,
        Omit<CanvasEdits, 'previousCopies' | 'rememberCopies'>,
        Omit<CanvasHover, 'altKey' | 'deepKey'>,
        Pick<CanvasCapture, 'capture' | 'interacting'>,
        Pick<CanvasGestures, 'guides' | 'spacing' | 'adjust' | 'adjusting'>,
        CanvasDrag {
    h: Ref<History>;
    context: Ref<Page | undefined>;
    enterFocus: (target: ComponentFocus) => void;
    exitFocus: () => void;
    backFocus: () => void;
    // Return to an opened component, by its place in the path. Zero is the page.
    returnTo: (depth: number) => void;
    clearBreakpoint: (key?: (typeof layoutKeys)[number]) => void;
    documentPage: ComputedRef<Page>;
    transparentBackdrop: Ref<boolean>;
    previewWidth: (id: string, width?: number) => void;
    left: Ref<boolean>;
    right: Ref<boolean>;
    message: Ref<string>;
    previewStyle: (style?: Partial<Layer>) => void;
    // The canvas shows a value that a person tries. The design does not have it yet.
    isTrying: ComputedRef<boolean>;
    undo: (step: -1 | 1) => void;
    marquee: Ref<Box | undefined>;
    showHandles: ComputedRef<boolean>;
}

export function useCanvas(
    duplicateChild: () => void,
    removeChild: () => void,
    reopen: () => void,
    dropFrame: () => boolean,
): Canvas {
    const { t } = useI18n();
    const canvasHistory = ref<History>(history());
    const stage = useTemplateRef<HTMLElement>('stage');
    const transparentBackdrop = ref(false);
    const live = ref<Page>();
    const focus = ref<ComponentFocus>();
    const working = computed(() =>
        focus.value ? focusPage(canvasHistory.value.current, focus.value) : undefined,
    );
    const breakpoint = ref<'base' | Breakpoint>('base');
    // Export and creation need unprojected values, even while editing a breakpoint.
    const basePage = computed(() => working.value ?? canvasHistory.value.current);

    const owner =
        inject(canvasSnapshot, null)?.store ?? inject(fileKey, null)?.store ?? localSession;
    const canvases = fileWidths.get(owner) ?? new Map<string, Map<string, PreviewWidth>>();
    fileWidths.set(owner, canvases);
    const widths = ref(new Map<string, PreviewWidth>());

    function previewWidth(id: string, width?: number): void {
        const original = node(atBreakpoint(basePage.value, breakpoint.value), id);

        if (! original || ! width) {
            widths.value.delete(id);

            return;
        }

        widths.value.set(id, {
            width,
            original: original.w,
            height: original.h,
            scope: breakpoint.value,
        });
    }

    function previewSize(item: Layer): Layer {
        const preset = widths.value.get(item.id);

        if (
            focus.value ||
            ! preset ||
            item.linked ||
            item.parent ||
            item.w !== preset.original ||
            item.h !== preset.height ||
            (! item.source && breakpoint.value !== preset.scope)
        ) {
            return item;
        }

        if (! item.source) {
            return { ...item, w: preset.width };
        }

        const sizes = item.comparisonLayout ?? viewports;
        const height = sizes.find((size) => size.w === preset.width)?.h;

        return { ...item, viewportEditing: true, w: preset.width, h: height ?? item.h };
    }

    const preview = ref<StylePreview>();
    const documentPage = computed(() => {
        const projected = atBreakpoint(live.value ?? basePage.value, breakpoint.value);

        if (! componentHeights.size && ! widths.value.size) {
            return projected;
        }

        return {
            ...projected,
            nodes: projected.nodes.map((item) =>
                componentHeight(previewSize(item), componentHeights),
            ),
        };
    });
    const page = computed<Page>(() => {
        const projected = documentPage.value;
        const active = preview.value;

        if (! active) {
            return projected;
        }

        return {
            ...projected,
            nodes: projected.nodes.map((item) =>
                active.ids.includes(item.id)
                    ? componentHeight({ ...item, ...active.style }, componentHeights)
                    : item,
            ),
        };
    });
    const context = ref<Page>();
    let camera = { x: 0, y: 0, zoom: 1 };
    const desktop = matchMedia('(min-width: 900px)');
    const left = ref(desktop.matches);
    const right = ref(desktop.matches);

    function fitPanels(): void {
        if (! desktop.matches && left.value) {
            right.value = false;
        }
    }

    desktop.addEventListener('change', fitPanels);
    onUnmounted(() => desktop.removeEventListener('change', fitPanels));
    const tab = ref('Design');
    const drawing = ref<Kind>();
    const hand = ref(false);
    const space = ref(false);
    const hover = ref('');
    const modal = ref<CanvasModal>(false);
    const editing = ref('');
    const library = ref(false);
    const pan = computed(() => hand.value || space.value);
    const message = ref('');
    let timeout = 0;

    const session: CanvasSession = {
        stage,
        page,
        basePage,
        working,
        live,
        focus,
        breakpoint,
        change,
        saveEdit,
        complete,
        toast,
    };
    const tools: CanvasTools = {
        drawing,
        hand,
        space,
        hover,
        modal,
        editing,
        library,
        pan,
        tab,
        tool,
    };
    const measurements = createCanvasMeasurements(stage);
    const { measure } = measurements;
    const selectionState = useSelection(page, breakpoint, right, measure, change);
    const { selected, childId, layer, selection, pick } = selectionState;

    watch([page, selection], () => {
        if (selection.value.some((id) => blockedLayer(page.value, id))) {
            selectionState.pickMany(selection.value.filter((id) => ! blockedLayer(page.value, id)));
        }
    });

    const viewport = useViewport(session, selectionState, measurements);
    const { tx, ty, scale, fit, fitViewport } = viewport;
    const storage = useStorage({ canvasHistory, selected, pick, tool, fit, toast, reopen });
    watch(
        () => storage.canvases.value.active,
        (id) => {
            widths.value = canvases.get(id) ?? new Map();
            canvases.set(id, widths.value);
        },
        { immediate: true, flush: 'sync' },
    );
    const placement = usePlacement(session, selectionState, tools, viewport, measurements);
    const { activeSlot } = placement;
    watch(
        [selected, childId],
        () => {
            activeSlot.value = '';
            preview.value = undefined;
        },
        { flush: 'sync' },
    );

    const edits = useEdits(session, selectionState, tools, viewport, measurements);
    const marquee = ref<Box>();
    const targets = useHover(session, selectionState, tools, marquee);
    const { deepKey, altKey } = targets;
    const pointer = useCapture(session);
    const gestureOptions = {
        session,
        selectionState,
        tools,
        viewport,
        measurements,
        placement,
        edits,
        pointer,
    };
    const gestures = useGestures(gestureOptions, targets, marquee);
    const { adjusting } = gestures;
    const drag = useDrag(gestureOptions, gestures, dropFrame);
    useKeyboard(session, selectionState, tools, edits, targets, pointer, {
        duplicateChild,
        removeChild,
        undo,
        fit,
        exitFocus: backFocus,
        clearToast,
    });

    function clearToast(): void {
        clearTimeout(timeout);
    }

    function toast(text: string): void {
        message.value = text;
        clearTimeout(timeout);
        timeout = window.setTimeout(() => (message.value = ''), 3000);
    }

    function tool(kind?: Kind): void {
        drawing.value = kind;
        hand.value = false;
    }

    function clearBreakpoint(key?: (typeof layoutKeys)[number]): void {
        if (breakpoint.value === 'base') {
            return;
        }

        change((draft) => {
            const item = node(draft, selected.value);

            if (! item?.responsive || breakpoint.value === 'base') {
                return;
            }

            const values = item.responsive[breakpoint.value];

            if (values && key) {
                delete values[key];
            }

            if (! key || ! values || ! Object.keys(values).length) {
                delete item.responsive[breakpoint.value];
            }
        });
    }

    function previewStyle(style?: Partial<Layer>): void {
        preview.value = style ? { ids: selection.value, style } : undefined;
    }

    function enterFocus(target: ComponentFocus): void {
        if (focus.value) {
            if (! focus.value.saved || ! target.saved) {
                return;
            }

            target = { ...target, parent: focus.value, owner: focus.value.owner };
        } else {
            camera = { x: tx.value, y: ty.value, zoom: scale.value };
            // The component was measured in this viewport, which can differ from the saved page.
            context.value = documentPage.value;
        }

        breakpoint.value = 'base';
        focus.value = target;
        tool();
        tab.value = 'Design';
        pick(page.value.nodes[0].id);

        if (! mounted(target)) {
            fitViewport();
        }
    }

    function backFocus(): void {
        const previous = focus.value;

        if (! previous?.parent) {
            return exitFocus();
        }

        breakpoint.value = 'base';
        focus.value = previous.parent;
        tool();
        pick(page.value.nodes[0].id, previous.site);

        if (! mounted(previous.parent)) {
            fitViewport();
        }
    }

    function returnTo(depth: number): void {
        while (focus.value && openedPath(focus.value).length > depth) {
            backFocus();
        }
    }

    function restore(): void {
        tx.value = camera.x;
        ty.value = camera.y;
        scale.value = camera.zoom;
    }

    function exitFocus(): void {
        const previous = focus.value;

        if (! previous) {
            return;
        }

        breakpoint.value = 'base';
        focus.value = undefined;
        context.value = undefined;
        restore();
        tool();
        pick(
            node(page.value, previous.owner) ? previous.owner : '',
            mounted(previous) ? openedPath(previous)[0].site : '',
        );
    }

    function saveEdit(draft: Page): void {
        detachEdits(draft);

        if (! focus.value) {
            return commit(canvasHistory.value, draft);
        }

        if (draft.nodes[0]?.id !== working.value?.nodes[0]?.id) {
            toast(t('keepComponentRoot'));

            return;
        }

        try {
            commit(
                canvasHistory.value,
                mergeFocus(canvasHistory.value.current, focus.value, draft),
            );
        } catch (error) {
            toast((error as Error).message);
            pick(working.value?.nodes[0].id ?? '');
        }
    }

    // Only structural edits that change the selection need a history bookmark.
    // Keep these local to the session, outside the serialized design.
    interface Bookmark {
        layers: string[];
        child: string;
    }

    const bookmarks = new WeakMap<Page, { before: Bookmark; after: Bookmark }>();

    function bookmark(): Bookmark {
        return { layers: selection.value, child: childId.value };
    }

    function matches(saved: Bookmark): boolean {
        return (
            saved.child === childId.value &&
            saved.layers.length === selection.value.length &&
            saved.layers.every((id, index) => id === selection.value[index])
        );
    }

    function change(edit: (draft: Page) => void): void {
        const before = bookmark();
        const previous = canvasHistory.value.current;
        const draft = copy(basePage.value);
        edit(draft);
        saveEdit(draft);
        const current = canvasHistory.value.current;

        if (previous !== current && ! matches(before)) {
            bookmarks.set(current, { before, after: bookmark() });
        }
    }

    // Change the last step instead of adding one, so that Undo removes all of it. Do nothing after
    // another step.
    function complete(step: Page, edit: (draft: Page) => void): void {
        const history = canvasHistory.value;

        if (history.current !== step || focus.value) {
            return;
        }

        const saved = bookmarks.get(step);
        const draft = copy(step);
        edit(draft);
        history.current = draft;

        if (saved) {
            bookmarks.set(history.current, saved);
        }
    }

    function undo(step: -1 | 1): void {
        const blank = ! page.value.nodes.length;
        const before = layer.value;
        const primary =
            before?.linked && page.value.nodes.find((item) => item.linked === before.linked);
        const history = canvasHistory.value;
        const target = step === -1 ? history.current : history.future.at(-1);
        const saved = target && bookmarks.get(target);
        const from = step === -1 ? saved?.after : saved?.before;
        const to = step === -1 ? saved?.before : saved?.after;
        const restore = from && to && matches(from);
        const group = selectionState.multiple.value;
        travel(history, step);

        if (restore) {
            selectionState.pickMany(
                to.layers.filter((id) => node(page.value, id)),
                to.child,
            );
        } else if (group) {
            selectionState.pickMany(selection.value);
        }

        if (focus.value && ! working.value) {
            return exitFocus();
        }

        if (! layer.value && primary && node(page.value, primary.id)) {
            pick(primary.id, childId.value);
        }

        if (! layer.value) {
            pick('');

            if (blank !== ! page.value.nodes.length) {
                fit();
            }
        } else if (
            before?.source &&
            ! layer.value.parent &&
            (before.linked !== layer.value.linked || before.w !== layer.value.w)
        ) {
            fitViewport();
        }
    }

    return {
        focus,
        context,
        enterFocus,
        exitFocus,
        backFocus,
        returnTo,
        breakpoint,
        clearBreakpoint,
        movingFrame: drag.movingFrame,
        canvases: storage.canvases,
        activeCanvas: storage.activeCanvas,
        currentPath: targets.currentPath,
        documentPage,
        previewWidth,
        transparentBackdrop,
        resizing: drag.resizing,
        hug: edits.hug,
        cycleSize: edits.cycleSize,
        sizeModes: edits.sizeModes,
        supportsHug: edits.supportsHug,
        saveWarning: storage.saveWarning,
        manageCanvas: storage.manageCanvas,
        addPages: storage.addPages,
        h: canvasHistory,
        stage,
        page,
        basePage,
        selected,
        selection,
        multiple: selectionState.multiple,
        toggleLayer: selectionState.toggleLayer,
        updateRow: placement.updateRow,
        moveLayers: placement.moveLayers,
        groupBox: selectionState.groupBox,
        groupBoxes: selectionState.groupBoxes,
        align: selectionState.align,
        guides: gestures.guides,
        spacing: gestures.spacing,
        adjust: gestures.adjust,
        adjusting,
        measure,
        reviewInstance: viewport.reviewInstance,
        insertion: viewport.insertion,
        previewOrder: viewport.previewOrder,
        showHandles: computed(
            () =>
                ! pan.value &&
                ! drawing.value &&
                ! marquee.value &&
                (!! adjusting.value || (! live.value && ! deepKey.value && ! altKey.value)),
        ),
        gaps: targets.gaps,
        marquee,
        childId,
        layer,
        layers: viewport.layers,
        drawing,
        hand,
        hover,
        modal,
        library,
        editing,
        pan,
        box: viewport.box,
        tx,
        ty,
        scale,
        left,
        right,
        tab,
        message,
        change,
        pick,
        pickMany: selectionState.pickMany,
        tool,
        patch: edits.patch,
        previewStyle,
        isTrying: computed(() => !! preview.value),
        createToken: edits.createToken,
        duplicate: edits.duplicate,
        remove: edits.remove,
        order: edits.order,
        parent: edits.parent,
        undo,
        fit,
        fitViewport,
        zoom: viewport.zoom,
        wheel: viewport.wheel,
        addCentered: placement.addCentered,
        createFrame: placement.createFrame,
        componentFrame: placement.componentFrame,
        addToFrame: placement.addToFrame,
        activeSlot,
        slotDrop: placement.slotDrop,
        pickSlot: placement.pickSlot,
        slotFor: placement.slotFor,
        fitSlot: placement.fitSlot,
        outlets: placement.outlets,
        resetSlot: placement.resetSlot,
        textEdit: edits.textEdit,
        finishText: edits.finishText,
        commitText: edits.commitText,
        begin: drag.begin,
        point: targets.point,
        canvasHover: targets.canvasHover,
        hoverHint: targets.hoverHint,
        targetAt: targets.targetAt,
        capture: pointer.capture,
        interacting: pointer.interacting,
        position: viewport.position,
        toast,
    };
}
