import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    targets,
} from '../../frameworks/shared/nested';
import { type Structure, templateDiff } from '../../frameworks/shared/structure';
import { keyFor, type Preview } from '../preview/session';
import { buildVariant, type Proposal, reviewVite } from '../preview/vite';
import { reconcile } from './reconcile';

import type { Layer, Page } from '../../core/model';

export interface UpdatedReview {
    proposal: Proposal;
    changes: ReturnType<typeof templateDiff>;
    positions: Map<string, number>;
    doc: string;
}

function updateStructure(structure: Structure, base: Preview, latest: Preview): Structure {
    if (base.version === latest.version) {
        return structure;
    }

    const before = targets(base.entry!);
    const after = targets(latest.entry!);
    const ids = new Map<string, string>();

    function region(entry: EntrySource, site: ReturnType<typeof targets>[number]): string {
        const literal = site.element?.text ?? site.slotText;
        const end =
            site.tree?.close ??
            site.componentEnd ??
            (literal?.kind === 'literal' ? literal.end : site.insert);

        return entry.source.slice(site.start, end);
    }

    for (const [index, site] of before.entries()) {
        const next = after[index];

        if (
            next &&
            site.name === next.name &&
            site.tree?.parent === next.tree?.parent &&
            region(base.entry!, site) === region(latest.entry!, next) &&
            before.length === after.length
        ) {
            ids.set(site.id, next.id);
        }
    }

    function match(id: string): string {
        const target = ids.get(id);

        if (! target) {
            throw new Error('The template target changed. Keep the draft or download a copy.');
        }

        return target;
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
    const changes = structure ? templateDiff(latest.entry.source, patch.code) : patch.changes;

    if (! changes.length) {
        throw new Error('These changes are already on disk.');
    }

    const proposal = {
        edits,
        version: latest.version,
        structure: structure && { ...structure, reviewed: draft.version },
    };
    const visual = await reviewVite(latest, proposal, patch.code);

    return {
        changes,
        positions,
        doc: visual.doc,
        proposal: { ...proposal, fingerprint: visual.fingerprint },
    };
}
