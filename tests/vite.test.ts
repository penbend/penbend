import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { buildPreview, indexProject, viteProject } from '../src/frameworks/shared/vite.ts';

test('indexes Vue and CSS metadata without loading Vite config or crossing links', async () => {
    const root = await mkdtemp(join(tmpdir(), 'editor-vite-'));

    try {
        await writeFile(join(root, 'vite.config.ts'), 'throw Error("must not execute")');
        await mkdir(join(root, 'pages'));
        await mkdir(join(root, 'parts'));
        await writeFile(join(root, 'pages/Home.vue'), '<template><Hero /></template>');
        await writeFile(join(root, 'parts/Hero.vue'), '<template><HeroCard /></template>');
        await writeFile(join(root, 'theme.css'), ':root {--pine:#165537}');
        await writeFile(join(root, '.private.vue'), '<template>hidden</template>');
        await symlink(join(root, 'parts'), join(root, 'external'));
        await symlink(join(root, 'parts/Hero.vue'), join(root, 'linked.vue'));
        const project = await viteProject(root, 'theme.css');
        const catalog = await indexProject(project);
        const [home, hero, theme] = catalog.entries;
        assert.equal(catalog.entries.length, 3);
        assert.deepEqual([home.name, home.type], ['Home.vue', 'page']);
        assert.equal(hero.name, 'Hero.vue');
        assert.deepEqual(hero.uses, ['HeroCard']);
        assert.equal(theme.tokens[0].name, '--pine');

        for (const path of [
            '../other.vue',
            'linked.vue',
            'external/Hero.vue',
            '.private.vue',
            'theme.css',
            '/file.vue',
        ]) {
            await assert.rejects(buildPreview(project, path), /Invalid|outside|linked/);
        }

        await assert.rejects(viteProject(root, '../other.css'));
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
test('real Vite build resolves aliases, shared components, packages, assets and Tailwind without writing dist', async () => {
    const root = resolve('examples/vue/atlas');
    const project = await viteProject(root);
    const catalog = await indexProject(project);
    assert.equal(catalog.css, 'src/style.css');
    const file = join(root, 'src/components/Board.vue');
    const before = await readFile(file, 'utf8');
    const result = await buildPreview(project, 'src/components/Board.vue');
    assert.match(result.css, /\.bg-lagoon/);
    assert.match(result.css, /--color-lagoon/);
    assert.equal(result.entry?.source, before);
    assert.deepEqual(
        result.entry?.sites
            .filter((site) => site.name === 'SessionCard')
            .map((site) => site.componentPath),
        ['src/components/SessionCard.vue', 'src/components/SessionCard.vue'],
    );
    assert.match(result.js, /Studio day/);
    assert.match(result.js, /lucide/);
    assert.doesNotMatch(result.js, /process\.env\.NODE_ENV/);
    assert.match(result.js, /data:image\/svg/);
    assert.equal(await readFile(file, 'utf8'), before);
    assert.ok(! (await readdir(root)).includes('dist'));
});

test('Vite colors apply only to that project and travel with Vue exports', async () => {
    const { empty, add } = await import('../src/core/model.ts');
    const { styleFor } = await import('../src/frameworks/shared/export.ts');
    const { exportVue } = await import('../src/frameworks/vue/export.ts');
    const { keyFor } = await import('../src/editor/preview/session.ts');
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 380, 0);
    layer.source = {
        vite: 'alpha',
        stylesheet: 'src/style.css',
        path: 'atlas/src/Card.vue',
        values: {},
    };
    currentLayer.source = { vite: 'beta', path: 'atlas/src/Card.vue', values: {} };
    assert.notEqual(keyFor(layer.source), keyFor(currentLayer.source));
    assert.notEqual(keyFor(layer.source), keyFor({ path: layer.source.path, values: {} }));
    page.viteTokens = { alpha: { '--color-lagoon': '#187562' } };
    assert.equal(styleFor(page, layer)['--color-lagoon'], '#187562');
    assert.equal(styleFor(page, currentLayer)['--color-lagoon'], undefined);
    const source = exportVue(page);
    assert.match(source, /import ".\/src\/style.css"/);
    assert.equal(source.match(/--color-lagoon/g)?.length, 1);
});

test('Vite projects with custom build inputs build the selected component independently from the application entry', async () => {
    const root = await mkdtemp(join(tmpdir(), 'editor-custom-'));

    try {
        await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        await mkdir(join(root, 'resources/js'), { recursive: true });
        await mkdir(join(root, 'resources/css'));
        await writeFile(
            join(root, 'vite.config.ts'),
            `
        import vue from '@vitejs/plugin-vue'
        export default {plugins:[vue()],build:{rollupOptions:{input:['resources/js/app.ts']}}}
    `,
        );
        await writeFile(join(root, 'resources/js/app.ts'), 'throw Error("app bootstrap excluded")');
        await writeFile(
            join(root, 'resources/js/Greeting.vue'),
            '<template><h1>Welcome aboard</h1></template>',
        );
        await writeFile(join(root, 'resources/css/app.css'), ':root {--brand:#335577}');
        const project = await viteProject(root);
        const result = await buildPreview(project, 'resources/js/Greeting.vue');
        assert.match(result.js, /Welcome aboard/);
        assert.doesNotMatch(result.js, /app bootstrap excluded/);
        assert.equal(result.colors['--brand'], '#335577');
        assert.ok(! (await readdir(root)).includes('public'));
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('large images of the application stay out of the preview of a component without them', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-weight-'));
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await mkdir(join(root, 'src'));
    const files = {
        'vite.config.js':
            'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
        'src/main.js': `import { createApp, h } from 'vue'; import logo from './logo.png';
            import first from './first.png'; import second from './second.jpg';
            createApp({ render: () => [logo, first, second].map((src) => h('img', { src })) }).mount('#app');`,
        'src/Text.vue': '<template><p>Read this</p></template>',
        'src/Photo.vue': '<template><img src="./second.jpg"></template>',
    };

    for (const [path, text] of Object.entries(files)) {
        await writeFile(join(root, path), text);
    }

    // Each file has other contents, so that it can be found in the result.
    const [logo, first, second] = [30_000, 1_000_000, 1_800_000].map((size, index) =>
        Buffer.alloc(size, 'image' + index),
    );
    await writeFile(join(root, 'src/logo.png'), logo);
    await writeFile(join(root, 'src/first.png'), first);
    await writeFile(join(root, 'src/second.jpg'), second);
    const project = await viteProject(root);

    async function shown(path: string): Promise<boolean[]> {
        const { js } = await buildPreview(project, path);

        return [logo, first, second].map((image) => js.includes(image.toString('base64')));
    }

    // The small ones of the application stay, up to 2 MB together.
    assert.deepEqual(await shown('src/Text.vue'), [true, true, false]);
    // The images of the component itself always stay, and do not count.
    assert.deepEqual(await shown('src/Photo.vue'), [true, true, true]);
});

test('a preview does not run the steps that a plugin does after a build', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-finish-'));
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        `import { writeFileSync } from 'node:fs';
        import vue from '@vitejs/plugin-vue';
        // A service worker, a site map or a report works with the files of a complete build.
        const write = (name) => () => writeFileSync(import.meta.dirname + '/' + name, name);
        export default { plugins: [vue(), [
            { name: 'report', writeBundle: write('written'), closeBundle: { order: 'post', handler: write('closed') } },
            { name: 'worker', generateBundle() { this.error('This needs the built index.html') } },
            { name: 'old', renderChunk() { this.plugins.old.transform() } },
            { name: 'extra', buildStart() { this.emitFile({ type: 'chunk', id: './worker.js', fileName: 'sw.js' }) } },
            { name: 'styles', generateBundle: { order: 'post', handler(_, files) {
                for (const file of Object.values(files)) {
                    if (file.type === 'chunk') file.code = file.code.replace('MARK', 'Read this');
                }
            } } },
        ]] };`,
    );
    await writeFile(join(root, 'worker.js'), 'self.onfetch = () => \'WORKER\';');
    await writeFile(join(root, 'Page.vue'), '<template><p>MARK</p></template>');
    const { js, diagnostics } = await buildPreview(await viteProject(root), 'Page.vue');
    assert.match(js, /Read this/);
    assert.doesNotMatch(js, /WORKER/);
    // Only the plugin that could not change the code can be missed.
    assert.deepEqual(diagnostics.failed, ['old']);
    assert.deepEqual((await readdir(root)).sort(), [
        'Page.vue',
        'node_modules',
        'vite.config.ts',
        'worker.js',
    ]);
});

test('the catalog names pages, and leaves out exactly the files and folders that a project excludes', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'editor-catalog-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'vite.config.ts'), 'throw Error("indexing must not run Vite")');
    await writeFile(
        join(root, 'package.json'),
        JSON.stringify({
            penbend: {
                exclude: ['samples', 'Hide.vue'],
            },
        }),
    );

    for (const directory of ['samples/components', 'samples-new/components', 'pages']) {
        await mkdir(join(root, directory), { recursive: true });
    }

    for (const path of [
        'Auth.vue',
        'Hide.vue',
        'samples/components/Test.vue',
        'samples-new/components/Keep.vue',
        'pages/Home.vue',
    ]) {
        await writeFile(join(root, path), '<template><main /></template>');
    }

    await writeFile(join(root, 'theme.css'), ':root { --ink: black }');
    await symlink(join(root, 'Auth.vue'), join(root, 'alias.vue'));
    const catalog = await indexProject(await viteProject(root));
    assert.deepEqual(Object.fromEntries(catalog.entries.map((entry) => [entry.name, entry.type])), {
        'Auth.vue': 'component',
        'Home.vue': 'page',
        'Keep.vue': 'component',
        'theme.css': 'css',
    });
    assert.deepEqual(catalog.folders, ['samples-new/components']);
});

test('the catalog has the pages that a router loads later', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'editor-router-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'src/screens'), { recursive: true });
    const files = {
        'vite.config.ts': 'throw Error("indexing must not run Vite")',
        'src/router.ts':
            'export const routes = [{ component: () => import(\'./screens/Start.vue\') }]',
        'src/router.test.ts': 'it(() => import(\'./screens/Row.vue\'))',
        'src/screens/Start.vue': '<template><main /></template>',
        'src/screens/Row.vue': '<template><p /></template>',
    };

    for (const [path, text] of Object.entries(files)) {
        await writeFile(join(root, path), text);
    }

    const { entries, skipped } = await indexProject(await viteProject(root));
    assert.deepEqual(
        entries.map(({ name, type }) => [name, type]),
        [
            ['Row.vue', 'component'],
            ['Start.vue', 'page'],
        ],
    );
    assert.equal(skipped, 0);
});

test('Penbend discovers the JavaScript setup and prefers TypeScript when both are present', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-setup-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'vite.config.ts'), '');
    await writeFile(join(root, 'Start.vue'), '<template><main /></template>');
    await writeFile(join(root, 'package.json'), '{}');
    await writeFile(join(root, 'penbend.preview.js'), '');
    const existing = await indexProject(await viteProject(root));
    assert.equal(existing.setup, 'penbend.preview.js');
    assert.equal(existing.entries.length, 1);
    await writeFile(
        join(root, 'package.json'),
        JSON.stringify({ penbend: { exclude: ['Start.vue'] } }),
    );
    await writeFile(join(root, 'penbend.preview.ts'), '');
    const updated = await indexProject(await viteProject(root));
    assert.equal(updated.setup, 'penbend.preview.ts');
    assert.equal(updated.entries.length, 0);
});
