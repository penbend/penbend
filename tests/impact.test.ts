import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import * as engine from '../src/frameworks/shared/vite.ts';
import { buildImpact } from '../src/server/impact.ts';

const card = 'src/components/SessionCard.vue';
const board = 'src/pages/Board.vue';

async function fixture(context: import('node:test').TestContext): Promise<engine.Project> {
    const root = await mkdtemp(join(tmpdir(), 'vue-usage-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'penbend.preview.ts'),
        'export default async function setup(app,{path}) {app.provide(\'event\',\'Test conference \'+path)}',
    );

    return engine.viteProject(root);
}

test('preview configuration and transitive Vue dependencies are discoverable without running the app entry', async (context) => {
    const project = await fixture(context);
    const catalog = await engine.indexProject(project);
    assert.equal(catalog.setup, 'penbend.preview.ts');
    assert.equal(catalog.config, 'vite.config.ts');
    const direct = await engine.buildPreview(project, board);
    assert.match(direct.js, /Test conference/);
    assert.ok(direct.dependencies.includes(card));
    assert.ok(direct.diagnostics.aliases.includes('@'));
    assert.ok(direct.diagnostics.plugins.some((plugin) => plugin.includes('vue')));
    const indirect = await engine.buildPreview(project, 'src/pages/Lineup.vue');
    assert.ok(indirect.dependencies.includes(card));
    assert.ok(indirect.dependencies.includes('src/components/Track.vue'));
    assert.ok(! indirect.entry?.sites.some((site) => site.componentPath === card));
});
test('a preview leaves out the setup code that only other components need', async (context) => {
    const project = await fixture(context);
    await writeFile(join(project.root, 'sample.ts'), 'export const event = \'Sample for the board\'');
    await writeFile(
        join(project.root, 'penbend.preview.ts'),
        `export default async app => {
            if (import.meta.env.PENBEND_PATH.startsWith('src/pages/')) {
                const { event } = await import('./sample');
                app.provide('event', event);
            }
        }`,
    );
    const page = await engine.buildPreview(project, board);
    assert.match(page.js, /Sample for the board/);
    const component = await engine.buildPreview(project, card);
    assert.doesNotMatch(component.js, /Sample for the board/);
    assert.ok(! component.watched!.some(([path]) => path === 'sample.ts'));
});
test('a shared change can be rendered in direct and indirect pages without writing any files', async (context) => {
    const project = await fixture(context);
    const base = await engine.buildPreview(project, card);
    const article = base.entry!.elements.find((site) => site.name === 'article')!;
    const before = await readFile(join(project.root, card), 'utf8');

    for (const path of [board, 'src/pages/Lineup.vue']) {
        const request = {
            path: card,
            version: base.version!,
            edits: { [article.id]: { 'border-radius': '46px' } },
        };
        const result = await buildImpact(project, path, request);
        assert.equal(result.relation, path === board ? 'direct' : 'indirect');
        assert.ok(result.before && result.after);
        assert.match(result.after.js, /46px/);
        assert.doesNotMatch(result.before.js, /46px/);
        assert.ok(result.measurable);
        assert.match(result.after.js, /data-penbend-impact/);
        assert.equal(await readFile(join(project.root, card), 'utf8'), before);
    }
});
test('impact fails closed for stale sources, invalid targets, and unsafe edits', async (context) => {
    const project = await fixture(context);
    const base = await engine.buildPreview(project, card);
    const file = { path: card, version: base.version!, edits: {} };
    await assert.rejects(buildImpact(project, board, { ...file, path: '../SessionCard.vue' }));
    await assert.rejects(
        buildImpact(project, board, {
            ...file,
            edits: { [base.entry!.elements[0].id]: { color: 'red;display:none' } },
        }),
    );
    const unused = await buildImpact(project, card, {
        ...file,
        path: board,
        version: (await engine.buildPreview(project, board)).version!,
    });
    assert.equal(unused.relation, 'none');
    assert.equal(unused.after, undefined);
    await writeFile(join(project.root, card), base.entry!.source + '\n');
    await assert.rejects(buildImpact(project, board, file), engine.SourceConflict);
});
test('fragments render as unverified, without misleading instance counts', async (context) => {
    const project = await fixture(context);
    const fragment = '<template><article>One</article><span>Two</span></template>';
    await writeFile(join(project.root, card), fragment);
    const result = await buildImpact(project, board, {
        path: card,
        version: engine.hash(fragment),
        edits: {},
    });
    assert.equal(result.measurable, false);
    assert.equal(result.relation, 'direct');
});
test('impact composes a reviewed page structure on both sides and rejects stale page contexts', async (context) => {
    const project = await fixture(context);
    const base = await engine.buildPreview(project, card);
    const page = await engine.buildPreview(project, board);
    const structure: import('../src/frameworks/shared/structure.ts').Structure = {
        version: page.version!,
        steps: [
            {
                kind: 'duplicate',
                id: page.entry!.sites.find((site) => site.componentPath === card)!.id,
            },
        ],
    };
    const pageDraft = await engine.buildPreview(project, board, { draft: structure });
    const draft = {
        path: card,
        version: base.version!,
        edits: { [base.entry!.elements[0].id]: { 'padding-top': '44px' } },
        consumerStructure: { ...structure, reviewed: pageDraft.version! },
    };
    const result = await buildImpact(project, board, draft);

    for (const output of [result.before, result.after]) {
        assert.equal(output?.entry?.sites.length, page.entry!.sites.length + 1);
        assert.equal(output?.entry?.sites.filter((site) => site.componentPath === card).length, 3);
        assert.equal(output?.entry?.source, pageDraft.entry?.source);
    }

    assert.equal(await readFile(join(project.root, board), 'utf8'), page.entry!.source);
    await assert.rejects(
        buildImpact(project, board, {
            ...draft,
            consumerStructure: { ...structure, reviewed: 'f'.repeat(64) },
        }),
        engine.SourceConflict,
    );
});
test('visual review previews only selected edits and rejects changed compiled dependencies before applying', async (context) => {
    const project = await fixture(context);
    const initial = await engine.buildPreview(project, board);
    const edits = { [initial.entry!.sites[0].id]: { title: 'Evening' } };
    const review = await engine.reviewPreview(project, board, initial.version!, edits);
    const file = join(project.root, board);
    assert.equal(await readFile(file, 'utf8'), initial.entry!.source);
    assert.match(review.entry!.source, /title="Evening"/);
    const shared = join(project.root, card);
    const original = await readFile(shared, 'utf8');
    await writeFile(shared, original.replace('p-6', 'p-8'));
    await assert.rejects(
        engine.applyPreview(
            project,
            board,
            initial.version!,
            edits,
            () => true,
            undefined,
            review.fingerprint,
        ),
        engine.SourceConflict,
    );
    assert.equal(await readFile(file, 'utf8'), initial.entry!.source);
    await writeFile(shared, original);
    await engine.applyPreview(
        project,
        board,
        initial.version!,
        edits,
        () => true,
        undefined,
        review.fingerprint,
    );
    assert.equal(await readFile(file, 'utf8'), review.entry!.source);
    await assert.rejects(
        engine.reviewPreview(project, board, initial.version!, edits),
        engine.SourceConflict,
    );
});

test('impact classifies noneditable direct imports, lazy imports and unrelated provider imports', async (context) => {
    const project = await fixture(context);
    const path = join(project.root, board);
    const base = await engine.buildPreview(project, card);
    const draft = { path: card, version: base.version!, edits: {} };
    await writeFile(
        path,
        '<script setup>import SessionCard from \'@/components/SessionCard.vue\'</script><template><main><SessionCard v-for="i in 2"/></main></template>',
    );
    const repeated = await buildImpact(project, board, draft);
    assert.equal(repeated.relation, 'direct');
    assert.equal(repeated.before?.entry?.sites.length, 0);
    await writeFile(
        path,
        `<script setup>import {defineAsyncComponent} from 'vue'
 const AsyncCard=defineAsyncComponent(()=>import('@/components/SessionCard.vue'))</script><template><main><AsyncCard/></main></template>`,
    );
    assert.equal((await buildImpact(project, board, draft)).relation, 'dynamic');
    await writeFile(path, '<template><main>Unrelated</main></template>');
    await writeFile(
        join(project.root, 'penbend.preview.ts'),
        'import Card from \'@/components/SessionCard.vue\';export default app=>app.provide(\'card\',Card)',
    );
    assert.equal((await buildImpact(project, board, draft)).relation, 'none');
});

test('a shared Button draft reaches the local home without writing source', async () => {
    const project = await engine.viteProject('.', 'src/editor/local/app.css');
    const catalog = await engine.indexProject(project);
    const pages = catalog.entries
        .filter((entry) => entry.type === 'page')
        .map((entry) => entry.path);
    assert.ok(! catalog.entries.some((entry) => entry.path.startsWith(project.name + '/examples/')));
    const path = 'src/editor/controls/Button.vue';
    const original = await readFile(join(project.root, path), 'utf8');
    const button = await engine.buildPreview(project, path);
    const root = button.entry!.elements.find((site) => site.tree?.parent === -1)!;

    for (const name of ['Home']) {
        const consumer = 'src/editor/local/' + name + '.vue';
        assert.ok(pages.includes(project.name + '/' + consumer));
        const result = await buildImpact(project, consumer, {
            path,
            version: button.version!,
            edits: { [root.id]: { 'border-radius': '18px' } },
        });
        assert.ok(result.measurable);
        assert.ok(result.before && result.after);
        assert.match(result.after.js, /data-penbend-impact/);
        assert.notEqual(result.before.js, result.after.js);
        assert.match(result.after.js, /18px/);
    }

    assert.equal(await readFile(join(project.root, path), 'utf8'), original);
});
