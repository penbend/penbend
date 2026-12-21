import { type EntrySource, targets } from '../../frameworks/shared/nested.ts';

import type { Step } from '../../frameworks/shared/structure.ts';

export interface OperationPlan {
    selected: Step[];
    pending: Step[];
    selectedId(id: string): string;
    replay: Step[];
    replayId(id: string): string;
    pendingId(id: string): string | undefined;
}

function translate(step: Step, map: (id: string) => string): Step {
    const id = map(step.id);

    if (step.kind === 'nest') {
        return { ...step, id, parent: map(step.parent) };
    }

    return { ...step, id };
}

// IDs of created layers encode the step number and, for copies, the descendant offset.
function createdId(id: string, order: number[]): string | undefined {
    const match = /^n(\d+)(_\d+)?$/.exec(id);

    if (! match) {
        return;
    }

    const position = order.indexOf(Number(match[1]));

    if (position >= 0) {
        return 'n' + position + (match[2] ?? '');
    }
}

export function splitOperations(steps: Step[], checked: number[]): OperationPlan {
    const order = steps.map((_, index) => index);
    const chosen = order.filter((index) => checked.includes(index));
    const remaining = order.filter((index) => ! checked.includes(index));
    const replayOrder = [...chosen, ...remaining];

    function selectedId(id: string): string {
        const dependency = /^n(\d+)(?:_\d+)?$/.exec(id);
        const mapped = createdId(id, chosen);

        if (dependency && ! mapped) {
            throw new Error(
                'Include operation ' +
                    (Number(dependency[1]) + 1) +
                    ' first. This change needs the layer it creates.',
            );
        }

        return mapped ?? id;
    }

    function replayId(id: string): string {
        return createdId(id, replayOrder) ?? id;
    }

    return {
        selected: chosen.map((index) => translate(steps[index], selectedId)),
        pending: remaining.map((index) => steps[index]),
        replay: replayOrder.map((index) => translate(steps[index], replayId)),
        selectedId,
        replayId,
        pendingId: (id) => createdId(id, remaining),
    };
}

export interface PendingOperations {
    steps: Step[];
    ids: Map<string, string>;
}

export function rebaseOperations(
    plan: OperationPlan,
    subset: EntrySource,
    written: EntrySource,
    full: EntrySource,
): PendingOperations {
    const after = targets(written);
    const positions = new Map(targets(subset).map((site, index) => [site.id, after[index].id]));

    function map(id: string): string {
        return plan.pendingId(id) ?? positions.get(plan.selectedId(id)) ?? id;
    }

    const ids = new Map<string, string>();

    for (const site of targets(full)) {
        ids.set(site.id, map(site.id));
    }

    return { steps: plan.pending.map((step) => translate(step, map)), ids };
}
