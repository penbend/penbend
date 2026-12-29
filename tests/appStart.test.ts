import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { forApp } from '../src/frameworks/shared/apps.ts';
import { buildPreview, type Project, viteProject } from '../src/frameworks/shared/vite.ts';

const files = {
    'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
    'vite.config.js': `import vue from '@vitejs/plugin-vue';
        export default { plugins: [vue()], build: { rollupOptions: { input: 'web/main.js' } } };`,
    'web/main.js': `import { createApp, h } from 'vue';
        const pages = import.meta.glob(['./pages/**/*.vue', '!./pages/**/Draft.vue'], { eager: true });
        const parts = import.meta.glob('./components/*.vue', { eager: true });
        const app = createApp({ render: () => h(pages['./pages/Home.vue'].default) });
        for (const [path, part] of Object.entries(parts)) app.component(path.slice(13, -4), part.default);
        app.mount('#app');`,
    'web/components/Price.vue': `<script setup>import { defineAsyncComponent } from 'vue';
        const Chart = defineAsyncComponent(() => import('../charts/Chart.vue'))</script>
        <template><b>The price part</b><Chart /></template>`,
    'web/charts/Chart.vue': '<template><i>The chart part</i></template>',
    'web/components/Total.vue': '<template><p>The total part</p><Price /></template>',
    'web/pages/Home.vue': '<template><p>The home page</p></template>',
    'web/pages/Help.vue': '<template><p>The help page</p></template>',
};

async function demo(t: TestContext, changed: Record<string, string> = {}): Promise<Project> {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-start-')));
    t.after(() => rm(root, { recursive: true, force: true }));

    for (const [path, text] of Object.entries({ ...files, ...changed })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));

    return viteProject(root);
}

test('a component stays in its app when a compiler only fails the first time', async (t) => {
    const project = await demo(t, {
        'vite.config.js': `import vue from '@vitejs/plugin-vue';
            const known = new Set();
            const types = { name: 'types', transform(code, id) {
                if (id.endsWith('Price.vue') && ! known.has(id)) {
                    known.add(id);
                    throw new Error('A type is not known yet');
                }
            } };
            globalThis.typesOfTest ??= types;
            export default { plugins: [globalThis.typesOfTest, vue()],
                build: { rollupOptions: { input: 'web/main.js' } } };`,
    });
    t.after(() => Reflect.deleteProperty(globalThis, 'typesOfTest'));
    const app = await forApp(project, { start: 'web/main.js', pages: [] });
    const { js } = await buildPreview(app, 'web/components/Total.vue', undefined, undefined, []);
    assert.doesNotMatch(js, /A type is not known yet/);
    assert.match(js, /price part/);
});

test('a component has the parts that its app shares, and no pages of the app', async (t) => {
    const project = await demo(t);

    async function build(pages?: string[]): Promise<{ texts: string[]; asks: string[] }> {
        const app = await forApp(project, { start: 'web/main.js', pages });
        const path = 'web/components/Total.vue';
        const { js } = await buildPreview(app, path, undefined, undefined, pages);

        return {
            texts: ['total part', 'price part', 'chart part', 'home page', 'help page'].filter(
                (text) => js.includes(text),
            ),
            asks: Array.from(js.matchAll(/canvasOpenPage\([`"']([^`"']+)/g), ([, path]) => path),
        };
    }

    // The app opens its home page out of sight. The component does not need it. A part that the
    // component loads later is a part of what the person sees.
    assert.deepEqual(await build([]), {
        texts: ['total part', 'price part'],
        asks: ['web/charts/Chart.vue'],
    });
    assert.deepEqual(await build(['web/charts/Chart.vue']), {
        texts: ['total part', 'price part', 'chart part'],
        asks: [],
    });
    // A review has one build, so it cannot ask for a part later.
    assert.deepEqual((await build()).texts.slice(0, 3), ['total part', 'price part', 'chart part']);
    await assert.rejects(forApp(project, { start: 'web/main.js', pages: 'all' }), /pages/);
    await assert.rejects(forApp(project, { start: '../main.js' }), /start file/);
});
