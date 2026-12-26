import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { renderShared, viteProject } from '../src/frameworks/shared/vite.ts';

const files = {
    'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
    'vite.config.js': 'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
    'src/index.js':
        'export { default as Shown } from \'./Shown.vue\'; export { default as Rest } from \'./Rest.vue\';',
    'src/Shown.vue': '<template><b>Shown</b></template>',
    // Only this line of the file is in the build. The component itself is not.
    'src/Rest.vue': '<script>window.rest = [1, 2, 3]</script><template><i>Rest</i></template>',
    // The app and a part that loads later are not there when the preview starts.
    'index.html': '<div id="app"></div><script type="module" src="/src/main.js"></script>',
    'src/main.js':
        'import { createApp } from \'vue\'; import Bar from \'./Bar.vue\'; createApp(Bar).mount(\'#app\')',
    'src/Bar.vue': '<template><u>Bar</u></template>',
    'src/Later.vue': '<template><u>Later</u></template>',
    'src/Card.vue': `<script setup>import { defineAsyncComponent } from 'vue'; import { Shown } from './index.js';
        const Later = defineAsyncComponent(() => import('./Later.vue'))</script>
        <template><p><Shown /><Later /></p></template>`,
};

test('a build names only the components that another version can really replace', async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-parts-')));
    t.after(() => rm(root, { recursive: true, force: true }));

    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    const { js, parts } = await renderShared(await viteProject(root), 'src/Card.vue');
    assert.match(js, /window\.rest/);
    assert.match(js, /src\/Bar\.vue/);
    assert.match(js, /src\/Later\.vue/);
    assert.deepEqual(parts, ['src/Card.vue', 'src/Shown.vue']);
});
