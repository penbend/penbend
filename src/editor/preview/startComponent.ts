import { componentName, startSource } from '../../core/instanceChanges';
import { errorMessage } from '../../core/utilities';
import { componentIn } from '../../frameworks/shared/nested.ts';
import { showDocument } from './frame';
import { openPages } from './vite';

import type { Instance } from '../../core/model';
import type { Preview } from './session';

export interface StartingComponent {
    source: Instance;
    name: string;
    w: number;
    h: number;
}

// What a person sees first: a component with something in it, in its own size.
export async function startComponent(
    component: Instance,
    preview: Preview,
    maxWidth: number,
): Promise<StartingComponent> {
    const source = startSource(
        component,
        preview.entry && componentIn(preview.entry, component.exportName),
    );
    const size = await measureComponent(preview, maxWidth, source);

    return { source, name: componentName(component), ...size };
}

// Resolve size before committing the new layer, so Undo removes the entire drop.
// Use the same isolated document and initial props as the live canvas.
function measureComponent(
    preview: Preview,
    maxWidth: number,
    { slots, exportName }: Instance,
): Promise<{ w: number; h: number }> {
    return new Promise<{ w: number; h: number }>((resolve, reject) => {
        const frame = document.createElement('iframe');
        const width = Math.max(1, Math.min(360, Math.floor(maxWidth)));
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.name = exportName ?? '';
        frame.referrerPolicy = 'no-referrer';
        frame.tabIndex = -1;
        frame.style.cssText =
            'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;border:0;height:260px;width:' +
            width +
            'px';
        const timer = window.setTimeout(() => finish(), 5000);

        function finish(currentWidth?: number, height?: number, error?: string): void {
            clearTimeout(timer);
            window.removeEventListener('message', receive);
            frame.remove();

            if (error) {
                return reject(new Error(error.slice(0, 160)));
            }

            function size(value: number | undefined, fallback: number): number {
                return value && Number.isFinite(value) && value > 0 && value <= 9999
                    ? Math.ceil(value)
                    : fallback;
            }

            resolve({ w: size(currentWidth, width), h: size(height, 260) });
        }

        function receive(event: MessageEvent): void {
            if (
                event.source !== frame.contentWindow ||
                event.origin !== 'null' ||
                event.data?.preview !== true
            ) {
                return;
            }

            if (Array.isArray(event.data.pages)) {
                openPages(preview, event.data.pages).then(
                    ({ document }) => showDocument(frame, document),
                    (error) => finish(undefined, undefined, errorMessage(error)),
                );
            } else if (typeof event.data.error === 'string') {
                finish(undefined, undefined, event.data.error);
            } else if (event.data.measured) {
                finish(event.data.w, event.data.h);
            } else if (Array.isArray(event.data.fields)) {
                frame.contentWindow?.postMessage(
                    { action: 'props', values: {}, slots, measureOnly: true },
                    '*',
                );
            }
        }

        window.addEventListener('message', receive);
        document.body.append(frame);
        showDocument(frame, preview.document);
    });
}
