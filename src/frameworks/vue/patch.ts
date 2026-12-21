import { styleEdit } from '../../core/elementStyle.ts';
import { encode } from '../../core/encode.ts';
import { replaceUtilities, splitEdits } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { Site } from '../shared/nested.ts';

interface Edit {
    start: number;
    end: number;
    text: string;
}

export function vueEdits(
    site: Site,
    changesForSite: Record<string, PropValue>,
    hasPriorEdits: boolean,
): Edit[] {
    const edits: Edit[] = [];

    if (site.element) {
        const { utilities, styles } = splitEdits(changesForSite);

        if (Object.keys(utilities).length) {
            const list = site.element.classes;
            const text = replaceUtilities(list, utilities);
            edits.push({
                start: list!.start,
                end: list!.end,
                text: list!.missing ? ' class="' + text + '"' : text,
            });
        }

        if (Object.keys(styles).length || (! hasPriorEdits && ! edits.length)) {
            edits.push(styleEdit(site.insert, site.element.style, styles));
        }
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
