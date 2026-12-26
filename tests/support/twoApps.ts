import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import type { TestContext } from 'node:test';

// One project with two applications. The same class looks different in each one.
export const files = {
    'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
    'vite.config.js': `import vue from '@vitejs/plugin-vue';
export default { plugins: [vue()], build: { rollupOptions: { input: [
    'css/shop/index.css', 'css/panel/index.css', 'ts/shop/index.ts', 'ts/panel/index.ts',
] } } };`,
    'css/shop/index.css': ':root{--accent:#112233}\n.card{color:var(--accent);padding:1px}',
    'css/panel/index.css': ':root{--accent:#445566}\n.card{color:var(--accent);padding:2px}',
    'ts/shop/index.ts': '',
    'ts/panel/index.ts': '',
    'ts/shop/Components/Cart.vue': '<template><main class="card">Cart</main></template>',
    'ts/panel/Components/Orders.vue': '<template><main class="card">Orders</main></template>',
    'components/Badge.vue': '<template><b class="card">New</b></template>',
};

export async function twoApps(
    t: TestContext,
): Promise<{ root: string; storage: string; config: string }> {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'penbend-two-')));
    t.after(() => rm(base, { recursive: true, force: true }));
    const root = join(base, 'project');
    const storage = join(base, 'storage');
    await mkdir(storage);

    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    const config = join(storage, 'vite-local-test.json');
    await writeFile(config, JSON.stringify({ root, write: true }));

    return { root, storage, config };
}
