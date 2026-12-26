import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { targets } from '../src/frameworks/shared/nested.ts';
import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { reviewChanges } from '../src/server/changeSet.ts';

import type { Step } from '../src/frameworks/shared/structure.ts';

// An index file lists all components of a folder, so each file that uses one leads to all others.
const projects = {
    vue: {
        'package.json': '{ "type": "module", "dependencies": { "vue": "*" } }',
        'vite.config.js':
            'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
        'src/kit/index.js': `export { default as Plans } from './Plans.vue';
            export { default as Offer } from './Offer.vue';
            export { default as Label } from './Label.vue';
            export { default as Around } from './Around.vue';`,
        'src/kit/Plans.vue': `<script setup>import { Offer } from '.'</script>
            <template><main><p>Plans</p><Offer /></main></template>`,
        'src/kit/Offer.vue': `<script setup>import { Label } from '.'</script>
            <template><b><Label /></b></template>`,
        'src/kit/Label.vue': '<template><i>Label</i></template>',
        'src/kit/Around.vue': `<script setup>import { Plans } from '.'</script>
            <template><section><Plans /></section></template>`,
    },
    react: {
        'package.json': '{ "type": "module", "dependencies": { "react": "*", "react-dom": "*" } }',
        'vite.config.js':
            'import react from \'@vitejs/plugin-react\'; export default { plugins: [react()] };',
        'src/kit/index.js': `export { default as Plans } from './Plans.jsx';
            export { default as Offer } from './Offer.jsx';
            export { default as Label } from './Label.jsx';
            export { default as Around } from './Around.jsx';`,
        'src/kit/Plans.jsx': `import { Offer } from './index.js';
            export default function Plans() { return <main><p>Plans</p><Offer /></main> }`,
        'src/kit/Offer.jsx': `import { Label } from './index.js';
            export default function Offer() { return <b><Label /></b> }`,
        'src/kit/Label.jsx': 'export default function Label() { return <i>Label</i> }',
        'src/kit/Around.jsx': `import { Plans } from './index.js';
            export default function Around() { return <section><Plans /></section> }`,
    },
};

for (const framework of ['vue', 'react'] as const) {
    const end = framework === 'vue' ? '.vue' : '.jsx';
    const path = 'src/kit/Plans' + end;

    async function open(t: TestContext): Promise<Parameters<typeof buildPreview>[0]> {
        const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-circle-')));
        t.after(() => rm(root, { recursive: true, force: true }));

        for (const [name, text] of Object.entries(projects[framework])) {
            await mkdir(dirname(join(root, name)), { recursive: true });
            await writeFile(join(root, name), text);
        }

        await symlink(resolve('node_modules'), join(root, 'node_modules'));

        return viteProject(root);
    }

    test(framework + ' reviews a file that uses its own index file', async (t) => {
        const project = await open(t);
        const { version, entry } = await buildPreview(project, path);
        const text = targets(entry!).find((site) => site.name === 'p')!;
        const edits = { [text.id]: { color: '#123456' } };
        const style = await reviewChanges(project, [{ path, version: version!, edits }]);
        assert.match(style.files[0].patch!, /#123456/);

        // The new component comes from the same index file, and shows another part of it.
        const step: Step = {
            kind: 'component',
            id: text.id,
            path: 'src/kit/Offer' + end,
            placement: 'after',
        };
        const structure = { version: version!, steps: [step] };
        const draft = await buildPreview(project, path, { draft: structure });
        const review = await reviewChanges(project, [
            {
                path,
                version: version!,
                edits: {},
                structure: { ...structure, reviewed: draft.version },
            },
        ]);
        // The file has a name for this component already.
        assert.match(review.files[0].patch!, /\+.*<Offer \/><Offer \/>/);
        assert.doesNotMatch(review.files[0].patch!, /Offer2|^\+.*import/m);
    });

    test(
        framework + ' refuses a component that shows this one, also by an index file',
        async (t) => {
            const project = await open(t);
            const { version, entry } = await buildPreview(project, path);
            const text = targets(entry!).find((site) => site.name === 'p')!;
            const step: Step = {
                kind: 'component',
                id: text.id,
                path: 'src/kit/Around' + end,
                placement: 'after',
            };
            await assert.rejects(
                buildPreview(project, path, { draft: { version: version!, steps: [step] } }),
                /circular/,
            );
        },
    );
}
