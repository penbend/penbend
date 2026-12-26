// Find each address of another website in a text. A script or a page can write the same address in more ways.
export function addressesIn(html: string): Set<string> {
    const found = new Set<string>();

    for (const [text] of html.matchAll(/(?:https:)?(?:\\*\/){2}[^\s"'`<>]+/g)) {
        const address = text
            .replace(/\\+\//g, '/')
            .replace(/&(?:quot|#0?39|apos|lt|gt);.*$/, '')
            .replace(/&amp;|\\+u0026/g, '&')
            .replace(/\\.*$/, '');
        const full = address.startsWith('//') ? 'https:' + address : address;
        found.add(full);
        // The end of an address in a stylesheet.
        found.add(full.split(')')[0]);
    }

    return found;
}

// The name of an image for a person, from the last part of its address.
export function webImageName(address: string, type: string): string {
    const { hostname, pathname } = new URL(address);
    const last = pathname.split('/').findLast((part) => part) ?? '';
    let name = last;

    try {
        name = decodeURIComponent(last);
    } catch {
        // The address has another encoding.
    }

    return (name.replace(/\.\w{1,5}$/, '').replace(/[/\\]/g, ' ') || hostname) + '.' + type;
}
