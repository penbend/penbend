import { computed, type ComputedRef, type Ref, ref } from 'vue';

import { distances, type Guide, hasArea } from '../../core/geometry';
import {
    resolveTarget,
    type SelectionMode,
    selectionPath,
    type SelectionTarget,
} from '../../core/layerSelection';
import { blockedLayer, type Box, node, type Point } from '../../core/model';
import { childViews, layerName } from '../preview/session';

import type { CanvasSelection, CanvasSession, CanvasTools } from './session';

interface HoverHint extends Point {
    label: string;
}

export interface CanvasHover {
    altKey: Ref<boolean>;
    deepKey: Ref<boolean>;
    currentPath: ComputedRef<SelectionTarget[]>;
    targetAt: (element: Element | null, mode: SelectionMode) => SelectionTarget | undefined;
    point: (event?: PointerEvent) => void;
    canvasHover: ComputedRef<SelectionTarget | undefined>;
    hoverHint: ComputedRef<HoverHint | undefined>;
    gaps: ComputedRef<Guide[]>;
}

export function useHover(
    { page, live }: CanvasSession,
    { selected, childId, groupBox, rect }: CanvasSelection,
    { pan, drawing, editing, modal, library }: CanvasTools,
    marquee: Ref<Box | undefined>,
): CanvasHover {
    const altKey = ref(false);
    const pointed = ref<SelectionTarget>();
    const deepKey = ref(false);

    function rawTarget(element: Element | null): SelectionTarget | undefined {
        const layer = element?.closest<HTMLElement>('[data-layer]')?.dataset.layer;

        if (! layer) {
            return;
        }

        return { layer, child: element?.closest<HTMLElement>('[data-child]')?.dataset.child ?? '' };
    }

    function pathFor(target: SelectionTarget): SelectionTarget[] {
        return selectionPath(page.value, target, childViews.get(target.layer));
    }

    // A click passes a wrapper without an area and selects the layer that it shows.
    function reachable(path: SelectionTarget[]): SelectionTarget[] {
        return path.filter(({ layer, child }, index) => {
            const view = childViews.get(layer)?.find((view) => view.id === child);

            return index === path.length - 1 || ! view || hasArea(view);
        });
    }

    const currentPath = computed(() => pathFor({ layer: selected.value, child: childId.value }));

    function resolve(
        target: SelectionTarget | undefined,
        mode: SelectionMode,
    ): SelectionTarget | undefined {
        if (target && ! blockedLayer(page.value, target.layer)) {
            return resolveTarget(reachable(pathFor(target)), reachable(currentPath.value), mode);
        }
    }

    function targetAt(element: Element | null, mode: SelectionMode): SelectionTarget | undefined {
        return resolve(rawTarget(element), mode);
    }

    function point(event?: PointerEvent): void {
        if (! event || event.buttons) {
            pointed.value = undefined;

            return;
        }

        altKey.value = event.altKey;
        deepKey.value = event.metaKey || event.ctrlKey;
        // Pointer capture ends on the stage, even when the pointer is over a child.
        const hit = rawTarget(
            event.type === 'pointerup'
                ? document.elementFromPoint(event.clientX, event.clientY)
                : (event.target as Element),
        );

        if (hit?.layer !== pointed.value?.layer || hit?.child !== pointed.value?.child) {
            pointed.value = hit;
        }
    }

    const canvasHover = computed(() => {
        if (pan.value || drawing.value || editing.value || live.value) {
            return;
        }

        return resolve(pointed.value, deepKey.value ? 'deep' : 'shallow');
    });
    const hoverHint = computed(() => {
        const target = canvasHover.value;

        if (
            ! target ||
            altKey.value ||
            (target.layer === selected.value && (target.child ?? '') === childId.value)
        ) {
            return;
        }

        const item = node(page.value, target.layer);

        if (! item || (! item.parent && ! target.child)) {
            return;
        }

        const child = childViews.get(item.id)?.find((view) => view.id === target.child);
        const area = rect(item);
        const size = child ?? area;

        return {
            x: area.x + (child?.x ?? 0),
            y: area.y + (child?.y ?? 0),
            label:
                (child ? layerName(child) : item.name) +
                ' · ' +
                Math.round(size.w) +
                ' × ' +
                Math.round(size.h),
        };
    });

    function targetBox(target: SelectionTarget): Box | undefined {
        const owner = node(page.value, target.layer);

        if (! owner) {
            return;
        }

        const base = rect(owner);

        if (! target.child) {
            return base;
        }

        const site = childViews.get(target.layer)?.find((view) => view.id === target.child);

        if (site && hasArea(site)) {
            return { x: base.x + site.x, y: base.y + site.y, w: site.w, h: site.h };
        }
    }

    const gaps = computed(() => {
        const hit = canvasHover.value;

        if (! altKey.value || ! hit || marquee.value || modal.value || library.value) {
            return [];
        }

        const from = groupBox.value ?? targetBox({ layer: selected.value, child: childId.value });
        const to = targetBox(hit);

        return from && to ? distances(from, to) : [];
    });

    return { altKey, deepKey, currentPath, targetAt, point, canvasHover, hoverHint, gaps };
}
