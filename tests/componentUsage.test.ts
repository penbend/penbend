import assert from 'node:assert/strict';
import test from 'node:test';

import { match } from '../src/editor/preview/componentUsage.ts';
import { inspectReact, selectable } from '../src/frameworks/react/inspect.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { type EntrySource } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

for (const framework of ['Vue', 'React']) {
    function parse(body: string): EntrySource {
        if (framework === 'Vue') {
            return instrumentEntry(
                '<script setup>import Action from \'./Action.vue\'</script><template>' +
                    body +
                    '</template>',
            ).entry;
        }

        return instrumentReact(
            'import Action from \'./Action\'; export default function Page(){return ' + body + '}',
        ).entry;
    }

    const save = '<Action id="save">Save</Action>';
    const other = '<Action>Other</Action>';
    const original = parse('<main>' + save + other + '</main>');
    const target = original.sites[0];

    test(framework + ' follows the same component use when a sibling moves', () => {
        const updated = parse('<main>' + other + save + '</main>');
        assert.equal(match(original, updated, target.id), updated.sites[1].id);
    });

    test(framework + ' exits focus on a replacement, a changed parent or an ambiguous use', () => {
        for (const body of [
            '<main><Action id="delete">Delete</Action>' + other + '</main>',
            '<main>' + save.replace('Save', 'Delete') + other + '</main>',
            '<main>' + save.replace('save', 'delete') + other + '</main>',
            '<aside>' + save + other + '</aside>',
            '<main>' + save + save + '</main>',
            '<main>' + other + '</main>',
        ]) {
            assert.equal(match(original, parse(body), target.id), undefined, body);
        }
    });
}

function selectableExport(source: string, name: string): boolean {
    const component = inspectReact(source, name);
    assert.ok(component);

    return selectable(source, component);
}

test('named and default refer to the same declaration', () => {
    assert.equal(
        selectableExport('export function A(){return <h1/>} export default A;', 'A'),
        true,
    );
});

test('each component with markup in a file can open, and another export cannot', () => {
    const source =
        'export function A(){return <h1/>} export const C = {}; export default function B(){return <h1/>}';
    assert.equal(selectableExport(source, 'A'), true);
    assert.equal(selectableExport(source, 'default'), true);
    assert.equal(selectableExport(source, 'C'), false);
});
