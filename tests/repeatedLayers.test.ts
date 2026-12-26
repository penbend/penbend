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

function vueList(row: string, key: string): string {
    return `<script setup>import Card from './Card.vue'</script>
        <template><main><Card v-for="${row}" :key="${key}" /></main></template>`;
}

function reactList(rows: string): string {
    return `import Card from './Card';
        export default function Page({ items }) { return <main>{${rows}}</main>; }`;
}

test('the way a list is written does not decide if its rows are layers', () => {
    for (const [row, key] of [
        ['(item, index) in items', 'item.id'],
        ['(item, index) in items', 'index'],
        ['item in items.filter((item) => item.open)', 'item.id'],
        ['{ id, name } in items', 'id'],
        ['[id, name] in Object.entries(items)', 'id'],
        ['item in items', '\'row-\' + item.group.id'],
        ['item in items', '`${item.group}/${item?.id}`'],
    ]) {
        const { entry, code } = instrumentEntry(vueList(row, key));
        assert.ok(entry.sites[0]?.repeated, row + ' ' + key);
        assert.ok(code.includes(', (' + key + ') ?? '), code);
    }

    for (const [rows, key] of [
        ['items.map((item, index) => <Card key={index} />)', 'index'],
        ['items.map(({ id }) => <Card key={id} />)', 'id'],
        ['items?.map((item) => <Card key={item.id} />)', 'item.id'],
        ['items.map((item) => { const id = item.id; return <Card key={id} />; })', 'id'],
        ['items.map((item) => <Card key={`${item.group}/${item.id}`} />)', '`${item.group}/$'],
        ['items.map((item) => <Card key={"row-" + item.id} />)', '"row-" + item.id'],
    ]) {
        const { entry, code } = instrumentReact(reactList(rows));
        parse(code, { sourceType: 'module', plugins: ['jsx'] });
        assert.ok(entry.sites[0]?.repeated, rows);
        assert.ok(code.includes(', ' + key), code);
    }
});

test('a key that can change something is never read twice', () => {
    for (const key of ['next()', 'count++', '(count = 1)', 'new Date()']) {
        assert.equal(instrumentEntry(vueList('item in items', key)).entry.sites.length, 0, key);
        const rows = `items.map((item) => <Card key={${key}} />)`;
        assert.equal(instrumentReact(reactList(rows)).entry.sites.length, 0, key);
    }
});

for (const [framework, source] of [
    [
        'vue',
        `<script setup>import Card from './Card.vue'</script><template><main>
            <Card v-bind="first" size="small" :tone="tone" /><Card title="Last" /></main></template>`,
    ],
    [
        'react',
        `import Card from './Card'; export default function Page({ first, tone }) { return <main>
            <Card {...first} size="small" tone={tone} /><Card title="Last" /></main>; }`,
    ],
]) {
    test(framework + ' lists a component that gets its props from an object', () => {
        const { entry } = framework === 'vue' ? instrumentEntry(source) : instrumentReact(source);
        const [card, last] = entry.sites;
        assert.equal(entry.sites.length, 2);
        // The ids of the other layers stay the same, because stored edits use them.
        assert.equal(last.id.split('_')[0], 'c0');
        const fields = ['title', 'size', 'tone'].map((key) => ({ key, kind: 'string' }));
        const rows = readChildren(
            entry,
            [card, last].map(({ id }) => ({ id, x: 0, y: 0, w: 9, h: 9, fields })),
        );
        assert.deepEqual(
            rows.map((row) => row.fields.map((field) => field.key)),
            [['size'], ['title', 'size', 'tone']],
        );
        assert.equal(
            patchEntry(entry, { [card.id]: { size: 'large' } }).code,
            source.replace('small', 'large'),
        );
        // Another component cannot take over props that Penbend does not know.
        assert.equal(card.componentEnd, undefined);
        assert.ok(last.componentEnd);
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

// Vue accepts an empty key without a warning. The rows still need an address of their own.
test('a row with an empty key uses its position', () => {
    for (const [loop, code, position] of [
        ['row in rows', '(row, $canvasRow) in rows', '$canvasRow'],
        ['(row) of rows', '(row, $canvasRow) of rows', '$canvasRow'],
        ['{ id, name } in rows', '({ id, name }, $canvasRow) in rows', '$canvasRow'],
        ['(row, place) in rows', '(row, place) in rows', 'place'],
        ['(row, name, place) in rows', '(row, name, place) in rows', 'name'],
    ]) {
        const source = `<template><ul><li v-for="${loop}" :key="row.id || name">One</li></ul></template>`;
        const { code: marked, entry } = instrumentEntry(source);
        assert.ok(marked.includes(`v-for="${code}"`), marked);
        assert.ok(
            marked.includes(`(row.id || name) ?? 'row ' + ${position}`) ||
                marked.includes(`(row.id || name) ?? &#39;row &#39; + ${position}`),
            marked,
        );
        // The code of the project stays as it is.
        assert.equal(entry.source, source);
    }
});
