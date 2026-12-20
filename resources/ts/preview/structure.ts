import { type EntrySource, type NestedValues, type Site, targets } from './nested.ts';

import type { Page } from '../playground/model.ts';

export const tags = ['p', 'span', 'h2', 'h3', 'div', 'section'] as const;
export type Step = { id: string } & (
    | { kind: 'defaults'; changes: Record<string, string | number | boolean> }
    | { kind: 'extract'; path: string; edits: NestedValues }
    | { kind: 'swap'; path: string }
    | {
          kind: 'component'
          path: string
          frame?: Page
          slotKey?: string
          beforeLabel?: boolean
          placement: 'inside' | 'before' | 'after'
      }
    | { kind: 'insert'; tag: (typeof tags)[number]; text: string }
    | { kind: 'nest'; parent: string }
    | { kind: 'wrap'; layout?: 'flex' }
    | { kind: 'duplicate' | 'remove' | 'up' | 'down' }
)
export type Structure = { version: string; steps: Step[]; reviewed?: string }

export function createdComponents(structure?: Structure) {
    return (
        structure?.steps.flatMap((s) =>
            s.kind === 'extract' || (s.kind === 'component' && s.frame) ? [{ path: s.path }] : [],
        ) ?? []
    );
}
export function drawnComponents(structure?: Structure) {
    return (
        structure?.steps.flatMap((step) =>
            step.kind === 'component' && step.frame ? [{ path: step.path, frame: step.frame }] : [],
        ) ?? []
    );
}

// A duplicate and its descendants get deterministic IDs on every draft rebuild.
// Only copy overrides at the time of duplication so subsequent edits stay independent.
export function duplicateId(root: string, offset: number) {
    return offset === 0 ? root : root + '_' + offset;
}
export function duplicateEdits(entry: EntrySource, id: string, index: number, values: NestedValues) {
    const sites = targets(entry);
    const start = sites.findIndex((s) => s.id === id);
    const end = sites[start]?.tree?.end;
    if (end === undefined) throw Error('Select a template layer to duplicate.');
    const result = { ...values };
    for (let i = start; i < sites.length && sites[i].start < end; i ++) {
        const edits = values[sites[i].id];
        if (edits) result[duplicateId('n' + index, i - start)] = { ...edits };
    }
    return result;
}
export function expandedHeight(height: number, rows: { y: number; h: number }[]) {
    const bottom = rows.reduce((max, row) => Math.max(max, row.y + row.h), 0);
    if (bottom > height + 1 && bottom <= 9999) return Math.ceil(bottom);
}

// Two identical template nodes can still have different overrides on the canvas.
// When dropping a no-op source change, translate those overrides back by position.
export function resolveDraft(
    base: EntrySource,
    draft: EntrySource,
    structure: Structure,
    values: NestedValues,
    focus: string,
) {
    const reset = draft.source === base.source;
    const original = targets(base);
    const nested: NestedValues = {};
    let selected = focus;
    for (const [i, site] of targets(draft).entries()) {
        const id = reset ? original[i].id : site.id;
        if (site.id === focus) selected = id;
        if (
            values[site.id]?.$text !== undefined &&
            ! site.slotText &&
            site.element?.text?.kind !== 'literal'
        )
            throw Error('Apply or reset the text edit before adding children to this layer.');
        if (values[site.id]) nested[id] = values[site.id];
    }
    return { nested, focus: selected, structure: reset ? undefined : structure };
}

export function destinations(entry: EntrySource, site: Site) {
    const all = targets(entry);
    const tree = site.tree;
    if (! tree) return;
    const siblings = all.filter((s) => s.tree?.parent === tree.parent);
    const containers = all.filter(
        (s) => s.tree?.close !== undefined && (s.start < site.start || s.start >= tree.end),
    );
    return {
        parent: containers.find((s) => s.start === tree.parent),
        containers,
        up: siblings.find((s) => s.tree!.index === tree.index - 1),
        down: siblings.find((s) => s.tree!.index === tree.index + 1),
    };
}

// Group dependent edits and show the actual changed range, including removed nodes.
export function templateDiff(before: string, after: string) {
    if (before === after) return [];
    const a = before.split('\n'),
        b = after.split('\n');
    let first = 0,
        lastA = a.length,
        lastB = b.length;
    while (first < lastA && first < lastB && a[first] === b[first]) first ++;
    while (lastA > first && lastB > first && a[lastA - 1] === b[lastB - 1]) {
        lastA --;
        lastB --;
    }
    // Keep an inserted import block separate when unchanged lines follow it.
    // Use original line numbers for both hunks.
    let end = first;
    if (b[end]?.trim() === '<script setup>') end ++;
    if (b[end]?.startsWith('import ')) {
        while (end < lastB && b[end].startsWith('import ') && b[end] !== a[first]) end ++;
        if (b[end]?.trim() === '</script>' && b[first]?.trim() === '<script setup>') end ++;
        if (end < lastB && first < lastA && b[end] === a[first]) {
            const added = {
                id: 'imports',
                line: first + 1,
                before: '',
                after: b.slice(first, end).join('\n'),
            };
            let start = first;
            while (start < lastA && end < lastB && a[start] === b[end]) {
                start ++;
                end ++;
            }
            return [
                added,
                {
                    id: 'template',
                    line: start + 1,
                    before: a.slice(start, lastA).join('\n'),
                    after: b.slice(end, lastB).join('\n'),
                },
            ];
        }
    }
    return [
        {
            id: 'template',
            line: first + 1,
            before: a.slice(first, lastA).join('\n'),
            after: b.slice(first, lastB).join('\n'),
        },
    ];
}
