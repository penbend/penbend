import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { viteApps } from '../src/frameworks/shared/apps.ts';
import { viteProject } from '../src/frameworks/shared/vite.ts';

async function project(
    t: TestContext,
    config: string,
    files: Record<string, string> = {},
): ReturnType<typeof viteProject> {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-apps-')));
    t.after(() => rm(root, { recursive: true, force: true }));

    for (const [path, text] of Object.entries({ 'vite.config.js': config, ...files })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    return viteProject(root);
}

function inputs(...paths: string[]): Record<string, string> {
    return Object.fromEntries(paths.map((path) => [path, '']));
}

test('a plugin can add the start files, and each app finds its own stylesheet', async (t) => {
    const paths = [
        'resources/css/customer/index.css',
        'resources/css/panel/index.css',
        'resources/ts/customer/index.ts',
        'resources/ts/panel/index.ts',
        'resources/design-system/docs/index.css',
        'resources/design-system/docs/index.ts',
    ];
    const config = `export default { plugins: [{
        name: 'framework',
        config: () => ({ build: { rollupOptions: { input: ${JSON.stringify(paths)} } } }),
    }] }`;
    assert.deepEqual(await viteApps(await project(t, config, inputs(...paths))), [
        {
            name: 'Customer',
            start: 'resources/ts/customer/index.ts',
            folder: 'resources/ts/customer',
            css: 'resources/css/customer/index.css',
        },
        {
            name: 'Panel',
            start: 'resources/ts/panel/index.ts',
            folder: 'resources/ts/panel',
            css: 'resources/css/panel/index.css',
        },
        {
            name: 'Docs',
            start: 'resources/design-system/docs/index.ts',
            folder: 'resources/design-system/docs',
            css: 'resources/design-system/docs/index.css',
        },
    ]);
});

test('pages of HTML name their start file, and a start file can import its styles', async (t) => {
    const config = `export default { build: { rolldownOptions: { input: {
        shop: 'index.html',
        admin: 'admin/index.html',
    } } } }`;
    const apps = await viteApps(
        await project(t, config, {
            'index.html': '<script type="module" src="/src/main.ts"></script>',
            'admin/index.html': '<script type="module" src="../src/admin.ts"></script>',
            'src/main.ts': 'import \'./shop.css\';',
            'src/admin.ts': 'import \'./admin.css\';',
            ...inputs('src/shop.css', 'src/admin.css'),
        }),
    );
    assert.deepEqual(
        apps.map(({ name, start, folder, css }) => [name, start, folder, css]),
        [
            ['Main', 'src/main.ts', 'src', 'src/shop.css'],
            ['Admin', 'src/admin.ts', 'src', 'src/admin.css'],
        ],
    );
});

test('one stylesheet belongs to every app, and an unclear one to none', async (t) => {
    async function styles(...paths: string[]): Promise<(string | undefined)[]> {
        const config = `export default { build: { rollupOptions: { input: ${JSON.stringify(paths)} } } }`;

        return (await viteApps(await project(t, config, inputs(...paths)))).map(({ css }) => css);
    }

    assert.deepEqual(await styles('js/a/index.js', 'js/b/index.js', 'css/site.css'), [
        'css/site.css',
        'css/site.css',
    ]);
    assert.deepEqual(await styles('js/a/index.js', 'js/b/index.js', 'css/one.css', 'css/two.css'), [
        undefined,
        undefined,
    ]);
    assert.deepEqual(await styles('js/app.js', 'css/one.css', 'css/two.css'), [undefined]);
});

test('a project keeps working without a list of start files', async (t) => {
    assert.deepEqual(await viteApps(await project(t, 'export default {}')), []);
    assert.deepEqual(await viteApps(await project(t, 'throw new Error("no key")')), []);
    const missing =
        'export default { build: { rollupOptions: { input: [\'../out.ts\', \'gone.ts\', 4] } } }';
    assert.deepEqual(await viteApps(await project(t, missing)), []);
});

test('a start file can have its JavaScript name in the configuration', async (t) => {
    const config = 'export default { build: { rolldownOptions: { input: [\'src/index.js\'] } } }';
    const [app] = await viteApps(await project(t, config, inputs('src/index.ts')));
    assert.equal(app?.start, 'src/index.ts');
});
