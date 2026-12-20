import { node, type Page } from './model.ts';

import type { ChildView } from '../editor/preview/session.ts';

export interface SelectionTarget {
    layer: string;
    child: string;
}

export type SelectionMode = 'shallow' | 'deeper' | 'deep';

// Vue hit areas are siblings in the overlay. Rebuild the template ancestry and
// prepend the native frames surrounding this preview, including its canvas root.
export function selectionPath(
    page: Page,
    target: SelectionTarget,
    views: ChildView[] = [],
): SelectionTarget[] {
    const chain: SelectionTarget[] = [];
    let layer = node(page, target.layer);

    if (! layer) {
        return chain;
    }

    while (layer) {
        chain.unshift({ layer: layer.id, child: '' });
        layer = node(page, layer.parent);
    }

    const template: SelectionTarget[] = [];
    let site = views.find((currentChild) => currentChild.id === target.child);

    while (site) {
        template.unshift({ layer: target.layer, child: site.id });
        const parent = site.parentId;
        site = parent ? views.find((child) => child.id === parent) : undefined;
    }

    return chain.concat(template);
}

export function resolveTarget(
    hit: SelectionTarget[],
    current: SelectionTarget[],
    mode: SelectionMode,
): SelectionTarget | undefined {
    if (mode === 'deep') {
        return hit.at(-1);
    }

    let common = 0;

    while (
        common < hit.length &&
        common < current.length &&
        hit[common].layer === current[common].layer &&
        hit[common].child === current[common].child
    ) {
        common++;
    }

    // Inside the selected subtree keep the selected layer. Crossing to another
    // branch targets the sibling immediately below the last common ancestor.
    const retain = mode === 'shallow' && common === current.length && common > 0;

    return hit[retain ? common - 1 : common] ?? hit.at(-1);
}
