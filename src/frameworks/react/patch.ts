import { validStyle } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { replaceUtilities, splitEdits } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { Site } from '../shared/nested.ts';

interface Range {
    start: number;
    end: number;
}

export interface JSXSite {
    openingEnd: number;
    literals?: Record<string, 'string' | 'boolean' | 'number'>;
    textExpression?: boolean;
    style?: { insert: number; members: Record<string, Range> };
}

export function editableProp(key: string): boolean {
    return (
        /^[a-zA-Z][\w-]{0,80}$/.test(key) &&
        ! (key in Object.prototype) &&
        ! /^(?:on[A-Z]|key$|ref$|children$|prototype$|dangerouslySetInnerHTML$|innerHTML$|textContent$)/.test(
            key,
        )
    );
}

export function reactEdits(
    site: Site,
    values: Record<string, PropValue>,
): (Range & { text: string })[] {
    const edits: (Range & { text: string })[] = [];

    function add(start: number, text: string): void {
        edits.push({ start, end: start, text });
    }

    if (! site.jsx) {
        throw new Error('Missing JSX source ranges.');
    }

    if (! site.element) {
        for (const [key, value] of Object.entries(values)) {
            const attribute = site.attrs.find((currentAttribute) => currentAttribute.key === key);

            if (attribute?.locked) {
                throw new Error('Cannot replace a dynamic binding.');
            }

            if (
                ! editableProp(key) ||
                (site.props && site.props[key] !== typeof value) ||
                (! attribute && ! site.props?.[key]) ||
                ! ['string', 'number', 'boolean'].includes(typeof value) ||
                (typeof value === 'string' && (value.length > 10000 || value.includes('\0'))) ||
                (typeof value === 'number' && ! Number.isFinite(value))
            ) {
                throw new Error('Unsupported React property or value.');
            }

            const text =
                key +
                '=' +
                (typeof value === 'string' && ! /[\r\n]/.test(value)
                    ? '"' + encode(value) + '"'
                    : '{' + JSON.stringify(value) + '}');

            if (attribute) {
                edits.push({ start: attribute.start, end: attribute.end, text });
            } else {
                add(site.insert, ' ' + text);
            }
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
        if (! validStyle(key, value)) {
            throw new Error('Unsupported style property or value.');
        }

        const range = original?.members[key];
        const text = JSON.stringify(value);

        if (range) {
            edits.push({ ...range, text });
        } else {
            additions.push(
                key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()) + ': ' + text,
            );
        }
    }

    if (additions.length) {
        const text = additions.join(', ');

        if (original) {
            add(original.insert, (Object.keys(original.members).length ? ', ' : '') + text);
        } else {
            add(site.insert, ' style={{ ' + text + ' }}');
        }
    }

    return edits;
}
