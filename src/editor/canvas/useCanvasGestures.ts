import { ref, type Ref } from 'vue';

import { adjustedValue, gripValue, type Handle, spacingPatch } from '../../core/directLayout';
import { type Guide, intersects, snap } from '../../core/geometry';
import { canMoveRows, type Destination, moveRows } from '../../core/layerActions';
import { type Box, children, cloneTree, copy, node, type Page, type Point } from '../../core/model';
import { setGeometry } from '../layers/useSelection';

import type { CanvasSelection, CanvasSession, CanvasTools } from './canvasSession';
import type { CanvasCapture } from './useCanvasCapture';
import type { CanvasEdits } from './useCanvasEdits';
import type { CanvasHover } from './useCanvasHover';
import type { CanvasPlacement } from './useCanvasPlacement';
import type { CanvasMeasurements, CanvasViewport } from './useCanvasViewport';

interface ActiveHandle {
    handle: Handle;
    index: number;
}

export interface GestureOptions {
    session: CanvasSession;
    selectionState: CanvasSelection;
    tools: CanvasTools;
    viewport: CanvasViewport;
    measurements: CanvasMeasurements;
    placement: CanvasPlacement;
    edits: CanvasEdits;
    pointer: CanvasCapture;
}

export interface CanvasGestures {
    guides: Ref<Guide[]>;
    spacing: Ref<Guide[]>;
    adjusting: Ref<ActiveHandle | undefined>;
    adjust: (event: PointerEvent, handle: Handle, index: number) => void;
    snapTargets: (parent: string | null, excluded: string[]) => Box[];
    magnet: (
        event: PointerEvent,
        area: Box,
        targets: Box[],
        handle?: string,
    ) => ReturnType<typeof snap>;
    marqueeSelect: (event: PointerEvent, start: Point) => void;
    moveGroup: (event: PointerEvent, start: Point, draft: Page, hit: string) => void;
}

export function useCanvasGestures(
    options: GestureOptions,
    { point }: CanvasHover,
    marquee: Ref<Box | undefined>,
): CanvasGestures {
    const { page, basePage, live, breakpoint, saveEdit } = options.session;
    const {
        layer,
        childId,
        selection,
        multiple,
        groupBox,
        free,
        pick,
        pickMany,
        rect,
        toggleLayer,
    } = options.selectionState;
    const { drawing, pan, hover } = options.tools;
    const { box, scale, position, insertion } = options.viewport;
    const { measure, frameUnder } = options.measurements;
    const { findSlot, slotDrop, fitSlot, flowGeometry, flowTarget } = options.placement;
    const { previousCopies, rememberCopies } = options.edits;
    const { capture, interacting } = options.pointer;

    const adjusting = ref<ActiveHandle>();
    const guides = ref<Guide[]>([]);
    const spacing = ref<Guide[]>([]);

    function adjust(startEvent: PointerEvent, handle: Handle, index: number): void {
        if (
            interacting() ||
            startEvent.button !== 0 ||
            ! box.value ||
            multiple.value ||
            pan.value ||
            drawing.value
        ) {
            return;
        }

        const base = box.value;
        const initial = gripValue(base, handle);
        point();
        adjusting.value = { handle, index };

        function move(event: PointerEvent): void {
            if (event.pointerId !== startEvent.pointerId) {
                return;
            }

            const deltaX = event.clientX - startEvent.clientX;
            const deltaY = event.clientY - startEvent.clientY;

            if (! live.value && Math.hypot(deltaX, deltaY) < 2) {
                return;
            }

            const value = adjustedValue(handle, initial, deltaX, deltaY, scale.value, base);

            if (! live.value) {
                live.value = copy(basePage.value);
            }

            const patch = spacingPatch(base, handle, value, event.altKey, event.shiftKey);
            setGeometry(node(live.value, base.id)!, breakpoint.value, patch);
        }

        function finish(abort: boolean): void {
            if (! abort && live.value && layer.value && gripValue(layer.value, handle) !== initial) {
                saveEdit(live.value);
            }

            live.value = undefined;
            adjusting.value = undefined;
        }

        capture(startEvent, move, finish);
    }

    function snapTargets(parent: string | null, excluded: string[]): Box[] {
        if (! free(parent)) {
            return [];
        }

        const peers = children(page.value, parent).filter(
            (item) => ! item.hidden && ! excluded.includes(item.id),
        );
        const container = node(page.value, parent);

        if (container) {
            peers.push(container);
        }

        return peers.map(rect);
    }

    function magnet(
        event: PointerEvent,
        area: Box,
        targets: Box[],
        handle = '',
    ): ReturnType<typeof snap> {
        const result = snap(
            area,
            event.metaKey || event.ctrlKey ? [] : targets,
            scale.value,
            handle,
        );
        guides.value = result.guides;
        spacing.value = result.spacing;

        return result;
    }

    function marqueeSelect(startEvent: PointerEvent, start: Point): void {
        const before = selection.value;
        const child = childId.value;
        const keep = startEvent.shiftKey && ! child && ! layer.value?.parent ? before : [];
        const candidates = children(page.value, null)
            .filter((item) => ! item.locked && ! item.hidden)
            .map((item) => ({ id: item.id, box: rect(item) }));

        if (! startEvent.shiftKey) {
            pick('');
        }

        function move(event: PointerEvent): void {
            if (event.pointerId !== startEvent.pointerId) {
                return;
            }

            if (
                ! marquee.value &&
                Math.hypot(event.clientX - startEvent.clientX, event.clientY - startEvent.clientY) <
                    3
            ) {
                return;
            }

            const current = position(event);
            const area = {
                x: Math.min(start.x, current.x),
                y: Math.min(start.y, current.y),
                w: Math.abs(start.x - current.x),
                h: Math.abs(start.y - current.y),
            };
            marquee.value = area;
            pickMany([
                ...new Set([
                    ...keep,
                    ...candidates
                        .filter((candidate) => intersects(area, candidate.box))
                        .map((candidate) => candidate.id),
                ]),
            ]);
        }

        function finish(abort: boolean): void {
            marquee.value = undefined;

            if (abort) {
                pickMany(before, child);
            }
        }

        capture(startEvent, move, finish);
    }

    function moveGroup(startEvent: PointerEvent, start: Point, draft: Page, hit: string): void {
        const before = selection.value;
        const parent = layer.value!.parent;
        const bounds = groupBox.value!;
        let destination: Destination | undefined;
        const targets = snapTargets(parent, startEvent.altKey ? [] : before);
        const items = before.map((id) => {
            const { x, y } = node(page.value, id)!;

            return { id: startEvent.altKey ? cloneTree(draft, id, 0, 0).id : id, x, y };
        });
        let moved = false;

        function move(event: PointerEvent): void {
            if (event.pointerId !== startEvent.pointerId) {
                return;
            }

            if (! moved) {
                if (
                    Math.hypot(
                        event.clientX - startEvent.clientX,
                        event.clientY - startEvent.clientY,
                    ) < 3
                ) {
                    return;
                }

                moved = true;
                live.value = draft;
                pickMany(items.map((item) => item.id));
            }

            const current = position(event);
            const deltaX = current.x - start.x;
            const deltaY = current.y - start.y;
            slotDrop.value = findSlot(
                event,
                current,
                items.map((item) => node(live.value!, item.id)!),
            );
            const ghost = { ...bounds, x: bounds.x + deltaX, y: bounds.y + deltaY };
            const ids = items.map((item) => item.id);
            const target = slotDrop.value
                ? null
                : frameUnder(page.value, current.x, current.y, ids);
            destination =
                target && target !== parent && canMoveRows(live.value!, ids, { parent: target })
                    ? { parent: target }
                    : undefined;
            const flow = destination && flowGeometry(destination.parent);
            insertion.value = flow ? flowTarget(flow, '', current, ghost, ids.length) : undefined;

            if (destination) {
                destination.before = insertion.value?.before;
            }

            hover.value = destination?.parent ?? '';
            const offset = magnet(event, ghost, destination ? [] : targets);

            for (const item of items) {
                setGeometry(node(live.value!, item.id)!, breakpoint.value, {
                    x: item.x + deltaX + offset.dx,
                    y: item.y + deltaY + offset.dy,
                });
            }
        }

        function finish(abort: boolean): void {
            guides.value = [];
            spacing.value = [];
            const drop = slotDrop.value;
            slotDrop.value = undefined;
            hover.value = '';
            insertion.value = undefined;

            if (abort) {
                pickMany(before);
            } else if (drop) {
                const ids = items.map((item) => item.id);

                if (moveRows(live.value!, ids, drop.dest, measure, breakpoint.value)) {
                    fitSlot(node(live.value!, drop.dest.parent)!);
                    saveEdit(live.value!);
                    pick(ids.at(-1)!);
                } else {
                    pickMany(before);
                }
            } else if (moved) {
                const ids = items.map((item) => item.id);
                const from = startEvent.altKey ? before : previousCopies(before);

                if (
                    destination &&
                    moveRows(live.value!, ids, destination, measure, breakpoint.value)
                ) {
                    saveEdit(live.value!);

                    if (! free(destination.parent)) {
                        pick(ids.at(-1)!);
                    }
                } else {
                    saveEdit(live.value!);
                    rememberCopies(from, ids);
                }
            } else if (startEvent.shiftKey) {
                toggleLayer(hit);
            } else {
                pick(hit);
            }

            live.value = undefined;
        }

        capture(startEvent, move, finish);
    }

    return { guides, spacing, adjusting, adjust, snapTargets, magnet, marqueeSelect, moveGroup };
}
