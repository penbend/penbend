import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { forApp } from '../src/frameworks/shared/apps.ts';
import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';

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

test('a component has the parts that its app shares, and no pages of the app', async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-start-')));
    t.after(() => rm(root, { recursive: true, force: true }));

    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    const project = await viteProject(root);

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
