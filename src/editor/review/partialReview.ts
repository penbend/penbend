import {
    type EntrySource,
    type NestedValues,
    patchEntry,
    targets,
} from '../../frameworks/shared/nested';
import { type Step, templateDiff } from '../../frameworks/shared/structure';
import { buildVariant, type Proposal, reviewVite } from '../preview/vite';
import { type OperationPlan, splitOperations } from './operations';

import type { Preview } from '../preview/session';

export interface PartialReview {
    plan: OperationPlan;
    subset: EntrySource;
    proposal: Proposal;
    changes: ReturnType<typeof templateDiff>;
    doc: string;
}

export async function reviewOperations(
    base: Preview,
    full: EntrySource,
    steps: Step[],
    checked: number[],
    values: NestedValues,
): Promise<PartialReview> {
    const plan = splitOperations(steps, checked);
    const version = base.version!;
    const edits: NestedValues = {};

    for (const [id, fields] of Object.entries(values)) {
        edits[plan.selectedId(id)] = fields;
    }

    // Reordering a move and an insertion can silently change which sibling moves.
    // Verify that the unchecked steps would still reproduce the original draft.
    if (plan.replay.some((step, index) => JSON.stringify(step) !== JSON.stringify(steps[index]))) {
        const replay = await buildVariant(base, { version, steps: plan.replay });
        const expected = targets(full);

        if (
            replay.entry?.source !== full.source ||
            targets(replay.entry).length !== expected.length ||
            targets(replay.entry).some(
                (site, index) => site.id !== plan.replayId(expected[index].id),
            )
        ) {
            throw new Error(
                'These operations affect each other. Include the earlier change first.',
            );
        }
    }

    const selection = plan.selected.length ? { version, steps: plan.selected } : undefined;
    const draft = selection ? await buildVariant(base, selection) : base;
    const subset = draft.entry!;
    const selectedSites = new Map(targets(subset).map((site) => [site.id, site]));

    for (const site of targets(full)) {
        if (! values[site.id]) {
            continue;
        }

        const result = selectedSites.get(plan.selectedId(site.id));

        if (! result || result.name !== site.name || result.componentPath !== site.componentPath) {
            throw new Error(
                'Include the operation that changes this layer before editing its properties.',
            );
        }
    }

    const proposal = {
        version,
        edits,
        structure: selection && { ...selection, reviewed: draft.version },
    };
    const patch = patchEntry(subset, edits);
    const visual = await reviewVite(base, proposal, patch.code);

    return {
        plan,
        subset,
        changes: templateDiff(base.entry!.source, patch.code),
        proposal: { ...proposal, fingerprint: visual.fingerprint },
        doc: visual.doc,
    };
}
