import {
    type EntryPatch,
    type EntrySource,
    type NestedValues,
    type Site,
    type SourceChange,
    targets,
} from './nested.ts';
import { keepsTexts } from './texts.ts';

import type { Page, PropValue } from '../../core/model.ts';

export const tags = ['p', 'span', 'h2', 'h3', 'div', 'section'] as const;

export type Step = { id: string } & (
    | {
          kind: 'defaults';
          exportName?: string;
          changes: Record<string, string | number | boolean>;
      }
    | { kind: 'extract'; path: string; edits: NestedValues }
    | { kind: 'swap'; path: string; exportName?: string }
    | {
          kind: 'component';
          path: string;
          // The component to use from a React file with more of them.
          exportName?: string;
          frame?: Page;
          // The first text of a component that shows nothing without one.
          text?: string;
          slotKey?: string;
          beforeLabel?: boolean;
          placement: 'inside' | 'before' | 'after';
      }
    | {
          kind: 'image';
          image: string;
          slotKey?: string;
          beforeLabel?: boolean;
          placement: 'inside' | 'before' | 'after' | 'replace';
      }
    | { kind: 'insert'; tag: (typeof tags)[number]; text: string }
    | { kind: 'nest'; parent: string }
    | { kind: 'wrap'; layout?: 'flex' }
    | { kind: 'duplicate' | 'remove' | 'up' | 'down' }
);

export interface Structure {
    version: string;
    steps: Step[];
    reviewed?: string;
}

// One file can hold more components.
export function componentKey({ path, exportName }: { path: string; exportName?: string }): string {
    return path + (exportName ? '#' + exportName : '');
}

export function createdComponents(structure?: Structure): { path: string }[] {
    return (
        structure?.steps.flatMap((step) =>
            step.kind === 'extract' || (step.kind === 'component' && step.frame)
                ? [{ path: step.path }]
                : [],
        ) ?? []
    );
}

export function drawnComponents(structure?: Structure): { path: string; frame: Page }[] {
    return (
        structure?.steps.flatMap((step) =>
            step.kind === 'component' && step.frame ? [{ path: step.path, frame: step.frame }] : [],
        ) ?? []
    );
}

export function insertedImages(structure?: Structure): string[] {
    return structure?.steps.flatMap((step) => (step.kind === 'image' ? [step.image] : [])) ?? [];
}

// A duplicate and its descendants get deterministic IDs on every draft rebuild.
// Only copy overrides at the time of duplication so subsequent edits stay independent.
export function duplicateId(root: string, offset: number): string {
    return offset === 0 ? root : root + '_' + offset;
}

export function duplicateEdits(
    entry: EntrySource,
    id: string,
    index: number,
    values: NestedValues,
): { [x: string]: Record<string, PropValue> } {
    const sites = targets(entry);
    const start = sites.findIndex((site) => site.id === id);
    const end = sites[start]?.tree?.end;

    if (end === undefined) {
        throw new Error('Select a template layer to duplicate.');
    }

    const result = { ...values };

    for (
        let currentIndex = start;
        currentIndex < sites.length && sites[currentIndex].start < end;
        currentIndex++
    ) {
        const edits = values[sites[currentIndex].id];

        if (edits) {
            result[duplicateId('n' + index, currentIndex - start)] = { ...edits };
        }
    }

    return result;
}

// Two identical template nodes can still have different overrides on the canvas.
// When dropping a no-op source change, translate those overrides back by position.
export function resolveDraft(
    base: EntrySource,
    draft: EntrySource,
    structure: Structure,
    values: NestedValues,
    focus: string,
): { nested: NestedValues; focus: string; structure: Structure | undefined } {
    const reset = draft.source === base.source;
    const original = targets(base);
    const nested: NestedValues = {};
    let selected = focus;

    for (const [index, site] of targets(draft).entries()) {
        const id = reset ? original[index].id : site.id;

        if (site.id === focus) {
            selected = id;
        }

        if (! keepsTexts(site, values[site.id])) {
            throw new Error('Apply or reset the text edit before you change this layer.');
        }

        if (values[site.id]) {
            nested[id] = values[site.id];
        }
    }

    return { nested, focus: selected, structure: reset ? undefined : structure };
}

export interface Destinations {
    parent: Site | undefined;
    containers: Site[];
    up: Site | undefined;
    down: Site | undefined;
}

export function destinations(entry: EntrySource, site: Site): Destinations | undefined {
    const all = targets(entry);
    const tree = site.tree;

    if (! tree) {
        return;
    }

    const siblings = all.filter((site) => site.tree?.parent === tree.parent);
    const containers = all.filter(
        (currentSite) =>
            currentSite.tree?.close !== undefined &&
            (currentSite.start < site.start || currentSite.start >= tree.end),
    );

    return {
        parent: containers.find((site) => site.start === tree.parent),
        containers,
        up: siblings.find((site) => site.tree!.index === tree.index - 1),
        down: siblings.find((site) => site.tree!.index === tree.index + 1),
    };
}

// Group dependent edits and show the actual changed range, including removed nodes.
// A template draft has one diff for the component. Texts in other files keep their own.
export function patchDiff(before: string, { code, changes }: EntryPatch): SourceChange[] {
    return [...templateDiff(before, code), ...changes.filter((change) => change.path)];
}

export function templateDiff(before: string, after: string): SourceChange[] {
    if (before === after) {
        return [];
    }

    const originalLines = before.split('\n');
    const updatedLines = after.split('\n');
    let first = 0;
    let lastA = originalLines.length;
    let lastB = updatedLines.length;

    while (first < lastA && first < lastB && originalLines[first] === updatedLines[first]) {
        first++;
    }

    while (lastA > first && lastB > first && originalLines[lastA - 1] === updatedLines[lastB - 1]) {
        lastA--;
        lastB--;
    }

    // Keep an inserted import block separate when unchanged lines follow it.
    // Use original line numbers for both hunks.
    let end = first;

    if (updatedLines[end]?.trim() === '<script setup>') {
        end++;
    }

    if (updatedLines[end]?.startsWith('import ')) {
        while (
            end < lastB &&
            updatedLines[end].startsWith('import ') &&
            updatedLines[end] !== originalLines[first]
        ) {
            end++;
        }

        if (
            updatedLines[end]?.trim() === '</script>' &&
            updatedLines[first]?.trim() === '<script setup>'
        ) {
            end++;
        }

        if (end < lastB && first < lastA && updatedLines[end] === originalLines[first]) {
            const added = {
                id: 'imports',
                line: first + 1,
                before: '',
                after: updatedLines.slice(first, end).join('\n'),
            };
            let start = first;

            while (start < lastA && end < lastB && originalLines[start] === updatedLines[end]) {
                start++;
                end++;
            }

            return [
                added,
                {
                    id: 'template',
                    line: start + 1,
                    before: originalLines.slice(start, lastA).join('\n'),
                    after: updatedLines.slice(end, lastB).join('\n'),
                },
            ];
        }
    }

    return [
        {
            id: 'template',
            line: first + 1,
            before: originalLines.slice(first, lastA).join('\n'),
            after: updatedLines.slice(first, lastB).join('\n'),
        },
    ];
}
