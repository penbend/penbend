import {
    placeAddress,
    placeFor,
    placeKey,
    type SiteText,
    type TextPlace,
    validText,
    writeText,
} from '../frameworks/shared/texts.ts';
import { editItemLabel, editSlot, templateId } from './instanceChanges.ts';

import type { Site } from '../frameworks/shared/nested';
import type { Box, Instance } from './model';
import type { ChildView, Field } from './preview';

// Why an edit of a text stays in the design.
export type TextReason = 'data' | 'prop' | 'several' | 'changed';

export type TextHit = Box & {
    // How the running preview names this text.
    key: string;
    // The edit key of the place in the code. Without one, the edit stays in the design.
    place?: string;
    // The component's own prop that supplies this text.
    prop?: string;
    value: string;
    initial?: string;
    size: number;
    weight: number;
    // The position in the code, for the order in the layer tree.
    start?: number;
    // An attribute without a visible text. Only the inspector can change it.
    hidden?: boolean;
    reason?: TextReason;
};

export type TextTarget = TextHit & {
    scope: 'item' | 'literal' | 'instance' | 'nested' | 'slot';
    id: string;
    // The edit key, or the name of the prop or slot.
    field: string;
};

function reasonFor(text: SiteText, original: string): TextReason {
    if (! text.places.length) {
        return 'data';
    }

    return text.places.some((place) => place.value === original) ? 'several' : 'changed';
}

// Geometry comes from the sandbox. Source ranges and native bindings come only
// from the parsed entry. Component labels must match a writable string field.
export function readTextHits(
    site: Pick<Site, 'texts' | 'element' | 'schema'>,
    items: unknown,
): TextHit[] {
    if (! Array.isArray(items)) {
        return [];
    }

    const result: TextHit[] = [];

    for (const item of items.slice(0, 100)) {
        if (! item || typeof item.key !== 'string' || ! validText(item.value)) {
            continue;
        }

        const { key, value, x, y, w: width, h: height, size, weight } = item;
        const hidden = item.hidden === true;

        if (
            ! [x, y, width, height].every(Number.isFinite) ||
            (! hidden && (width <= 0 || height <= 0))
        ) {
            continue;
        }

        const text = site.texts?.find((candidate) => candidate.key === key);

        if (! text && ! /^[a-zA-Z][\w-]{0,80}$/.test(key)) {
            continue;
        }

        // A component also has props that are not a text, for example a variant.
        const shape = site.schema?.[key.slice(6)];

        if (
            ! site.element &&
            key.startsWith('$attr-') &&
            (shape?.kind !== 'string' || shape.options)
        ) {
            continue;
        }

        const initial = text && validText(item.original) ? item.original : undefined;
        const place = text && initial && placeKey(text, initial);

        result.push({
            x,
            y,
            w: width,
            h: height,
            key,
            value,
            initial,
            start: text?.start,
            size: Number.isFinite(size) ? Math.max(8, Math.min(96, size)) : 16,
            weight: Number.isFinite(weight) ? Math.max(100, Math.min(900, weight)) : 400,
            ...(hidden ? { hidden } : {}),
            ...(place ? { place } : {}),
            ...(text?.prop ? { prop: text.prop } : {}),
            ...(text && initial && ! place && ! text.prop
                ? { reason: reasonFor(text, initial) }
                : {}),
        });
    }

    return result;
}

// Without the fields, the component is open and its props come from the place that uses it.
export function textTarget(
    child: ChildView,
    hit: TextHit | undefined,
    fields: Field[] | undefined,
): TextTarget | undefined {
    if (! hit) {
        return;
    }

    const { id } = child;

    if (hit.place) {
        return { ...hit, id, scope: 'literal', field: hit.place };
    }

    const own = hit.key.startsWith('$');
    const name = own ? hit.prop : hit.key;
    const field = (own ? fields : child.fields)?.find(
        (field) => field.key === name && field.kind === 'string',
    );

    if (own) {
        const reason = hit.reason ?? (hit.prop && ! fields ? 'prop' : 'data');

        return field
            ? { ...hit, id, scope: 'instance', field: field.key }
            : { ...hit, id, scope: 'item', field: hit.key, reason };
    }

    if (! field || child.locked.includes(hit.key) || field.initial !== hit.value) {
        return;
    }

    return { ...hit, id, scope: 'nested', field: field.key };
}

// The part of a layer that a text belongs to.
export function textName({ key, prop }: Pick<TextHit, 'key' | 'prop'>, element: boolean): string {
    const [name] = key.split('.');

    if (prop) {
        return prop;
    }

    if (name === '$text') {
        return element ? 'Text' : 'Slot text';
    }

    return name.startsWith('$slot-') ? name.slice(6) + ' slot' : name.replace('$attr-', '');
}

// Two layers can show one text. Keep one draft for its place in the code.
function withoutPlace(
    nested: NonNullable<Instance['nested']>,
    sites: Site[],
    place: TextPlace | undefined,
): NonNullable<Instance['nested']> {
    const address = place && placeAddress(place);
    const result: typeof nested = {};

    for (const [owner, edits] of Object.entries(nested)) {
        const target = sites.find((candidate) => candidate.id === owner);
        const kept = Object.entries(edits).filter(([key]) => {
            const other = target && placeFor(target, key);

            return ! address || ! other || placeAddress(other) !== address;
        });

        if (kept.length) {
            result[owner] = Object.fromEntries(kept);
        }
    }

    return result;
}

// Without a value, the text goes back to the text in the code.
export function editText(
    source: Instance,
    target: TextTarget,
    value: string | undefined,
    sites: Site[] = [],
): Instance {
    if (value !== undefined && ! validText(value)) {
        throw new Error('Use a single line of text.');
    }

    if (value === target.value) {
        return source;
    }

    const { scope, field } = target;
    const next = value === target.initial ? undefined : value;

    if (scope === 'item') {
        const row = field === '$text' ? target.id : target.id + '~/' + field;

        return editItemLabel(source, row, next ?? '');
    }

    if (scope === 'slot') {
        return editSlot(source, field, value ?? '', target.initial ?? '');
    }

    if (scope === 'instance') {
        const values = { ...source.values };

        if (value === undefined) {
            delete values[field];
        } else {
            values[field] = value;
        }

        return { ...source, values };
    }

    const id = templateId(target.id);
    const site = sites.find((candidate) => candidate.id === id);
    const place = site && scope === 'literal' ? placeFor(site, field) : undefined;

    if (place && next !== undefined) {
        // Refuse a text that the code cannot hold now, and not later in the review.
        writeText(place, next);
    }

    const nested = withoutPlace(source.nested ?? {}, sites, place);
    const edits = { ...nested[id] };

    if (next === undefined) {
        delete edits[field];
    } else {
        edits[field] = next;
    }

    if (Object.keys(edits).length) {
        nested[id] = edits;
    } else {
        delete nested[id];
    }

    return { ...source, nested };
}
