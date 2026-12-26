import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { compileScript, parse } from '@vue/compiler-sfc';
import { createSSRApp } from 'vue';
import * as Vue from 'vue';
import { renderToString } from 'vue/server-renderer';

import { bundlePreview } from '../src/editor/preview/compile.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

test('two cards have distinct source locations and clean, reviewable draft code', async () => {
    const source = await readFile('tests/fixtures/Board.vue', 'utf8');
    const { code, entry } = instrumentEntry(source);
    const [first, second] = entry.sites;
    assert.equal(entry.sites.length, 2);
    assert.equal(first.name, 'SessionCard');
    assert.notEqual(first.id, second.id);
    assert.match(code, /\$canvasProps/);
    const draft = patchEntry(entry, {
        [first.id]: { title: 'Talk & "Q" <one>' },
        [second.id]: { minutes: 90, afternoon: false },
    });
    assert.equal(draft.changes.length, 2);
    assert.ok(draft.code.includes('title="Talk &amp; &quot;Q&quot; &lt;one&gt;"'));
    assert.ok(draft.code.includes(':minutes="90"'));
    assert.ok(draft.code.includes(':afternoon="false"'));
    assert.ok(draft.code.includes('v-if="showAfternoon"'));
    assert.doesNotMatch(draft.code, /\$canvas/);
    assert.doesNotThrow(() =>
        compileScript(parse(draft.code).descriptor, { id: 'draft', inlineTemplate: true }),
    );
    assert.equal(patchEntry(entry, {}).code, source);
    const updated = instrumentEntry(source.replace('Colour studies', 'A new event')).entry;
    assert.throws(() => patchEntry(updated, { [second.id]: { minutes: 90 } }), /changed/);
});
test('dynamic bindings are preserved and components without a key or with a model are excluded', () => {
    const source = `<script setup>import Box from './Box.vue'</script><template>
 <div v-for="i in list"><Box/></div><Box :title="user.name" :price="price" some-prop="Hello" />
 <Box :="item"/><Box ref="myBox"/><Box v-model="query"/>
 </template>`;
    const { entry } = instrumentEntry(source);
    assert.equal(entry.sites.length, 1);
    const id = entry.sites[0].id;
    assert.throws(() => patchEntry(entry, { [id]: { title: 'replace' } }), /dynamic/);
    const draft = patchEntry(entry, { [id]: { someProp: 'Test' } });
    assert.match(draft.code, /some-prop="Test"/);
    assert.match(draft.code, /:price="price"/);
});
test('a change to the second TripPass renders independently on the Weekend page', async () => {
    function load(path: string): Promise<string> {
        return readFile('examples/vue/' + path, 'utf8');
    }

    const path = 'weekend/components/Itinerary.vue';
    const bundle = await bundlePreview(path, load, true);
    const [first, second] = bundle.entry!.sites;
    const app = createSSRApp(Function('Vue', 'return ' + bundle.factory)(Vue));
    const props = app.config.globalProperties;
    props.$canvasRef = () => () => {};

    props.$canvasText = (_: string, __: string, value: unknown) => value;

    props.$canvasProps = (id: string) =>
        id === second.id ? { destination: 'Braga', price: 135 } : {};
    const html = await renderToString(app);
    assert.ok(first);
    assert.match(html, /Lisbon/);
    assert.match(html, /Braga/);
    assert.match(html, /€135/);
    assert.doesNotMatch(html, /Porto/);
});

test('two variations export separate local files, leaving the original import intact', async () => {
    const { exportPath } = await import('../src/frameworks/shared/export.ts');
    const { exportVue } = await import('../src/frameworks/vue/export.ts');
    const { add, empty, cloneTree } = await import('../src/core/model.ts');
    const page = empty();
    const first = add(page, 'vue', 0, 0);
    first.source = { path: 'atlas/src/components/Board.vue', values: {} };
    const second = cloneTree(page, first.id);
    const third = cloneTree(page, first.id);
    second.source!.nested = { one: { title: 'A' } };
    third.source!.nested = { one: { title: 'B' } };
    const code = exportVue(page);

    for (const layer of [first, second, third]) {
        assert.ok(code.includes(exportPath(layer).slice(5)));
    }

    assert.notEqual(exportPath(second), exportPath(third));
    assert.match(code, /\.\/src\/components\/Board.vue/);
    assert.match(code, /BoardDraft2.vue/);
    assert.match(code, /BoardDraft3.vue/);
});

test('ordinary TypeScript generics still preview and bindings stay locked in the inspector', async () => {
    const { readChildren } = await import('../src/editor/preview/session.ts');
    const { entry } = instrumentEntry(`<script setup lang="ts">
 import Box from './Box.vue'
 const identity=<T>(value:T)=>value
 </script>
 <template><Box :heading="identity('Live')" label="Editable"/></template>`);
    const id = entry.sites[0].id;
    const [result] = readChildren(entry, [
        {
            id,
            x: 0,
            y: 0,
            w: 240,
            h: 170,
            fields: [
                { key: 'heading', kind: 'string' },
                { key: 'label', kind: 'string' },
            ],
        },
    ]);
    assert.deepEqual(result.locked, ['heading']);
    assert.deepEqual(
        result.fields.map((field) => field.key),
        ['label'],
    );
    assert.deepEqual(readChildren(entry, [{ id, x: Infinity, y: 0, w: 20, h: 30 }]), []);
    assert.deepEqual(readChildren(entry, [{ id, x: 0, y: 0, w: -1, h: 30 }]), []);
    assert.equal(readChildren(entry, [{ id, x: 0, y: 0, w: 0, h: 0 }]).length, 1);
});
