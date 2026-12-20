import type { Preview } from './session';

// Resolve size before committing the new layer, so Undo removes the entire drop.
// Use the same isolated document and initial props as the live canvas.
export function measureComponent(preview: Preview, maxWidth: number) {
    return new Promise<{ w: number; h: number }>((resolve, reject) => {
        const frame = document.createElement('iframe');
        const width = Math.max(1, Math.min(360, Math.floor(maxWidth)));
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.referrerPolicy = 'no-referrer';
        frame.tabIndex = - 1;
        frame.style.cssText =
            'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;border:0;height:260px;width:' +
            width +
            'px';
        const timer = window.setTimeout(() => finish(), 2500);
        function finish(w?: number, h?: number, error?: string) {
            clearTimeout(timer);
            window.removeEventListener('message', receive);
            frame.remove();
            if (error) return reject(new Error(error.slice(0, 160)));
            const size = (n: number | undefined, fallback: number) =>
                n && Number.isFinite(n) && n > 0 && n <= 9999 ? Math.ceil(n) : fallback;
            resolve({ w: size(w, width), h: size(h, 260) });
        }
        function receive(e: MessageEvent) {
            if (e.source !== frame.contentWindow || e.origin !== 'null' || e.data?.preview !== true)
                return;
            if (typeof e.data.error === 'string') finish(undefined, undefined, e.data.error);
            else if (e.data.measured) finish(e.data.w, e.data.h);
            else if (Array.isArray(e.data.fields))
                frame.contentWindow?.postMessage({ action: 'props', values: {}, measureOnly: true }, '*');
        }
        window.addEventListener('message', receive);
        frame.srcdoc = preview.document;
        document.body.append(frame);
    });
}
