function words(name: string): string {
    const text = name
        // A single capital is a word too: ReasonForAReturn.
        .replace(/([a-z\d])([A-Z])(?=[A-Z][a-z])/g, '$1 $2 ')
        .replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/ [A-Z](?=[a-z]| )/g, (start) => start.toLowerCase())
        .replace(/[-_]+/g, ' ')
        .trim();

    return text.charAt(0).toUpperCase() + text.slice(1);
}

// People know a page by its place: pages/Settings/Billing/Page.vue is "Settings / Billing".
export function pageLabel(path: string): string {
    const parts = path.replace(/\.\w+$/, '').split('/');
    const start = parts.findLastIndex((part) => /^(pages|views)$/i.test(part)) + 1;
    const names = start ? parts.slice(start) : parts.slice(-2);
    const last = names.at(-1)!;

    if (/^(page|index)$/i.test(last) && names.length > 1) {
        names.pop();
    }

    return (start ? names : names.slice(-1)).map(words).join(' / ');
}
