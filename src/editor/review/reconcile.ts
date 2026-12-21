import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type Site,
    targets,
} from '../../frameworks/shared/nested.ts';
import { matchSites } from '../preview/componentUsage.ts';

import type { PropValue } from '../../core/model';

interface Reconciliation {
    edits: NestedValues;
    positions: Map<string, number>;
}

function describe(site: Site): string {
    const text = site.element?.text ?? site.slotText;
    const label = text?.kind === 'literal' ? ' “' + text.value.slice(0, 60) + '”' : '';

    return site.name + label + ' (line ' + site.line + ')';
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

export function reconcile(
    base: EntrySource,
    latest: EntrySource,
    edits: NestedValues,
): Reconciliation {
    const positions = matchSites(base, latest);
    const after = targets(latest);
    const mapped: NestedValues = {};

    for (const site of targets(base)) {
        const values = edits[site.id];

        if (! values) {
            continue;
        }

        const position = positions.get(site.id);

        if (position === undefined) {
            throw new Error(
                describe(site) +
                    ' changed on disk, was removed, or has multiple matches. Your draft is still available.',
            );
        }

        const target = after[position];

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
