import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';

// The example of an installed Penbend is in a folder with packages, and it is still a project.
for (const [example, path, style] of [
    ['examples/vue/atlas', 'src/components/Board.vue', /\.bg-lagoon/],
    ['examples/react/studio', 'src/components/Overview.jsx', /--accent/],
] as const) {
    test('a preview of ' + example + ' works in a folder with packages', async (t) => {
        const folder = await realpath(await mkdtemp(join(tmpdir(), 'penbend-installed-')));
        t.after(() => rm(folder, { recursive: true, force: true }));
        const root = join(folder, 'node_modules/penbend', example);
        await mkdir(dirname(root), { recursive: true });
        await cp(example, root, {
            recursive: true,
            filter: (file) => ! ['node_modules', 'dist'].includes(basename(file)),
        });
        await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        const { js, css, entry } = await buildPreview(await viteProject(root), path);
        assert.ok(js.length > 10_000);
        assert.match(css, style);
        // A person can select and change its layers.
        assert.ok(entry!.elements.length > 3);
    });
}
