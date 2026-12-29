import assert from 'node:assert/strict';
import test from 'node:test';

import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry, type Site, targets } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const script = `<script setup>
import { Form } from 'kit'
import Table from './Table.vue'
</script>`;

function vueLayers(body: string): Site[] {
    return targets(
        instrumentEntry(script + '<template><main>' + body + '</main></template>').entry,
    );
}

function reactPage(body: string): string {
    return `import { Form } from 'kit'; import Table from './Table';
export default function Page({ title }) { return <main>${body}</main>; }`;
}

function reactLayers(body: string): Site[] {
    return targets(instrumentReact(reactPage(body)).entry);
}

// Each layer with its parent, such as `b in div`.
function tree(list: Site[]): string[] {
    const names = new Map(list.map((site) => [site.id, site.name]));

    return list
        .slice(1)
        .map(({ name, selectionParent }) => name + ' in ' + names.get(selectionParent ?? ''));
}

function ids(list: Site[]): string[] {
    return list.map(({ id }) => id.split('_')[0]);
}

test('a Vue component that gives values to its contents shows them as layers', () => {
    assert.deepEqual(
        tree(
            vueLayers(
                '<Form v-slot="{ errors }"><div><b>Name</b><p>{{ errors.name }}</p></div></Form>',
            ),
        ),
        ['Form in main', 'div in Form', 'b in div', 'p in div'],
    );
    assert.deepEqual(
        tree(
            vueLayers(
                '<Table><template #row="{ item }"><b>{{ item }}</b></template><template #[kind]><i>1</i></template></Table>',
            ),
        ),
        ['Table in main', 'b in Table', 'i in Table'],
    );
});

test('a React component that gives values to its contents shows them as layers', () => {
    const contents = '<div><b>Name</b><p>{errors.name}</p></div>';
    const expected = ['Form in main', 'div in Form', 'b in div', 'p in div'];

    for (const child of [
        `({ errors }) => (${contents})`,
        `({ errors }) => (<>${contents}</>)`,
        `({ errors }) => { const isOpen = true; return ${contents}; }`,
        `function ({ errors }) { return isOpen && ${contents}; }`,
    ]) {
        assert.deepEqual(tree(reactLayers(`<Form>{${child}}</Form>`)), expected, child);
    }
});

test('a React component shows the elements in its properties as layers', () => {
    const drawer =
        '<Form icon={<Table />} label="Open" button={isOpen ? <b>One</b> : <><i>Two</i></>}><p>3</p></Form>';
    assert.deepEqual(tree(reactLayers(drawer)), [
        'Form in main',
        'Table in Form',
        'b in Form',
        'i in Form',
        'p in Form',
    ]);
    assert.deepEqual(ids(reactLayers(drawer + '<u>4</u>')).sort(), [
        'c0',
        'e0',
        'e1',
        'e2',
        'given0',
        'given1',
        'given2',
    ]);
    const source = reactPage(drawer);
    const { entry } = instrumentReact(source);
    const text = targets(entry).find(({ name }) => name === 'b')!;
    assert.equal(
        patchEntry(entry, { [text.id]: { color: '#ff0000', $text: 'Three' } }).code,
        source.replace('<b>One', '<b style={{ color: "#ff0000" }}>Three'),
    );
});

// A design keeps its changes by the ids of the layers.
test('these layers do not change the ids of the others', () => {
    const rest = '<Table /><p>4</p>';
    const vue = '<Form v-slot="{ a }"><Table /><p>{{ a }}</p></Form>';
    assert.deepEqual(ids(vueLayers(vue + rest)), ['e0', 'given0', 'given1', 'given2', 'c0', 'e1']);
    const react = '<Form>{({ a }) => <div><Table /><p>{a}</p></div>}</Form>';
    assert.deepEqual(ids(reactLayers(react + rest)).sort(), [
        'c0',
        'c1',
        'e0',
        'e1',
        'given0',
        'given1',
        'given2',
    ]);
});

test('a change in such contents changes only its own tag', () => {
    const vue =
        script + '<template><Form v-slot="{ a }"><p>One</p><b>{{ a }}</b></Form></template>';
    const { entry } = instrumentEntry(vue);
    const text = targets(entry).find(({ name }) => name === 'p')!;
    assert.equal(
        patchEntry(entry, { [text.id]: { color: '#ff0000', $text: 'Two' } }).code,
        vue.replace('<p>One', '<p style="color: #ff0000;">Two'),
    );
    const react = reactPage('<Form>{({ title }) => <p>{title}</p>}</Form>');
    const { entry: page } = instrumentReact(react);
    const [, , line] = targets(page);
    // The value comes from the form, and not from the page.
    assert.equal(line.texts?.[0].prop, undefined);
    assert.equal(
        patchEntry(page, { [line.id]: { color: '#ff0000' } }).code,
        react.replace('<p>', '<p style={{ color: "#ff0000" }}>'),
    );
});
