import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { compileCache } from '../src/server/environment.ts';

test('compiled code is in a private folder of the person', async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'penbend-home-'));
    t.after(() => rm(home, { recursive: true, force: true }));
    const folder = compileCache(home);
    assert.equal(folder, join(home, '.penbend/compile-cache'));

    for (const path of [folder, join(home, '.penbend')]) {
        assert.equal((await stat(path)).mode & 0o077, 0);
    }

    // A computer without a place for it only starts slower.
    assert.equal(compileCache('/dev/null'), '/dev/null/.penbend/compile-cache');
});
