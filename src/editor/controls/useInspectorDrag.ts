import { onUnmounted } from 'vue';

// Both inspector gestures preview locally until release. Escape, losing pointer
// capture, switching selections and leaving the window discard the preview.
export function useInspectorDrag(): (
    currentEvent: PointerEvent,
    move: (event: PointerEvent) => void,
    finish: (abort: boolean) => void,
    captureOn?: HTMLElement,
) => void {
    let cancel: (() => void) | undefined;
    onUnmounted(() => cancel?.());

    return function drag(
        currentEvent: PointerEvent,
        move: (event: PointerEvent) => void,
        finish: (abort: boolean) => void,
        captureOn?: HTMLElement,
    ): void {
        if (cancel) {
            return;
        }

        const handle = captureOn ?? (currentEvent.currentTarget as HTMLElement);

        function stop(abort: boolean): void {
            handle.onlostpointercapture = null;
            handle.onpointercancel = null;
            handle.onpointermove = null;
            handle.onpointerup = null;
            window.removeEventListener('keydown', escape, true);
            window.removeEventListener('blur', abortDrag);

            if (handle.hasPointerCapture(currentEvent.pointerId)) {
                handle.releasePointerCapture(currentEvent.pointerId);
            }

            cancel = undefined;
            finish(abort);
        }

        function abortDrag(): void {
            stop(true);
        }

        function escape(ev: KeyboardEvent): void {
            ev.stopPropagation();

            if (ev.key === 'Escape') {
                ev.preventDefault();
                abortDrag();
            }
        }

        cancel = abortDrag;
        handle.setPointerCapture(currentEvent.pointerId);
        handle.onpointermove = (ev) => {
            if (ev.pointerId === currentEvent.pointerId) {
                move(ev);
            }
        };

        handle.onpointerup = (ev) => {
            if (ev.pointerId === currentEvent.pointerId) {
                move(ev);
                stop(false);
            }
        };

        handle.onlostpointercapture = abortDrag;
        handle.onpointercancel = abortDrag;
        window.addEventListener('keydown', escape, true);
        window.addEventListener('blur', abortDrag);
    };
}

interface FieldDrag {
    drag: ReturnType<typeof useInspectorDrag>;
    onLabelClick: (event: MouseEvent) => void;
}

export function useFieldDrag(): FieldDrag {
    const start = useInspectorDrag();
    let moved = false;

    const drag: FieldDrag['drag'] = (event, move, finish) => {
        moved = false;

        // Pointer capture keeps the previous input focused. Finish typing
        // before previewing values so undo belongs to the canvas again.
        const focused = document.activeElement;

        if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
            focused.blur();
        }

        start(
            event,
            (pointer) => {
                if (pointer.clientX !== event.clientX) {
                    moved = true;
                }

                move(pointer);
            },
            finish,
        );
    };

    // A native label forwards the click after pointerup to its input.
    function onLabelClick(event: MouseEvent): void {
        if (moved && event.detail > 0) {
            event.preventDefault();
        }
    }

    return { drag, onLabelClick };
}
