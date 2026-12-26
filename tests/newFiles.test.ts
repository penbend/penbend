import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { add, empty } from '../src/core/model.ts';
import {
    buildPreview,
    indexProject,
    SourceConflict,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { createFiles, reviewFiles } from '../src/server/newFiles.ts';

import type { Creation } from '../src/core/creation.ts';
import type { Project } from '../src/frameworks/shared/project.ts';

const shared = 'src/components/SessionCard.vue';
const draft: Creation = {
    component: 'src/components/EventNote.vue',
    title: 'Late arrivals',
    description: 'The doors open at 18:30.',
    accent: '#19534c',
};

// A drawing with a component of the project in it.
function drawing(project: Project): Creation {
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    const card = add(frame, 'vue', 0, 0, root.id);
    card.source = { vite: project.id, path: project.name + '/' + shared, values: {} };

    return { ...draft, frame };
}

async function fixture(context: TestContext): Promise<Project> {
    const root = await mkdtemp(join(tmpdir(), 'vue-create-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');

    return viteProject(root);
}

async function files(root: string): Promise<string[]> {
    return (await readdir(join(root, 'src'), { recursive: true })).sort();
}

test('review builds a new file in memory, then creates it without touching prior files', async (context) => {
    const project = await fixture(context);
    const spec = drawing(project);
    const initial = await files(project.root);
    const initialCount = (await indexProject(project)).entries.length;
    const original = await readFile(join(project.root, shared), 'utf8');
    const review = await reviewFiles(project, spec);
    assert.deepEqual(await files(project.root), initial);
    assert.equal(review.files.length, 1);
    const [file] = review.files;
    assert.equal(file.path, draft.component);
    assert.deepEqual(file.preview.dependencies, [shared]);
    assert.match(review.patch, /\+\+\+ b\/src\/components\/EventNote.vue/);
    await assert.rejects(
        createFiles(project, spec, review.fingerprint, () => false),
        SourceConflict,
    );
    await assert.rejects(
        createFiles(project, draft, review.fingerprint, () => true),
        SourceConflict,
    );
    assert.deepEqual(await files(project.root), initial);
    await createFiles(project, spec, review.fingerprint, () => true);
    assert.equal(await readFile(join(project.root, file.path), 'utf8'), file.code);
    const actual = await buildPreview(project, file.path);
    assert.equal(actual.version, file.preview.version);
    assert.deepEqual(actual.dependencies, file.preview.dependencies);
    assert.equal(await readFile(join(project.root, shared), 'utf8'), original);
    assert.equal((await indexProject(project)).entries.length, initialCount + 1);
    await assert.rejects(
        createFiles(project, spec, review.fingerprint, () => true),
        SourceConflict,
    );
});
test('untrusted destinations, case collisions, symlinks and code injection fail closed', async (context) => {
    const project = await fixture(context);
    await mkdir(join(project.root, 'src/pages'));
    await mkdir(join(project.root, 'src/kit'));
    await symlink(join(project.root, 'src/components'), join(project.root, 'src/kit/Components'));

    for (const component of [
        '../components/Outside.vue',
        '/src/components/One.vue',
        'src/components/BOARD.vue',
        'src/components/New.vue.js',
        'src/components/.x/One.vue',
        'src/kit/Components/One.vue',
        'src/pages/One.vue',
        'src/components/no folder/One.vue',
    ]) {
        await assert.rejects(reviewFiles(project, { ...draft, component }), component);
    }

    await assert.rejects(reviewFiles(project, { ...draft, accent: '#111; script' }));
    const malicious = '</script><script>alert(1)</script>{{ evil() }}';
    const { files: made } = await reviewFiles(project, { ...draft, title: malicious });
    assert.ok(! made[0].code.includes('</script><script>'));
    assert.ok(! made[0].code.includes('_ctx.evil('));
    assert.doesNotMatch(made[0].preview.js, /_ctx\.evil\(/);
});
test('a new file has the effects of a layer, and never CSS that the editor cannot write', async (context) => {
    const project = await fixture(context);
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    root.fill = '#19534c80';
    root.styles = { 'box-shadow': '0px 2px 6px 0px #00000033', 'off:filter': 'blur(4px)' };
    const spec = { ...draft, frame };
    const review = await reviewFiles(project, spec);
    const { code } = review.files.find((file) => file.path === draft.component)!;
    assert.match(code, /background-color: #19534c80/);
    assert.match(code, /box-shadow: 0px 2px 6px 0px #00000033/);
    assert.doesNotMatch(code, /blur|off:/);

    for (const styles of [
        { 'background-image': 'url(https://example.com/x.png)' },
        { 'box-shadow': '0 0 0 red; } body { display: none' },
        { 'off:position': 'fixed' },
    ] as Array<Record<string, string>>) {
        root.styles = styles;
        await assert.rejects(reviewFiles(project, spec), /Unsupported layer style/);
    }
});
test('a canvas frame produces a component with named text props, scoped styles and project imports', async (context) => {
    const project = await fixture(context);
    const frame = empty();
    const root = add(frame, 'frame', 100, 140);
    root.fill = 'transparent';
    const text = add(frame, 'text', 24, 28, root.id);
    text.name = 'Display title';
    text.text = 'Hello </script> & hello';
    const card = add(frame, 'vue', 20, 90, root.id);
    card.source = {
        vite: project.id,
        path: project.name + '/' + shared,
        values: { title: 'New York' },
    };
    const spec = { ...draft, frame };
    const review = await reviewFiles(project, spec);
    const output = review.files.find((file) => file.path === draft.component)!;
    assert.match(output.code, /displayTitle\?: string/);
    assert.match(output.code, /\.\/SessionCard.vue/);
    assert.match(output.code, /New York/);
    assert.match(output.code, /<style scoped>/);
    assert.match(output.code, /left: 24px/);
    assert.match(output.code, /background-color: transparent/);
    assert.equal(output.preview.entry?.sites[0].componentPath, shared);
    text.fill = 'red; } </style><script>bad()</script>';
    await assert.rejects(reviewFiles(project, spec));
    text.fill = '#222222';
    card.source.vite = 'other';
    await assert.rejects(reviewFiles(project, spec));
    card.source.vite = project.id;
    card.source.values = { onClick: 'x' };
    await assert.rejects(reviewFiles(project, spec));
});
test('an interruption takes the new file away, but keeps an edit of another person', async (context) => {
    const project = await fixture(context);
    const initial = await files(project.root);
    const { fingerprint } = await reviewFiles(project, draft);
    await assert.rejects(
        createFiles(
            project,
            draft,
            fingerprint,
            () => true,
            async () => {
                throw new Error('interrupted');
            },
        ),
        /interrupted/,
    );
    assert.deepEqual(await files(project.root), initial);
    const target = join(project.root, draft.component);
    await assert.rejects(
        createFiles(
            project,
            draft,
            fingerprint,
            () => true,
            async () => {
                await writeFile(target, 'Changed after publication');
                throw new Error('interrupted');
            },
        ),
        /EventNote.vue/,
    );
    assert.equal(await readFile(target, 'utf8'), 'Changed after publication');
});
test('a new component gets a fresh name in a folder of the project', async (context) => {
    const project = await fixture(context);
    const { creationName, componentFolders } = await import('../src/core/creation.ts');
    const { folders } = await indexProject(project);
    assert.deepEqual(componentFolders(folders), ['src/components']);
    assert.deepEqual(componentFolders(['src/pages', 'src/pages/Home/Components']), [
        'src/pages/Home/Components',
    ]);
    assert.equal(
        creationName('session card', 'src/components', ['src/components/SessionCard.vue']),
        'SessionCard2',
    );
});
test('a dependency that changes after the review stops the creation', async (context) => {
    const project = await fixture(context);
    const spec = drawing(project);
    const initial = await files(project.root);
    const { fingerprint } = await reviewFiles(project, spec);
    const path = join(project.root, shared);
    const edit = (await readFile(path, 'utf8')).replace('Type in motion', 'Type in concert');

    // The edit can come after the last check of the review, or while Penbend writes the file.
    await assert.rejects(
        createFiles(
            project,
            spec,
            fingerprint,
            () => true,
            async () => writeFile(path, edit),
        ),
        SourceConflict,
    );
    assert.deepEqual(await files(project.root), initial);
    await assert.rejects(
        createFiles(project, spec, fingerprint, () => true),
        SourceConflict,
    );
    assert.deepEqual(await files(project.root), initial);
    assert.equal(await readFile(path, 'utf8'), edit);
});
test('a new component cannot use a component that would import it back', async (context) => {
    const project = await fixture(context);
    await writeFile(
        join(project.root, shared),
        `<script setup>
import EventNote from './EventNote.vue'
</script>
<template><EventNote/></template>`,
    );
    await assert.rejects(reviewFiles(project, drawing(project)), /circular import/);
});

test('frame review compiles semantic grid, wrapping and responsive size limits and rejects unsafe values', async (context) => {
    const project = await fixture(context);
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    root.tag = 'main';
    root.layout = 'grid';
    root.columns = 3;
    root.rows = 2;
    root.rowGap = 24;
    root.maxWidth = 900;
    root.widthMode = 'fill';
    root.responsive = { mobile: { columns: 1, maxWidth: null, minHeight: 420 } };
    const group = add(frame, 'frame', 0, 0, root.id);
    group.tag = 'header';
    group.layout = 'row';
    group.columnSpan = 2;
    group.rowSpan = 2;
    group.wrap = true;
    group.widthMode = 'fill';
    group.minWidth = 160;
    add(frame, 'text', 0, 0, group.id);
    const spec = { ...draft, frame };
    const review = await reviewFiles(project, spec);
    const { code } = review.files.find((file) => file.path === draft.component)!;

    for (const fragment of [
        '<main class=',
        '<header class=',
        '</header>',
        '</main>',
        'display: grid',
        'grid-template-columns: repeat(3, minmax(0, 1fr))',
        'grid-template-rows: repeat(2, minmax(0, 1fr))',
        'grid-column: span 2',
        'grid-row: span 2',
        'gap: 24px 12px',
        'flex-wrap: wrap',
        'max-width: 900px',
        'min-width: 160px',
        'max-width: initial',
        'min-height: 420px',
        'grid-column: span 1',
    ]) {
        assert.ok(code.includes(fragment), fragment);
    }

    for (const bad of [
        { tag: 'script' },
        { columns: 1.5 },
        { rows: -1 },
        { columnSpan: 0 },
        { wrap: 'true' },
        { minWidth: '100%; color:red' },
        { responsive: { mobile: { rowGap: -4 } } },
    ]) {
        const invalid = structuredClone(spec);
        Object.assign(invalid.frame.nodes[0], bad);
        await assert.rejects(reviewFiles(project, invalid), /Invalid|Unsupported/);
    }
});

test('a drawn frame exports safe per-instance default and named slots in a new Vue component', async (context) => {
    const project = await fixture(context);
    const file = join(project.root, 'src/components/Action.vue');
    const original =
        '<template><button><slot name="mark" /><slot>Continue</slot></button></template>';
    await writeFile(file, original);
    const frame = empty();
    const root = add(frame, 'frame', 0, 0);
    const button = add(frame, 'vue', 0, 0, root.id);
    button.source = {
        vite: project.id,
        path: project.name + '/src/components/Action.vue',
        values: {},
        slots: { default: 'Save <now> & {{literal}}', mark: '★' },
    };
    const spec = { ...draft, frame };
    const review = await reviewFiles(project, spec);
    const output = review.files.find((file) => file.path === draft.component)!;
    assert.ok(
        output.code.includes(
            '<template #default>Save &lt;now&gt; &amp; &#123;&#123;literal&#125;&#125;</template>',
        ),
    );
    assert.ok(output.code.includes('<template #mark>★</template>'));
    assert.ok(output.preview.dependencies.includes('src/components/Action.vue'));
    const icon = add(frame, 'frame', 0, 0, button.id);
    icon.slotName = 'mark';
    icon.beforeText = true;
    const dot = add(frame, 'circle', 0, 0, icon.id);
    const result = await reviewFiles(project, spec);
    const code = result.files.find((file) => file.path === draft.component)!.code;
    const mark = code.slice(code.indexOf('<template #mark>'));
    assert.ok(mark.indexOf(dot.id) > 0 && mark.indexOf(dot.id) < mark.indexOf('★'));
    icon.slotName = 'unlisted';
    await assert.rejects(reviewFiles(project, spec), /Invalid frame hierarchy/);
    icon.slotName = 'mark';
    button.source.slots = { unknown: 'Test' };
    await assert.rejects(reviewFiles(project, spec), /Unsupported slot/);
    assert.equal(await readFile(file, 'utf8'), original);
});
