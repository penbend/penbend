import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '@babel/parser';

import { editText, textTarget } from '../src/core/directText.ts';
import { sameSourceRevision } from '../src/core/index.ts';
import { editInstance } from '../src/core/instanceChanges.ts';
import { readChildren } from '../src/editor/preview/session.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const vue = `<script setup>import Button from './Button.vue'</script>
<template><nav><Button v-for="item in links" :key="item.id" :active="item.active">
<svg/>{{ item.name }}</Button><p>After</p></nav></template>`;
const react = `import Button from './Button';
export default function Menu({links}) {return <nav>{links.map(item =>
<Button key={item.id} active={item.active}><svg/>{item.name}</Button>)}
<p>After</p></nav>}`;

for (const [framework, source] of [
    ['vue', vue],
    ['react', react],
]) {
    test(framework + ' keyed rows select independently and share one template edit', () => {
        const { entry, code } =
            framework === 'vue' ? instrumentEntry(source) : instrumentReact(source);

        if (framework === 'react') {
            parse(code, { sourceType: 'module', plugins: ['jsx'] });
        }

        const button = entry.sites[0];
        assert.ok(button?.repeated);
        assert.equal(button.tree, undefined);
        assert.equal(entry.elements.at(-1)?.id.split('_')[0], 'e1');
        const box = { x: 0, y: 1, w: 100, h: 22 };
        const rows = readChildren(entry, [
            { ...box, id: entry.elements[0].id },
            ...['One', 'Two'].map((value, index) => ({
                ...box,
                y: index * 30,
                id: button.id + '~s' + index,
                label: value,
                texts: [{ ...box, value, original: value, key: '$text' }],
            })),
        ]);
        assert.equal(rows.length, 3);
        assert.equal(rows[2].parentId, rows[0].id);
        assert.notEqual(rows[1].id, rows[2].id);
        assert.deepEqual(rows[2].locked.includes('active'), true);
        const instance = editInstance({ path: 'menu', values: {} }, rows[2].id, {
            variant: 'primary',
        });
        assert.deepEqual(Object.keys(instance.nested!), [button.id]);
        const target = textTarget(rows[2], rows[2].texts[0], [])!;
        const edited = editText(instance, target, 'New');
        assert.deepEqual(edited.itemLabels, { [rows[2].id]: 'New' });
        assert.deepEqual(edited.nested, instance.nested);
    });
}

test('repeated elements share a style patch and retain their keyed hierarchy', () => {
    const source =
        '<template><main><article v-for="file in files" :key="file.id"><strong>{{file.name}}</strong></article></main></template>';
    const { entry } = instrumentEntry(source);
    const [main, card, title] = targets(entry);
    assert.ok(card?.repeated && title?.repeated);
    const views = readChildren(
        entry,
        [main.id, card.id + '~s1', card.id + '~s2', title.id + '~s2'].map((id) => ({
            id,
            x: 0,
            y: 0,
            w: 40,
            h: 20,
        })),
    );
    assert.equal(views[3].parentId, views[2].id);
    const edit = editInstance({ path: 'cards', values: {} }, views[3].id, { color: '#ff0000' });
    const patch = patchEntry(entry, edit.nested!);
    assert.equal(patch.code, source.replace('<strong>', '<strong style="color: #ff0000;">'));
});

test('source revisions include row labels and ignore inserted layers and row keys', () => {
    const page = { path: 'Menu.vue', values: {} };
    const edits = { ...page, nested: { e0_abc: { color: 'red' }, n0: {}, n0_1: {} } };
    const labels = { ...page, itemLabels: { 'c1_abc~row_2': 'Home' } };

    assert.equal(sameSourceRevision([page, edits, labels]), true);
    assert.equal(sameSourceRevision([{ ...page, nested: { unversioned: {} } }]), false);
    assert.equal(
        sameSourceRevision([edits, { ...page, itemLabels: { 'c1_def~row_2': 'Home' } }]),
        false,
    );
});
