import { computed, ref, type Ref } from 'vue';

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

export function setGeometry(item: Layer, mode: Breakpoint | 'base', value: Partial<LayoutValues>) {
    if (mode === 'base' || item.source) return Object.assign(item, value);
    // Top-level canvas positions are shared by all responsive variants.
    if (! item.parent) {
        const { x, y, ...rest } = value;
        if (x !== undefined) item.x = x;
        if (y !== undefined) item.y = y;
        if (! Object.keys(rest).length) return;
        value = rest;
    }
    // Publish the completed override in one reactive write. Synchronous selection
    // watchers otherwise read an empty object before the first drag value lands.
    item.responsive = { ...item.responsive, [mode]: { ...item.responsive?.[mode], ...value } };
}

export function useSelection(
    page: Ref<Page>,
    breakpoint: Ref<Breakpoint | 'base'>,
    right: Ref<boolean>,
    measure: (id: string) => Box | undefined,
    change: (fn: (draft: Page) => void) => void,
) {
    const selected = ref('');
    const childId = ref('');
    const layer = computed(() => node(page.value, selected.value));
    const others = ref<string[]>([]);
    function free(parent: string | null) {
        const owner = node(page.value, parent);
        return parent === null || (!! owner && ! owner.source && owner.layout === 'free');
    }
    const selection = computed(() => {
        const n = layer.value;
        if (! n) return [];
        if (childId.value || ! free(n.parent)) return [n.id];
        return [...others.value.filter((id) => node(page.value, id)?.parent === n.parent), n.id];
    });
    const multiple = computed(() => selection.value.length > 1);
    function pickMany(ids: string[], child = '') {
        childId.value = child;
        selected.value = ids.at(- 1) ?? '';
        others.value = ids.slice(0, - 1);
        if (selected.value && innerWidth >= 900) right.value = true;
    }
    function pick(id: string, child = '') {
        pickMany(id ? [id] : [], child);
    }
    function toggleLayer(id: string) {
        const n = node(page.value, id);
        if (! n || childId.value || n.parent !== layer.value?.parent || ! free(n.parent)) return pick(id);
        const ids = selection.value;
        pickMany(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
    }
    function rect(n: Layer): Box {
        return measure(n.id) ?? { ...absolute(page.value, n.id), w: n.w, h: n.h };
    }
    // Free siblings share an origin. Track their live model positions during a drag
    // and only read the DOM for dimensions that depend on layout.
    const groupBoxes = computed(() =>
        multiple.value
            ? selection.value.map((id) => {
                  const item = node(page.value, id)!;
                  const { w, h } =
                      constrained(item) ||
                      item.widthMode === 'hug' ||
                      item.heightMode === 'hug' ||
                      item.parent
                          ? rect(item)
                          : item;
                  return { id, ...absolute(page.value, id), w, h };
              })
            : [],
    );
    const groupBox = computed(() => (groupBoxes.value.length ? union(groupBoxes.value) : undefined));
    function align(axis: 'x' | 'y', fraction: number) {
        const bounds = groupBox.value;
        if (! bounds) return;
        const size = axis === 'x' ? 'w' : 'h';
        change((d) => {
            for (const b of groupBoxes.value) {
                const item = node(d, b.id)!;
                const delta = bounds[axis] + (bounds[size] - b[size]) * fraction - b[axis];
                setGeometry(item, breakpoint.value, { [axis]: node(page.value, b.id)![axis] + delta });
            }
        });
    }
    function nudge(axis: 'x' | 'y', delta: number) {
        change((d) => {
            for (const id of selection.value) {
                setGeometry(node(d, id)!, breakpoint.value, {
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
