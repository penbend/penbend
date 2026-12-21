import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { reconcile } from '../src/editor/review/reconcile.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import { hash } from '../src/frameworks/shared/project.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { sourceStatus } from '../src/server/sourceStatus.ts';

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

for (const framework of ['vue', 'react']) {
    test(
        framework +
            ' reapplies a disjoint edit and refuses overlapping, missing or ambiguous targets',
        () => {
            function entry(body: string): ReturnType<typeof instrumentEntry>['entry'] {
                const markup = '<main>' + body + '</main>';

                if (framework === 'vue') {
                    return instrumentEntry('<template>' + markup + '</template>').entry;
                }

                return instrumentReact('export default function Info() {return ' + markup + '}')
                    .entry;
            }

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
