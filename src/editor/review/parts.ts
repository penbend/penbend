import { fileKey } from '../preview/session.ts';

import type { Layer } from '../../core/model.ts';

function isOtherPart(left: Layer, right: Layer): boolean {
    return (
        fileKey(left.source!) === fileKey(right.source!) &&
        left.source!.exportName !== right.source!.exportName &&
        left.definitionVersion === right.definitionVersion &&
        ! left.source!.structure &&
        ! right.source!.structure
    );
}

// The drafts of two components in one file change the same file, so one review can have both.
// Two drafts of the same component stay apart, because a person chooses one of them.
export function joinParts(drafts: Layer[]): Layer[] {
    const joined: { layer: Layer; parts: Set<string | undefined> }[] = [];

    for (const layer of drafts) {
        const { exportName, nested } = layer.source!;
        const target = joined.find(
            (item) => isOtherPart(item.layer, layer) && ! item.parts.has(exportName),
        );

        if (! target) {
            joined.push({ layer, parts: new Set([exportName]) });
            continue;
        }

        const { source } = target.layer;
        target.parts.add(exportName);
        target.layer = {
            ...target.layer,
            source: { ...source!, nested: { ...source!.nested, ...nested } },
        };
    }

    return joined.map(({ layer }) => layer);
}
