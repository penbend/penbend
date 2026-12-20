import { onUnmounted } from 'vue';

// Both inspector gestures preview locally until release. Escape, losing pointer
// capture, switching selections and leaving the window discard the preview.
export function useInspectorDrag() {
    let cancel: (() => void) | undefined;
    onUnmounted(() => cancel?.());
    return function drag(
        e: PointerEvent,
        move: (event: PointerEvent) => void,
        finish: (abort: boolean) => void,
        captureOn?: HTMLElement,
    ) {
        if (cancel) return;
        const handle = captureOn ?? (e.currentTarget as HTMLElement);
        function stop(abort: boolean) {
            handle.onpointerup =
                handle.onpointermove =
                handle.onpointercancel =
                handle.onlostpointercapture =
                    null;
            window.removeEventListener('keydown', escape, true);
            window.removeEventListener('blur', abortDrag);
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
            cancel = undefined;
            finish(abort);
        }
        function abortDrag() {
            stop(true);
        }
        function escape(ev: KeyboardEvent) {
            ev.stopPropagation();
            if (ev.key === 'Escape') {
                ev.preventDefault();
                abortDrag();
            }
        }
        cancel = abortDrag;
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove = (ev) => {
            if (ev.pointerId === e.pointerId) move(ev);
        };
        handle.onpointerup = (ev) => {
            if (ev.pointerId === e.pointerId) {
                move(ev);
                stop(false);
            }
        };
        handle.onpointercancel = handle.onlostpointercapture = abortDrag;
        window.addEventListener('keydown', escape, true);
        window.addEventListener('blur', abortDrag);
    };
}
