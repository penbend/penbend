import assert from 'node:assert/strict';
import {
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import {
    type Builder,
    command,
    createBuilder,
    isReading,
    startProgram,
} from '../src/server/projectCommand.ts';

interface Demo {
    builder: Builder;
    config: string;
    id: string;
    root: string;
    write: (path: string, text: string) => Promise<void>;
    index: () => Promise<Record<string, unknown>>;
    preview: (path?: string) => Promise<Record<string, unknown>>;
    early: (input: object) => Promise<Record<string, unknown>>;
    processes: () => Promise<string[]>;
}

// The Vite config of this project logs the process of each build.
async function demo(context: TestContext): Promise<Demo> {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'penbend-builder-')));
    const root = join(directory, 'demo');
    const log = join(directory, 'processes');
    const config = join(directory, 'connection.json');
    const builder = createBuilder();
    context.after(async () => {
        builder.close();
        // An engine can still save its last result.
        await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    });

    function write(path: string, text: string): Promise<void> {
        return writeFile(join(root, path), text);
    }

    await mkdir(join(root, 'src'), { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await write('package.json', '{ "dependencies": { "vue": "*" } }');
    await write('src/Card.vue', '<template><p>First</p></template>');
    await write(
        'vite.config.ts',
        `import { appendFileSync } from 'node:fs';
        import vue from '@vitejs/plugin-vue';
        appendFileSync(${JSON.stringify(log)}, process.pid + '\\n');
        export default { plugins: [vue()] };`,
    );
    await writeFile(config, JSON.stringify({ root }));

    function index(): Promise<Record<string, unknown>> {
        return builder.build({ action: 'index' }, config, root);
    }

    const { id } = await index();

    return {
        builder,
        config,
        id: String(id),
        root,
        write,
        index,
        preview: (path = 'src/Card.vue') =>
            builder.build({ action: 'preview', id, path }, config, root),
        early: (input) => builder.build({ id, ...input }, config, root),
        processes: async () => (await readFile(log, 'utf8')).trim().split('\n'),
    };
}

test('a program that stops gives its own reason', async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'penbend-program-'));
    t.after(() => rm(directory, { recursive: true, force: true }));

    async function reason(source: string, longest?: number): Promise<string> {
        const file = join(directory, 'program.mjs');
        await writeFile(file, source);

        return startProgram([file], longest)
            .run({})
            .then(
                () => 'no error',
                (error: Error) => error.message,
            );
    }

    assert.equal(
        await reason(
            'console.error(\'A warning\'); setTimeout(() => { throw new TypeError(\'No theme\') }, 20)',
        ),
        'The project stopped. TypeError: No theme',
    );
    assert.equal(
        await reason('console.error(\'FATAL ERROR: Out of memory\'); process.exit(1)'),
        'The project stopped. FATAL ERROR: Out of memory',
    );
    assert.equal(
        await reason('process.exit(1)'),
        'The project stopped without a reason. Check the connected folder and its packages.',
    );
    assert.equal(
        await reason('setInterval(() => {}, 1000)', 300),
        'The project gave no answer in 0.3 seconds, so Penbend stopped it.',
    );
});

test('one process builds changed sources again', async (context) => {
    const { write, index, preview, processes } = await demo(context);
    assert.match(String((await preview()).js), /First/);
    await write('src/Card.vue', '<template><p>Second</p></template>');
    await write('src/Added.vue', '<template><p>Third</p></template>');

    const changed = String((await preview()).js);
    assert.match(changed, /Second/);
    assert.doesNotMatch(changed, /First/);
    assert.match(String((await preview('src/Added.vue')).js), /Third/);
    assert.equal(((await index()).entries as unknown[]).length, 2);

    const used = await processes();
    // Each preview and each list of the files runs the configuration.
    assert.equal(used.length, 5);
    assert.equal(new Set(used).size, 1);
});

test('a review uses the open process, and a write gets its own', async (context) => {
    const { builder, config, id, root, preview, processes } = await demo(context);
    const { version, entry } = (await preview()) as {
        version: string;
        entry: { elements: { id: string }[] };
    };
    const edits = { [entry.elements[0].id]: { color: '#ff0000' } };
    const files = [{ path: 'src/Card.vue', version, edits }];
    assert.ok(isReading('changes') && ! isReading('batch') && ! isReading());
    const review = await builder.build({ id, action: 'changes', files }, config, root);
    assert.ok(review.fingerprint, String(review.error));
    assert.equal(new Set(await processes()).size, 1);
    const { fingerprint } = review;
    const saved = await command({ id, action: 'batch', files, fingerprint }, config);
    assert.equal(saved.error, undefined);
    assert.equal(new Set(await processes()).size, 2);
    assert.match(await readFile(join(root, 'src/Card.vue'), 'utf8'), /#ff0000/);
});

test('only a save of a person writes in the project, and a plugin never does', async (context) => {
    const { config, id, root, write, index, preview } = await demo(context);
    await write('package.json', '{ "type": "module", "dependencies": { "vue": "*" } }');
    await write('types.d.ts', 'export {}');
    await write('old.txt', 'Keep this');
    // Many plugins write types, a report or a list of icons in each of these ways.
    await write(
        'write.ts',
        `import fs, { appendFileSync, writeFile } from 'node:fs';
        import { copyFile, mkdir, open, rm, writeFile as save } from 'node:fs/promises';
        import { fileURLToPath } from 'node:url';
        const at = (name) => new URL(name, import.meta.url);
        const path = (name) => fileURLToPath(at(name));
        export async function writeAll() {
            fs.writeFileSync('types.d.ts', 'changed');
            fs.mkdirSync(path('report/deep'), { recursive: true });
            appendFileSync(at('types.d.ts'), 'changed');
            await new Promise((done, fail) => writeFile(path('a.txt'), 'a', (error) => error ? fail(error) : done()));
            await new Promise((done, fail) => fs.createWriteStream(path('b.txt')).on('error', fail).end('b', done));
            await mkdir(path('report'), { recursive: true });
            await save(path('report/c.txt'), 'c');
            await copyFile(path('types.d.ts'), path('d.txt'));
            const file = await open(path('e.txt'), 'w');
            await file.writeFile('e');
            await file.close();
            await fs.promises.rename(path('old.txt'), path('new.txt'));
            await rm(path('old.txt'));
            fs.writeFileSync(path('../outside.txt'), fs.readFileSync(path('old.txt'), 'utf8'));
        }`,
    );
    await write(
        'vite.config.ts',
        `import vue from '@vitejs/plugin-vue';
        import { writeAll } from './write';
        await writeAll();
        export default { plugins: [vue(), { name: 'types', buildStart: writeAll }] };`,
    );
    const before = (await readdir(root)).sort();
    assert.equal((await index()).error, undefined);
    const { js, error, version, entry } = (await preview()) as {
        js: string;
        error?: string;
        version: string;
        entry: { elements: { id: string }[] };
    };
    assert.equal(error, undefined);
    assert.match(js, /First/);
    assert.deepEqual((await readdir(root)).sort(), before);
    assert.equal(await readFile(join(root, 'types.d.ts'), 'utf8'), 'export {}');
    assert.equal(await readFile(join(root, '../outside.txt'), 'utf8'), 'Keep this');

    const edits = { [entry.elements[0].id]: { color: '#ff0000' } };
    const files = [{ path: 'src/Card.vue', version, edits }];
    const { fingerprint } = await command({ id, action: 'changes', files }, config);
    const saved = await command({ id, action: 'batch', files, fingerprint }, config);
    assert.equal(saved.error, undefined);
    assert.match(await readFile(join(root, 'src/Card.vue'), 'utf8'), /#ff0000/);
    assert.deepEqual((await readdir(root)).sort(), before);
    assert.equal(await readFile(join(root, 'types.d.ts'), 'utf8'), 'export {}');
});

test('a package change, a failed build and a closed host end the process', async (context) => {
    const { builder, write, preview, processes } = await demo(context);
    await preview();
    await write('package-lock.json', '{}');
    await preview();
    await write('src/Card.vue', '<template><p>First</template>');
    assert.ok((await preview()).error);
    await write('src/Card.vue', '<template><p>Repaired</p></template>');
    assert.match(String((await preview()).js), /Repaired/);

    const [listed, first, second, failed, last] = await processes();
    assert.equal(listed, first);
    assert.notEqual(first, second);
    assert.equal(second, failed);
    assert.notEqual(failed, last);

    // Closing during a build must not leave a process behind.
    const running = preview();
    builder.close();
    assert.match(String((await running).js), /Repaired/);

    for (const id of new Set(await processes())) {
        while (isRunning(Number(id))) {
            await new Promise((done) => setTimeout(done, 20));
        }
    }
});

test('a command that cannot start gives its reason to the person', async (context) => {
    const { config, preview } = await demo(context);
    const connection = await readFile(config, 'utf8');
    await writeFile(config, '{');
    const { error } = await preview();
    assert.match(String(error), /JSON/);
    await writeFile(config, connection);
    assert.match(String((await preview()).js), /First/);
});

test('a third build at the same time starts a second process', async (context) => {
    const { write, preview, processes } = await demo(context);
    await write('src/Other.vue', '<template><p>Other</p></template>');
    const [page, other, repeated] = await Promise.all([
        preview(),
        preview('src/Other.vue'),
        preview(),
    ]);
    assert.match(String(page.js), /First/);
    assert.match(String(other.js), /Other/);
    assert.match(String(repeated.js), /First/);
    assert.equal(new Set(await processes()).size, 2);

    // A failed build ends its process, but not the build that waits behind it.
    await write('src/Broken.vue', '<template><p>Broken</template>');
    const [broken, waiting] = await Promise.all([preview('src/Broken.vue'), preview()]);
    assert.ok(broken.error);
    assert.match(String(waiting.js), /First/);
});

function isRunning(id: number): boolean {
    try {
        process.kill(id, 0);

        return true;
    } catch {
        return false;
    }
}

// The editor reads components before a person opens one. That must not delay what they do.
test('a request of a person never waits for the work before it is needed', async (context) => {
    const { preview, early, processes } = await demo(context);
    const [listed] = await processes();
    const layers = early({ action: 'outlines', paths: ['src/Card.vue'] });
    const styles = early({ action: 'preview', path: 'src/Card.vue', outline: 'styles' });
    assert.match(String((await preview()).js), /First/);
    assert.ok((await layers).outlines);
    assert.ok((await styles).entry);
    const used = (await processes()).slice(1);
    assert.equal(used.length, 3);
    assert.equal(used.filter((process) => process === listed).length, 1);
});
