import { ref, type Ref } from 'vue';

import { insertAtSlot } from '../../core/directLayout';
import { moveRows } from '../../core/layerActions';
import {
    add,
    cloneTree,
    copy,
    drawBox,
    type Layer,
    moveInto,
    node,
    type Point,
    resizeBox,
} from '../../core/model';
import { setGeometry } from '../layers/useSelection';

import type { CanvasGestures, GestureOptions } from './useCanvasGestures';

interface MovingFrame {
    id: string;
    point: Point;
    clientX: number;
    clientY: number;
}

export interface CanvasDrag {
    movingFrame: Ref<MovingFrame | undefined>;
    resizing: Ref<boolean>;
    begin: (event: PointerEvent, hit?: string) => void;
}

export function useCanvasDrag(
    options: GestureOptions,
    { guides, spacing, snapTargets, magnet, marqueeSelect, moveGroup }: CanvasGestures,
    dropFrame: () => boolean,
): CanvasDrag {
    const { page, basePage, live, working, focus, breakpoint, saveEdit } = options.session;
    const { selected, childId, selection, multiple, free, pick, pickMany, rect, toggleLayer } =
        options.selectionState;
    const { drawing, pan, hover, editing, tool } = options.tools;
    const { tx, ty, position, insertion } = options.viewport;
    const { measure, frameUnder, positionOf } = options.measurements;
    const { findSlot, slotDrop, fitSlot, flowGeometry, flowTarget, outlets } = options.placement;
    const { previousCopies, rememberCopies, textEdit } = options.edits;
    const { capture, interacting } = options.pointer;

    const movingFrame = ref<MovingFrame>();
    const resizing = ref(false);

    function begin(startEvent: PointerEvent, hit?: string): void {
        if ((startEvent.button !== 0 && startEvent.button !== 1) || interacting()) {
            return;
        }

        const target = startEvent.target as HTMLElement;

        if (target.closest('.float,button,textarea,.blank-tools')) {
            return;
        }

        if (editing.value) {
            (document.activeElement as HTMLElement)?.blur();
        }

        const start = position(startEvent);
        const corner = target.dataset.corner;
        const movingCanvas = pan.value || startEvent.button === 1;
        const kind = drawing.value;
        const original = selection.value;
        const originalChild = childId.value;
        const draft = copy(basePage.value);
        let dragged = node(draft, corner ? selected.value : (hit ?? ''));
        let origin = { x: tx.value, y: ty.value };

        if (! movingCanvas) {
            if (kind) {
                const id = frameUnder(draft, start.x, start.y);
                origin = positionOf(draft, id);
                dragged = add(draft, kind, start.x - origin.x, start.y - origin.y, id);
            } else if (! dragged) {
                return marqueeSelect(startEvent, start);
            } else if (! corner && multiple.value && selection.value.includes(dragged.id)) {
                return moveGroup(startEvent, start, draft, dragged.id);
            } else if (startEvent.altKey && ! corner) {
                dragged = cloneTree(draft, dragged.id, 0, 0);
            }

            pick(dragged.id);
            live.value = draft;
        }

        if (
            focus.value &&
            ! movingCanvas &&
            ! kind &&
            ! corner &&
            dragged?.id === working.value?.nodes[0].id
        ) {
            live.value = undefined;

            return;
        }

        const initial = dragged ? { ...(node(page.value, dragged.id) ?? dragged) } : undefined;
        const reference = hit && startEvent.altKey && ! kind ? node(page.value, hit) : initial;
        const anchor = reference && ! kind && ! movingCanvas ? rect(reference) : undefined;
        let parent = initial?.parent ?? null;
        let targets = initial && ! kind && ! movingCanvas ? snapTargets(parent, [initial.id]) : [];
        let moved = false;
        let centered = false;
        let flow: ReturnType<typeof flowGeometry>;

        function resize(
            item: Layer,
            event: PointerEvent,
            deltaX: number,
            deltaY: number,
            corner: string,
        ): void {
            resizing.value = true;
            const lock = initial!.proportional || (event.shiftKey && corner.length === 2);
            const raw = resizeBox(anchor!, corner, deltaX, deltaY, lock, event.altKey, initial);
            const offset = magnet(
                event,
                raw,
                lock || raw.w === 8 || raw.h === 8 ? [] : targets,
                corner,
            );
            const resized = resizeBox(
                anchor!,
                corner,
                deltaX + offset.dx,
                deltaY + offset.dy,
                lock,
                event.altKey,
                initial,
            );
            const values: Partial<Layer> = {};

            if (lock || /[we]/.test(corner)) {
                values.w = resized.w;

                if (initial!.widthMode && initial!.widthMode !== 'fixed') {
                    values.widthMode = 'fixed';
                }

                if (free(parent) && (corner.includes('w') || event.altKey || centered)) {
                    values.x = initial!.x + resized.x - anchor!.x;
                }
            }

            if (lock || /[ns]/.test(corner)) {
                values.h = resized.h;

                if (initial!.heightMode && initial!.heightMode !== 'fixed') {
                    values.heightMode = 'fixed';
                }

                if (free(parent) && (corner.includes('n') || event.altKey || centered)) {
                    values.y = initial!.y + resized.y - anchor!.y;
                }
            }

            centered = event.altKey;
            setGeometry(item, breakpoint.value, values);
        }

        function moveLayer(
            item: Layer,
            event: PointerEvent,
            now: Point,
            deltaX: number,
            deltaY: number,
        ): void {
            const raw = { ...anchor!, x: anchor!.x + deltaX, y: anchor!.y + deltaY };
            slotDrop.value = findSlot(event, now, [item]);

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
            const destination = inside ? own.id : frameUnder(page.value, now.x, now.y, item.id);

            // Hit-test against the original cells so displaced siblings cannot flip the target back.
            if (flow?.parent !== destination) {
                flow = flowGeometry(destination);
            }

            insertion.value = flow ? flowTarget(flow, item.id, now, raw) : undefined;

            if (insertion.value) {
                // Keep the drop targets still as the pointer crosses a flex row.
                // Inserting the incoming layer now could displace a slot under the pointer.
                if (
                    item.parent !== destination &&
                    ! flow?.cells.some((cell) => outlets(node(page.value, cell.id)))
                ) {
                    moveInto(live.value!, item.id, destination);
                }

                hover.value = destination ?? '';
                guides.value = [];
                spacing.value = [];
                movingFrame.value = undefined;

                return;
            }

            const originInFrame = positionOf(draft, destination);

            if (parent !== destination) {
                parent = destination;
                targets = snapTargets(destination, [item.id]);
            }

            if (item.parent !== destination) {
                moveInto(live.value!, item.id, destination);
            }

            const offset = magnet(event, raw, targets);
            setGeometry(item, breakpoint.value, {
                x: raw.x + offset.dx - originInFrame.x,
                y: raw.y + offset.dy - originInFrame.y,
            });

            if (
                ! focus.value &&
                initial?.kind === 'frame' &&
                ! initial.group &&
                ! initial.parent &&
                ! startEvent.altKey
            ) {
                movingFrame.value =
                    destination || event.shiftKey
                        ? undefined
                        : {
                              id: item.id,
                              point: now,
                              clientX: event.clientX,
                              clientY: event.clientY,
                          };
            }

            hover.value = destination || '';
        }

        function move(event: PointerEvent): void {
            if (event.pointerId !== startEvent.pointerId) {
                return;
            }

            if (movingCanvas) {
                tx.value = origin.x + event.clientX - startEvent.clientX;
                ty.value = origin.y + event.clientY - startEvent.clientY;

                return;
            }

            if (
                ! moved &&
                Math.hypot(event.clientX - startEvent.clientX, event.clientY - startEvent.clientY) <
                    3
            ) {
                return;
            }

            moved = true;
            const now = position(event);
            const deltaX = now.x - start.x;
            const deltaY = now.y - start.y;
            const item = node(live.value!, dragged!.id)!;

            if (kind) {
                Object.assign(
                    item,
                    drawBox(
                        initial!.x,
                        initial!.y,
                        initial!.x + deltaX,
                        initial!.y + deltaY,
                        event.shiftKey,
                    ),
                );
            } else if (corner) {
                resize(item, event, deltaX, deltaY, corner);
            } else {
                moveLayer(item, event, now, deltaX, deltaY);
            }
        }

        function finish(abort: boolean): void {
            resizing.value = false;
            hover.value = '';

            if (! live.value) {
                return;
            }

            guides.value = [];
            spacing.value = [];
            const drop = slotDrop.value;
            slotDrop.value = undefined;
            const slot = insertion.value;
            insertion.value = undefined;

            if (! abort && ! moved && kind === 'text' && dragged) {
                node(live.value, dragged.id)!.heightMode = 'hug';
            }

            if (abort) {
                pickMany(original, originalChild);
            } else if (drop && dragged) {
                const fresh = copy(basePage.value);
                const originalLayer = node(fresh, dragged.id);
                const child = originalLayer ?? (hit ? cloneTree(fresh, hit, 0, 0) : undefined);

                if (child && moveRows(fresh, [child.id], drop.dest, measure, breakpoint.value)) {
                    fitSlot(node(fresh, drop.dest.parent)!);
                    saveEdit(fresh);
                    pick(child.id);
                }
            } else if (slot && dragged) {
                moveInto(live.value, dragged.id, slot.parent);
                insertAtSlot(live.value, dragged.id, slot.before);
                saveEdit(live.value);
            } else if (
                ! moved &&
                ! kind &&
                ! corner &&
                hit &&
                (startEvent.shiftKey || startEvent.altKey)
            ) {
                live.value = undefined;
                pickMany(original, originalChild);

                if (startEvent.shiftKey) {
                    toggleLayer(hit);
                }
            } else if (! movingFrame.value || ! dropFrame()) {
                let from: string[] | undefined;

                if (hit && moved && ! corner && ! kind) {
                    from = startEvent.altKey ? [hit] : previousCopies([hit]);
                }

                saveEdit(live.value);

                if (dragged && free(dragged.parent)) {
                    rememberCopies(from, [dragged.id]);
                }
            }

            movingFrame.value = undefined;
            live.value = undefined;

            if (kind) {
                tool();
            }

            if (! abort && kind === 'text') {
                textEdit(selected.value);
            }
        }

        capture(startEvent, move, finish);
    }

    return { movingFrame, resizing, begin };
}
