import { styleEdit } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';

import type { PropValue } from '../../core/model.ts';
import type { Site } from '../shared/nested.ts';

interface Edit {
    start: number;
    end: number;
    text: string;
}

export function vueEdits(site: Site, changesForSite: Record<string, PropValue>): Edit[] {
    const edits: Edit[] = [];

    if (site.element) {
        edits.push(styleEdit(site.insert, site.element.style, changesForSite));
    } else {
        for (const [key, value] of Object.entries(changesForSite)) {
            if (! /^[a-zA-Z][\w-]*$/.test(key) || key in Object.prototype) {
                throw new Error('Invalid property name.');
            }

            const attribute = site.attrs.find((currentAttribute) => currentAttribute.key === key);

            if (attribute?.locked) {
                throw new Error('Cannot replace a dynamic binding.');
            }

            const raw = attribute?.raw ?? key;
            const text =
                typeof value === 'string'
                    ? raw + '="' + encode(value) + '"'
                    : ':' + raw + '="' + String(value) + '"';
            edits.push(
                attribute
                    ? { ...attribute, text }
                    : { start: site.insert, end: site.insert, text: ' ' + text },
            );
        }
    }

    return edits;
}
