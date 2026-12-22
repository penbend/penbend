import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { editText, type TextTarget } from '../src/core/directText.ts';
import { type NestedValues, targets } from '../src/frameworks/shared/nested.ts';
import { placeKey } from '../src/frameworks/shared/texts.ts';
import {
    buildPreview,
    type Project,
    renderShared,
    SourceConflict,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';
import { sourceStatus } from '../src/server/sourceStatus.ts';

const words = '{\n  "page": { "title": "Welcome", "close": "Close" }\n}\n';

interface Draft {
    path: string;
    version: string;
    edits: NestedValues;
}

interface Workspace {
    root: string;
    storage: string;
    project: Project;
    read(path: string): Promise<string>;
    draft(path: string, from: string, to: string): Promise<Draft>;
}

async function workspace(context: TestContext): Promise<Workspace> {
    const root = await mkdtemp(join(tmpdir(), 'penbend-text-save-'));
    const storage = await mkdtemp(join(tmpdir(), 'penbend-text-storage-'));
    context.after(() =>
        Promise.all([root, storage].map((path) => rm(path, { recursive: true, force: true }))),
    );
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await mkdir(join(root, 'src/locales'), { recursive: true });
    await writeFile(
        join(root, 'vite.config.ts'),
        'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
    );
    await writeFile(join(root, 'src/locales/en.json'), words);
    const script = `<script setup>
        import en from './locales/en.json';
        const t = (key) => key.split('.').reduce((value, part) => value[part], en);
        </script>`;
    await writeFile(
        join(root, 'src/Page.vue'),
        script + '<template><h1>{{ t(\'page.title\') }}</h1><p>Hello</p></template>',
    );
    await writeFile(
        join(root, 'src/Card.vue'),
        script + '<template><b>{{ t(\'page.title\') }}</b><i>{{ t(\'page.close\') }}</i></template>',
    );
    const project = await viteProject(root);

    return {
        root,
        storage,
        project,
        read: (path) => readFile(join(root, path), 'utf8'),
        async draft(path, from, to) {
            const { entry, version } = await buildPreview(project, path);

            for (const site of targets(entry!)) {
                for (const text of site.texts ?? []) {
                    const key = placeKey(text, from);

                    if (key) {
                        return { path, version: version!, edits: { [site.id]: { [key]: to } } };
                    }
                }
            }

            throw new Error('Missing text ' + from);
        },
    };
}

test('a translation saves only to its language file and shows in the reviewed preview', async (context) => {
    const { project, storage, read, draft } = await workspace(context);
    const page = await read('src/Page.vue');
    const drafts = [await draft('src/Page.vue', 'Welcome', 'Say "hi"')];
    const plan = await reviewChanges(project, drafts);
    assert.equal(plan.files[0].patch, '');
    assert.match(plan.files[0].preview.js, /Say \\?"hi/);
    assert.deepEqual(
        plan.texts.map((file) => file.path),
        ['src/locales/en.json'],
    );
    assert.equal(await read('src/locales/en.json'), words);

    await applyChanges(project, drafts, plan.fingerprint, () => true, storage);
    assert.equal(await read('src/Page.vue'), page);
    assert.equal(await read('src/locales/en.json'), words.replace('Welcome', 'Say \\"hi\\"'));
});

test('drafts of two components change different texts in one language file', async (context) => {
    const { project, storage, read, draft } = await workspace(context);
    const page = await draft('src/Page.vue', 'Welcome', 'Hi');
    const close = await draft('src/Card.vue', 'Close', 'Stop');
    const plan = await reviewChanges(project, [page, close]);
    await applyChanges(project, [page, close], plan.fingerprint, () => true, storage);
    assert.equal(
        await read('src/locales/en.json'),
        words.replace('Welcome', 'Hi').replace('"Close"', '"Stop"'),
    );
});

test('two drafts cannot give one text two values, and a changed file stops the save', async (context) => {
    const { root, project, storage, read, draft } = await workspace(context);
    const page = await draft('src/Page.vue', 'Welcome', 'Hi');
    const card = await draft('src/Card.vue', 'Welcome', 'Good day');
    await assert.rejects(reviewChanges(project, [page, card]), /same text/);

    const plan = await reviewChanges(project, [page]);
    const newer = words.replace('Close', 'Leave');
    await writeFile(join(root, 'src/locales/en.json'), newer);
    await assert.rejects(
        applyChanges(project, [page], plan.fingerprint, () => true, storage),
        SourceConflict,
    );
    assert.equal(await read('src/locales/en.json'), newer);
});

test('the live page shows the drafts of shared components whose texts are in one other file', async (context) => {
    const { root, project, draft } = await workspace(context);
    await writeFile(
        join(root, 'src/Home.vue'),
        '<script setup>import Card from \'./Card.vue\'; import Page from \'./Page.vue\'</script><template><main><Card /><Page /></main></template>',
    );
    const card = await draft('src/Card.vue', 'Close', 'Stop');
    const page = await draft('src/Page.vue', 'Welcome', 'Good day');
    const preview = await renderShared(project, 'src/Home.vue', undefined, [card, page]);
    assert.match(preview.js, /Stop/);
    assert.match(preview.js, /Good day/);
    assert.doesNotMatch(preview.js, /"Close"/);
});

test('a component that changed on disk stops the save and returns its new code', async (context) => {
    const { root, project, storage, read, draft } = await workspace(context);
    const page = await draft('src/Page.vue', 'Hello', 'Hi');
    const plan = await reviewChanges(project, [page]);
    const newer = (await read('src/Page.vue')).replace('Hello', 'Good day');
    await writeFile(join(root, 'src/Page.vue'), newer);
    await assert.rejects(
        applyChanges(project, [page], plan.fingerprint, () => true, storage),
        (error: unknown) => error instanceof SourceConflict && error.disk === newer,
    );
    assert.equal(await read('src/Page.vue'), newer);
});

test('the check for changed files accepts a language file', async (context) => {
    const { root, project } = await workspace(context);
    const { watched } = await buildPreview(project, 'src/Page.vue');
    const paths = watched!.map(([path]) => path);
    assert.ok(paths.includes('src/locales/en.json'));
    assert.deepEqual(
        await sourceStatus(project, paths),
        watched!.map(([, revision]) => revision),
    );

    await writeFile(join(root, 'src/locales/en.json'), words.replace('Welcome', 'Hi'));
    const revisions = await sourceStatus(project, paths);
    assert.deepEqual(
        paths.filter((_, index) => revisions[index] !== watched![index][1]),
        ['src/locales/en.json'],
    );
});

test('a translation refuses characters with a meaning at the moment of the edit', async (context) => {
    const { project } = await workspace(context);
    const { entry } = await buildPreview(project, 'src/Page.vue');
    const site = targets(entry!).find((item) => item.texts?.[0].places[0]?.value === 'Welcome')!;
    const target: TextTarget = {
        scope: 'literal',
        id: site.id,
        key: '$text',
        field: '$text',
        initial: 'Welcome',
        value: 'Welcome',
        x: 0,
        y: 0,
        w: 9,
        h: 9,
        size: 9,
        weight: 400,
    };
    const source = { path: 'demo/src/Page.vue', values: {} };
    assert.throws(() => editText(source, target, 'Hi {name}', targets(entry!)), /translation/);
    assert.deepEqual(editText(source, target, 'Hi (name)', targets(entry!)).nested, {
        [site.id]: { $text: 'Hi (name)' },
    });
});
