import assert from 'node:assert/strict';
import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createLibrary, decode } from '../engine/local/library.ts';

const design = { format: 'penbend', version: 1, active: 'playground', canvases: [
    { id: 'playground', name: 'Canvas 1', page: { nodes: [], tokens: {}, serial: 0 } },
] };

test('portable files, concurrent saves and path safety', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'penbend-doc-'));
    const library = createLibrary(dir);
    const saved = await library.save('Index.penbend', design, null);
    assert.deepEqual((await library.open(saved.path)).document, design);
    await assert.rejects(library.save(saved.path, design, null));
    const updated = { ...design, canvases: [{ ...design.canvases[0], name: 'Home' }] };
    const results = await Promise.allSettled(['Home', 'Conflict'].map(name =>
        library.save(saved.path, { ...design, canvases: [{ ...design.canvases[0], name }] }, saved.revision)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    await writeFile(join(dir, saved.path), 'external edit');
    await assert.rejects(library.save(saved.path, updated, saved.revision));
    assert.equal(await readFile(join(dir, saved.path), 'utf8'), 'external edit');
    await symlink(tmpdir(), join(dir, 'link'));
    for (const name of ['../oops.penbend', 'link/oops.penbend', 'source.vue', '/tmp/oops.penbend']) {
        await assert.rejects(library.save(name, design, null));
    }
    assert.throws(() => decode({ ...design, version: 2 }));
    assert.throws(() => decode({ ...design, canvases: [] }));
    assert.throws(() => decode({ ...design, canvases: [...design.canvases, ...design.canvases] }));
});
