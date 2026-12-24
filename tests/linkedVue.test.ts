import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { buildPreview, renderShared, viteProject } from '../src/frameworks/shared/vite.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';
import { buildImpact } from '../src/server/impact.ts';

test('a linked Vue export exposes editable layers, shared drafts and package-relative patches', async (context) => {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'linked-vue-')));
    context.after(() => rm(base, { recursive: true, force: true }));
    const root = join(base, 'host');
    const library = join(base, 'widgets');
    await mkdir(root);
    await mkdir(library);
    await symlink(resolve('node_modules'), join(base, 'node_modules'), 'dir');
    await writeFile(
        join(root, 'vite.config.ts'),
        `
        import vue from '@vitejs/plugin-vue'
        export default {
            plugins: [vue()],
            resolve: { alias: { 'widgets/ui': ${JSON.stringify(join(library, 'index.ts'))} } }
        }
    `,
    );
    await writeFile(join(library, 'index.ts'), 'export { Label as Title } from \'./labels\'');
    await writeFile(
        join(library, 'labels.ts'),
        'import Text from \'./Text.vue\'; export { Text as Label }',
    );
    const original = '<template><header><span>Title</span></header></template>';
    await writeFile(join(library, 'Text.vue'), original);
    await writeFile(
        join(root, 'Wrapper.vue'),
        `<script setup lang="ts">
        import { Title as Heading } from 'widgets/ui'
        </script><template><Heading /></template>`,
    );
    await writeFile(
        join(root, 'Page.vue'),
        `<script setup>
        import Wrapper from './Wrapper.vue'
        </script><template><Wrapper /></template>`,
    );

    const project = await viteProject(root);
    const isolated = await buildPreview(project, 'Wrapper.vue');
    assert.equal(isolated.entry!.sites[0]?.componentPath, undefined);

    project.links = [{ name: 'widgets', root: library }];
    const path = 'linked/widgets/Text.vue';
    const page = await buildPreview(project, 'Page.vue');
    // The page uses the wrapper, and the wrapper uses the component of the package.
    assert.equal(page.entry!.sites[0].componentPath, 'Wrapper.vue');
    assert.ok(page.dependencies.includes(path));
    const wrapper = await buildPreview(project, 'Wrapper.vue');
    assert.equal(wrapper.entry!.sites[0].name, 'Heading');
    assert.equal(wrapper.entry!.sites[0].componentPath, path);
    const component = await buildPreview(project, path);
    const [header, span] = component.entry!.elements;
    assert.equal(span.selectionParent, header.id);
    const proposal = {
        path,
        version: component.version!,
        edits: { [span.id]: { 'border-radius': '17px' } },
    };
    const draft = await renderShared(project, 'Page.vue', undefined, [proposal]);
    assert.match(draft.js, /17px/);
    const impact = await buildImpact(project, 'Page.vue', proposal);
    assert.equal(impact.relation, 'indirect');
    assert.match(impact.after!.js, /17px/);
    const review = await reviewChanges(project, [proposal]);
    assert.match(review.patch, /diff --git a\/Text.vue b\/Text.vue/);
    await assert.rejects(
        applyChanges(project, [proposal], review.fingerprint, () => true, base),
        /read-only/,
    );
    await assert.rejects(
        reviewChanges(project, [proposal, { ...proposal, path: 'Page.vue' }]),
        /separately/,
    );
    assert.equal(await readFile(join(library, 'Text.vue'), 'utf8'), original);
    await assert.rejects(buildPreview(project, 'linked/widgets/../host/Page.vue'));
    await symlink(join(root, 'Page.vue'), join(library, 'Outside.vue'));
    await assert.rejects(buildPreview(project, 'linked/widgets/Outside.vue'));
});
