import type { Site } from './nested.ts';

// Where a new component or image can go. A move needs to know each neighbor in the code. For
// something new, one safe position is enough.
export type Place = NonNullable<Site['place']>;

const boxes = new Set([
    'address',
    'article',
    'aside',
    'blockquote',
    'dd',
    'details',
    'dialog',
    'div',
    'dt',
    'fieldset',
    'figure',
    'footer',
    'form',
    'header',
    'hgroup',
    'li',
    'main',
    'nav',
    'search',
    'section',
    'td',
    'th',
]);
// These hold a text or a few layers. Only the second one is a box for more.
const labels = new Set(['a', 'button', 'label', 'span']);

// A table, a list and a text decide what is in them, so they are not here.
export function holdsMore(tag: string, hasLayers: boolean): boolean {
    return boxes.has(tag) || (labels.has(tag) && hasLayers);
}
