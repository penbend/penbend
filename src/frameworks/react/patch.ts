import { validStyle } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { replaceUtilities, splitEdits } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { Site } from '../vue/nested.ts';

type Range = { start: number; end: number };
export type JSXSite = {
    openingEnd: number;
    literals?: Record<string, 'string' | 'boolean' | 'number'>;
    textExpression?: boolean;
    style?: { insert: number; members: Record<string, Range> };
};

export function editableProp(key: string) {
    return (
        /^[a-zA-Z][\w-]{0,80}$/.test(key) &&
        ! (key in Object.prototype) &&
        ! /^(?:on[A-Z]|key$|ref$|children$|prototype$|dangerouslySetInnerHTML$|innerHTML$|textContent$)/.test(
            key,
        )
    );
}

export function reactEdits(site: Site, values: Record<string, PropValue>) {
    const edits: (Range & { text: string })[] = [];
    function add(start: number, text: string) {
        edits.push({ start, end: start, text });
    }
    if (! site.jsx) throw Error('Missing JSX source ranges.');
    if (! site.element) {
        for (const [key, value] of Object.entries(values)) {
            const attr = site.attrs.find((a) => a.key === key);
            if (attr?.locked) throw Error('Cannot replace a dynamic binding.');
            if (
                ! editableProp(key) ||
                (site.props && site.props[key] !== typeof value) ||
                (! attr && ! site.props?.[key]) ||
                ! ['string', 'number', 'boolean'].includes(typeof value) ||
                (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
                (typeof value === 'number' && ! Number.isFinite(value))
            )
                throw Error('Unsupported React property or value.');
            const text =
                key +
                '=' +
                (typeof value === 'string' && ! /[\r\n]/.test(value)
                    ? '"' + encode(value) + '"'
                    : '{' + JSON.stringify(value) + '}');
            if (attr) edits.push({ start: attr.start, end: attr.end, text });
            else add(site.insert, ' ' + text);
        }
        return edits;
    }
    const { utilities, styles } = splitEdits(values);
    if (Object.keys(utilities).length) {
        const list = site.element.classes;
        const text = encode(replaceUtilities(list, utilities));
        edits.push({
            start: list!.start,
            end: list!.end,
            text: (list!.missing ? ' className=' : '') + '"' + text + '"',
        });
    }
    // Update only the targeted object values. Preserve comments, numeric units
    // and trailing commas on every untouched declaration.
    const original = site.jsx.style;
    const additions: string[] = [];
    for (const [key, value] of Object.entries(styles)) {
        if (! validStyle(key, value)) throw Error('Unsupported style property or value.');
        const range = original?.members[key];
        const text = JSON.stringify(value);
        if (range) edits.push({ ...range, text });
        else additions.push(key.replace(/-([a-z])/g, (_, c) => c.toUpperCase()) + ': ' + text);
    }
    if (additions.length) {
        const text = additions.join(', ');
        if (original) add(original.insert, (Object.keys(original.members).length ? ', ' : '') + text);
        else add(site.insert, ' style={{ ' + text + ' }}');
    }
    return edits;
}
