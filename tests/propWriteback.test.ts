import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import {
    applyPreview,
    buildPreview,
    reviewPreview,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

for (const react of [false, true]) {
    const extension = react ? 'tsx' : 'vue';

    test(extension + ' leaves references, callbacks and spreads in code', () => {
        for (const expression of [
            'settings',
            '{ title: getTitle }',
            '{ title: () => 1 }',
            '{ ...settings }',
            '[...items]',
        ]) {
            const source = react
                ? `import Info from './Info';export default function Message(){return <Info options={${expression}} />}`
                : `<script setup>import Info from './Info.vue';</script><template><Info :options="${expression}" /></template>`;
            const { entry } = react ? instrumentReact(source) : instrumentEntry(source);
            const site = entry.sites[0];
            assert.ok(site.attrs[0].locked, expression);
            site.schema = {
                options: {
                    kind: 'object',
                    required: true,
                    members: { title: { kind: 'string', required: true } },
                },
            };
            assert.throws(
                () => patchEntry(entry, { [site.id]: { options: { title: 'New' } } }),
                /dynamic/,
            );
        }
    });

    test(
        extension +
            ' reviews literal usage edits and preserves explicit props across default changes',
        async (context) => {
            const root = await mkdtemp(join(tmpdir(), 'penbend-props-'));
            context.after(() => rm(root, { recursive: true, force: true }));
            await cp(react ? 'examples/react/studio' : 'examples/vue/atlas', root, {
                recursive: true,
                filter: (path) => ! /\/(node_modules|dist)$/.test(path),
            });
            await symlink(resolve('node_modules'), join(root, 'node_modules'));
            const path = 'src/components/Info.' + extension;
            const page = 'src/pages/Message.' + extension;
            const types =
                'export interface Options {mode?: \'short\'|\'long\'; options: {title:string; size:number}; links: {label:string}[]}';
            const imports = 'import type { Options as Props } from \'../types\';';
            const component = react
                ? imports +
                  'import {memo,forwardRef} from \'react\';export default memo(forwardRef<HTMLDivElement,Props>(({mode=\'short\',options},ref)=><div ref={ref}>{mode} {options.title}</div>))'
                : '<script setup lang="ts">' +
                  imports +
                  'const { mode=\'short\',options }=defineProps<Props>()</script><template><div>{{mode}} {{options.title}}</div></template>';
            const load = 'import Info from \'../components/Info.' + extension + '\';';
            const caller = react
                ? load +
                  'export default function Message(){return <Info mode="short" options={{ title: \'First\', size: 2 }} links={[{label:\'One\'}]} />}'
                : '<script setup lang="ts">' +
                  load +
                  '</script><template><Info mode="short" :options="{ title: \'First\', size: 2 }" :links="[{label:\'One\'}]" /></template>';
            await writeFile(join(root, 'src/types.ts'), types);
            await writeFile(join(root, path), component);
            await writeFile(join(root, page), caller);
            const project = await viteProject(root);
            const preview = await buildPreview(project, page);
            assert.ok(preview.watched?.some(([file]) => file === 'src/types.ts'));
            const entry = preview.entry!;
            const site = entry.sites[0];
            assert.equal(site.schema?.options.members?.title.kind, 'string');
            const changes = { [site.id]: { options: { title: 'Edited', size: 2 } } };
            assert.throws(() => patchEntry(entry, { [site.id]: { options: { title: 9 } } }));
            const title = 'Designer\'s "test" & <copy> \\';
            const escaped = patchEntry(entry, { [site.id]: { options: { title, size: 2 } } });
            const updated = react ? instrumentReact(escaped.code) : instrumentEntry(escaped.code);
            const options = updated.entry.sites[0].attrs.find(
                (attribute) => attribute.key === 'options',
            );
            assert.deepEqual(options?.literal, { title, size: 2 });
            const review = await reviewPreview(project, page, preview.version!, changes);
            assert.equal(await readFile(join(root, page), 'utf8'), caller);
            await applyPreview(
                project,
                page,
                preview.version!,
                changes,
                () => true,
                undefined,
                review.fingerprint,
            );
            const saved = await readFile(join(root, page), 'utf8');
            assert.equal(saved, review.entry!.source);
            assert.equal(saved, caller.replace('First', 'Edited'));
            assert.ok(saved.includes('[{label:\'One\'}]'));
            const shared = await buildPreview(project, path);
            const version = shared.version!;
            const structure = {
                version,
                steps: [{ kind: 'defaults' as const, id: '', changes: { mode: 'long' } }],
            };
            const proposed = await reviewPreview(project, path, version, {}, structure);
            await applyPreview(
                project,
                path,
                version,
                {},
                () => true,
                structure,
                proposed.fingerprint,
            );
            assert.equal(
                await readFile(join(root, path), 'utf8'),
                component.replace('\'short\'', '"long"'),
            );
            assert.equal(await readFile(join(root, page), 'utf8'), saved);
            assert.ok(saved.includes('mode="short"'));
        },
    );
}
