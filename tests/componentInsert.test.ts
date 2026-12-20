import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { dropTarget } from '../src/editor/interactions/templateDrag.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { type EntrySource, targets } from '../src/frameworks/vue/nested.ts';
import { type Step, templateDiff } from '../src/frameworks/vue/structure.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

interface Fixture {
    dir: string;
    project: Project;
    file: string;
    version: string;
    entry: EntrySource;
    preview: (steps: Step[]) => Promise<EntrySource>;
}

const path = 'src/pages/Board.vue';
const card = 'src/components/SessionCard.vue';

async function setup(context: import('node:test').TestContext, source?: string): Promise<Fixture> {
    const directory = await mkdtemp(join(tmpdir(), 'insert-component-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const file = join(directory, path);

    if (source) {
        await writeFile(file, source);
    }

    const base = await buildPreview(project, path);
    const version = base.version!;
    const entry = base.entry!;

    async function preview(steps: Step[]): Promise<EntrySource> {
        return (await buildPreview(project, path, { draft: { version, steps } })).entry!;
    }

    return { dir: directory, project, file, version, entry, preview };
}

test('drop before a card reuses the project alias, preserving existing identities and the conditional card', async (context) => {
    const { entry, preview } = await setup(context);
    const first = entry.sites[0];
    const hit = dropTarget(
        entry,
        [{ id: first.id, x: 0, y: 0, w: 200, h: 100 }],
        { path: card },
        { x: 30, y: 8 },
    )!;
    assert.deepEqual(hit.steps, [
        { kind: 'component', id: first.id, path: card, placement: 'before' },
    ]);
    const draft = await preview(hit.steps);
    assert.equal(draft.source.split('<template>')[0], entry.source.split('<template>')[0]);
    assert.deepEqual(
        draft.sites.map((site) => site.id),
        ['n0', ...entry.sites.map((site) => site.id)],
    );
    assert.equal(draft.sites[0].componentPath, card);
    assert.equal(draft.sites[0].props?.title, 'string');
    assert.equal(
        (await preview([...hit.steps, { kind: 'remove', id: 'n0' }])).source,
        entry.source,
    );
});
test('new imports avoid name collisions, are shared across drops and allow reviewed prop edits', async (context) => {
    const source =
        '<script setup lang="ts">\nconst SessionCard = \'Existing\'\n</script>\n<template><main><p>{{ SessionCard }}</p></main></template>';
    const { file, project, version, entry, preview } = await setup(context, source);
    const id = entry.elements[0].id;
    const steps: Step[] = [
        { kind: 'component', path: card, id, placement: 'inside' },
        { kind: 'component', path: card, id: 'n0', placement: 'after' },
    ];
    const draft = await preview(steps);
    assert.match(
        draft.source,
        /import SessionCard2 from ['"]\.\.\/components\/SessionCard.vue['"]/,
    );
    assert.equal(draft.source.match(/import SessionCard2/g)?.length, 1);
    assert.match(draft.source, /<SessionCard2 \/><SessionCard2 \/>/);
    assert.equal(await readFile(file, 'utf8'), source);
    assert.equal(
        (await preview([...steps, { kind: 'remove', id: 'n0' }, { kind: 'remove', id: 'n1' }]))
            .source,
        source,
    );
    const changes = { n1: { title: 'New workshop' } };
    await assert.rejects(
        applyPreview(project, path, version, changes, () => false, { version, steps }),
        /read.only/i,
    );
    await assert.rejects(
        applyPreview(project, path, version, changes, () => true, {
            version,
            steps,
            reviewed: '0'.repeat(64),
        }),
        /imports changed/i,
    );
    assert.equal(await readFile(file, 'utf8'), source);
    const reviewed = createHash('sha256').update(draft.source).digest('hex');
    const after = await applyPreview(project, path, version, changes, () => true, {
        version,
        steps,
        reviewed,
    });
    assert.equal(await readFile(file, 'utf8'), after.entry!.source);
    assert.match(after.entry!.source, /<SessionCard2 title="New workshop" \/>/);
    assert.equal(targets(after.entry!).length, 4);
});
test('template-only entries get a setup block, and invalid project references are rejected', async (context) => {
    const source = '<template><main><p>First</p></main></template>';
    const { dir: directory, file, entry, preview } = await setup(context, source);
    const id = entry.elements[0].id;
    const step: Step = { kind: 'component', path: card, id, placement: 'inside' };
    assert.match((await preview([step])).source, /^<script setup>\s*import SessionCard/);
    assert.equal((await preview([step, { kind: 'remove', id: 'n0' }])).source, source);
    await symlink(join(directory, card), join(directory, 'src/Linked.vue'));

    for (const bad of [
        path,
        '../outside.vue',
        '/src/Bad.vue',
        'src/Linked.vue',
        'src/style.css',
        'src/Missing.vue',
        'src/components/SessionCard.vue?raw',
    ]) {
        await assert.rejects(preview([{ ...step, path: bad }]));
    }

    await assert.rejects(preview([{ ...step, placement: 'before' }]));
    await assert.rejects(preview([{ ...step, id: entry.elements[1].id }]));
    assert.equal(await readFile(file, 'utf8'), source);
});

test('inserting a component that imports the destination is blocked', async (context) => {
    const {
        dir: directory,
        preview,
        entry,
    } = await setup(context, '<template><main>Page</main></template>');
    await writeFile(
        join(directory, 'src/components/Recursive.vue'),
        `<script setup>
import Board from '../pages/Board.vue'
</script>
<template><aside><Board /></aside></template>`,
    );
    await assert.rejects(
        preview([
            {
                kind: 'component',
                path: 'src/components/Recursive.vue',
                placement: 'inside',
                id: entry.elements[0].id,
            },
        ]),
        /circular/i,
    );
});
test('review separates new imports from distant markup without repeating unchanged script lines', () => {
    const script =
        '<script setup>\nimport Other from "./Other.vue"\nconst title = "Hello"\n</script>\n';
    const template = '<template>\n    <main>\n        <p>{{ title }}</p>\n    </main>\n</template>';
    const line = 'import Card from "./Card.vue"';
    const next =
        script.replace('import Other', line + '\nimport Other') +
        template.replace('    </main>', '        <Card />\n    </main>');
    const diff = templateDiff(script + template, next);
    assert.deepEqual(
        diff.map((change) => [change.line, change.before, change.after]),
        [
            [2, '', line],
            [8, '', '        <Card />'],
        ],
    );
});
