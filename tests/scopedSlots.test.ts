import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const resolved = new Map([
    ['Field', './Field.vue'],
    ['Button', './Button.vue'],
]);
const textField = await readFile('src/editor/controls/TextField.vue', 'utf8');

function names(source: string): string[] {
    return targets(instrumentEntry(source, undefined, undefined, resolved).entry).map(
        (site) => site.name,
    );
}

test('a component lists the layers that it puts in a scoped slot', () => {
    assert.deepEqual(names(textField), ['Field', 'div', 'InputControl', 'div', 'Button']);
    const { entry } = instrumentEntry(textField, undefined, undefined, resolved);
    const [field, row, input, end, button] = targets(entry);
    assert.equal(row.selectionParent, field.id);
    assert.equal(input.selectionParent, row.id);
    assert.equal(button.selectionParent, end.id);
    assert.equal(row.slot, 'default');
});

test('a style of a layer in a scoped slot changes only its own tag', () => {
    const { entry } = instrumentEntry(textField, undefined, undefined, resolved);
    const [, row, input] = targets(entry);
    const { code } = patchEntry(entry, {
        [row.id]: { 'border-radius': '8px' },
        [input.id]: { color: '#ff0000' },
    });
    assert.equal(
        code.replace(' style="border-radius: 8px;"', '').replace(' style="color: #ff0000;"', ''),
        textField,
    );
    assert.match(code, /<div class="relative flex items-center" style="border-radius: 8px;">/);
});

test('an opened component marks the root of each imported layer', () => {
    const { code } = instrumentEntry(textField, undefined, undefined, resolved, true);
    const roots = code.match(/:data-canvas-root="[^"]+"/g);
    assert.equal(roots?.length, 2);
    // The markers of an opened component never replace its own refs.
    assert.equal(code.match(/ref="/g)?.length, textField.match(/ref="/g)?.length);
});

test('an element that receives the attributes of its component keeps other ids the same', () => {
    const before = '<template><main><p>One</p><b>Two</b></main></template>';
    const after = before.replace('<p>', '<input v-bind="$attrs" /><p>');
    const [, input, first, second] = targets(instrumentEntry(after).entry);
    assert.equal(input.name, 'input');
    assert.equal(first.id.split('_')[0], 'e1');
    assert.equal(second.id.split('_')[0], 'e2');
    // Another object can hold a ref, so the preview adds none.
    const other = instrumentEntry(after.replace('$attrs', 'other'), undefined, undefined, resolved);
    assert.equal(targets(other.entry)[1].id.split('_')[0], 'added0');
    assert.match(other.code, /<input v-bind="other" @vue:mounted="\$canvasRef\('added0_\w+'\)/);
});
