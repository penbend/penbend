import { answerImages } from './webImages';

import type { Directive } from 'vue';

const documents = new WeakMap<HTMLIFrameElement, string>();

// A frame that moves to another place in the page loads again, in a new window.
window.addEventListener('message', async ({ source, data }) => {
    const asked = Array.isArray(data?.webImages) ? data.webImages : undefined;

    if (data !== 'penbend-frame' && ! asked) {
        return;
    }

    const frame = Array.from(document.querySelectorAll('iframe')).find(
        ({ contentWindow }) => contentWindow === source,
    );
    const html = frame && documents.get(frame);

    if (! html) {
        return;
    }

    if (asked) {
        const images = await answerImages(html, asked);
        frame.contentWindow?.postMessage({ action: 'webImages', images }, '*');
    } else {
        frame.contentWindow!.postMessage(html, '*');
    }
});

// The application of a connected project reads its address. The host of such a project serves a
// frame page, and the document replaces that page.
export function showDocument(frame: HTMLIFrameElement, html: string): void {
    // Only a connected project has a module. Other previews need no server.
    if (! html.includes('<script type="module">')) {
        frame.srcdoc = html;
        documents.set(frame, html);

        return;
    }

    const url = new URL(location.origin);
    url.searchParams.append('penbend-frame', '');
    frame.removeAttribute('srcdoc');
    frame.src = url.href;
    documents.set(frame, html);
}

export const vDocument: Directive<HTMLIFrameElement, string> = {
    mounted: (frame, { value }) => showDocument(frame, value),
    updated(frame, { value, oldValue }) {
        if (value !== oldValue) {
            showDocument(frame, value);
        }
    },
};
