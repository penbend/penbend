import { inject } from 'vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import {
    type CanvasAction,
    canvasSnapshot,
    changeIndex,
    clearCanvas,
    initialIndex,
    readCanvas,
    readIndex,
    saveCanvas,
} from '../../core/canvasFiles';
import { canHug, componentHeight, fitFreeFrame } from '../../core/canvasSizing';
import {
    adjustedValue,
    flowSlot,
    gripValue,
    type Handle,
    insertAtSlot,
    spacingPatch,
} from '../../core/directLayout';
import { distances, type Guide, intersects, snap } from '../../core/geometry';
import { canMoveRows, type Destination, editRow, moveRows, type RowEdit } from '../../core/layerActions';
import { resolveTarget, type SelectionMode, selectionPath, type SelectionTarget } from '../../core/layerSelection';
import { detachEdits } from '../../core/metrics';
import {
    absolute,
    add,
    atBreakpoint,
    blockedLayer,
    bounds,
    type Box,
    type Breakpoint,
    children,
    cloneTree,
    commit,
    copy,
    descendants,
    drawBox,
    frameAt,
    type History,
    history,
    type Kind,
    type Layer,
    layoutKeys,
    local,
    moveInto,
    node,
    ordered,
    type Page,
    placePreview,
    type Point,
    removeTree,
    reorder,
    resizeBox,
    setSource,
    travel,
} from '../../core/model';
import { constrained } from '../../core/model.ts';
import { outletAt } from '../../frameworks/vue/slotOutlets';
import { fileKey } from '../host';
import { type ComponentFocus, focusPage, mergeFocus } from '../interactions/componentFocus';
import { setGeometry, useSelection } from '../layers/useSelection';
import { childViews, componentHeights, inlineWidths, previewFor, slotPositions } from '../preview/session';
import { reviewFrame } from '../review/reviewFrame';


export function useCanvas(duplicateChild: () => void, reopen: () => void, dropFrame: () => boolean) {
    const h = ref<History>(history());
    const stage = ref<HTMLElement>();
    const live = ref<Page>();
    const movingFrame = ref<{ id: string; point: Point; clientX: number; clientY: number }>();
    const focus = ref<ComponentFocus>();
    const working = computed(() => (focus.value ? focusPage(h.value.current, focus.value) : undefined));
    const breakpoint = ref<'base' | Breakpoint>('base');
    // Export and creation need unprojected values, even while editing a breakpoint.
    const basePage = computed(() => working.value ?? h.value.current);
    const preview = ref<{ id: string; style: Partial<Layer> }>();
    const documentPage = computed(() => {
        const doc = atBreakpoint(live.value ?? basePage.value, breakpoint.value);
        if (! componentHeights.size) return doc;
        return { ...doc, nodes: doc.nodes.map((n) => componentHeight(n, componentHeights)) };
    });
    const page = computed<Page>(() => {
        const doc = documentPage.value;
        const active = preview.value;
        if (! active) return doc;
        return {
            ...doc,
            nodes: doc.nodes.map((n) =>
                n.id === active.id ? componentHeight({ ...n, ...active.style }, componentHeights) : n,
            ),
        };
    });
    function clearBreakpoint(key?: (typeof layoutKeys)[number]) {
        if (breakpoint.value === 'base') return;
        change((d) => {
            const n = node(d, selected.value);
            if (! n?.responsive || breakpoint.value === 'base') return;
            const values = n.responsive[breakpoint.value];
            if (values && key) delete values[key];
            if (! key || ! values || ! Object.keys(values).length) delete n.responsive[breakpoint.value];
        });
    }
    const context = ref<Page>();
    let camera = { x: 0, y: 0, zoom: 1 };
    function enterFocus(target: ComponentFocus) {
        if (focus.value) return;
        camera = { x: tx.value, y: ty.value, zoom: scale.value };
        context.value = h.value.current;
        breakpoint.value = 'base';
        focus.value = target;
        tool();
        tab.value = 'Design';
        pick(page.value.nodes[0].id);
        fitViewport();
    }
    function exitFocus() {
        const previous = focus.value;
        if (! previous) return;
        breakpoint.value = 'base';
        focus.value = undefined;
        context.value = undefined;
        tx.value = camera.x;
        ty.value = camera.y;
        scale.value = camera.zoom;
        tool();
        pick(node(page.value, previous.owner) ? previous.owner : '');
    }
    function saveEdit(d: Page) {
        detachEdits(d);
        if (! focus.value) return commit(h.value, d);
        if (d.nodes[0]?.id !== working.value?.nodes[0]?.id) {
            toast('Keep the component root.');
            return;
        }
        try {
            commit(h.value, mergeFocus(h.value.current, focus.value, d));
        } catch (error) {
            toast((error as Error).message);
            pick(working.value?.nodes[0].id ?? '');
        }
    }
    const left = ref(innerWidth >= 900),
        right = ref(left.value),
        tab = ref('Design');
    const {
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
    } = useSelection(page, breakpoint, right, measure, change);
    const activeSlot = ref('');
    const slotDrop = ref<{ dest: Destination; box: Box; name: string; point: Point }>();
    function pickSlot(id: string, name: string) {
        pick(id);
        activeSlot.value = name;
    }
    function outlets(owner?: Layer) {
        if (
            ! owner?.source ||
            owner.linked ||
            owner.id.startsWith('definition-') ||
            blockedLayer(page.value, owner.id)
        )
            return;
        return previewFor(owner.source)?.entry?.slots;
    }
    function slotFor(owner: Layer, requested?: string) {
        const names = Object.keys(outlets(owner) ?? {});
        const wanted = requested || (owner.id === selected.value && activeSlot.value);
        if (wanted && names.includes(wanted)) return wanted;
        if (names.includes('default')) return 'default';
        if (names.length === 1) return names[0];
    }
    function pointerOutlet(owner: Layer, point: Point) {
        const standard = slotFor(owner);
        if (standard) return standard;
        const options = Object.keys(outlets(owner) ?? {});
        if (! options.length) return;
        const box = rect(owner);
        return outletAt(options, (point.x - box.x) / box.w);
    }
    function fitSlot(owner: Layer) {
        if (! owner.widthMode && inlineWidths.has(owner.id) && owner.w === inlineWidths.get(owner.id))
            owner.widthMode = 'hug';
    }
    function resetSlot(id: string, name: string) {
        change((d) => {
            const owner = node(d, id);
            if (! owner?.source || (name && ! Object.hasOwn(outlets(owner) ?? {}, name))) return;
            for (const item of children(d, id))
                if (item.slotName && (! name || item.slotName === name)) removeTree(d, item.id);
            if (owner.source.slots) {
                delete owner.source.slots[name];
                if (! name || ! Object.keys(owner.source.slots).length) delete owner.source.slots;
            }
        });
        pickSlot(id, name);
    }
    function findSlot(ev: PointerEvent, point: Point, moving: Layer[]) {
        if (ev.shiftKey || moving.some((n) => n.linked)) return;
        const skip = new Set(
            moving.flatMap((n) => [n.id, ...descendants(page.value, n.id).map((child) => child.id)]),
        );
        const elements = document.elementsFromPoint(ev.clientX, ev.clientY);
        const row = elements.find((el) => el.matches('[data-outlet]')) as HTMLElement | undefined;
        const hit =
            row?.dataset.owner ||
            elements
                .find((el) => {
                    const id = el.getAttribute('data-layer');
                    return id && ! skip.has(id) && ! el.matches('.board-name') && stage.value?.contains(el);
                })
                ?.getAttribute('data-layer');
        if (! hit) return;
        let owner = node(page.value, hit);
        if (owner?.slotName && ! outlets(owner)) owner = node(page.value, owner.parent);
        if (! owner || skip.has(owner.id)) return;
        const pressed = elements.find(
            (el) =>
                el.matches('[data-slot-name]') &&
                el.closest('[data-layer]')?.getAttribute('data-layer') === owner.id,
        );
        const name =
            slotFor(
                owner,
                row?.dataset.outlet ?? pressed?.getAttribute('data-slot-name') ?? undefined,
            ) ?? pointerOutlet(owner, point);
        if (! name) return;
        const box = rect(owner);
        const beforeText = ! row && point.x < box.x + box.w / 2;
        return {
            dest: { parent: owner.id, slotName: name, beforeText },
            box,
            point,
            name: owner.name + ' · ' + name + ' slot',
        };
    }
    function updateRow(id: string, key: RowEdit, name?: string) {
        const d = copy(basePage.value);
        if (focus.value && id === d.nodes[0]?.id) return;
        if (editRow(d, id, key, name)) saveEdit(d);
    }
    function moveLayers(ids: string[], dest: Destination) {
        const d = copy(basePage.value);
        if (focus.value && (! dest.parent || ids.includes(d.nodes[0]?.id))) return;
        const owner = node(d, dest.parent);
        if (dest.slotName && (! owner || ! Object.hasOwn(outlets(owner) ?? {}, dest.slotName))) return;
        if (! moveRows(d, ids, dest, measure, breakpoint.value)) return;
        if (owner && dest.slotName) fitSlot(owner);
        saveEdit(d);
        pickMany(free(dest.parent) ? ids : ids.slice(- 1));
    }
    watch([page, selection], () => {
        if (selection.value.some((id) => blockedLayer(page.value, id)))
            pickMany(selection.value.filter((id) => ! blockedLayer(page.value, id)));
    });
    const layers = computed(() => ordered(page.value));
    const drawing = ref<Kind>();
    const hand = ref(false),
        space = ref(false),
        hover = ref(''),
        modal = ref<
            | false
            | 'extract'
            | 'variants'
            | 'export'
            | 'review'
            | 'colors'
            | 'github'
            | 'impact'
            | 'compare'
            | 'create'
            | 'changes'
            | 'archive'
        >(false),
        editing = ref('');
    const library = ref(false);
    const pan = computed(() => hand.value || space.value);
    const measured = ref<{
        localPosition?: Point
        id: string
        x: number
        y: number
        w: number
        h: number
    }>();
    const box = computed(() =>
        layer.value
            ? {
                  ...layer.value,
                  ...absolute(page.value, layer.value.id),
                  ...(measured.value?.id === selected.value ? measured.value : {}),
              }
            : null,
    );
    const tx = ref(0),
        ty = ref(0),
        scale = ref(1);
    // During camera animation the rendered transform can differ from the target zoom.
    function layerElement(id: string) {
        return stage.value?.querySelector<HTMLElement>(
            '.world [data-layer="' + CSS.escape(id) + '"]:not(.board-name):not(.focus-backdrop *)',
        );
    }
    function reviewInstance(draft: Layer) {
        const current = layer.value;
        const id = current?.linked && current.linked === draft.linked ? current.id : draft.id;
        return reviewFrame(node(page.value, id) ?? draft, layerElement(id));
    }
    function measure(id: string) {
        const world = stage.value?.querySelector('.world');
        const el = layerElement(id);
        if (! world || ! el) return;
        const rect = el.getBoundingClientRect();
        const origin = world.getBoundingClientRect();
        const zoom = new DOMMatrixReadOnly(getComputedStyle(world).transform).a;
        const round = (v: number) => Math.round((v / zoom) * 100) / 100;
        return {
            id,
            x: round(rect.x - origin.x),
            y: round(rect.y - origin.y),
            w: round(rect.width),
            h: round(rect.height),
        };
    }
    const insertion = ref<{
        parent: string
        before?: string
        marker: Box
        ghost: Box
        label: string
        group?: boolean
    }>();
    // Preview the slot in CSS to avoid moving iframe nodes on each pointer event.
    // The document order changes once, when the pointer is released.
    const previewOrder = computed(() => {
        const slot = insertion.value;
        if (! slot || slot.group) return;
        const ids = children(page.value, slot.parent)
            .map((n) => n.id)
            .filter((id) => id !== selected.value);
        ids.splice(slot.before ? ids.indexOf(slot.before) : ids.length, 0, selected.value);
        return Object.fromEntries(ids.map((id, i) => [id, i]));
    });
    // Top-level boards and fixed frames already render at their live model bounds.
    // Nested and hug-sized layers also depend on CSS layout. Pointer moves mutate
    // the same draft, so watch the geometry itself as well as page replacements.
    const layoutGeometry = computed(() => {
        const n = layer.value;
        if (! n || (! n.parent && ! constrained(n) && n.widthMode !== 'hug' && n.heightMode !== 'hug'))
            return;
        return {
            id: n.id,
            parent: n.parent,
            x: n.x,
            y: n.y,
            w: n.w,
            h: n.h,
            padding: n.padding,
            gap: n.gap,
            positionInSlot: n.parent && n.slotName ? slotPositions.get(n.parent)?.[n.id] : undefined,
            inlineWidth: n.source && n.widthMode === 'hug' ? inlineWidths.get(n.id) : undefined,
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
    function positionOf(d: Page, id: string | null) {
        return (id && measure(id)) || absolute(d, id);
    }
    function frameUnder(d: Page, x: number, y: number, exclude?: string | string[]) {
        return frameAt(d, x, y, exclude, measure);
    }
    const message = ref('');
    let timeout = 0;
    function toast(text: string) {
        message.value = text;
        clearTimeout(timeout);
        timeout = window.setTimeout(() => (message.value = ''), 3000);
    }
    const file = inject(fileKey, null);
    const snapshot = inject(canvasSnapshot, null);
    const storage = () => snapshot?.store ?? file?.store ?? localStorage;
    const canvases = ref(initialIndex());
    const activeCanvas = computed(() =>
        canvases.value.items.find((item) => item.id === canvases.value.active)!,
    );
    let lastSaved: string | null = null;
    let blocked = false;
    const saveWarning = ref('');
    try {
        canvases.value = readIndex(storage());
        const state = readCanvas(storage(), canvases.value.active);
        h.value = state.history;
        if (snapshot) pick(snapshot.selected);
        lastSaved = state.raw;
    } catch {
        blocked = true;
        saveWarning.value = 'Could not read the previous canvas. Saving is paused.';
    }
    if (file)
        watch(file.revision, () => {
            const before = canvases.value.active;
            canvases.value = readIndex(file.store);
            const state = readCanvas(file.store, canvases.value.active);
            lastSaved = state.raw;
            if (
                before !== canvases.value.active ||
                JSON.stringify(state.history.current) !== JSON.stringify(h.value.current)
            ) {
                h.value = state.history;
                if (! node(h.value.current, selected.value)) pick('');
            }
        });
    function persist(data: History) {
        try {
            lastSaved = saveCanvas(storage(), canvases.value.active, data, lastSaved);
            saveWarning.value = '';
        } catch (e) {
            saveWarning.value =
                e instanceof Error && ! (e instanceof DOMException)
                    ? e.message
                    : 'Could not save this canvas. Check browser storage before leaving.';
        }
    }
    watch(
        h,
        () => {
            if (! blocked && (! file || JSON.stringify(h.value) !== lastSaved)) persist(h.value);
        },
        { deep: true },
    );
    function manageCanvas(action: CanvasAction | { type: 'clear' }) {
        if (blocked || saveWarning.value) throw Error(saveWarning.value);
        if (action.type === 'clear') {
            const next = { ...h.value };
            clearCanvas(next);
            persist(next);
            if (saveWarning.value) throw Error(saveWarning.value);
            h.value = next;
            pick('');
            tool();
            fit();
            toast('Canvas cleared. Undo to restore it.');
            return;
        }
        if (action.type === 'open' && action.id === activeCanvas.value.id) {
            fit();
            return;
        }
        const updated = changeIndex(storage(), action);
        if (action.type === 'rename') canvases.value = updated;
        else reopen();
    }
    function change(fn: (d: Page) => void) {
        const d = copy(basePage.value);
        fn(d);
        saveEdit(d);
    }
    function tool(kind?: Kind) {
        drawing.value = kind;
        hand.value = false;
    }
    watch(
        [selected, childId],
        () => {
            activeSlot.value = '';
            preview.value = undefined;
        },
        { flush: 'sync' },
    );
    function previewStyle(style?: Partial<Layer>) {
        preview.value = style ? { id: selected.value, style } : undefined;
    }
    function createToken(key: 'fill' | 'border', name: string, color: string) {
        if (
            ! /^[a-z][\w-]{0,80}$/i.test(name) ||
            name in page.value.tokens ||
            ! /^#[0-9a-f]{6}$/i.test(color)
        )
            return;
        change((d) => {
            const n = node(d, selected.value);
            if (! n) return;
            d.tokens[name] = color;
            const value = 'var(--' + name + ')';
            if (key === 'fill') setGeometry(n, breakpoint.value, { fill: value });
            else n.border = value;
        });
    }
    function commitText(
        id: string,
        source: NonNullable<Layer['source']>,
        sizing: Pick<Partial<Layer>, 'widthMode' | 'heightMode'>,
    ) {
        // Blur may finish after another layer has been selected or started moving.
        function apply(d: Page) {
            const item = node(d, id);
            if (! item?.source) return;
            Object.assign(item, sizing);
            setSource(d, item, source);
        }
        change(apply);
        if (live.value) apply(live.value);
    }
    function patch(value: Partial<Layer>) {
        change((d) => {
            const n = node(d, selected.value);
            if (! n) return;
            // Follow an inline control's label only when the drop gave it its natural width.
            if (value.source?.slots && ! n.widthMode && n.w === inlineWidths.get(n.id))
                n.widthMode = 'hug';
            if (value.layout === 'free' && layer.value?.layout !== 'free') {
                const origin = positionOf(d, n.id);
                for (const child of children(d, n.id)) {
                    const b = measure(child.id);
                    const pos = b
                        ? { x: Math.round(b.x - origin.x), y: Math.round(b.y - origin.y) }
                        : local(d, child);
                    if (breakpoint.value === 'base') Object.assign(child, pos);
                    else Object.assign(((child.responsive ??= {})[breakpoint.value] ??= {}), pos);
                }
                if (layer.value?.widthMode === 'hug') value.widthMode = 'fixed';
                if (layer.value?.heightMode === 'hug') value.heightMode = 'fixed';
            }
            if (breakpoint.value !== 'base' && ! n.source) {
                const values = { ...value };
                const mode = breakpoint.value;
                for (const key of layoutKeys)
                    if (key in values && (n.parent || (key !== 'x' && key !== 'y'))) {
                        const responsive = (n.responsive ??= {});
                        const styles = (responsive[mode] ??= {});
                        Object.assign(styles, { [key]: values[key] });
                        delete values[key];
                    }
                Object.assign(n, values);
            } else Object.assign(n, value);
            if (value.source) setSource(d, n, value.source);
            if (value.name && n.linked) {
                for (const other of d.nodes) if (other.linked === n.linked) other.name = value.name;
            }
        });
    }
    // Repeat the final, snapped displacement only on this history entry and selection.
    let repeat: { page: Page; from: string[]; to: string[]; mode: string } | undefined;
    function previousCopies(ids: string[]) {
        return repeat?.page === basePage.value &&
            repeat.mode === breakpoint.value &&
            repeat.to.length === ids.length &&
            ids.every((id, i) => id === repeat!.to[i])
            ? repeat.from
            : undefined;
    }
    function rememberCopies(from: string[] | undefined, to: string[]) {
        if (from) repeat = { page: basePage.value, from, to, mode: breakpoint.value };
    }
    function duplicate() {
        if (! layer.value) return;
        const ids = selection.value;
        const from = previousCopies(ids);
        const copies: string[] = [];
        change((d) => {
            ids.forEach((id, i) => {
                const current = node(page.value, id)!;
                const previous = from && node(page.value, from[i]);
                const flow = ! free(current.parent);
                const step =
                    previous && previous.parent === current.parent && ! flow ? previous : undefined;
                const siblings = children(d, current.parent);
                const next = siblings[siblings.findIndex((n) => n.id === id) + 1];
                const clone = cloneTree(d, id, 0, 0);
                if (flow) insertAtSlot(d, clone.id, next?.id);
                else
                    setGeometry(clone, breakpoint.value, {
                        x: current.x + (step ? current.x - step.x : 24),
                        y: current.y + (step ? current.y - step.y : 24),
                    });
                copies.push(clone.id);
            });
            pickMany(copies);
        });
        rememberCopies(ids, copies);
    }
    function remove() {
        if (! layer.value) return;
        change((d) => selection.value.forEach((id) => removeTree(d, id)));
        pick('');
    }
    function order(step: - 1 | 1) {
        change((d) => reorder(d, selected.value, step));
    }
    function parent(id: string | null) {
        change((d) => moveInto(d, selected.value, id));
    }
    function undo(step: - 1 | 1) {
        const blank = ! page.value.nodes.length;
        const before = layer.value;
        const primary = before?.linked && page.value.nodes.find((n) => n.linked === before.linked);
        const group = multiple.value;
        travel(h.value, step);
        if (group) pickMany(selection.value);
        if (focus.value && ! working.value) return exitFocus();
        if (! layer.value && primary && node(page.value, primary.id)) pick(primary.id, childId.value);
        if (! layer.value) {
            pick('');
            if (blank !== ! page.value.nodes.length) fit();
        } else if (
            before?.source &&
            ! layer.value.parent &&
            (before.linked !== layer.value.linked || before.w !== layer.value.w)
        )
            fitViewport();
    }
    function fit() {
        fitBounds(
            bounds({
                ...page.value,
                nodes: page.value.nodes.filter((n) => ! blockedLayer(page.value, n.id, true)),
            }),
        );
    }
    function fitViewport(id?: string) {
        const active = id ? node(page.value, id) : layer.value;
        if (! active) return;
        const nodes = active.linked
            ? page.value.nodes.filter((n) => n.linked === active.linked)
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
    function fitBounds(b: ReturnType<typeof bounds>) {
        const root = stage.value;
        if (! root) return;
        const responsive = !! layer.value?.source && ! layer.value.parent;
        scale.value = ! layers.value.length
            ? 1
            : Math.max(
                  0.03,
                  Math.min(
                      1.35,
                      (root.clientWidth - 78) / b.w,
                      (root.clientHeight - (responsive ? 184 : 135)) / b.h,
                  ),
              );
        tx.value = (root.clientWidth - b.w * scale.value) / 2 - b.x * scale.value;
        ty.value =
            (root.clientHeight - b.h * scale.value) / 2 - b.y * scale.value + (responsive ? 4 : - 8);
    }
    function zoom(f: number, x = stage.value!.clientWidth / 2, y = stage.value!.clientHeight / 2) {
        const z = Math.max(0.03, Math.min(6, scale.value * f));
        tx.value = x - ((x - tx.value) * z) / scale.value;
        ty.value = y - ((y - ty.value) * z) / scale.value;
        scale.value = z;
    }
    function wheel(e: WheelEvent) {
        const b = stage.value!.getBoundingClientRect();
        zoom(Math.exp(- e.deltaY * (e.ctrlKey ? 0.009 : 0.0016)), e.clientX - b.left, e.clientY - b.top);
    }
    function position(e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
        const b = stage.value!.getBoundingClientRect();
        return {
            x: Math.round((e.clientX - b.left - tx.value) / scale.value),
            y: Math.round((e.clientY - b.top - ty.value) / scale.value),
        };
    }
    function createFrame(name: string, w: number, h: number) {
        const b = stage.value!.getBoundingClientRect();
        const pos = position({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 });
        const parent = working.value?.nodes[0]?.id ?? null;
        const origin = positionOf(page.value, parent);
        change((d) => {
            const frame = add(
                d,
                'frame',
                Math.round(pos.x - origin.x - w / 2),
                Math.round(pos.y - origin.y - h / 2),
                parent,
            );
            Object.assign(frame, { w, h, name });
            placePreview(d, frame);
            pick(frame.id);
        });
        tool();
        if (! parent) fitViewport();
    }
    function addCentered(kind: Kind, e?: DragEvent, initial: Partial<Layer> = {}) {
        let shifted = false;
        const b = stage.value!.getBoundingClientRect();
        const pos = position(e ?? { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 });
        change((d) => {
            const target = e
                ? frameUnder(d, pos.x, pos.y)
                : layer.value?.kind === 'frame'
                  ? layer.value.id
                  : kind === 'vue'
                    ? null
                    : frameUnder(d, pos.x, pos.y);
            const frame = node(d, target),
                p = positionOf(d, target);
            const n = add(d, kind, 0, 0, target);
            Object.assign(n, initial);
            n.x = Math.round((! e && frame ? frame.w / 2 : pos.x - p.x) - n.w / 2);
            n.y = Math.round((! e && frame ? frame.h / 2 : pos.y - p.y) - n.h / 2);
            if (! e && kind === 'vue') shifted = placePreview(d, n);
            pick(n.id);
        });
        tool();
        return shifted;
    }
    function textEdit(id: string) {
        if (node(page.value, id)?.kind !== 'text') return;
        pick(id);
        editing.value = id;
        nextTick(() => {
            const input = stage.value?.querySelector<HTMLElement>('.direct-text');
            if (! input) return;
            input.focus({ preventScroll: true });
            const range = document.createRange();
            range.selectNodeContents(input);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
        });
    }
    function finishText(value?: string) {
        const id = editing.value;
        editing.value = '';
        if (id && value !== undefined)
            change((d) => {
                const target = node(d, id);
                if (target) target.text = value;
            });
    }
    const pointed = ref<SelectionTarget>();
    const deepKey = ref(false);
    function rawTarget(el: Element | null) {
        const layer = el?.closest<HTMLElement>('[data-layer]')?.dataset.layer;
        if (! layer) return;
        return { layer, child: el?.closest<HTMLElement>('[data-child]')?.dataset.child ?? '' };
    }
    function pathFor(t: SelectionTarget) {
        return selectionPath(page.value, t, childViews.get(t.layer));
    }
    const currentPath = computed(() => pathFor({ layer: selected.value, child: childId.value }));
    function resolve(t: SelectionTarget | undefined, mode: SelectionMode) {
        if (t && ! blockedLayer(page.value, t.layer))
            return resolveTarget(pathFor(t), currentPath.value, mode);
    }
    function targetAt(el: Element | null, mode: SelectionMode) {
        return resolve(rawTarget(el), mode);
    }
    function point(e?: PointerEvent) {
        if (! e || e.buttons) {
            pointed.value = undefined;
            return;
        }
        altKey.value = e.altKey;
        deepKey.value = e.metaKey || e.ctrlKey;
        // Pointer capture ends on the stage, even when the pointer is over a child.
        const hit = rawTarget(
            e.type === 'pointerup'
                ? document.elementFromPoint(e.clientX, e.clientY)
                : (e.target as Element),
        );
        if (hit?.layer !== pointed.value?.layer || hit?.child !== pointed.value?.child)
            pointed.value = hit;
    }
    const canvasHover = computed(() => {
        if (pan.value || drawing.value || editing.value || live.value) return;
        return resolve(pointed.value, deepKey.value ? 'deep' : 'shallow');
    });
    const hoverHint = computed(() => {
        const target = canvasHover.value;
        if (
            ! target ||
            altKey.value ||
            (target.layer === selected.value && (target.child ?? '') === childId.value)
        )
            return;
        const n = node(page.value, target.layer);
        if (! n || (! n.parent && ! target.child)) return;
        const child = childViews.get(n.id)?.find((v) => v.id === target.child);
        const b = rect(n);
        const size = child ?? b;
        return {
            x: b.x + (child?.x ?? 0),
            y: b.y + (child?.y ?? 0),
            label: (child?.name ?? n.name) + ' · ' + Math.round(size.w) + ' × ' + Math.round(size.h),
        };
    });
    const spacing = ref<Guide[]>([]);
    const adjusting = ref<{ handle: Handle; index: number }>();
    function adjust(e: PointerEvent, handle: Handle, index: number) {
        if (cancel || e.button !== 0 || ! box.value || multiple.value || pan.value || drawing.value)
            return;
        const base = box.value;
        const initial = gripValue(base, handle);
        point();
        adjusting.value = { handle, index };
        capture(
            e,
            (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                const dx = ev.clientX - e.clientX,
                    dy = ev.clientY - e.clientY;
                if (! live.value && Math.hypot(dx, dy) < 2) return;
                const value = adjustedValue(handle, initial, dx, dy, scale.value, base);
                if (! live.value) live.value = copy(basePage.value);
                const patch = spacingPatch(base, handle, value, ev.altKey, ev.shiftKey);
                setGeometry(node(live.value, base.id)!, breakpoint.value, patch);
            },
            (abort) => {
                if (! abort && live.value && layer.value && gripValue(layer.value, handle) !== initial)
                    saveEdit(live.value);
                live.value = undefined;
                adjusting.value = undefined;
            },
        );
    }

    function flowGeometry(parent: string | null) {
        const container = node(page.value, parent);
        if (! container || container.layout === 'free') return;
        const cells = children(page.value, parent)
            .filter((n) => ! n.hidden)
            .map((n) => ({ ...rect(n), id: n.id }));
        return { parent: container.id, frame: rect(container), layout: container.layout, cells };
    }
    function flowTarget(
        flow: NonNullable<ReturnType<typeof flowGeometry>>,
        id: string,
        point: Point,
        ghost: Box,
        count = 1,
    ) {
        const slot = flowSlot(flow.frame, flow.cells, flow.layout, id, point);
        const rest = flow.cells.filter((c) => c.id !== id);
        const index = slot.before ? rest.findIndex((c) => c.id === slot.before) : rest.length;
        const title = node(page.value, flow.parent)?.name ?? 'Frame';
        const position = count === 1 ? String(index + 1) : index + 1 + '–' + (index + count);
        return {
            parent: flow.parent,
            ghost,
            ...slot,
            group: count > 1,
            label: title + ' · ' + position + ' of ' + (rest.length + count),
        };
    }
    function componentFrame(id: string, point?: Point) {
        const d = page.value;
        if (focus.value || blockedLayer(d, id)) return;
        let frame = node(d, id);
        if (point && frame?.slotName && ! outlets(frame)) frame = node(d, frame.parent);
        const slotName = frame && (point ? pointerOutlet(frame, point) : slotFor(frame));
        if (slotName && frame) {
            const box = rect(frame);
            return {
                id: frame.id,
                name: frame.name + ' · ' + slotName + ' slot',
                box,
                x: 0,
                y: 0,
                marker: box,
                slotName,
                beforeText: !! point && point.x < box.x + box.w / 2,
            };
        }
        while (point && frame && frame.kind !== 'frame') frame = node(d, frame.parent);
        if (frame?.kind !== 'frame') return;
        const box = rect(frame);
        const center = point ?? { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        const x = center.x - box.x,
            y = center.y - box.y;
        if (x < 0 || y < 0 || x > box.w || y > box.h) return;
        const flow = point && flowGeometry(frame.id);
        const slot = flow?.cells.length ? flowSlot(box, flow.cells, flow.layout, '', center) : undefined;
        return {
            id: frame.id,
            name: frame.name,
            box,
            x,
            y,
            before: slot?.before,
            marker: slot?.marker ?? box,
        };
    }
    function addToFrame(
        dest: NonNullable<ReturnType<typeof componentFrame>>,
        initial: Pick<Layer, 'source' | 'name' | 'w' | 'h'>,
    ) {
        const { id, box, x, y, before } = dest;
        const offset = (center: number, size: number, extent: number) =>
            Math.round(Math.max(0, Math.min(center - size / 2, extent - size)));
        change((d) => {
            const n = add(d, 'vue', offset(x, initial.w, box.w), offset(y, initial.h, box.h), id);
            Object.assign(n, initial);
            if (dest.slotName) {
                n.slotName = dest.slotName;
                if (dest.beforeText) n.beforeText = true;
                fitSlot(node(d, id)!);
            }
            if (before) insertAtSlot(d, n.id, before);
            pick(n.id);
        });
        tool();
        tab.value = 'Design';
    }
    const guides = ref<Guide[]>([]);
    const marquee = ref<Box>();
    const altKey = ref(false);
    function targetBox(t: SelectionTarget) {
        const owner = node(page.value, t.layer);
        if (! owner) return;
        const base = rect(owner);
        if (! t.child) return base;
        const site = childViews.get(t.layer)?.find((c) => c.id === t.child);
        if (site) return { x: base.x + site.x, y: base.y + site.y, w: site.w, h: site.h };
    }
    const gaps = computed(() => {
        const hit = canvasHover.value;
        if (! altKey.value || ! hit || marquee.value || modal.value || library.value) return [];
        const from = groupBox.value ?? targetBox({ layer: selected.value, child: childId.value });
        const to = targetBox(hit);
        return from && to ? distances(from, to) : [];
    });
    function snapTargets(parent: string | null, excluded: string[]) {
        if (! free(parent)) return [];
        const peers = children(page.value, parent).filter((n) => ! n.hidden && ! excluded.includes(n.id));
        const container = node(page.value, parent);
        if (container) peers.push(container);
        return peers.map(rect);
    }
    function magnet(ev: PointerEvent, b: Box, targets: Box[], handle = '') {
        const result = snap(b, ev.metaKey || ev.ctrlKey ? [] : targets, scale.value, handle);
        guides.value = result.guides;
        spacing.value = result.spacing;
        return result;
    }
    function marqueeSelect(e: PointerEvent, start: Point) {
        const before = selection.value,
            child = childId.value;
        const keep = e.shiftKey && ! child && ! layer.value?.parent ? before : [];
        const candidates = children(page.value, null)
            .filter((n) => ! n.locked && ! n.hidden)
            .map((n) => ({ id: n.id, box: rect(n) }));
        if (! e.shiftKey) pick('');
        capture(
            e,
            (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                if (! marquee.value && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3)
                    return;
                const p = position(ev);
                const area = {
                    x: Math.min(start.x, p.x),
                    y: Math.min(start.y, p.y),
                    w: Math.abs(start.x - p.x),
                    h: Math.abs(start.y - p.y),
                };
                marquee.value = area;
                pickMany([
                    ...new Set([
                        ...keep,
                        ...candidates.filter((c) => intersects(area, c.box)).map((c) => c.id),
                    ]),
                ]);
            },
            (abort) => {
                marquee.value = undefined;
                if (abort) pickMany(before, child);
            },
        );
    }
    function moveGroup(e: PointerEvent, start: Point, d: Page, hit: string) {
        const before = selection.value;
        const parent = layer.value!.parent;
        const bounds = groupBox.value!;
        let destination: Destination | undefined;
        const targets = snapTargets(parent, e.altKey ? [] : before);
        const items = before.map((id) => {
            const { x, y } = node(page.value, id)!;
            return { id: e.altKey ? cloneTree(d, id, 0, 0).id : id, x, y };
        });
        let moved = false;
        capture(
            e,
            (ev) => {
                if (ev.pointerId !== e.pointerId) return;
                if (! moved) {
                    if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
                    moved = true;
                    live.value = d;
                    pickMany(items.map((i) => i.id));
                }
                const p = position(ev),
                    dx = p.x - start.x,
                    dy = p.y - start.y;
                slotDrop.value = findSlot(
                    ev,
                    p,
                    items.map((item) => node(live.value!, item.id)!),
                );
                const ghost = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
                const ids = items.map((i) => i.id);
                const target = slotDrop.value ? null : frameUnder(page.value, p.x, p.y, ids);
                destination =
                    target && target !== parent && canMoveRows(live.value!, ids, { parent: target })
                        ? { parent: target }
                        : undefined;
                const flow = destination && flowGeometry(destination.parent);
                insertion.value = flow ? flowTarget(flow, '', p, ghost, ids.length) : undefined;
                if (destination) destination.before = insertion.value?.before;
                hover.value = destination?.parent ?? '';
                const offset = magnet(ev, ghost, destination ? [] : targets);
                for (const item of items) {
                    setGeometry(node(live.value!, item.id)!, breakpoint.value, {
                        x: item.x + dx + offset.dx,
                        y: item.y + dy + offset.dy,
                    });
                }
            },
            (abort) => {
                guides.value = [];
                spacing.value = [];
                const drop = slotDrop.value;
                slotDrop.value = undefined;
                hover.value = '';
                insertion.value = undefined;
                if (abort) pickMany(before);
                else if (drop) {
                    const ids = items.map((item) => item.id);
                    if (moveRows(live.value!, ids, drop.dest, measure, breakpoint.value)) {
                        fitSlot(node(live.value!, drop.dest.parent)!);
                        saveEdit(live.value!);
                        pick(ids.at(- 1)!);
                    } else pickMany(before);
                } else if (moved) {
                    const ids = items.map((i) => i.id);
                    const from = e.altKey ? before : previousCopies(before);
                    if (
                        destination &&
                        moveRows(live.value!, ids, destination, measure, breakpoint.value)
                    ) {
                        saveEdit(live.value!);
                        if (! free(destination.parent)) pick(ids.at(- 1)!);
                    } else {
                        saveEdit(live.value!);
                        rememberCopies(from, ids);
                    }
                } else if (e.shiftKey) toggleLayer(hit);
                else pick(hit);
                live.value = undefined;
            },
        );
    }
    let refreshDrag: ((event: KeyboardEvent) => void) | undefined;
    let cancel: (() => void) | undefined;
    const resizing = ref(false);
    function supportsHug(n: Layer, handle: string) {
        return canHug(n) || inlineWidths.has(n.id) || (/[ns]/.test(handle) && componentHeights.has(n.id));
    }
    function sizeModes(axis: 'w' | 'h') {
        const n = layer.value;
        const options: Array<'fixed' | 'hug' | 'fill'> = ['fixed'];
        if (n && supportsHug(n, axis === 'h' ? 's' : 'e') && ! (n.kind === 'frame' && n.layout === 'free')) options.push('hug');
        if (n && ! free(n.parent) && ! n.slotName) options.push('fill');
        return options;
    }
    function cycleSize(axis: 'w' | 'h') {
        const n = box.value;
        if (! n) return;
        const key = axis === 'w' ? 'widthMode' : 'heightMode';
        const options = sizeModes(axis);
        const next = options[(options.indexOf(n[key] ?? 'fixed') + 1) % options.length];
        patch({ [key]: next, ...(next === 'fixed' ? { [axis]: Math.round(n[axis]) } : {}) });
    }
    function hug(handle: string) {
        const n = layer.value;
        if (! n || ! supportsHug(n, handle)) return;
        if (n.kind === 'frame' && n.layout === 'free') {
            const fit = fitFreeFrame(page.value, n, handle, measure);
            if (! fit) return toast('Add content to fit this frame.');
            change((d) => {
                setGeometry(node(d, n.id)!, breakpoint.value, fit.patch);
                for (const { id, ...offset } of fit.offsets)
                    if (Object.keys(offset).length) setGeometry(node(d, id)!, breakpoint.value, offset);
            });
        } else
            patch({
                ...(/[ew]/.test(handle) && supportsHug(n, 'e') ? { widthMode: 'hug' } : {}),
                ...(/[ns]/.test(handle) ? { heightMode: 'hug' } : {}),
            });
    }
    function begin(e: PointerEvent, hit?: string) {
        if ((e.button !== 0 && e.button !== 1) || cancel) return;
        const target = e.target as HTMLElement;
        if (target.closest('.float,button,textarea,.blank-tools')) return;
        if (editing.value) (document.activeElement as HTMLElement)?.blur();
        const start = position(e),
            corner = target.dataset.corner;
        const movingCanvas = pan.value || e.button === 1;
        const kind = drawing.value;
        const original = selection.value,
            originalChild = childId.value;
        const d = copy(basePage.value);
        let n = node(d, corner ? selected.value : (hit ?? ''));
        let origin = { x: tx.value, y: ty.value };
        if (! movingCanvas) {
            if (kind) {
                const id = frameUnder(d, start.x, start.y);
                origin = positionOf(d, id);
                n = add(d, kind, start.x - origin.x, start.y - origin.y, id);
            } else if (! n) return marqueeSelect(e, start);
            else if (! corner && multiple.value && selection.value.includes(n.id))
                return moveGroup(e, start, d, n.id);
            else if (e.altKey && ! corner) n = cloneTree(d, n.id, 0, 0);
            pick(n.id);
            live.value = d;
        }
        if (focus.value && ! movingCanvas && ! kind && ! corner && n?.id === working.value?.nodes[0].id) {
            live.value = undefined;
            return;
        }
        const initial = n ? { ...(node(page.value, n.id) ?? n) } : undefined;
        const reference = hit && e.altKey && ! kind ? node(page.value, hit) : initial;
        const anchor = reference && ! kind && ! movingCanvas ? rect(reference) : undefined;
        let parent = initial?.parent ?? null;
        let targets = initial && ! kind && ! movingCanvas ? snapTargets(parent, [initial.id]) : [];
        let moved = false;
        let centered = false;
        let flow: ReturnType<typeof flowGeometry>;
        const move = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (movingCanvas) {
                tx.value = origin.x + ev.clientX - e.clientX;
                ty.value = origin.y + ev.clientY - e.clientY;
                return;
            }
            if (! moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
            moved = true;
            const now = position(ev),
                dx = now.x - start.x,
                dy = now.y - start.y;
            const item = node(live.value!, n!.id)!;
            if (kind)
                Object.assign(
                    item,
                    drawBox(initial!.x, initial!.y, initial!.x + dx, initial!.y + dy, ev.shiftKey),
                );
            else if (corner) {
                resizing.value = true;
                const lock = initial!.proportional || (ev.shiftKey && corner.length === 2);
                const raw = resizeBox(anchor!, corner, dx, dy, lock, ev.altKey, initial);
                const offset = magnet(ev, raw, lock || raw.w === 8 || raw.h === 8 ? [] : targets, corner);
                const resized = resizeBox(
                    anchor!,
                    corner,
                    dx + offset.dx,
                    dy + offset.dy,
                    lock,
                    ev.altKey,
                    initial,
                );
                const values: Partial<Layer> = {};
                if (lock || /[we]/.test(corner)) {
                    values.w = resized.w;
                    if (initial!.widthMode && initial!.widthMode !== 'fixed') values.widthMode = 'fixed';
                    if (free(parent) && (corner.includes('w') || ev.altKey || centered))
                        values.x = initial!.x + resized.x - anchor!.x;
                }
                if (lock || /[ns]/.test(corner)) {
                    values.h = resized.h;
                    if (initial!.heightMode && initial!.heightMode !== 'fixed')
                        values.heightMode = 'fixed';
                    if (free(parent) && (corner.includes('n') || ev.altKey || centered))
                        values.y = initial!.y + resized.y - anchor!.y;
                }
                centered = ev.altKey;
                setGeometry(item, breakpoint.value, values);
            } else {
                const raw = { ...anchor!, x: anchor!.x + dx, y: anchor!.y + dy };
                slotDrop.value = findSlot(ev, now, [item]);
                if (slotDrop.value) {
                    hover.value = slotDrop.value.dest.parent!;
                    guides.value = [];
                    spacing.value = [];
                    insertion.value = undefined;
                    movingFrame.value = undefined;
                    return;
                }
                // A frame acting as a flex sibling is a reorder target too. Keep
                // the current row/column until the pointer leaves its bounds.
                const own =
                    initial?.parent && ! initial.slotName && ! free(initial.parent)
                        ? measure(initial.parent)
                        : undefined;
                const inside =
                    own &&
                    now.x >= own.x &&
                    now.x <= own.x + own.w &&
                    now.y >= own.y &&
                    now.y <= own.y + own.h;
                const dest = inside ? own.id : frameUnder(page.value, now.x, now.y, item.id);
                // Hit-test against the original cells so displaced siblings cannot flip the target back.
                if (flow?.parent !== dest) flow = flowGeometry(dest);
                insertion.value = flow ? flowTarget(flow, item.id, now, raw) : undefined;
                if (insertion.value) {
                    // Keep the drop targets still as the pointer crosses a flex row.
                    // Inserting the incoming layer now could displace a slot under the pointer.
                    if (
                        item.parent !== dest &&
                        ! flow?.cells.some((cell) => outlets(node(page.value, cell.id)))
                    )
                        moveInto(live.value!, item.id, dest);
                    hover.value = dest ?? '';
                    guides.value = [];
                    spacing.value = [];
                    movingFrame.value = undefined;
                    return;
                }
                const pos = positionOf(d, dest);
                if (parent !== dest) {
                    parent = dest;
                    targets = snapTargets(dest, [item.id]);
                }
                if (item.parent !== dest) moveInto(live.value!, item.id, dest);
                const offset = magnet(ev, raw, targets);
                setGeometry(item, breakpoint.value, {
                    x: raw.x + offset.dx - pos.x,
                    y: raw.y + offset.dy - pos.y,
                });
                if (
                    ! focus.value &&
                    initial?.kind === 'frame' &&
                    ! initial.group &&
                    ! initial.parent &&
                    ! e.altKey
                ) {
                    movingFrame.value =
                        dest || ev.shiftKey
                            ? undefined
                            : {
                                  id: item.id,
                                  point: now,
                                  clientX: ev.clientX,
                                  clientY: ev.clientY,
                              };
                }
                hover.value = dest || '';
            }
        };
        capture(e, move, (abort) => {
            resizing.value = false;
            hover.value = '';
            if (! live.value) return;
            guides.value = [];
            spacing.value = [];
            const drop = slotDrop.value;
            slotDrop.value = undefined;
            const slot = insertion.value;
            insertion.value = undefined;
            if (! abort && ! moved && kind === 'text' && n) node(live.value, n.id)!.heightMode = 'hug';
            if (abort) pickMany(original, originalChild);
            else if (drop && n) {
                const fresh = copy(basePage.value);
                const originalLayer = node(fresh, n.id);
                const child = originalLayer ?? (hit ? cloneTree(fresh, hit, 0, 0) : undefined);
                if (child && moveRows(fresh, [child.id], drop.dest, measure, breakpoint.value)) {
                    fitSlot(node(fresh, drop.dest.parent)!);
                    saveEdit(fresh);
                    pick(child.id);
                }
            } else if (slot && n) {
                moveInto(live.value, n.id, slot.parent);
                insertAtSlot(live.value, n.id, slot.before);
                saveEdit(live.value);
            } else if (! moved && ! kind && ! corner && hit && (e.shiftKey || e.altKey)) {
                live.value = undefined;
                pickMany(original, originalChild);
                if (e.shiftKey) toggleLayer(hit);
            } else if (! movingFrame.value || ! dropFrame()) {
                const from =
                    hit && moved && ! corner && ! kind
                        ? e.altKey
                            ? [hit]
                            : previousCopies([hit])
                        : undefined;
                saveEdit(live.value);
                if (n && free(n.parent)) rememberCopies(from, [n.id]);
            }
            movingFrame.value = undefined;
            live.value = undefined;
            if (kind) tool();
            if (! abort && kind === 'text') textEdit(selected.value);
        });
    }
    function capture(
        e: PointerEvent,
        move: (event: PointerEvent) => void,
        finish: (abort: boolean) => void,
    ) {
        if (cancel) return;
        const root = stage.value!;
        const done = (abort: boolean) => {
            root.onpointermove =
                root.onpointerup =
                root.onpointercancel =
                root.onlostpointercapture =
                    null;
            cancel = undefined;
            refreshDrag = undefined;
            if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
            finish(abort);
        };
        cancel = () => done(true);
        root.setPointerCapture(e.pointerId);
        let last: PointerEvent | undefined;
        root.onpointermove = (ev) => {
            if (ev.pointerId !== e.pointerId) return;
            last = ev;
            move(ev);
        };
        // Recompute the same point when a modifier changes, even with a still mouse.
        refreshDrag = (key) => {
            if (! last || ! live.value || ! ['Meta', 'Control', 'Shift', 'Alt'].includes(key.key)) return;
            move(
                new PointerEvent('pointermove', {
                    pointerId: e.pointerId,
                    clientX: last.clientX,
                    clientY: last.clientY,
                    altKey: key.altKey,
                    metaKey: key.metaKey,
                    ctrlKey: key.ctrlKey,
                    shiftKey: key.shiftKey,
                }),
            );
        };
        root.onpointerup = (ev) => {
            if (ev.pointerId === e.pointerId) {
                move(ev);
                done(false);
            }
        };
        root.onpointercancel = root.onlostpointercapture = () => done(true);
    }
    function keydown(e: KeyboardEvent) {
        if (document.querySelector('.file-panel:focus-within')) return;
        // Customizable native pickers send key events from the focused option.
        if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLOptionElement) return;
        if (document.querySelector('.paint-picker:popover-open')) return;
        const key = e.key.toLowerCase();
        altKey.value = e.altKey;
        deepKey.value = e.metaKey || e.ctrlKey;
        if (cancel) {
            if (key === 'escape') cancel();
            else if (! e.repeat) refreshDrag?.(e);
            return;
        }
        if (library.value) {
            if (key === 'escape') library.value = false;
            return;
        }
        if (modal.value) {
            if (key === 'escape' && modal.value === 'export') modal.value = false;
            return;
        }
        if (
            key === 'escape' &&
            focus.value &&
            ! editing.value &&
            ! (e.target as Element).matches('input,textarea')
        ) {
            e.preventDefault();
            exitFocus();
            return;
        }
        if ((e.target as Element).matches('input,textarea')) return;
        if (
            (e.target as Element).closest('button:focus-visible, .viewport-bar') &&
            (key === ' ' || key === 'enter')
        )
            return;
        if (key === 'escape') {
            tool();
            const parent = currentPath.value.at(- 2);
            pick(parent?.layer ?? '', parent?.child);
            return;
        }
        if (
            key === 'tab' &&
            layer.value &&
            ! editing.value &&
            ! e.altKey &&
            ! e.metaKey &&
            ! e.ctrlKey &&
            (e.target === document.body || (e.target as Element).closest('.free-canvas, .tree-line')) &&
            ! (e.target as Element).closest('[contenteditable], [role=dialog], button:focus-visible')
        ) {
            const n = layer.value;
            const views = childViews.get(n.id) ?? [];
            const child = views.find((v) => v.id === childId.value);
            const ids = child
                ? views.filter((v) => v.parentId === child.parentId).map((v) => v.id)
                : children(page.value, n.parent)
                      .filter((s) => ! blockedLayer(page.value, s.id) && s.slotName === n.slotName)
                      .map((s) => s.id);
            const index = ids.indexOf(child?.id ?? n.id);
            if (index !== - 1 && ids.length > 1) {
                e.preventDefault();
                const next = ids[(index + (e.shiftKey ? - 1 : 1) + ids.length) % ids.length];
                if (child) pick(n.id, next);
                else pick(next);
                return;
            }
        }
        if (key === 'enter' && layer.value && ! e.metaKey && ! e.ctrlKey) {
            const first = childViews
                .get(selected.value)
                ?.find((v) => (v.parentId ?? '') === childId.value);
            const nested = children(page.value, selected.value).find((n) => ! n.hidden && ! n.locked);
            if (first || nested || layer.value.kind === 'text') {
                e.preventDefault();
                if (first) pick(selected.value, first.id);
                else if (nested) pick(nested.id);
                else textEdit(selected.value);
                return;
            }
        }
        if (childId.value) {
            if ((e.metaKey || e.ctrlKey) && key === 'd') {
                e.preventDefault();
                duplicateChild();
                return;
            }
            if (key === 'delete' || key === 'backspace' || key.startsWith('arrow')) {
                e.preventDefault();
                return;
            }
        }
        if (e.ctrlKey || e.metaKey) {
            if (key === 'd') {
                e.preventDefault();
                duplicate();
            }
            if (key === 'z') {
                e.preventDefault();
                undo(e.shiftKey ? 1 : - 1);
            }
            return;
        }
        if (key === ' ') {
            e.preventDefault();
            space.value = true;
        }
        if (key === '1') fit();
        if (key === 'h') {
            tool();
            hand.value = true;
        }
        if (key === 'v') tool();
        if (key === 'delete' || key === 'backspace') {
            e.preventDefault();
            remove();
        }
        const tools: Record<string, Kind> = { r: 'rect', f: 'frame', o: 'circle', t: 'text', i: 'image' };
        if (tools[key] && ! (key === 'f' && e.shiftKey)) tool(tools[key]);
        if (key.startsWith('arrow') && layer.value) {
            e.preventDefault();
            const axis = ['arrowleft', 'arrowright'].includes(key) ? 'x' : 'y';
            const sign = ['arrowleft', 'arrowup'].includes(key) ? - 1 : 1;
            if (layer.value.parent && node(page.value, layer.value.parent)?.layout !== 'free')
                order(sign);
            else nudge(axis, sign * (e.shiftKey ? 10 : 1));
        }
    }
    const release = (e: Event) => {
        if (e.type === 'blur') {
            cancel?.();
            point();
            deepKey.value = false;
            altKey.value = false;
        } else if (e instanceof KeyboardEvent) {
            refreshDrag?.(e);
            deepKey.value = e.metaKey || e.ctrlKey;
            altKey.value = e.altKey;
        }
        if (e.type === 'blur' || (e as KeyboardEvent).key === ' ') space.value = false;
    };
    onMounted(() => {
        fit();
        window.addEventListener('resize', fit);
        window.addEventListener('keydown', keydown);
        window.addEventListener('keyup', release);
        window.addEventListener('blur', release);
    });
    onUnmounted(() => {
        cancel?.();
        clearTimeout(timeout);
        window.removeEventListener('resize', fit);
        window.removeEventListener('keydown', keydown);
        window.removeEventListener('keyup', release);
        window.removeEventListener('blur', release);
    });
    return {
        focus,
        context,
        enterFocus,
        exitFocus,
        breakpoint,
        clearBreakpoint,
        movingFrame,
        canvases,
        activeCanvas,
        currentPath,
        documentPage,
        resizing,
        hug,
        cycleSize,
        sizeModes,
        supportsHug,
        saveWarning,
        manageCanvas,
        h,
        stage,
        page,
        basePage,
        selected,
        selection,
        multiple,
        toggleLayer,
        updateRow,
        moveLayers,
        groupBox,
        groupBoxes,
        align,
        guides,
        spacing,
        adjust,
        adjusting,
        measure,
        reviewInstance,
        insertion,
        previewOrder,
        showHandles: computed(
            () =>
                ! pan.value &&
                ! drawing.value &&
                ! marquee.value &&
                (!! adjusting.value || (! live.value && ! deepKey.value && ! altKey.value)),
        ),
        gaps,
        marquee,
        childId,
        layer,
        layers,
        drawing,
        hand,
        hover,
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
        pickMany,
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
        componentFrame,
        addToFrame,
        activeSlot,
        slotDrop,
        pickSlot,
        slotFor,
        fitSlot,
        outlets,
        resetSlot,
        textEdit,
        finishText,
        commitText,
        begin,
        point,
        canvasHover,
        hoverHint,
        targetAt,
        capture,
        interacting: () => !! cancel,
        position,
        toast,
    };
}
