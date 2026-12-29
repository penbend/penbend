import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';

import type { AddressInfo } from 'node:net';

test('a start that is not possible gives one sentence and no stack trace', async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'penbend-cli-'));
    t.after(() => rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const plain = join(home, 'plain');
    await mkdir(plain);
    const other = createServer().listen(0, '127.0.0.1');
    await new Promise((done) => other.once('listening', done));
    t.after(() => other.close());
    const used = String((other.address() as AddressInfo).port);

    function start(...options: string[]): Promise<{ code: unknown; message: string }> {
        const args = ['src/cli/index.ts', '--files', join(home, 'files'), ...options];
        const env = { ...process.env, HOME: home };

        return new Promise((done) => {
            execFile(process.execPath, args, { env, timeout: 15_000 }, (error, _, message) =>
                done({ code: error?.code, message }),
            );
        });
    }

    for (const [options, expected] of [
        [['--project', join(home, 'missing')], 'Cannot find ' + join(home, 'missing') + '.'],
        [
            ['--project', plain],
            'This folder has no Vite config. Choose the folder of a Vite project.',
        ],
        [['--prot', '4000'], 'Unknown option: --prot. Use --help to see all options.'],
        [['--css', 'app.css'], 'Put --css after the --project that it belongs to.'],
        [['--write'], 'Unknown option: --write. Use --help to see all options.'],
        [['--port'], 'Add a value after --port.'],
        [['--port', 'abc'], 'Use a port number from 0 to 65535.'],
        [['--cloud', 'penbend'], 'Use an HTTPS or local Cloud URL.'],
        [
            ['--port', used],
            'Port ' + used + ' is in use. Stop the other program or choose a port with --port.',
        ],
    ] as const) {
        assert.deepEqual(await start(...options), { code: 1, message: expected + '\n' });
    }
});

test('the command names its version', async () => {
    const { version } = JSON.parse(await readFile('package.json', 'utf8'));
    const shown = await new Promise((done) => {
        execFile(process.execPath, ['src/cli/index.ts', '--version'], (_, output) => done(output));
    });
    assert.equal(shown, version + '\n');
});

test('a project without its packages says what to do', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-packages-'));
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await writeFile(
        join(root, 'vite.config.ts'),
        'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
    );
    await writeFile(join(root, 'Page.vue'), '<template><p>Page</p></template>');
    await assert.rejects(buildPreview(await viteProject(root), 'Page.vue'), {
        message:
            'Install the packages of this project, for example with npm install. It cannot find @vitejs/plugin-vue.',
    });
});

test('the config of a project loads as Vite itself loads it', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'penbend-config-'));
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await mkdir(join(root, 'src'));
    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    // Vite gives a config these names, also in a project that uses ES modules.
    await writeFile(join(root, 'package.json'), '{ "type": "module" }');
    await writeFile(join(root, 'paths.ts'), 'export const source: string = __dirname + \'/src\';');
    await writeFile(
        join(root, 'vite.config.ts'),
        `import { resolve } from 'node:path';
        import vue from '@vitejs/plugin-vue';
        import { source } from './paths';
        if (! __filename.endsWith('vite.config.ts')) throw Error(__filename);
        export default { plugins: [vue()], resolve: { alias: { '@': source, '~': resolve(__dirname, 'src') } } };`,
    );
    await writeFile(join(root, 'src/text.js'), 'export const text = \'Read this\';');
    await writeFile(
        join(root, 'src/Page.vue'),
        `<script setup>import { text } from '@/text'; import { text as same } from '~/text';</script>
        <template><p>{{ text }} {{ same }}</p></template>`,
    );
    const { js } = await buildPreview(await viteProject(root), 'src/Page.vue');
    assert.match(js, /Read this/);
    // Vite writes the config to a file for a moment. Nothing of it stays in the project.
    assert.deepEqual((await readdir(root)).sort(), [
        'node_modules',
        'package.json',
        'paths.ts',
        'src',
        'vite.config.ts',
    ]);
});
