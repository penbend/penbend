import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readOptions, saveOption, unusedNames, writeOptions } from '../src/core/creationDrafts.ts';

const design = {
    page: 'src/pages/Show.vue',
    component: 'src/components/Ticket.vue',
    heading: 'A',
    title: 'Visit us',
    description: 'Evening',
    accent: '#551122',
    include: 'src/components/Map.vue',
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
test('restoring an already used proposal keeps its dependency, renames only conflicting destinations', () => {
    const next = unusedNames(design, [
        'src/pages/show.vue',
        'src/pages/Show2.vue',
        'src/components/Map.vue',
    ]);
    assert.deepEqual(next, { ...design, page: 'src/pages/Show3.vue' });
    assert.equal(design.page, 'src/pages/Show.vue');
    assert.deepEqual(
        unusedNames({ ...design, page: undefined }, [design.component]).component,
        'src/components/Ticket2.vue',
    );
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
