import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { hash } from '../src/frameworks/shared/project.ts';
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
