import { ref, type Ref, shallowRef, watch } from 'vue';

import { type Cell, type Flow, flowSlot, insertAtSlot } from '../../core/directLayout';
import { type Destination, editRow, moveRows, type RowEdit } from '../../core/layerActions';
import {
    add,
    blockedLayer,
    type Box,
    children,
    copy,
    descendants,
    type Kind,
    type Layer,
    node,
    type Page,
    placePreview,
    type Point,
    removeTree,
} from '../../core/model';
import { outletAt } from '../../frameworks/vue/slotOutlets';
import { componentHeights, inlineWidths, previewFor } from '../preview/session';

import type { CanvasSelection, CanvasSession, CanvasTools } from './session';
import type { CanvasInsertion, CanvasMeasurements, CanvasViewport } from './useViewport';

interface SlotDrop {
    dest: Destination;
    box: Box;
    name: string;
    point: Point;
}

interface FlowGeometry {
    parent: string;
    frame: Box;
    layout: Flow;
    cells: Cell[];
}

interface FrameTarget extends Point {
    id: string;
    name: string;
    box: Box;
    marker: Box;
}

interface ComponentSlot extends FrameTarget {
    slotName: string;
    beforeText: boolean;
    before?: undefined;
}

interface FrameInsertion extends FrameTarget {
    before: string | undefined;
    slotName?: undefined;
    beforeText?: undefined;
}

export type ComponentFrame = ComponentSlot | FrameInsertion;

type PlacedLayer = Pick<Layer, 'source' | 'image' | 'name' | 'w' | 'h'>;

export interface CanvasPlacement {
    activeSlot: Ref<string>;
    slotDrop: Ref<SlotDrop | undefined>;
    pickSlot: (id: string, name: string) => void;
    outlets: (owner?: Layer) => Record<string, string> | undefined;
    slotFor: (owner: Layer, requested?: string) => string | undefined;
    fitSlot: (owner: Layer) => void;
    resetSlot: (id: string, name: string) => void;
    findSlot: (event: PointerEvent, point: Point, moving: Layer[]) => SlotDrop | undefined;
    updateRow: (id: string, key: RowEdit, name?: string) => void;
    moveLayers: (ids: string[], destination: Destination) => void;
    flowGeometry: (parent: string | null) => FlowGeometry | undefined;
    flowTarget: (
        flow: FlowGeometry,
        id: string,
        point: Point,
        ghost: Box,
        count?: number,
    ) => CanvasInsertion;
    createFrame: (name: string, width: number, height: number) => void;
    addCentered: (
        kind: Kind,
        event?: Pick<MouseEvent, 'clientX' | 'clientY'>,
        initial?: Partial<Layer>,
    ) => boolean;
    componentFrame: (id: string, point?: Point) => ComponentFrame | undefined;
    addToFrame: (destination: ComponentFrame, initial: PlacedLayer) => void;
}

export function usePlacement(
    {
        stage,
        page,
        basePage,
        focus,
        working,
        breakpoint,
        change,
        complete,
        saveEdit,
    }: CanvasSession,
    { layer, selected, pick, pickMany, free, rect }: CanvasSelection,
    { tool, tab }: CanvasTools,
    { position, fitViewport }: CanvasViewport,
    { frameUnder, positionOf, measure }: CanvasMeasurements,
): CanvasPlacement {
    // The last component that came on the canvas, until its first picture gives its size.
    const arriving = shallowRef<{ id: string; step: Page; isAside: boolean }>();
    watch(
        () => componentHeights.get(arriving.value?.id ?? ''),
        (height) => {
            if (! arriving.value || ! height) {
                return;
            }

            const { id, step, isAside } = arriving.value;
            const width = inlineWidths.get(id);
            arriving.value = undefined;
            complete(step, (draft) => {
                const item = node(draft, id)!;
                const { w, h } = item;
                Object.assign(item, { w: width ?? w, h: height });
                item.y += Math.round((h - item.h) / 2);

                // A component beside another one starts at the same place in each size.
                if (! isAside) {
                    item.x += Math.round((w - item.w) / 2);
                }
            });
        },
    );
    const slotDrop = ref<SlotDrop>();
    const activeSlot = ref('');

    function pickSlot(id: string, name: string): void {
        pick(id);
        activeSlot.value = name;
    }

    function outlets(owner?: Layer): Record<string, string> | undefined {
        if (
            ! owner?.source ||
            owner.linked ||
            owner.id.startsWith('definition-') ||
            blockedLayer(page.value, owner.id)
        ) {
            return;
        }

        return previewFor(owner.source)?.entry?.slots;
    }

    function slotFor(owner: Layer, requested?: string): string | undefined {
        const names = Object.keys(outlets(owner) ?? {});
        const wanted = requested || (owner.id === selected.value && activeSlot.value);

        if (wanted && names.includes(wanted)) {
            return wanted;
        }

        if (names.includes('default')) {
            return 'default';
        }

        if (names.length === 1) {
            return names[0];
        }
    }

    function pointerOutlet(owner: Layer, point: Point): string | undefined {
        const standard = slotFor(owner);

        if (standard) {
            return standard;
        }

        const options = Object.keys(outlets(owner) ?? {});

        if (! options.length) {
            return;
        }

        const box = rect(owner);

        return outletAt(options, (point.x - box.x) / box.w);
    }

    function fitSlot(owner: Layer): void {
        if (
            ! owner.widthMode &&
            inlineWidths.has(owner.id) &&
            owner.w === inlineWidths.get(owner.id)
        ) {
            owner.widthMode = 'hug';
        }
    }

    function resetSlot(id: string, name: string): void {
        change((draft) => {
            const owner = node(draft, id);

            if (! owner?.source || (name && ! Object.hasOwn(outlets(owner) ?? {}, name))) {
                return;
            }

            for (const item of children(draft, id)) {
                if (item.slotName && (! name || item.slotName === name)) {
                    removeTree(draft, item.id);
                }
            }

            if (owner.source.slots) {
                delete owner.source.slots[name];

                if (! name || ! Object.keys(owner.source.slots).length) {
                    delete owner.source.slots;
                }
            }
        });
        pickSlot(id, name);
    }

    function findSlot(event: PointerEvent, point: Point, moving: Layer[]): SlotDrop | undefined {
        if (event.shiftKey || moving.some((item) => item.linked)) {
            return;
        }

        const skip = new Set(
            moving.flatMap((item) => [
                item.id,
                ...descendants(page.value, item.id).map((child) => child.id),
            ]),
        );
        const elements = document.elementsFromPoint(event.clientX, event.clientY);
        const row = elements.find((element) => element.matches('[data-outlet]')) as
            HTMLElement | undefined;
        const hit =
            row?.dataset.owner ||
            elements
                .find((element) => {
                    const id = element.getAttribute('data-layer');

                    return (
                        id &&
                        ! skip.has(id) &&
                        ! element.matches('.board-name') &&
                        stage.value?.contains(element)
                    );
                })
                ?.getAttribute('data-layer');

        if (! hit) {
            return;
        }

        let owner = node(page.value, hit);

        if (owner?.slotName && ! outlets(owner)) {
            owner = node(page.value, owner.parent);
        }

        if (! owner || skip.has(owner.id)) {
            return;
        }

        const pressed = elements.find(
            (element) =>
                element.matches('[data-slot-name]') &&
                element.closest('[data-layer]')?.getAttribute('data-layer') === owner.id,
        );
        const name =
            slotFor(
                owner,
                row?.dataset.outlet ?? pressed?.getAttribute('data-slot-name') ?? undefined,
            ) ?? pointerOutlet(owner, point);

        if (! name) {
            return;
        }

        const box = rect(owner);
        const beforeText = ! row && point.x < box.x + box.w / 2;

        return {
            dest: { parent: owner.id, slotName: name, beforeText },
            box,
            point,
            name: owner.name + ' · ' + name + ' slot',
        };
    }

    function updateRow(id: string, key: RowEdit, name?: string): void {
        const draft = copy(basePage.value);

        if (focus.value && id === draft.nodes[0]?.id) {
            return;
        }

        if (editRow(draft, id, key, name)) {
            saveEdit(draft);
        }
    }

    function moveLayers(ids: string[], destination: Destination): void {
        const draft = copy(basePage.value);

        if (focus.value && (! destination.parent || ids.includes(draft.nodes[0]?.id))) {
            return;
        }

        const owner = node(draft, destination.parent);

        if (
            destination.slotName &&
            (! owner || ! Object.hasOwn(outlets(owner) ?? {}, destination.slotName))
        ) {
            return;
        }

        if (! moveRows(draft, ids, destination, measure, breakpoint.value)) {
            return;
        }

        if (owner && destination.slotName) {
            fitSlot(owner);
        }

        saveEdit(draft);
        pickMany(free(destination.parent) ? ids : ids.slice(-1));
    }

    function createFrame(name: string, width: number, height: number): void {
        const area = stage.value!.getBoundingClientRect();
        const center = position({
            clientX: area.left + area.width / 2,
            clientY: area.top + area.height / 2,
        });
        const parent = working.value?.nodes[0]?.id ?? null;
        const origin = positionOf(page.value, parent);
        change((draft) => {
            const frame = add(
                draft,
                'frame',
                Math.round(center.x - origin.x - width / 2),
                Math.round(center.y - origin.y - height / 2),
                parent,
            );
            Object.assign(frame, { w: width, h: height, name });
            placePreview(draft, frame);
            pick(frame.id);
        });
        tool();

        if (! parent) {
            fitViewport();
        }
    }

    // Keep a large picture inside the space of its frame.
    function fitPicture(item: Pick<Layer, 'image' | 'w' | 'h'>, frame: Layer): void {
        const { w, h } = rect(frame);
        const flow = frame.kind === 'frame' && frame.layout !== 'free';
        const [top, right, bottom, left] =
            (flow && frame.insets) || Array<number>(4).fill(flow ? frame.padding : 0);
        const ratio = Math.min((w - left - right) / item.w, (h - top - bottom) / item.h);

        if (item.image && ratio > 0 && ratio < 1) {
            item.w = Math.max(1, Math.round(item.w * ratio));
            item.h = Math.max(1, Math.round(item.h * ratio));
        }
    }

    function addCentered(
        kind: Kind,
        event?: Pick<MouseEvent, 'clientX' | 'clientY'>,
        initial: Partial<Layer> = {},
    ): boolean {
        let shifted = false;
        const area = stage.value!.getBoundingClientRect();
        const center = position(
            event ?? { clientX: area.left + area.width / 2, clientY: area.top + area.height / 2 },
        );
        change((draft) => {
            let target: string | null;

            if (! event && layer.value?.kind === 'frame') {
                target = layer.value.id;
            } else if (! event && kind === 'vue') {
                target = null;
            } else {
                target = frameUnder(draft, center.x, center.y);
            }

            const frame = node(draft, target);
            const origin = positionOf(draft, target);
            const item = add(draft, kind, 0, 0, target);
            Object.assign(item, initial);

            if (frame) {
                fitPicture(item, frame);
            }

            item.x = Math.round((! event && frame ? frame.w / 2 : center.x - origin.x) - item.w / 2);
            item.y = Math.round((! event && frame ? frame.h / 2 : center.y - origin.y) - item.h / 2);

            if (! event && kind === 'vue') {
                shifted = placePreview(draft, item, rect);
            }

            pick(item.id);
        });
        tool();

        if (kind === 'vue') {
            arriving.value = { id: selected.value, step: basePage.value, isAside: shifted };
        }

        return shifted;
    }

    function flowGeometry(parent: string | null): FlowGeometry | undefined {
        const container = node(page.value, parent);

        if (! container || container.layout === 'free') {
            return;
        }

        const cells = children(page.value, parent)
            .filter((item) => ! item.hidden)
            .map((item) => ({ ...rect(item), id: item.id }));

        return { parent: container.id, frame: rect(container), layout: container.layout, cells };
    }

    function flowTarget(
        flow: FlowGeometry,
        id: string,
        point: Point,
        ghost: Box,
        count = 1,
    ): CanvasInsertion {
        const slot = flowSlot(flow.frame, flow.cells, flow.layout, id, point);
        const rest = flow.cells.filter((cell) => cell.id !== id);
        const index = slot.before ? rest.findIndex((cell) => cell.id === slot.before) : rest.length;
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

    function componentFrame(id: string, point?: Point): ComponentFrame | undefined {
        const draft = page.value;

        if (focus.value || blockedLayer(draft, id)) {
            return;
        }

        let frame = node(draft, id);

        if (point && frame?.slotName && ! outlets(frame)) {
            frame = node(draft, frame.parent);
        }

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

        while (point && frame && frame.kind !== 'frame') {
            frame = node(draft, frame.parent);
        }

        if (frame?.kind !== 'frame') {
            return;
        }

        const box = rect(frame);
        const center = point ?? { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        const x = center.x - box.x;
        const y = center.y - box.y;

        if (x < 0 || y < 0 || x > box.w || y > box.h) {
            return;
        }

        const flow = point && flowGeometry(frame.id);
        const slot = flow?.cells.length
            ? flowSlot(box, flow.cells, flow.layout, '', center)
            : undefined;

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

    function addToFrame(componentFrame: ComponentFrame, initial: PlacedLayer): void {
        const { id, box, x, y, before } = componentFrame;

        function offset(center: number, size: number, extent: number): number {
            return Math.round(Math.max(0, Math.min(center - size / 2, extent - size)));
        }

        change((draft) => {
            const item = add(draft, initial.image ? 'image' : 'vue', 0, 0, id);
            Object.assign(item, initial);
            fitPicture(item, node(draft, id)!);
            item.x = offset(x, item.w, box.w);
            item.y = offset(y, item.h, box.h);

            if (componentFrame.slotName) {
                item.slotName = componentFrame.slotName;

                if (componentFrame.beforeText) {
                    item.beforeText = true;
                }

                fitSlot(node(draft, id)!);
            }

            if (before) {
                insertAtSlot(draft, item.id, before);
            }

            pick(item.id);
        });
        tool();
        tab.value = 'Design';
    }

    return {
        activeSlot,
        slotDrop,
        pickSlot,
        outlets,
        slotFor,
        fitSlot,
        resetSlot,
        findSlot,
        updateRow,
        moveLayers,
        createFrame,
        addCentered,
        flowGeometry,
        flowTarget,
        componentFrame,
        addToFrame,
    };
}
