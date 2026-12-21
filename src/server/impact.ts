import { readFile } from 'node:fs/promises';

import { parse } from '@vue/compiler-sfc';

import { capabilities, isReact } from '../frameworks/adapter.ts';
import { instrumentReact } from '../frameworks/react/instrument.ts';
import { componentFile } from '../frameworks/shared/project.ts';
import {
    buildPreview,
    type CompiledPreview,
    hash,
    type Project,
    SourceConflict,
} from '../frameworks/shared/vite.ts';
import { instrumentEntry, nativeSwitch } from '../frameworks/vue/instrument.ts';

import type { NestedValues } from '../frameworks/shared/nested.ts';
import type { Structure } from '../frameworks/shared/structure.ts';

type ImpactResult =
    | { relation: 'none'; before?: never; after?: never; measurable?: never }
    | {
          relation: Exclude<CompiledPreview['relation'], 'none'>;
          before: CompiledPreview;
          after?: CompiledPreview;
          measurable: boolean;
      };

export interface SharedDraft {
    path: string;
    version: string;
    edits: NestedValues;
    structure?: Structure;
    consumerStructure?: Structure;
}

// Only annotate single native roots. Fragments and component roots still
// render for comparison but cannot give a reliable visible instance count.
function annotate(source: string, react: boolean): { code: string; measurable: boolean } {
    if (! react) {
        const nodes = parse(source).descriptor.template?.ast?.children.filter(
            (child) => child.type !== 3,
        );

        if (
            nodes?.length !== 1 ||
            nodes[0].type !== 1 ||
            (nodes[0].tagType !== 0 && ! nativeSwitch(nodes[0]))
        ) {
            return { code: source, measurable: false };
        }
    }

    const roots = (react ? instrumentReact : instrumentEntry)(source).entry.elements.filter(
        (site) => site.tree?.parent === -1,
    );

    if (roots.length !== 1 || source.includes('data-penbend-impact')) {
        return { code: source, measurable: false };
    }

    const at = roots[0].insert;

    return {
        code: source.slice(0, at) + ' data-penbend-impact=""' + source.slice(at),
        measurable: true,
    };
}

export async function buildImpact(
    project: Project,
    consumer: string,
    draft: SharedDraft,
): Promise<ImpactResult> {
    if (
        consumer === draft.path ||
        ! capabilities(draft.path)?.impact ||
        capabilities(consumer) !== capabilities(draft.path)
    ) {
        throw new Error('Choose a different page in the same framework.');
    }

    const file = await componentFile(project, draft.path);
    const original = await readFile(file, 'utf8');

    if (hash(original) !== draft.version) {
        throw new SourceConflict('Shared source changed. Refresh before comparing.');
    }

    const baseline = annotate(original, isReact(draft.path));
    const context = draft.consumerStructure ? { draft: draft.consumerStructure } : undefined;
    const before = await buildPreview(project, consumer, context, {
        file,
        original,
        replacement: baseline.code,
    });
    const { relation } = before;

    if (relation === 'none') {
        return { relation };
    }

    if (! draft.structure && ! Object.keys(draft.edits).length) {
        return { relation, before, measurable: baseline.measurable };
    }

    // Use the same validated patch and compiler as Apply, without a write path.
    const candidate = await buildPreview(project, draft.path, {
        before: original,
        edits: draft.edits,
        structure: draft.structure,
    });

    if (! candidate.entry) {
        throw new Error('Could not build the shared draft.');
    }

    const next = annotate(candidate.entry.source, isReact(draft.path));
    const after = await buildPreview(project, consumer, context, {
        file,
        original,
        replacement: next.code,
    });

    if (
        relation !== after.relation ||
        before.version !== after.version ||
        before.theme?.version !== after.theme?.version ||
        (await readFile(file, 'utf8')) !== original
    ) {
        throw new SourceConflict('Source changed during comparison. Refresh and retry.');
    }

    return { relation, before, after, measurable: baseline.measurable && next.measurable };
}
