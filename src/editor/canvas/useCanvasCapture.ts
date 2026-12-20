import type { CanvasSession } from './canvasSession';

export interface CanvasCapture {
    capture: (
        event: PointerEvent,
        move: (event: PointerEvent) => void,
        finish: (abort: boolean) => void,
    ) => void;
    interacting: () => boolean;
    cancelDrag: () => void;
    refresh: (event: KeyboardEvent) => void;
}

export function useCanvasCapture({ stage, live }: CanvasSession): CanvasCapture {
    let refreshDrag: ((event: KeyboardEvent) => void) | undefined;
    let cancel: (() => void) | undefined;

    function interacting(): boolean {
        return !! cancel;
    }

    function cancelDrag(): void {
        cancel?.();
    }

    function refresh(event: KeyboardEvent): void {
        refreshDrag?.(event);
    }

    function capture(
        startEvent: PointerEvent,
        move: (event: PointerEvent) => void,
        finish: (abort: boolean) => void,
    ): void {
        if (cancel) {
            return;
        }

        const root = stage.value!;

        function done(abort: boolean): void {
            root.onlostpointercapture = null;
            root.onpointercancel = null;
            root.onpointerup = null;
            root.onpointermove = null;
            cancel = undefined;
            refreshDrag = undefined;

            if (root.hasPointerCapture(startEvent.pointerId)) {
                root.releasePointerCapture(startEvent.pointerId);
            }

            finish(abort);
        }

        cancel = () => done(true);
        root.setPointerCapture(startEvent.pointerId);
        let last: PointerEvent | undefined;
        root.onpointermove = (event) => {
            if (event.pointerId !== startEvent.pointerId) {
                return;
            }

            last = event;
            move(event);
        };

        // Recompute the same point when a modifier changes, even with a still mouse.
        refreshDrag = (key) => {
            if (! last || ! live.value || ! ['Meta', 'Control', 'Shift', 'Alt'].includes(key.key)) {
                return;
            }

            move(
                new PointerEvent('pointermove', {
                    pointerId: startEvent.pointerId,
                    clientX: last.clientX,
                    clientY: last.clientY,
                    altKey: key.altKey,
                    metaKey: key.metaKey,
                    ctrlKey: key.ctrlKey,
                    shiftKey: key.shiftKey,
                }),
            );
        };

        root.onpointerup = (event) => {
            if (event.pointerId === startEvent.pointerId) {
                move(event);
                done(false);
            }
        };

        function abort(): void {
            done(true);
        }

        root.onlostpointercapture = abort;
        root.onpointercancel = abort;
    }

    return { capture, interacting, cancelDrag, refresh };
}
