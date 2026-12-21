import { computed, type ComputedRef, type Ref, ref, watch } from 'vue';

import {
    type Box,
    type Breakpoint,
    type Instance,
    type Layer,
    node,
    removeTree,
    setSource,
    setViewport,
    unlinkView,
    type Viewport,
} from '../../core/model';
import { activeBreakpoint } from '../../core/utilities';
import { expandedHeight } from '../../frameworks/shared/structure';
import { type ChildView, childViews, previewFor } from '../preview/session';

import type { Canvas } from './useCanvas';

interface PendingSelection {
    layer: string;
    id: string;
}

interface LinkedOutline extends Box {
    id: string;
}

interface ViewportEditing {
    child: ComputedRef<ChildView | undefined>;
    contentHeight: ComputedRef<number | undefined>;
    peers: ComputedRef<Layer[]>;
    echoes: ComputedRef<LinkedOutline[]>;
    manualScope: Ref<string | undefined>;
    activeScope: ComputedRef<string>;
    fluidFrame: ComputedRef<Layer | undefined>;
    fitHeight(): void;
    responsive(size: Viewport, explicit?: boolean): void;
    fork(): void;
    switchView(id: string): void;
    structureChanged(source: Instance, focus: string, consumedFrame?: string): void;
}

function frameBreakpoint(width: number): Breakpoint | 'base' {
    if (width < 640) {
        return 'mobile';
    }

    return width < 1024 ? 'tablet' : 'base';
}

export function useViewportEditing(canvas: Canvas, busy: Ref<boolean>): ViewportEditing {
    const {
        layer,
        selected,
        page,
        patch,
        childId,
        change,
        breakpoint,
        fitViewport,
        toast,
        pick,
        box,
        right,
    } = canvas;
    const focusAfterBuild = ref<PendingSelection>();

    const child = computed(() =>
        childViews.get(selected.value)?.find((view) => view.id === childId.value),
    );

    watch(child, (visible) => {
        if (! visible) {
            childId.value = '';
        }
    });

    const contentHeight = computed(() =>
        layer.value?.source && previewFor(layer.value.source)?.isPage
            ? expandedHeight(layer.value.h, childViews.get(selected.value) ?? [])
            : undefined,
    );

    function fitHeight(): void {
        if (! contentHeight.value) {
            return;
        }

        patch({ h: contentHeight.value });
    }

    const peers = computed(() =>
        layer.value?.linked
            ? page.value.nodes.filter((peer) => peer.linked === layer.value?.linked)
            : [],
    );

    const echoes = computed(() =>
        child.value
            ? peers.value.flatMap((peer) => {
                  if (peer.id === selected.value) {
                      return [];
                  }

                  const hit = childViews.get(peer.id)?.find((view) => view.id === childId.value);

                  return hit
                      ? [{ id: peer.id, x: peer.x + hit.x, y: peer.y + hit.y, w: hit.w, h: hit.h }]
                      : [];
              })
            : [],
    );
    const manualScope = ref<string>();

    watch(
        () => [selected.value, childId.value, layer.value?.w, layer.value?.linked].join('/'),
        () => (manualScope.value = undefined),
        { flush: 'sync' },
    );

    const activeScope = computed(() => {
        if (manualScope.value !== undefined) {
            return manualScope.value;
        }

        if (! layer.value?.viewportEditing && ! layer.value?.linked) {
            return '';
        }

        return activeBreakpoint(child.value?.element?.utilities ?? []);
    });

    const fluidFrame = computed(() => {
        let root = layer.value;

        while (root?.parent) {
            root = node(page.value, root.parent);
        }

        return root?.kind === 'frame' && root.widthMode === 'fill' ? root : undefined;
    });

    function responsive(size: Viewport, explicit = false): void {
        if (fluidFrame.value && size !== 'all') {
            const id = fluidFrame.value.id;
            const base = node(canvas.basePage.value, id);

            if (! base) {
                return;
            }

            const scope = frameBreakpoint(size);

            if (! explicit) {
                breakpoint.value = scope;
                canvas.previewWidth(id, size);
                fitViewport(id);

                return;
            }

            canvas.previewWidth(id);
            const currentWidth =
                scope === 'base' ? base.w : (base.responsive?.[scope]?.w ?? base.w);

            if (currentWidth !== size) {
                change((draft) => {
                    const candidate = node(draft, id)!;

                    if (scope === 'base') {
                        candidate.w = size;
                    } else {
                        candidate.responsive ??= {};
                        candidate.responsive[scope] ??= {};
                        candidate.responsive[scope].w = size;
                    }
                });
            }

            breakpoint.value = scope;
            fitViewport(id);

            return;
        }

        const current = layer.value;

        if (! current?.source || current.parent || busy.value) {
            return;
        }

        if (
            size === 'all' &&
            page.value.nodes.some(
                (candidate) => candidate.parent === current.id && candidate.slotName,
            )
        ) {
            return toast('This component contains slot layers. Preview one size at a time.');
        }

        manualScope.value = undefined;

        if (! explicit && ! current.linked && size !== 'all') {
            canvas.previewWidth(current.id, size);
            fitViewport();

            return;
        }

        if (size !== 'all') {
            canvas.previewWidth(current.id);
        }

        if (
            explicit ||
            ! current.viewportEditing ||
            (size === 'all' ? ! current.linked : current.linked || size !== current.w)
        ) {
            let id = current.id;
            change((draft) => {
                if (size === 'all' && ! current.linked && current.viewportEditing) {
                    setViewport(draft, current.id, current.w);
                }

                id = setViewport(draft, current.id, size);
            });

            if (id !== current.id && size === 'all') {
                // The matching width is a new iframe. Wait for its own layer map.
                focusAfterBuild.value = childId.value
                    ? { layer: id, id: childId.value }
                    : undefined;
                pick(id);
            } else if (id !== current.id) {
                switchView(id);
            }
        }

        fitViewport();
    }

    function fork(): void {
        change((draft) => unlinkView(draft, node(draft, selected.value)!));
        toast('This view now has an independent draft.');
    }

    function switchView(id: string): void {
        const key = childId.value;
        const found = childViews.get(id)?.some((view) => view.id === key);
        pick(id, found ? key : '');

        if (key && ! found) {
            toast('This layer is not visible at the selected width.');
        }
    }

    function structureChanged(source: Instance, focus: string, consumedFrame?: string): void {
        const samePreview =
            layer.value?.source && previewFor(layer.value.source) === previewFor(source);

        if (consumedFrame) {
            change((draft) => {
                setSource(draft, node(draft, selected.value)!, source);
                removeTree(draft, consumedFrame);
            });
            toast('Added to draft. Undo to move it back.');
        } else {
            patch({ source });
        }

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

            if (! focus || ! rows?.length) {
                return;
            }

            const placed = rows.find((view) => view.id === focus.id);

            if (selected.value === focus.layer && placed) {
                childId.value = focus.id;

                if (
                    box.value &&
                    placed.y + placed.h > box.value.h + 1 &&
                    (! contentHeight.value || ! right.value)
                ) {
                    toast(
                        'The layer extends below the preview. Increase the frame height to see it.',
                    );
                }
            }

            focusAfterBuild.value = undefined;
        },
    );

    return {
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
    };
}
