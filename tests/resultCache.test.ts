import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
    cp,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    stat,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

import { viteProject } from '../src/frameworks/shared/vite.ts';
import { createBuilder } from '../src/server/projectCommand.ts';

// The configuration writes a line each time that Vite loads it, so the test can count real builds.
const files = {
    'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
    'vite.config.js': `import { appendFileSync } from 'node:fs';
        import vue from '@vitejs/plugin-vue';
        appendFileSync(new URL('../builds.txt', import.meta.url), 'build\\n');
        export default { plugins: [vue()], build: { rollupOptions: { input: 'web/main.js' } } };`,
    'web/main.js': `import { createApp, h } from 'vue';
        import './site.css';
        createApp({ render: () => h('p', 'App') }).mount('#app');`,
    'web/site.css': '.title{color:red}',
    'web/Home.vue': `<script setup lang="ts">
        import Part from './Part.vue';
        import type { Size } from './types';
        defineProps<{ size?: Size }>();
        </script><template><main class="title">Home <Part /></main></template>`,
    'web/Part.vue': '<template><b>First part</b></template>',
    'web/Other.vue': '<template><b>Other</b></template>',
    'web/types.ts': 'export type Size = \'small\' | \'large\';',
    'server/app.php': '<?php echo 1;',
};

interface Project {
    id: string;
    root: string;
    storage: string;
    write: (path: string, text: string) => Promise<void>;
    run: (input: object) => Promise<{ result: Record<string, unknown>; built: boolean }>;
}

async function project(t: TestContext): Promise<Project> {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'penbend-cache-')));
    // An engine can still save its last result.
    t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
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
    const config = join(storage, 'vite-local-test.json');
    await writeFile(config, JSON.stringify({ root, write: false }));
    const { id } = await viteProject(root);

    function builds(): Promise<number> {
        return readFile(join(base, 'builds.txt'), 'utf8').then(
            (text) => text.split('\n').length,
            () => 0,
        );
    }

    return {
        id,
        root,
        storage,
        write,
        async run(input) {
            const before = await builds();
            const result = await command({ id, ...input }, config);

            return { result, built: (await builds()) > before };
        },
    };
}

// Wait for the end of the process, because it saves the result after its answer.
function command(
    input: object,
    config: string,
    env: NodeJS.ProcessEnv = {},
): Promise<Record<string, unknown>> {
    return new Promise((done, fail) => {
        const child = spawn(process.execPath, ['src/server/vite-command.ts', config], {
            env: { ...process.env, ...env },
            stdio: ['pipe', 'pipe', 'ignore'],
        });
        const chunks: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
        child.on('error', fail);
        child.on('close', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            const start = text.lastIndexOf('CANVAS_RESULT ');
            done(JSON.parse(text.slice(start + 14).split('\n')[0]));
        });
        child.stdin.end(JSON.stringify(input));
    });
}

const app = { start: 'web/main.js', stylesheet: 'web/site.css', pages: [] };
const home = { action: 'preview', path: 'web/Home.vue', app, pages: [] };

test('a preview comes back without a build while its files stay the same', async (t) => {
    const { run, write, storage, id } = await project(t);
    const first = await run(home);
    assert.equal(first.built, true);
    assert.match(String(first.result.js), /First part/);
    const second = await run(home);
    assert.equal(second.built, false);
    assert.deepEqual(second.result, first.result);

    // Files that this preview does not use.
    await write('server/app.php', '<?php echo 2;');
    await write('web/Other.vue', '<template><b>Another text</b></template>');
    assert.equal((await run(home)).built, false);

    // Another question has its own answer.
    const outline = await run({ ...home, outline: 'layers' });
    assert.equal(outline.built, true);
    assert.equal(outline.result.js, '');
    assert.equal((await run({ ...home, outline: 'layers' })).built, false);
    assert.equal((await run(home)).result.js, first.result.js);

    // Only this person can read the results, because they can hold the page of a user.
    const folder = join(storage, 'results-' + id);
    assert.equal((await stat(folder)).mode & 0o777, 0o700);

    for (const file of await readdir(folder)) {
        assert.equal((await stat(join(folder, file))).mode & 0o777, 0o600);
    }
});

test('each change that a preview can show makes a new build', async (t) => {
    const { run, write, root } = await project(t);
    const steps: [string, () => Promise<unknown>][] = [
        [
            'a part of the page',
            () => write('web/Part.vue', '<template><b>Second part</b></template>'),
        ],
        ['the page', () => write('web/Home.vue', files['web/Home.vue'].replace('Home ', 'House '))],
        ['a type', () => write('web/types.ts', 'export type Size = \'tiny\' | \'huge\';')],
        ['the styles', () => write('web/site.css', '.title{color:blue}')],
        [
            'the start file',
            () => write('web/main.js', files['web/main.js'].replace('\'App\'', '\'Shop\'')),
        ],
        ['a new file', () => write('web/New.vue', '<template><i>New</i></template>')],
        ['a file that is gone', () => rm(join(root, 'web/New.vue'))],
        ['the environment', () => write('.env', 'VITE_NAME=shop')],
        ['a package', () => write('package-lock.json', '{}')],
        [
            'the configuration',
            () => write('vite.config.js', files['vite.config.js'] + '\n// Changed'),
        ],
    ];
    await run(home);

    for (const [name, change] of steps) {
        assert.equal((await run(home)).built, false, 'before ' + name);
        await change();
        assert.equal((await run(home)).built, true, name);
    }

    const { result } = await run(home);
    assert.match(String(result.js), /Second part/);
    assert.match(String(result.js), /House/);
    assert.match(String(result.css), /blue/);
});

test('a failed build is tried again, and the project list follows new files', async (t) => {
    const { run, write } = await project(t);
    await write('web/Part.vue', '<template><b>Open</template>');
    assert.ok((await run(home)).result.error);
    assert.ok((await run(home)).result.error);
    assert.equal((await run(home)).built, true);

    const index = await run({ action: 'index' });
    assert.equal((await run({ action: 'index' })).built, false);
    await write('web/New.vue', '<template><i>New</i></template>');
    const next = await run({ action: 'index' });
    assert.equal(next.built, true);
    assert.equal(
        (next.result.entries as unknown[]).length,
        (index.result.entries as unknown[]).length + 1,
    );
});

// A connection file can be part of a repository, and a result does not belong there.
test('the host chooses the folder of the results', async (t) => {
    const { storage, id, root } = await project(t);
    const results = join(dirname(storage), 'private');
    const config = join(storage, 'vite-local-test.json');
    const env = { PENBEND_RESULTS: results };
    const first = await command({ id, ...home }, config, env);
    assert.equal(first.error, undefined);
    assert.deepEqual(await readdir(storage), ['vite-local-test.json']);
    assert.ok((await readdir(join(results, 'results-' + id))).length > 1);
    assert.deepEqual(await command({ id, ...home }, config, env), first);

    // An engine that stays loaded follows the same rule.
    process.env.PENBEND_RESULTS = results;
    const builder = createBuilder();
    t.after(() => {
        delete process.env.PENBEND_RESULTS;
        builder.close();
    });
    assert.deepEqual(await builder.build({ id, ...home }, config, root), first);
    await builder.build({ id, ...home, path: 'web/Other.vue' }, config, root);
    assert.deepEqual(await readdir(storage), ['vite-local-test.json']);
});

// A review of the open engine must be equal to the one of a write, which runs in a new process.
test('a project does not get the settings of its host', async (t) => {
    const { storage, id, root, write } = await project(t);
    await write(
        'web/Home.vue',
        '<template><main>{{ $config }}</main></template><script>export default { computed: { $config: () => import.meta.env } }</script>',
    );
    const config = join(storage, 'vite-local-test.json');
    const env = { VITE_HOST_NAME: 'Name of the host', PENBEND_RESULTS: join(root, '../new') };
    const own = await command({ id, ...home }, config, env);
    const builder = createBuilder();
    t.after(() => builder.close());
    const open = await builder.build({ id, ...home }, config, root);
    assert.match(String(own.js), /PENBEND_PATH/);
    assert.doesNotMatch(String(own.js), /Name of the host/);
    assert.equal(own.js, open.js);
});

// An update of Penbend can arrive while an engine stays loaded.
test('a loaded engine stops when its own code changes', async (t) => {
    const { storage, id, root } = await project(t);
    const copy = join(dirname(storage), 'penbend');
    await cp('src', join(copy, 'src'), { recursive: true });
    await cp('package.json', join(copy, 'package.json'));
    await symlink(resolve('node_modules'), join(copy, 'node_modules'));
    const { createBuilder: create } = await import(
        pathToFileURL(join(copy, 'src/server/projectCommand.ts')).href
    );
    const builder = create();
    t.after(() => builder.close());
    const config = join(storage, 'vite-local-test.json');

    async function name(): Promise<unknown> {
        return (await builder.build({ id, action: 'index' }, config, root)).name;
    }

    assert.equal(await name(), 'project');
    const file = join(copy, 'src/server/runCommand.ts');
    const text = await readFile(file, 'utf8');
    const line = '                ...index,\n';
    assert.ok(text.includes(line));
    await writeFile(file, text.replace(line, line + 'name: \'next version\',\n'));
    assert.equal(await name(), 'next version');
});
