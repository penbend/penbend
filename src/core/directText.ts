import { editItemLabel, editSlot, templateId } from './instanceChanges.ts';

import type { Site } from '../frameworks/shared/nested';
import type { Box, Instance } from './model';
import type { ChildView, Field } from './preview';

export type TextHit = Box & {
    value: string;
    size: number;
    weight: number;
    key: string;
    initial?: string;
};

export type TextTarget = TextHit & {
    scope: 'item' | 'literal' | 'instance' | 'nested' | 'slot';
    id: string;
};

// Geometry comes from the sandbox. Source ranges and native bindings come only
// from the parsed entry. Component labels must match a writable string field.
export function readTextHits(
    site: Pick<Site, 'repeated' | 'itemLabel' | 'element' | 'slotText' | 'namedTexts'>,
    items: unknown,
): TextHit[] {
    const text = site.element?.text;

    const needsLabel = site.repeated || (site.element && ! text);

    if (! Array.isArray(items) || (needsLabel && ! site.itemLabel)) {
        return [];
    }

    const result: TextHit[] = [];

    for (const item of items.slice(0, 100)) {
        if (
            ! item ||
            typeof item.value !== 'string' ||
            ! item.value.trim() ||
            item.value.length > 2000 ||
            /[\0\n\r]/.test(item.value)
        ) {
            continue;
        }

        const { x, y, w: width, h: height, size, weight } = item;

        if (! [x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
            continue;
        }

        let label;

        if (item.key === '$text') {
            label = site.slotText;
        } else if (typeof item.key === 'string' && item.key.startsWith('$slot-')) {
            label = site.namedTexts?.[item.key.slice(6)];
        } else {
            label = undefined;
        }

        if (site.itemLabel && item.key !== '$item') {
            continue;
        }

        const key = text?.kind === 'literal' ? '$text' : (text?.key ?? item.key);

        if (
            typeof key !== 'string' ||
            (! site.itemLabel &&
                ! text &&
                label?.kind !== 'literal' &&
                ! /^[a-zA-Z][\w-]{0,80}$/.test(key))
        ) {
            continue;
        }

        result.push({
            x,
            y,
            w: width,
            h: height,
            key,
            value: item.value,
            initial: text?.kind === 'literal' ? text.value : label?.value,
            size: Number.isFinite(size) ? Math.max(8, Math.min(96, size)) : 16,
            weight: Number.isFinite(weight) ? Math.max(100, Math.min(900, weight)) : 400,
        });
    }

    return result;
}

export function textTarget(
    child: ChildView,
    hit: TextHit,
    fields: Field[],
): TextTarget | undefined {
    if (! hit) {
        return;
    }

    if (hit.key === '$item') {
        return { ...hit, id: child.id, scope: 'item' };
    }

    if (
        (child.element && hit.key === '$text') ||
        (! child.element && hit.initial !== undefined && hit.key.startsWith('$'))
    ) {
        return { ...hit, id: child.id, scope: 'literal' };
    }

    const field = (child.element ? fields : child.fields).find(
        (field) => field.key === hit.key && field.kind === 'string',
    );

    if (! field || child.locked.includes(hit.key)) {
        return;
    }

    if (! child.element && field.initial !== hit.value) {
        return;
    }

    return { ...hit, id: child.id, scope: child.element ? 'instance' : 'nested' };
}

export function editText(source: Instance, target: TextTarget, value: string): Instance {
    if (! value.trim() || value.length > 2000 || /[\0\n\r]/.test(value)) {
        throw new Error('Use a single line of text.');
    }

    const { scope, key } = target;
    const id = templateId(target.id);

    if (value === target.value) {
        return source;
    }

    if (scope === 'item') {
        return editItemLabel(source, target.id, value);
    }

    if (scope === 'slot') {
        return editSlot(source, key, value, target.initial ?? '');
    }

    if (scope === 'instance') {
        return { ...source, values: { ...source.values, [key]: value } };
    }

    const nested = { ...source.nested };
    const edits = { ...nested[id], [key]: value };

    if (scope === 'literal' && value === target.initial) {
        delete edits[key];
    }

    if (Object.keys(edits).length) {
        nested[id] = edits;
    } else {
        delete nested[id];
    }

    return { ...source, nested };
}
