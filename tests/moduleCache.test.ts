import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { forApp } from '../src/frameworks/shared/apps.ts';
import { type CompiledPreview, renderShared, viteProject } from '../src/frameworks/shared/vite.ts';
import { openModules } from '../src/server/moduleCache.ts';
import { projectState } from '../src/server/resultCache.ts';

const files = {
    'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
    'vite.config.js': `import vue from '@vitejs/plugin-vue';
        // This plugin counts the files that a build really compiles.
        const count = { name: 'count', enforce: 'pre', transform(code, id) { if (/web.*\\.(vue|ts)$/.test(id)) (globalThis.compiled ??= []).push(id.split('/').at(-1).split('?')[0]); } };
        export default { plugins: [count, vue()], build: { rollupOptions: { input: 'web/main.ts' } } };`,
    'web/main.ts': `import { createApp, h } from 'vue';
        import './site.css';
        import Layout from './Layout.vue';
        createApp({ render: () => h(Layout) }).mount('#app');`,
    'web/site.css': ':root{--accent:red}.title{color:var(--accent)}',
    'web/Layout.vue': `<script setup lang="ts">import Part from './Part.vue'; import { label } from './label';</script>
        <template><header :title="label"><Part size="small" /><slot /></header></template>`,
    'web/Part.vue': `<script setup lang="ts">import type { Size } from './types'; defineProps<{ size?: Size }>();</script>
        <template><b>Part {{ size }}</b></template>
        <style scoped>b{color:var(--accent)}</style>`,
    'web/Home.vue':
        '<script setup lang="ts">import Layout from \'./Layout.vue\'</script><template><Layout><p>Home</p></Layout></template>',
    'web/Cart.vue':
        '<script setup lang="ts">import Layout from \'./Layout.vue\'</script><template><Layout><p>Cart</p></Layout></template>',
    'web/types.ts': 'export type Size = \'small\' | \'large\';',
    'web/label.ts': 'export const label: string = \'A label\';',
};

async function project(t: TestContext): Promise<{
    root: string;
    storage: string;
    write: (path: string, text: string) => Promise<void>;
    build: (
        path: string,
        stored?: boolean,
    ) => Promise<{ preview: CompiledPreview; compiled: string[] }>;
}> {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'penbend-modules-')));
    t.after(() => rm(base, { recursive: true, force: true, maxRetries: 5 }));
    const root = join(base, 'project');
    const storage = join(base, 'storage');
    await mkdir(storage);

    async function write(path: string, text: string): Promise<void> {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    for (const [path, text] of Object.entries(files)) {
        await write(path, text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));

    return {
        root,
        storage,
        write,
        async build(path, stored = true) {
            const connected = await viteProject(root);
            const app = await forApp(connected, {
                start: 'web/main.ts',
                stylesheet: 'web/site.css',
            });
            const seen = globalThis as { compiled?: string[] };
            seen.compiled = [];

            if (stored) {
                app.modules = await openModules(storage, app, await projectState(root));
            }

            const preview = await renderShared(app, path);
            await app.modules?.save();

            return { preview, compiled: [...new Set(seen.compiled)].sort() };
        },
    };
}

// Two builds can read the files in another order. Do not print a complete bundle.
function assertSame(first: CompiledPreview, second: CompiledPreview, message?: string): void {
    const [left, right] = [first, second].map(({ js, css, watched, ...rest }) => ({
        ...rest,
        js: createHash('sha256').update(js).digest('hex'),
        css: createHash('sha256').update(css).digest('hex'),
        watched: watched!.toSorted(([a], [b]) => a.localeCompare(b)),
    }));
    assert.deepEqual(left, right, message);
}

test('a second page compiles only its own files, and is the same as a complete build', async (t) => {
    const { build, storage } = await project(t);
    const first = await build('web/Home.vue');
    assert.deepEqual(first.compiled, ['Home.vue', 'Layout.vue', 'Part.vue', 'label.ts', 'main.ts']);
    const second = await build('web/Cart.vue');
    // A component with its own styles and the start file always compile.
    assert.deepEqual(second.compiled, ['Cart.vue', 'Part.vue', 'main.ts']);
    assertSame(second.preview, (await build('web/Cart.vue', false)).preview);
    assertSame((await build('web/Home.vue')).preview, first.preview);

    const [name] = (await readdir(storage)).filter((file) => file.startsWith('results-'));
    const saved = (await readdir(join(storage, name))).find((file) => file.startsWith('modules-'))!;
    assert.equal((await stat(join(storage, name, saved))).mode & 0o777, 0o600);
});

test('a second React page also compiles only its own files', async (t) => {
    const { build, write } = await project(t);
    await write(
        'vite.config.js',
        `import react from '@vitejs/plugin-react';
        const count = { name: 'count', enforce: 'pre', transform(code, id) { if (/web.*\\.[jt]sx?$/.test(id)) (globalThis.compiled ??= []).push(id.split('/').at(-1)); } };
        export default { plugins: [count, react()], build: { rollupOptions: { input: 'web/main.ts' } } };`,
    );
    await write(
        'web/main.ts',
        `import { createElement } from 'react'; import { createRoot } from 'react-dom/client';
        import './site.css'; import { Layout } from './Layout';
        createRoot(document.getElementById('app')!).render(createElement(Layout));`,
    );
    await write(
        'web/Layout.tsx',
        `import { label } from './label';
        export function Layout({ children }: { children?: React.ReactNode }) {
            return <header title={label}>{children}</header>;
        }`,
    );

    for (const name of ['Home', 'Cart']) {
        await write(
            `web/${name}.tsx`,
            `import { Layout } from './Layout';
            export function ${name}() { return <Layout><p>${name}</p></Layout>; }`,
        );
    }

    const first = await build('web/Home.tsx');
    assert.deepEqual(first.compiled, ['Home.tsx', 'Layout.tsx', 'label.ts', 'main.ts']);
    const second = await build('web/Cart.tsx');
    assert.deepEqual(second.compiled, ['Cart.tsx', 'main.ts']);
    assertSame(second.preview, (await build('web/Cart.tsx', false)).preview);
    assertSame((await build('web/Home.tsx')).preview, first.preview);
    await write('web/Layout.tsx', 'export function Layout() { return <b>Another layout</b>; }');
    assert.match((await build('web/Cart.tsx')).preview.js, /Another layout/);
});

test('a changed file never comes from the store', async (t) => {
    const { build, write } = await project(t);
    await build('web/Home.vue');

    const steps: [string, string, RegExp][] = [
        [
            'web/Layout.vue',
            files['web/Layout.vue'].replace('<Part', '<i>New layout</i><Part'),
            /New layout/,
        ],
        ['web/label.ts', 'export const label: string = \'Another label\';', /Another label/],
        ['web/types.ts', 'export type Size = number;', /Number/],
        ['web/site.css', ':root{--accent:blue}.title{color:var(--accent)}', /./],
    ];

    for (const [path, text, expected] of steps) {
        await write(path, text);
        const { preview } = await build('web/Cart.vue');
        assert.ok(expected.test(preview.js), path);
        assertSame(preview, (await build('web/Cart.vue', false)).preview, path);
    }

    assert.match((await build('web/Cart.vue')).preview.css, /blue/);
});
