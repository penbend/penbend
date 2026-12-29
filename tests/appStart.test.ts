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

test('a component does not get the pages that a router imports at once', async (t) => {
    const project = await demo(t, {
        'web/main.js': `import { createApp, h } from 'vue';
            import { routes, title } from './routes';
            import Price from './components/Price.vue';
            createApp({ render: () => h(routes[0]) }).component('Price', Price).provide('title', title).mount('#app');`,
        'web/routes.js': `import Home from './pages/Home.vue'; import { Help } from './pages/help/index.js';
            import { title } from './pages/title.js'; import Row, { size } from './pages/Row.vue';
            export const routes = [Home, Help, Row, size]; export { title };`,
        'web/pages/help/index.js': 'export { default as Help } from \'../Help.vue\';',
        'web/pages/title.js': 'export const title = \'The title\';',
        'web/pages/Row.vue':
            '<script>export const size = 1; export default {}</script><template><p>The row</p></template>',
        'web/pages/List.vue':
            '<script setup>import Row from \'./Row.vue\'</script><template><Row /></template>',
    });

    async function build(path: string): Promise<string[]> {
        const app = await forApp(project, { start: 'web/main.js', pages: [] });
        const { js } = await buildPreview(app, path, undefined, undefined, []);

        return [
            'total part',
            'price part',
            'The title',
            'home page',
            'help page',
            'The row',
        ].filter((text) => js.includes(text));
    }

    // The router also uses another value of the last file, so that one stays.
    assert.deepEqual(await build('web/components/Total.vue'), [
        'total part',
        'price part',
        'The title',
        'The row',
    ]);
    // A page can show the others, for example the root component of the app.
    assert.ok((await build('web/pages/List.vue')).includes('home page'));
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
