import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    type SourceChange,
    targets,
} from '../../frameworks/shared/nested';
import { patchDiff, type Structure } from '../../frameworks/shared/structure';
import { matchSites } from '../preview/componentUsage';
import { keyFor, type Preview } from '../preview/session';
import { buildVariant, type ChangeInput, combineDrafts } from '../preview/vite';
import { reconcile } from './reconcile';

import type { Layer, Page } from '../../core/model';

export interface UpdatedReview {
    draft: ChangeInput;
    fingerprint: string;
    changes: SourceChange[];
    positions: Map<string, number>;
    doc: string;
}

function updateStructure(structure: Structure, base: Preview, latest: Preview): Structure {
    if (base.version === latest.version) {
        return structure;
    }

    const before = targets(base.entry!);
    const after = targets(latest.entry!);
    const positions = matchSites(base.entry!, latest.entry!);

    // A structural operation also depends on the surrounding order. A unique
    // element that moved may now have a different neighbour or destination.
    function match(id: string): string {
        const position = positions.get(id);

        if (
            position === undefined ||
            before.length !== after.length ||
            before[position].id !== id ||
            before[position].tree?.parent !== after[position].tree?.parent
        ) {
            throw new Error('The template target changed. Keep the draft or download a copy.');
        }

        return after[position].id;
    }

    return {
        version: latest.version!,
        steps: structure.steps.map((step) =>
            step.kind === 'nest'
                ? { ...step, id: match(step.id), parent: match(step.parent) }
                : { ...step, id: match(step.id) },
        ),
    };
}

function checkOtherDrafts(page: Page, layer: Layer, positions: Map<string, number>): void {
    const source = layer.source!;

    for (const item of page.nodes) {
        const other = item.source;

        if (! other || keyFor(other) !== keyFor(source)) {
            continue;
        }

        if (
            Object.keys(other.nested ?? {}).some((id) => ! positions.has(id)) ||
            (other.structure &&
                JSON.stringify(source.structure) !== JSON.stringify(other.structure))
        ) {
            throw new Error(
                'Another draft of ' +
                    item.name +
                    ' has unmatched layers. Keep both drafts and review their source.',
            );
        }
    }
}

export async function reconcilePreview(
    page: Page,
    layer: Layer,
    base: Preview,
    entry: EntrySource,
    latest: Preview,
    selected: NestedValues,
): Promise<UpdatedReview> {
    if (! latest.entry || ! latest.version) {
        throw new Error('The source is no longer editable.');
    }

    const original = layer.source!.structure;
    const structure = original && updateStructure(original, base, latest);
    const draft = structure ? await buildVariant(latest, structure) : latest;
    const next = draft.entry!;
    const { edits, positions } = reconcile(entry, next, selected);
    checkOtherDrafts(page, layer, positions);
    const patch = patchEntry(next, edits);
    const changes = structure ? patchDiff(latest.entry.source, patch) : patch.changes;

    if (! changes.length) {
        throw new Error('These changes are already on disk.');
    }

    const proposal = {
        edits,
        version: latest.version,
        structure: structure && { ...structure, reviewed: draft.version },
    };
    const change = { base: latest, proposal, expected: patch.code };
    const review = await combineDrafts([change]);

    return {
        changes,
        positions,
        doc: review.files[0].doc,
        draft: change,
        fingerprint: review.fingerprint,
    };
}
