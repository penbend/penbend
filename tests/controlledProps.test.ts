import assert from 'node:assert/strict';
import test from 'node:test';

import { readChildren } from '../src/editor/preview/session.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

import type { ChildView } from '../src/core/preview.ts';

const reported = [
    { key: 'title', kind: 'string', initial: 'Red' },
    { key: 'size', kind: 'string', initial: 'small' },
    { key: 'tone', kind: 'string', initial: 'calm' },
    { key: 'open', kind: 'boolean' },
];

function values(view: ChildView): [string, unknown][] {
    return view.controlled.map((field) => [field.key, field.initial]);
}

for (const [framework, tag] of [
    ['vue', '<Card v-bind="first" size="small" :tone="tone" />'],
    ['react', '<Card {...first} size="small" tone={tone} />'],
]) {
    const { entry } =
        framework === 'vue'
            ? instrumentEntry(
                  `<script setup>import Card from './Card.vue'</script><template>${tag}</template>`,
              )
            : instrumentReact(
                  `import Card from './Card'; export default function Page({ first, tone }) { return <main>${tag}</main>; }`,
              );
    const [card] = entry.sites;
    const hit = { id: card.id, x: 0, y: 0, w: 9, h: 9, fields: reported };

    test(framework + ' reports the value of each prop that the code sets', () => {
        const [view] = readChildren(entry, [hit]).filter((child) => child.id === card.id);
        assert.deepEqual(
            view.fields.map((field) => field.key),
            ['size'],
        );
        assert.deepEqual(values(view), [
            ['title', 'Red'],
            ['tone', 'calm'],
            ['open', undefined],
        ]);
    });

    test(framework + ' keeps an object prop from a spread out of the editable props', () => {
        card.schema = {
            links: { kind: 'array', required: false, item: { kind: 'string', required: false } },
        };
        const [view] = readChildren(entry, [hit]).filter((child) => child.id === card.id);
        assert.ok(view.locked.includes('links'));
        assert.ok(! view.locked.includes('size'));
    });
}

test('a component with only written props has no controlled props', () => {
    const { entry } = instrumentEntry(
        '<script setup>import Card from \'./Card.vue\'</script><template><Card title="Red" /></template>',
    );
    const [view] = readChildren(entry, [
        { id: entry.sites[0].id, x: 0, y: 0, w: 9, h: 9, fields: reported },
    ]);
    assert.equal(view.fields.length, reported.length);
    assert.deepEqual(view.controlled, []);
});

test('a prop without a known type shows its value, but never becomes a field', () => {
    const untyped = [{ key: 'size', kind: 'string', initial: 'md', untyped: true }];

    for (const [tag, controlled] of [
        ['<Card v-bind="first" />', [['size', 'md']]],
        ['<Card title="Red" />', []],
    ] as const) {
        const { entry } = instrumentEntry(
            `<script setup>import Card from './Card.vue'</script><template>${tag}</template>`,
        );
        entry.sites[0].schema = { size: { kind: 'unknown', required: false } };
        const [view] = readChildren(entry, [
            { id: entry.sites[0].id, x: 0, y: 0, w: 9, h: 9, fields: untyped },
        ]);
        assert.deepEqual(view.fields, []);
        assert.deepEqual(values(view), controlled);
    }
});

test('a prop with a type that only the page knows shows its value when the code sets it', () => {
    const { entry } = instrumentEntry(
        '<script setup>import Card from \'./Card.vue\'</script><template><Card v-bind="first" /></template>',
    );
    entry.sites[0].schema = { size: { kind: 'unknown', required: false } };
    const size = { key: 'size', kind: 'string', initial: 'md', options: ['md', 'lg'] };
    const [view] = readChildren(entry, [
        { id: entry.sites[0].id, x: 0, y: 0, w: 9, h: 9, fields: [size] },
    ]);
    assert.deepEqual(view.fields, []);
    assert.deepEqual(values(view), [['size', 'md']]);
});

test('a component of a package has a row that says where it comes from', () => {
    const { entry } = instrumentEntry(
        `<script setup>
        import { Editor } from 'penbend/editor';
        import Card from './Card.vue';
        </script>
        <template><Editor title="Demo" /><Card /></template>`,
    );
    const [editor] = entry.elements;
    const box = { x: 0, y: 0, w: 9, h: 9 };
    // Its root takes no attributes, so the page reports no styles.
    const [view] = readChildren(entry, [{ ...box, id: editor.id }]);
    assert.equal(view.name, 'Editor');
    assert.equal(view.element, undefined);
    assert.equal(view.origin, 'penbend/editor');
    // With styles it has fields, and a component of the project opens.
    const [styled] = readChildren(entry, [{ ...box, id: editor.id, style: { opacity: '1' } }]);
    assert.equal(styled.origin, undefined);
    assert.equal(readChildren(entry, [{ ...box, id: entry.sites[0].id }])[0].origin, undefined);
});
