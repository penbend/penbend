import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
        [['--project', plain], 'Choose a project with a Vite configuration file.'],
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
