import assert from 'node:assert/strict';
import fs, { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { reconcile } from '../src/editor/review/reconcile.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import { hash } from '../src/frameworks/shared/project.ts';
import { viteProject } from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { connectionStatus, sourceStatus } from '../src/server/sourceStatus.ts';

test('status checks only local source inputs and detects replacement, removal and repair', async (context) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-status-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const css = join(root, 'design.css');
    const config = join(root, 'vite.config.ts');
    const project = { root, config, name: 'Test', id: 'test' };
    await writeFile(css, 'A');
    await writeFile(config, 'B');
    const files = ['design.css', 'vite.config.ts'];
    const first = await sourceStatus(project, files);
    assert.deepEqual(first, [hash('A'), hash('B')]);
    await writeFile(css, 'C');
    assert.deepEqual(await sourceStatus(project, files), [hash('C'), hash('B')]);
    await rm(css);
    assert.deepEqual(await sourceStatus(project, files), [null, hash('B')]);
    await symlink(config, css);
    assert.deepEqual(await sourceStatus(project, files), [null, hash('B')]);
    await rm(css);
    await writeFile(css, 'A');
    assert.deepEqual(await sourceStatus(project, files), first);

    for (const path of ['../test.js', '.env', '/etc/test.js', 'node_modules/test.js']) {
        await assert.rejects(sourceStatus(project, [path]));
    }
});

test('status only reads a file again after a change', async (context) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-status-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const project = { root, config: join(root, 'vite.config.ts'), name: 'Test', id: 'test' };
    const files = ['one.css', 'two.css'];
    await writeFile(join(root, 'one.css'), 'A');
    await writeFile(join(root, 'two.css'), 'B');
    const read = context.mock.method(fs, 'readFile');
    syncBuiltinESMExports();
    context.after(() => {
        read.mock.restore();
        syncBuiltinESMExports();
    });

    async function reads(expected: string[]): Promise<number> {
        read.mock.resetCalls();
        assert.deepEqual(await sourceStatus(project, files), expected.map(hash));

        return read.mock.callCount();
    }

    // The clock of a disk can be coarse, so a second change can have the time of the first one.
    assert.equal(await reads(['A', 'B']), 2);
    assert.equal(await reads(['A', 'B']), 2);

    context.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5000 });
    assert.equal(await reads(['A', 'B']), 2);
    assert.equal(await reads(['A', 'B']), 0);
    await writeFile(join(root, 'one.css'), 'C');
    assert.equal(await reads(['C', 'B']), 1);
    assert.equal(await reads(['C', 'B']), 0);
});

test('a host asks for changed files with the file of a connection', async (context) => {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'penbend-status-')));
    context.after(() => rm(base, { recursive: true, force: true }));
    const root = join(base, 'shop');
    const config = join(base, 'connection.json');
    await fs.mkdir(root);
    await writeFile(join(root, 'vite.config.js'), 'export default {}');
    await writeFile(join(root, 'one.css'), 'A');
    await writeFile(config, JSON.stringify({ root }));
    const { id } = await viteProject(root);
    const paths = ['one.css'];
    assert.deepEqual(await connectionStatus(config, { id, paths }), { revisions: [hash('A')] });

    // An answer, and not a stop, so that the host does not start a program for each question.
    const other = await connectionStatus(config, { id: 'other', paths });
    assert.ok('error' in other && other.conflict && other.error);
    await rm(root, { recursive: true });
    const missing = await connectionStatus(config, { id, paths });
    assert.ok('error' in missing && missing.error);
});

for (const framework of ['vue', 'react']) {
    function entry(body: string): ReturnType<typeof instrumentEntry>['entry'] {
        const markup = '<main>' + body + '</main>';

        if (framework === 'vue') {
            return instrumentEntry('<template>' + markup + '</template>').entry;
        }

        return instrumentReact('export default function Info() {return ' + markup + '}').entry;
    }

    test(framework + ' never transfers a style to a replacement or a different parent', () => {
        const save = '<button id="save">Save</button>';
        const base = entry('<section id="files">' + save + '</section>');
        const button = base.elements.find((site) => site.name === 'button')!;
        const edits = { [button.id]: { color: '#ff0000' } };

        for (const replacement of [
            '<button id="delete">Delete</button>',
            '<button id="save">Delete</button>',
            '<button id="delete">Save</button>',
            save + save,
        ]) {
            const latest = entry('<section id="files">' + replacement + '</section>');
            assert.throws(() => reconcile(base, latest, edits), /Save/, replacement);
        }

        const moved = entry('<section id="trash">' + save + '</section>');
        assert.throws(() => reconcile(base, moved, edits), /Save/);
    });

    test(framework + ' refuses a move between indistinguishable parents', () => {
        const save = '<section><button>Save</button></section>';
        const empty = '<section></section>';
        const base = entry(save + empty);
        const button = base.elements.find((site) => site.name === 'button')!;
        const edits = { [button.id]: { color: '#ff0000' } };
        assert.throws(() => reconcile(base, entry(empty + save), edits), /Save/);
    });

    test(
        framework + ' matches a reordered button by its full contents, including nested labels',
        () => {
            const save = '<button><span>Save</span></button>';
            const remove = '<button><span>Delete</span></button>';
            const base = entry(save + remove);
            const first = base.elements.find((site) => site.name === 'button')!;
            const edits = { [first.id]: { color: '#ff0000' } };
            const latest = entry(remove + save);
            const plan = reconcile(base, latest, edits);
            const written = patchEntry(latest, plan.edits).code;
            assert.ok(written.includes(remove));
            assert.match(written, /<button [^>]*#ff0000[^>]*><span>Save/);
            assert.throws(() => reconcile(base, entry(remove + remove), edits), /button/);
        },
    );

    test(
        framework +
            ' reapplies a disjoint edit and refuses overlapping, missing or ambiguous targets',
        () => {
            const base = entry('<h1>Welcome</h1><p>First</p>');
            const title = base.elements.find((site) => site.name === 'h1')!;
            const edits = { [title.id]: { $text: 'Hello' } };
            const repeated = entry('<h1>Welcome</h1><h1>Welcome</h1>');
            const duplicate = repeated.elements.find((site) => site.name === 'h1')!;
            const duplicateEdits = { [duplicate.id]: { $text: 'Hello' } };
            assert.throws(
                () => reconcile(repeated, entry('<h1>Welcome</h1>'), duplicateEdits),
                /h1/,
            );
            assert.deepEqual(reconcile(repeated, repeated, duplicateEdits).edits, duplicateEdits);
            const latest = entry('<h1>Welcome</h1><p>Second</p>');
            const plan = reconcile(base, latest, edits);
            assert.match(patchEntry(latest, plan.edits).code, /<h1>Hello<\/h1><p>Second/);
            assert.throws(
                () => reconcile(base, entry('<h1>Changed</h1><p>First</p>'), edits),
                /h1/,
            );
            assert.throws(() => reconcile(base, entry('<p>First</p>'), edits), /h1/);
            assert.throws(
                () => reconcile(base, entry('<h1>Welcome</h1><h1>Welcome</h1>'), edits),
                /h1/,
            );
        },
    );
}
