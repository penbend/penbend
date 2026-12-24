import { computed, type ComputedRef, nextTick, type Ref, ref, watch } from 'vue';

import { type Cell } from '../../core/directLayout';
import {
    absolute,
    blockedLayer,
    bounds,
    type Box,
    children,
    constrained,
    frameAt,
    type Layer,
    node,
    ordered,
    type Page,
    type Point,
} from '../../core/model';
import { shownContent } from '../componentFocus';
import {
    type ChildView,
    childViews,
    inlineWidths,
    previewFor,
    slotPositions,
} from '../preview/session';
import { type ReviewFrame, reviewFrame } from '../review/reviewFrame';

import type { CanvasSelection, CanvasSession } from './session';

export interface CanvasMeasurements {
    measure: (id: string) => Cell | undefined;
    layerElement: (id: string) => HTMLElement | null | undefined;
    positionOf: (draft: Page, id: string | null) => Point;
    frameUnder: (draft: Page, x: number, y: number, exclude?: string | string[]) => string | null;
}

export function createCanvasMeasurements(stage: CanvasSession['stage']): CanvasMeasurements {
    // During camera animation the rendered transform can differ from the target zoom.

    function layerElement(id: string): HTMLElement | null | undefined {
        return stage.value?.querySelector<HTMLElement>(
            '.world [data-layer="' + CSS.escape(id) + '"]:not(.board-name):not(.focus-backdrop *)',
        );
    }

    function measure(id: string): Cell | undefined {
        const world = stage.value?.querySelector('.world');
        const element = layerElement(id);

        if (! world || ! element) {
            return;
        }

        const bounds = element.getBoundingClientRect();
        const origin = world.getBoundingClientRect();
        const zoom = new DOMMatrixReadOnly(getComputedStyle(world).transform).a;

        function round(value: number): number {
            return Math.round((value / zoom) * 100) / 100;
        }

        return {
            id,
            x: round(bounds.x - origin.x),
            y: round(bounds.y - origin.y),
            w: round(bounds.width),
            h: round(bounds.height),
        };
    }

    function positionOf(draft: Page, id: string | null): Point {
        return (id && measure(id)) || absolute(draft, id);
    }

    function frameUnder(
        draft: Page,
        x: number,
        y: number,
        exclude?: string | string[],
    ): string | null {
        return frameAt(draft, x, y, exclude, measure);
    }

    return { measure, layerElement, positionOf, frameUnder };
}

export interface CanvasInsertion {
    parent: string;
    before?: string;
    marker: Box;
    ghost: Box;
    label: string;
    group?: boolean;
}

interface MeasuredCell extends Cell {
    localPosition?: Point;
}

interface SelectedBox extends Layer {
    localPosition?: Point;
}

export interface CanvasViewport {
    tx: Ref<number>;
    ty: Ref<number>;
    scale: Ref<number>;
    layers: ComputedRef<Layer[]>;
    box: ComputedRef<SelectedBox | null>;
    insertion: Ref<CanvasInsertion | undefined>;
    previewOrder: ComputedRef<Record<string, number> | undefined>;
    reviewInstance: (draft: Layer, saved: Page) => ReviewFrame;
    fit: () => void;
    fitViewport: (id?: string) => void;
    zoom: (factor: number, x?: number, y?: number) => void;
    wheel: (event: WheelEvent) => void;
    position: (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => Point;
}

export function useViewport(
    { stage, page }: CanvasSession,
    { selected, layer }: CanvasSelection,
    { measure, layerElement }: CanvasMeasurements,
): CanvasViewport {
    const measured = ref<MeasuredCell>();
    const insertion = ref<CanvasInsertion>();
    const layers = computed(() => ordered(page.value));
    const tx = ref(0);
    const ty = ref(0);
    const scale = ref(1);
    const box = computed(() =>
        layer.value
            ? {
                  ...layer.value,
                  ...absolute(page.value, layer.value.id),
                  ...(measured.value?.id === selected.value ? measured.value : {}),
              }
            : null,
    );

    function reviewInstance(draft: Layer, saved: Page): ReviewFrame {
        const current = layer.value;
        const id = current?.linked && current.linked === draft.linked ? current.id : draft.id;
        const shown = node(page.value, id) ?? draft;

        if (! draft.id.startsWith('definition-')) {
            return reviewFrame(shown, layerElement(id));
        }

        const path = draft.source!.path.split('/').slice(1).join('/');
        const users = saved.nodes.filter(
            ({ id, source }) =>
                source &&
                source.vite === draft.source!.vite &&
                ! id.startsWith('definition-') &&
                previewFor(source)?.dependencies?.includes(path),
        );

        function viewIn({ id }: Layer): ChildView | undefined {
            return childViews.get(id)?.find((child) => child.componentPath === path);
        }

        // A file can import a component without a use of it, for example from an index file.
        const user = users.find(viewIn) ?? users[0];

        if (! user) {
            return reviewFrame(draft);
        }

        const frame = reviewFrame(draft, undefined, {
            layer: user,
            element: layerElement(user.id),
        });
        const view = viewIn(user);

        // An older draft has no values, so take the ones that are on the canvas now.
        return view && ! Object.keys(frame.values).length
            ? { ...frame, ...shownContent(view) }
            : frame;
    }

    // Preview the slot in CSS to avoid moving iframe nodes on each pointer event.
    // The document order changes once, when the pointer is released.
    const previewOrder = computed(() => {
        const slot = insertion.value;

        if (! slot || slot.group) {
            return;
        }

        const ids = children(page.value, slot.parent)
            .map((item) => item.id)
            .filter((id) => id !== selected.value);
        ids.splice(slot.before ? ids.indexOf(slot.before) : ids.length, 0, selected.value);

        return Object.fromEntries(ids.map((id, index) => [id, index]));
    });
    // Top-level boards and fixed frames already render at their live model bounds.
    // Nested and hug-sized layers also depend on CSS layout. Pointer moves mutate
    // the same draft, so watch the geometry itself as well as page replacements.
    const layoutGeometry = computed(() => {
        const item = layer.value;

        if (
            ! item ||
            (! item.parent &&
                ! constrained(item) &&
                item.widthMode !== 'hug' &&
                item.heightMode !== 'hug')
        ) {
            return;
        }

        return {
            id: item.id,
            parent: item.parent,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            padding: item.padding,
            gap: item.gap,
            positionInSlot:
                item.parent && item.slotName
                    ? slotPositions.get(item.parent)?.[item.id]
                    : undefined,
            inlineWidth:
                item.source && item.widthMode === 'hug' ? inlineWidths.get(item.id) : undefined,
        };
    });
    watch(
        [layoutGeometry, page, stage, scale, previewOrder],
        ([geometry]) => {
            const frame = geometry?.parent && measure(geometry.parent);
            const item = geometry && measure(geometry.id);
            measured.value =
                frame && item
                    ? {
                          ...item,
                          localPosition: {
                              x: Math.round((item.x - frame.x) * 100) / 100,
                              y: Math.round((item.y - frame.y) * 100) / 100,
                          },
                      }
                    : item;
        },
        { flush: 'post' },
    );

    function fit(): void {
        fitBounds(
            bounds({
                ...page.value,
                nodes: page.value.nodes.filter((item) => ! blockedLayer(page.value, item.id, true)),
            }),
        );
    }

    function fitViewport(id?: string): void {
        const active = id ? node(page.value, id) : layer.value;

        if (! active) {
            return;
        }

        const nodes = active.linked
            ? page.value.nodes.filter((item) => item.linked === active.linked)
            : [active];
        const world = stage.value?.querySelector<HTMLElement>('.world');
        const before = world?.style.transform;
        fitBounds(bounds({ ...page.value, nodes }));

        if (world && before && ! matchMedia('(prefers-reduced-motion: reduce)').matches) {
            void nextTick(() => {
                world.animate([{ transform: before }, { transform: world.style.transform }], {
                    duration: 180,
                    easing: 'ease-out',
                });
            });
        }
    }

    function fitBounds(area: ReturnType<typeof bounds>): void {
        const root = stage.value;

        if (! root) {
            return;
        }

        const responsive = !! layer.value?.source && ! layer.value.parent;
        scale.value = ! layers.value.length
            ? 1
            : Math.max(
                  0.03,
                  Math.min(
                      1.35,
                      (root.clientWidth - 78) / area.w,
                      (root.clientHeight - (responsive ? 184 : 135)) / area.h,
                  ),
              );
        tx.value = (root.clientWidth - area.w * scale.value) / 2 - area.x * scale.value;
        ty.value =
            (root.clientHeight - area.h * scale.value) / 2 -
            area.y * scale.value +
            (responsive ? 4 : -8);
    }

    function zoom(
        factor: number,
        x = stage.value!.clientWidth / 2,
        y = stage.value!.clientHeight / 2,
    ): void {
        const nextScale = Math.max(0.03, Math.min(6, scale.value * factor));
        tx.value = x - ((x - tx.value) * nextScale) / scale.value;
        ty.value = y - ((y - ty.value) * nextScale) / scale.value;
        scale.value = nextScale;
    }

    function wheel(event: WheelEvent): void {
        const area = stage.value!.getBoundingClientRect();
        zoom(
            Math.exp(-event.deltaY * (event.ctrlKey ? 0.009 : 0.0016)),
            event.clientX - area.left,
            event.clientY - area.top,
        );
    }

    function position(event: Pick<PointerEvent, 'clientX' | 'clientY'>): Point {
        const area = stage.value!.getBoundingClientRect();

        return {
            x: Math.round((event.clientX - area.left - tx.value) / scale.value),
            y: Math.round((event.clientY - area.top - ty.value) / scale.value),
        };
    }

    return {
        tx,
        ty,
        scale,
        layers,
        box,
        insertion,
        previewOrder,
        reviewInstance,
        fit,
        fitViewport,
        zoom,
        wheel,
        position,
    };
}
