import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { compileScript, parse } from '@vue/compiler-sfc';
import * as Vue from 'vue';
import { renderToString } from 'vue/server-renderer';

import { add, cloneTree, empty } from '../src/core/model.ts';
import { bundlePreview, previewDocument, resolveLocal } from '../src/editor/preview/compile.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';

test('resolves dependencies only inside the chosen project', () => {
    const path = 'demo/src/pages/Home.vue';
    assert.equal(resolveLocal(path, '../ui/Tag.vue'), 'demo/src/ui/Tag.vue');

    for (const specifier of [
        '../../../Secret.vue',
        'https://unrelated.test/a.js',
        '/other.vue',
        '@/ui/Card',
        'other-package',
        './.env',
        './node_modules/x.js',
        './a?raw',
    ]) {
        assert.throws(() => resolveLocal(path, specifier), { message: /Unsupported|outside/ });
    }
});

test('Vue page renders an imported TypeScript component with scoped CSS and editable props', async () => {
    const bundle = await bundlePreview('weekend/components/Itinerary.vue', (path) =>
        readFile('examples/vue/' + path, 'utf8'),
    );
    assert.equal(bundle.files.length, 3);
    assert.match(bundle.css, /data-v-/);
    assert.match(bundle.css, /--pine/);
    // Execute only our own fixture in this test. Browsed projects run exclusively in a sandboxed iframe.
    const component = Function('Vue', 'return ' + bundle.factory)(Vue);
    const html = await renderToString(Vue.createSSRApp(component, { heading: 'My draft' }));
    assert.match(html, /My draft/);
    assert.match(html, /Lisbon/);
    assert.match(html, /Porto/);
});
test('compiling a preview never runs module code and rejects missing packages', async () => {
    const source =
        '<script setup>throw Error("do not run")</script><template><p>Hello</p></template>';
    const bundle = await bundlePreview('root/File.vue', async () => source);
    const html = previewDocument(bundle, '/* Vue */', '/* boot */');
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /unsafe-eval/);
    await assert.rejects(
        bundlePreview('root/File.vue', async () =>
            source.replace('throw', 'import "some-sdk";throw'),
        ),
        /some-sdk/,
    );
});
test('exports one import for two independent linked instances with escaped typed bindings', () => {
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    layer.source = {
        path: 'demo/components/TripPass.vue',
        values: { title: '</script> " & {{ x }}', price: 42, active: false },
    };
    const second = cloneTree(page, layer.id);
    second.source!.values.price = 28;
    assert.equal(layer.source.values.price, 42);
    const out = exportVue(page);
    assert.equal(out.match(/from ['"]\.\/components\/TripPass.vue/g)?.length, 1);
    assert.match(out, /:price="28"/);
    assert.match(out, /:active="false"/);
    const { descriptor, errors } = parse(out);
    assert.deepEqual(errors, []);
    assert.doesNotThrow(() => compileScript(descriptor, { id: 'canvas', inlineTemplate: true }));
});

test('supports regular Vue scripts, template-only children, and imported TypeScript helpers', async () => {
    const files: Record<string, string> = {
        'demo/View.vue': `<script lang="ts">import Tag from './Tag.vue'; import { city } from './data.ts'
 export default {components:{ Tag },data(){return {city}}}</script>
 <template><div><Tag/>{{city}}</div></template>`,
        'demo/Tag.vue': '<template><strong>Go to</strong></template>',
        'demo/data.ts': 'export const city: string = \'Lisbon\'',
    };
    const bundle = await bundlePreview('demo/View.vue', async (path) => files[path]);
    const component = Function('Vue', 'return ' + bundle.factory)(Vue);
    assert.match(
        await renderToString(Vue.createSSRApp(component)),
        /<strong>Go to<\/strong>Lisbon/,
    );
});
test('exported component renders the edited instance props when loaded into the project', async () => {
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    layer.source = {
        path: 'weekend/components/TripPass.vue',
        values: { destination: 'A "B" & <C>', price: 139, direct: false },
    };
    const code = exportVue(page);
    const bundle = await bundlePreview('weekend/Draft.vue', (path) =>
        path === 'weekend/Draft.vue'
            ? Promise.resolve(code)
            : readFile('examples/vue/' + path, 'utf8'),
    );
    const component = Function('Vue', 'return ' + bundle.factory)(Vue);
    const html = await renderToString(Vue.createSSRApp(component));
    assert.match(html, /One stop/);
    assert.match(html, /€139/);
    assert.match(html, /A &quot;B&quot; &amp; &lt;C&gt;/);
});

test('clicking to insert a preview leaves existing layers visible', async () => {
    const { placePreview } = await import('../src/core/model.ts');
    const page = empty();
    const first = add(page, 'vue', 0, 0);
    const second = add(page, 'vue', 0, 0);
    assert.equal(placePreview(page, second), true);
    assert.ok(second.x >= first.w + 24);
    const third = add(page, 'vue', 0, 0);
    placePreview(page, third);
    assert.ok(third.x >= second.x + second.w + 24);
    const separate = add(page, 'vue', 0, 500);
    assert.equal(placePreview(page, separate), false);
    assert.equal(separate.x, 0);
});

test('pinned React preview bundles local JSX, TSX, CSS and named imports without running user code', async () => {
    const files = new Map([
        [
            'studio/Home.jsx',
            'import { Notice } from "./Notice"; import "./theme.css"; export default () => <Notice title="Hello" />',
        ],
        [
            'studio/Notice.tsx',
            'export function Notice({title}: {title: string}) {return <p>{title}</p>}',
        ],
        ['studio/theme.css', 'p {color: orange}'],
    ]);
    const bundle = await bundlePreview('studio/Home.jsx', async (path) => files.get(path)!, true);
    assert.deepEqual(bundle.files, [...files.keys()]);
    assert.deepEqual(bundle.react?.inputs, [['default', []]]);
    assert.equal(bundle.entry?.sites[0].props?.title, 'string');
    assert.match(bundle.css, /orange/);
    assert.match(bundle.factory, /PreviewReact.React.createElement/);
    assert.match(bundle.factory, /data-canvas-scope/);
    assert.match(previewDocument(bundle, '', ''), /mountReact/);
    await assert.rejects(
        bundlePreview(
            'studio/Home.jsx',
            async () => 'import "untrusted-package";export default () => <p/>',
        ),
        /Unsupported/,
    );
});
