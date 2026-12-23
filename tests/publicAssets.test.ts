import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';

import type { TestContext } from 'node:test';

async function fixture(t: TestContext, directory?: string | false): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'penbend-public-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        `
        import vue from '@vitejs/plugin-vue';
        export default { plugins: [vue()], publicDir: ${JSON.stringify(directory)} };
    `,
    );
    await writeFile(
        join(root, 'Page.vue'),
        `
        <script setup>import Logo from './Logo.vue'</script>
        <template><Logo /></template>
    `,
    );
    await writeFile(join(root, 'Logo.vue'), '<template><img src="/images/logo.svg" /></template>');
    await mkdir(join(root, directory || 'public', 'images'), { recursive: true });

    return root;
}

for (const directory of [undefined, 'static']) {
    test('inline nested Vue images from ' + (directory ?? 'public'), async (t) => {
        const root = await fixture(t, directory);
        const file = join(root, directory ?? 'public', 'images/logo.svg');
        await writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg"><title>Brand</title></svg>');
        const result = await buildPreview(await viteProject(root), 'Page.vue');
        assert.match(result.js, /data:image\/svg\+xml/);
    });
}

test('missing and symlinked assets stay unavailable', async (t) => {
    // Another server can serve the public folder when Vite does not.
    const disabled = await fixture(t, false);
    await assert.rejects(buildPreview(await viteProject(disabled), 'Page.vue'), /logo\.svg/);
    await writeFile(join(disabled, 'public/images/logo.svg'), '<svg/>');
    assert.match(
        (await buildPreview(await viteProject(disabled), 'Page.vue')).js,
        /data:image\/svg\+xml/,
    );

    const root = await fixture(t);
    const project = await viteProject(root);
    await assert.rejects(buildPreview(project, 'Page.vue'), /logo\.svg.*Logo\.vue/s);
    await symlink(join(disabled, 'public/images/logo.svg'), join(root, 'public/images/logo.svg'));
    await assert.rejects(buildPreview(project, 'Page.vue'), /logo\.svg/);
});
