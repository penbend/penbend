import { moveItemLabels } from '../../core/instanceChanges.ts';
import { type EntrySource, type NestedValues, targets } from '../../frameworks/shared/nested.ts';
import { keepsTexts } from '../../frameworks/shared/texts.ts';
import { fileKey } from '../preview/session.ts';

import type { Layer, Page } from '../../core/model.ts';
import type { PendingOperations } from './operations.ts';

export function templateConflict(page: Page, layer: Layer, draft: EntrySource): string {
    const target = layer.source;

    if (! target?.structure) {
        return '';
    }

    const available = new Map(targets(draft).map((site) => [site.id, site]));

    for (const currentLayer of page.nodes) {
        const source = currentLayer.source;

        if (! source || currentLayer.id === layer.id || fileKey(source) !== fileKey(target)) {
            continue;
        }

        if (
            source.structure &&
            JSON.stringify(source.structure) !== JSON.stringify(target.structure)
        ) {
            return (
                'Another copy of ' +
                currentLayer.name +
                ' has a different template draft. Export it and reset its template changes before applying this one.'
            );
        }

        if (Object.keys(source.nested ?? {}).some((id) => ! available.has(id))) {
            return (
                'A layer removed here has edits in another copy of ' +
                currentLayer.name +
                '. Keep that layer or resolve those edits first.'
            );
        }

        if (
            Object.entries(source.nested ?? {}).some(
                ([id, edits]) => ! keepsTexts(available.get(id), edits),
            )
        ) {
            return (
                'This would replace a text edit in another copy of ' +
                currentLayer.name +
                '. Apply or reset that edit first.'
            );
        }
    }

    return '';
}

// A literal change alters every site ID in the entry. Only the reviewed draft
// loses overrides, but all variants of that entry follow the new source IDs.
export function rebaseDrafts(
    page: Page,
    layer: string,
    applied: NestedValues,
    before: EntrySource,
    after: EntrySource,
    version?: string,
    previousVersion?: string,
    positions?: Map<string, number>,
    pendingOperations?: PendingOperations,
): void {
    const reviewed = page.nodes.find((currentLayer) => currentLayer.id === layer);
    const target = reviewed?.source;

    if (! target) {
        return;
    }

    const structure = target.structure;
    const nextSites = targets(after);
    const ids = new Map<string, string>();

    for (const [index, site] of targets(before).entries()) {
        const position = positions ? positions.get(site.id) : index;

        if (position !== undefined && nextSites[position]) {
            ids.set(site.id, nextSites[position].id);
        }
    }

    function newId(id: string): string | undefined {
        return pendingOperations?.ids.get(id) ?? ids.get(id);
    }

    for (const n of page.nodes) {
        const source = n.source;

        if (! source || fileKey(source) !== fileKey(target)) {
            continue;
        }

        if (structure && JSON.stringify(source.structure) === JSON.stringify(structure)) {
            if (pendingOperations && version) {
                source.structure = { version, steps: pendingOperations.steps };
            } else {
                delete source.structure;
            }
        }

        if (! structure && source.structure && version) {
            if (source.structure.version !== previousVersion) {
                continue;
            }

            function map(id: string): string {
                return ids.get(id) ?? id;
            }

            source.structure = {
                version,
                steps: source.structure.steps.map((step) =>
                    step.kind === 'nest'
                        ? { ...step, id: map(step.id), parent: map(step.parent) }
                        : { ...step, id: map(step.id) },
                ),
            };
        }

        if (n.definitionVersion && version) {
            n.definitionVersion = version;
        }

        moveItemLabels(source, newId);

        if (! source.nested) {
            continue;
        }

        const next: NestedValues = {};

        for (const [id, props] of Object.entries(source.nested)) {
            const pending = { ...props };

            const isReviewed = n.id === layer || (reviewed?.linked && reviewed.linked === n.linked);

            // The draft of another component in the file can be a part of the review too.
            const isOther = source.exportName !== target.exportName;

            for (const [key, value] of Object.entries(applied[id] ?? {})) {
                if (isReviewed || (isOther && pending[key] === value)) {
                    delete pending[key];
                }
            }

            if (Object.keys(pending).length) {
                next[newId(id) ?? id] = pending;
            }
        }

        if (Object.keys(next).length) {
            source.nested = next;
        } else {
            delete source.nested;
        }
    }
}
