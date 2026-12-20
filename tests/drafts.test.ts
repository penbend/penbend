import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changes, createDraft, edit, reconcile, travel } from '../resources/ts/drafts.ts';

import type { Snapshot } from '../engine/types.ts';

const base: Snapshot = {
    versions: { 'Discover.vue': 'a', 'theme.css': 'b', 'PlaceCard.vue': 'c' },
    fields: {
        title: {
            value: 'Japan',
            file: 'Discover.vue',
            line: 1,
            source: 'title="Japan"',
            start: 7,
            end: 12,
        },
        radius: {
            value: '13px',
            file: 'theme.css',
            line: 1,
            source: '--radius: 13px;',
            start: 10,
            end: 14,
        },
    },
};
test('histories stay independent through reload, undo and redo', () => {
    const a = createDraft(base),
        b = createDraft(base);
    edit(a, 'title', 'Kyoto');
    edit(b, 'radius', '2px');
    const restore = JSON.parse(JSON.stringify(a));
    travel(restore, - 1);
    assert.deepEqual(changes(restore), {});
    travel(restore, 1);
    assert.deepEqual(changes(restore), { title: 'Kyoto' });
    assert.deepEqual(changes(b), { radius: '2px' });
});
test('keeps edits on other files and flags changed dependencies on reload', () => {
    const a = createDraft(base),
        b = createDraft(base);
    edit(a, 'title', 'Kyoto');
    edit(a, 'radius', '30px');
    edit(b, 'title', 'Nara');
    const next = structuredClone(base);
    next.versions['Discover.vue'] = 'd';
    next.fields.title.value = 'Kyoto';
    reconcile(a, next, ['title']);
    reconcile(b, next);
    assert.deepEqual(changes(a), { radius: '30px' });
    assert.deepEqual(a.conflicts, []);
    assert.deepEqual(b.conflicts, ['Discover.vue']);
    assert.deepEqual(changes(b), { title: 'Nara' });
    assert.equal(b.base.versions['Discover.vue'], 'a');
});

test('applying a single field keeps unchecked edits on the same file', () => {
    const schema = structuredClone(base);
    schema.fields.country = { ...schema.fields.title, value: 'Italy' };
    const a = createDraft(schema);
    edit(a, 'title', 'Porto');
    edit(a, 'country', 'Portugal');
    const next = structuredClone(schema);
    next.versions['Discover.vue'] = 'next';
    next.fields.title.value = 'Porto';
    reconcile(a, next, ['title']);
    assert.equal(a.base.versions['Discover.vue'], 'next');
    assert.deepEqual(changes(a), { country: 'Portugal' });
    assert.deepEqual(a.conflicts, []);
});
