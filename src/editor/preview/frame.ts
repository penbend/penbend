import type { Directive } from 'vue';

interface FrameDocument {
    html: string;
    // The address that the application in the preview sees.
    address?: string;
}

const documents = new WeakMap<HTMLIFrameElement, string>();

// A frame that moves to another place in the page loads again, in a new window.
window.addEventListener('message', ({ source, data }) => {
    if (data !== 'penbend-frame') {
        return;
    }

    const frame = Array.from(document.querySelectorAll('iframe')).find(
        ({ contentWindow }) => contentWindow === source,
    );
    const html = frame && documents.get(frame);

    if (html) {
        frame.contentWindow!.postMessage(html, '*');
    }
});

// The application of a connected project reads its address. The host of such a project serves a
// frame page at each address, and the document replaces that page.
export function showDocument(
    frame: HTMLIFrameElement,
    { html, address = '/' }: FrameDocument,
): void {
    // Only a connected project has a module. Other previews need no server.
    if (! html.includes('<script type="module">')) {
        frame.srcdoc = html;

        return;
    }

    const url = new URL(location.origin);
    // Use only these parts, so an address cannot lead to another host.
    const { pathname, search, hash } = URL.parse(address, location.origin) ?? url;
    Object.assign(url, { pathname, search, hash });
    url.searchParams.append('penbend-frame', '');
    frame.removeAttribute('srcdoc');
    frame.src = url.href;
    documents.set(frame, html);
}

export const vDocument: Directive<HTMLIFrameElement, FrameDocument> = {
    mounted: (frame, { value }) => showDocument(frame, value),
    updated(frame, { value, oldValue }) {
        if (value.html !== oldValue?.html || value.address !== oldValue?.address) {
            showDocument(frame, value);
        }
    },
};
