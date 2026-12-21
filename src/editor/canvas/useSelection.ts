import { computed, type ComputedRef, type Ref, ref } from 'vue';

import { union } from '../../core/geometry';
import {
    absolute,
    type Box,
    type Breakpoint,
    type Layer,
    type LayoutValues,
    node,
    type Page,
} from '../../core/model';
import { constrained } from '../../core/model.ts';

export function setGeometry(
    item: Layer,
    mode: Breakpoint | 'base',
    value: Partial<LayoutValues>,
): Layer | undefined {
    if (mode === 'base' || item.source) {
        return Object.assign(item, value);
    }

    // Top-level canvas positions are shared by all responsive variants.
    if (! item.parent) {
        const { x, y, ...rest } = value;

        if (x !== undefined) {
            item.x = x;
        }

        if (y !== undefined) {
            item.y = y;
        }

        if (! Object.keys(rest).length) {
            return;
        }

        value = rest;
    }

    // Publish the completed override in one reactive write. Synchronous selection
    // watchers otherwise read an empty object before the first drag value lands.
    item.responsive = { ...item.responsive, [mode]: { ...item.responsive?.[mode], ...value } };
}

export interface LayerSelection {
    selected: Ref<string>;
    childId: Ref<string>;
    layer: ComputedRef<Layer | undefined>;
    free: (parent: string | null) => boolean;
    selection: ComputedRef<string[]>;
    multiple: ComputedRef<boolean>;
    pickMany: (ids: string[], child?: string) => void;
    pick: (id: string, child?: string) => void;
    toggleLayer: (id: string) => void;
    rect: (layer: Layer) => Box;
    groupBox: ComputedRef<Box | undefined>;
    groupBoxes: ComputedRef<{ w: number; h: number; x: number; y: number; id: string }[]>;
    align: (axis: 'x' | 'y', fraction: number) => void;
    nudge: (axis: 'x' | 'y', delta: number) => void;
}

export function useSelection(
    page: Ref<Page>,
    breakpoint: Ref<Breakpoint | 'base'>,
    right: Ref<boolean>,
    measure: (id: string) => Box | undefined,
    change: (fn: (draft: Page) => void) => void,
): LayerSelection {
    const selected = ref('');
    const childId = ref('');
    const layer = computed(() => node(page.value, selected.value));
    const others = ref<string[]>([]);

    function free(parent: string | null): boolean {
        const owner = node(page.value, parent);

        return parent === null || (!! owner && ! owner.source && owner.layout === 'free');
    }

    const selection = computed(() => {
        const currentLayer = layer.value;

        if (! currentLayer) {
            return [];
        }

        if (childId.value || ! free(currentLayer.parent)) {
            return [currentLayer.id];
        }

        return [
            ...others.value.filter((id) => node(page.value, id)?.parent === currentLayer.parent),
            currentLayer.id,
        ];
    });
    const multiple = computed(() => selection.value.length > 1);

    function pickMany(ids: string[], child = ''): void {
        childId.value = child;
        selected.value = ids.at(-1) ?? '';
        others.value = ids.slice(0, -1);

        if (selected.value && innerWidth >= 900) {
            right.value = true;
        }
    }

    function pick(id: string, child = ''): void {
        pickMany(id ? [id] : [], child);
    }

    function toggleLayer(id: string): void {
        const currentLayer = node(page.value, id);

        if (
            ! currentLayer ||
            childId.value ||
            currentLayer.parent !== layer.value?.parent ||
            ! free(currentLayer.parent)
        ) {
            return pick(id);
        }

        const ids = selection.value;
        pickMany(ids.includes(id) ? ids.filter((layerId) => layerId !== id) : [...ids, id]);
    }

    function rect(layer: Layer): Box {
        return measure(layer.id) ?? { ...absolute(page.value, layer.id), w: layer.w, h: layer.h };
    }

    // Free siblings share an origin. Track their live model positions during a drag
    // and only read the DOM for dimensions that depend on layout.
    const groupBoxes = computed(() =>
        multiple.value
            ? selection.value.map((id) => {
                  const item = node(page.value, id)!;
                  const { w: width, h: height } =
                      constrained(item) ||
                      item.widthMode === 'hug' ||
                      item.heightMode === 'hug' ||
                      item.parent
                          ? rect(item)
                          : item;

                  return { id, ...absolute(page.value, id), w: width, h: height };
              })
            : [],
    );
    const groupBox = computed(() =>
        groupBoxes.value.length ? union(groupBoxes.value) : undefined,
    );

    function align(axis: 'x' | 'y', fraction: number): void {
        const bounds = groupBox.value;

        if (! bounds) {
            return;
        }

        const size = axis === 'x' ? 'w' : 'h';
        change((currentPage) => {
            for (const currentBounds of groupBoxes.value) {
                const item = node(currentPage, currentBounds.id)!;
                const delta =
                    bounds[axis] +
                    (bounds[size] - currentBounds[size]) * fraction -
                    currentBounds[axis];
                setGeometry(item, breakpoint.value, {
                    [axis]: node(page.value, currentBounds.id)![axis] + delta,
                });
            }
        });
    }

    function nudge(axis: 'x' | 'y', delta: number): void {
        change((currentPage) => {
            for (const id of selection.value) {
                setGeometry(node(currentPage, id)!, breakpoint.value, {
                    [axis]: node(page.value, id)![axis] + delta,
                });
            }
        });
    }

    return {
        selected,
        childId,
        layer,
        free,
        selection,
        multiple,
        pickMany,
        pick,
        toggleLayer,
        rect,
        groupBox,
        groupBoxes,
        align,
        nudge,
    };
}
