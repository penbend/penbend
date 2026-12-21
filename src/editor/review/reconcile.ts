import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../../frameworks/shared/nested.ts';

import type { PropValue } from '../../core/model';

interface Reconciliation {
    edits: NestedValues;
    positions: Map<string, number>;
}

function identity(entry: EntrySource, site: Site): string {
    const text = site.element?.text ?? site.slotText;
    const end = text?.kind === 'literal' ? text.end : site.insert;

    return entry.source.slice(site.start, end);
}

function kind(site: Site): string {
    return JSON.stringify([site.name, site.componentPath, site.element?.depth]);
}

function uniquePositions(keys: string[]): Map<string, number | undefined> {
    const positions = new Map<string, number | undefined>();

    for (const [index, key] of keys.entries()) {
        positions.set(key, positions.has(key) ? undefined : index);
    }

    return positions;
}

function treeShape(sites: Site[]): string {
    const order = new Map(sites.map((site, index) => [site.start, index]));

    return JSON.stringify(
        sites.map((site) => [kind(site), site.tree && order.get(site.tree.parent)]),
    );
}

function fieldValue(entry: EntrySource, site: Site, key: string): string | undefined {
    if (key === '$text' || key.startsWith('$slot-')) {
        const text =
            key === '$text'
                ? (site.element?.text ?? site.slotText)
                : site.namedTexts?.[key.slice(6)];

        return text?.kind === 'literal' ? text.value : undefined;
    }

    if (! site.element) {
        const attr = site.attrs.find((attribute) => attribute.key === key);

        return attr && entry.source.slice(attr.start, attr.end);
    }

    const utility = site.element.classes?.fields.find((field) => field.key === key);

    if (utility) {
        return utility.current;
    }

    const member = site.jsx?.style?.members[key];

    if (member) {
        return entry.source.slice(member.start, member.end);
    }

    return site.element.style?.value
        .split(';')
        .find((declaration) => declaration.split(':')[0].trim().toLowerCase() === key);
}

function verifyEdit(
    base: EntrySource,
    latest: EntrySource,
    site: Site,
    target: Site,
    key: string,
    value: PropValue,
): void {
    const label = site.name + ' · ' + key + ' (line ' + site.line + ')';

    if (fieldValue(base, site, key) !== fieldValue(latest, target, key)) {
        throw new Error(label + ' changed on disk. Keep the draft or download a copy.');
    }

    try {
        patchEntry(latest, { [target.id]: { [key]: value } });
    } catch {
        throw new Error(label + ' is no longer editable. Keep the draft or download a copy.');
    }
}

// Site IDs include the source version. Match unchanged, unique markup before
// considering an ordinal, and never guess between repeated or removed targets.
export function reconcile(
    base: EntrySource,
    latest: EntrySource,
    edits: NestedValues,
): Reconciliation {
    const before = targets(base);
    const after = targets(latest);
    const sameTree = treeShape(before) === treeShape(after);
    const original = before.map((site) => kind(site) + identity(base, site));
    const uniqueBefore = uniquePositions(original);
    const uniqueAfter = uniquePositions(after.map((site) => kind(site) + identity(latest, site)));
    const kinds = uniquePositions(after.map(kind));
    const positions = new Map<string, number>();
    const mapped: NestedValues = {};

    for (const [index, site] of before.entries()) {
        const key = original[index];
        let position = uniqueBefore.get(key) === index ? uniqueAfter.get(key) : undefined;

        if (sameTree && (base.source === latest.source || kinds.get(kind(site)) === index)) {
            position = index;
        }

        if (position === undefined) {
            if (edits[site.id]) {
                throw new Error(
                    site.name +
                        ' (line ' +
                        site.line +
                        ') was removed or cannot be identified safely.',
                );
            }

            continue;
        }

        const target = after[position];
        positions.set(site.id, position);
        const values = edits[site.id];

        if (! values) {
            continue;
        }

        if (mapped[target.id]) {
            throw new Error(site.name + ' is ambiguous. Keep the draft or download a copy.');
        }

        for (const [key, value] of Object.entries(values)) {
            verifyEdit(base, latest, site, target, key, value);
        }

        mapped[target.id] = values;
    }

    if (Object.keys(mapped).length !== Object.keys(edits).length) {
        throw new Error('An edited layer is missing. Keep the draft or download a copy.');
    }

    return { edits: mapped, positions };
}
