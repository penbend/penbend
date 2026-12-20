import type { TextTarget } from '../../core/directText';

// The preview has an opaque origin. Give only the current editing session a
// channel to return plain text. The parent owns the target and undo history.
export function startInlineEdit(
    frame: HTMLIFrameElement,
    target: TextTarget,
    label: string,
    finish: (value?: string) => void,
    update: (value: string) => void,
): () => void {
    const host = frame.ownerDocument.defaultView!;
    const preview = frame.contentWindow!;
    const { port1, port2 } = new MessageChannel();
    const value = target.value;
    let closed = false;
    // A pointer event in the parent can arrive before the last input message.
    // Ask the editing frame for the final value rather than committing a stale copy.
    let timeout: ReturnType<typeof setTimeout> | undefined;

    function outside(): void {
        if (timeout !== undefined) {
            return;
        }

        port1.postMessage('finish');
        timeout = setTimeout(cancel, 1500);
    }

    function cancel(): void {
        return close(false);
    }

    function close(commit: boolean, text?: string): void {
        if (closed) {
            return;
        }

        closed = true;
        clearTimeout(timeout);
        host.removeEventListener('pointerdown', outside, true);
        frame.removeEventListener('load', cancel);
        frame.classList.remove('editing-text');

        if (frame.ownerDocument.activeElement === frame) {
            frame.blur();
        }

        port1.close();
        preview.postMessage({ action: 'end-text' }, '*');
        finish(commit ? text?.trim() : undefined);
    }

    port1.onmessage = ({ data }) => {
        if (data?.action === 'cancel') {
            return cancel();
        }

        if (
            typeof data?.value !== 'string' ||
            data.value.length > 2000 ||
            /[\0\n\r]/.test(data.value)
        ) {
            return cancel();
        }

        if (data.action === 'commit') {
            close(true, data.value);
        } else if (data.action === 'input') {
            update(data.value);
        }
    };

    frame.classList.add('editing-text');
    frame.addEventListener('load', cancel);
    host.addEventListener('pointerdown', outside, true);
    frame.focus({ preventScroll: true });
    const { scope, id, key, x, y } = target;
    preview.postMessage({ action: 'edit-text', scope, id, key, x, y, value, label }, '*', [port2]);

    return cancel;
}
