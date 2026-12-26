import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readOptions, saveOption, unusedName, writeOptions } from '../src/core/creationDrafts.ts';

const design = {
    component: 'src/components/Ticket.vue',
    title: 'Visit us',
    description: 'Evening',
    accent: '#551122',
};
test('alternatives capture independent inputs, survive reload and reject duplicate names', () => {
    const original = structuredClone(design);
    const first = saveOption([], ' Paper ', original);
    original.title = 'Changed';
    const both = saveOption(first, 'Ink', original);
    assert.equal(first.length, 1);
    assert.equal(first[0].design.title, 'Visit us');
    assert.deepEqual(readOptions(JSON.stringify(both)), both);
    assert.throws(() => saveOption(both, 'paper', original));
    assert.throws(() => saveOption(both, ' ', original));
    assert.deepEqual(readOptions('not JSON'), []);
    assert.deepEqual(readOptions('[null,{"name":"broken","design":{}}]'), []);
});
test('a saved proposal gets a new name when a file has its name already', () => {
    assert.deepEqual(unusedName(design, ['src/components/Map.vue']), design);
    const next = unusedName(design, ['src/components/ticket.vue', 'src/components/Ticket2.vue']);
    assert.deepEqual(next, { ...design, component: 'src/components/Ticket3.vue' });
    assert.equal(design.component, 'src/components/Ticket.vue');
});

test('a stale window cannot save over or remove a newer version', () => {
    const values = new Map<string, string>();
    const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    };
    const first = saveOption([], 'Blue', design);
    const newer = saveOption(first, 'Orange', design);

    writeOptions(storage, 'versions', [], first);
    writeOptions(storage, 'versions', first, newer);
    assert.throws(() => writeOptions(storage, 'versions', first, []), /another window/);
    assert.throws(() => writeOptions(storage, 'versions', [], first), /another window/);
    assert.deepEqual(readOptions(storage.getItem('versions')), newer);
});
