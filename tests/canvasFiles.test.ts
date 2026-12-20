import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    changeIndex,
    clearCanvas,
    readCanvas,
    readIndex,
    saveCanvas,
} from '../resources/ts/playground/canvasFiles.ts';
import { add, copy, history, travel } from '../resources/ts/playground/model.ts';

function fixture() {
    const saved = new Map<string, string>();
    const store = {
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => saved.set(key, value),
    };
    const original = history();
    add(original.current, 'frame', 30, 20).name = 'Before';
    original.current.viteTokens = { atlas: { lagoon: '#ff0000' } };
    const raw = JSON.stringify(original);
    store.setItem('penbend.playground.v1', raw);
    return { store, raw, saved };
}
test('legacy Playground content is retained byte for byte and new canvases have independent history', () => {
    const { store, raw } = fixture();
    const initial = readIndex(store);
    assert.equal(initial.active, 'playground');
    assert.equal(initial.items[0].name, 'Playground');
    const next = changeIndex(store, { type: 'new', name: '  New ideas  ' });
    assert.equal(next.items[1].name, 'New ideas');
    assert.equal(readIndex(store).active, next.active);
    const blank = readCanvas(store, next.active);
    assert.deepEqual(blank.history, history());
    add(blank.history.current, 'rect', 40, 50);
    saveCanvas(store, next.active, blank.history, blank.raw);
    const renamed = changeIndex(store, { type: 'rename', name: 'Testing', id: next.active });
    assert.equal(renamed.items[1].name, 'Testing');
    changeIndex(store, { type: 'open', id: 'playground' });
    assert.equal(readCanvas(store, 'playground').raw, raw);
    assert.equal(readCanvas(store, next.active).history.current.nodes[0].kind, 'rect');
});
test('clearing resets tokens and layers together, keeps IDs unique and can be undone and redone', () => {
    const { store } = fixture();
    const h = readCanvas(store, 'playground').history;
    const before = copy(h.current);
    clearCanvas(h);
    assert.equal(h.current.nodes.length, 0);
    assert.equal(h.current.viteTokens, undefined);
    assert.equal(h.current.serial, before.serial);
    travel(h, - 1);
    assert.deepEqual(h.current, before);
    travel(h, 1);
    assert.equal(h.current.nodes.length, 0);
});
test('bad names, failed saves, damaged data and stale writes cannot replace a canvas', () => {
    const { store, raw } = fixture();
    for (const name of ['  ', 'PLAYGROUND', 'x'.repeat(61)])
        assert.throws(() => changeIndex(store, { type: 'new', name }));
    assert.throws(() => changeIndex(store, { type: 'open', id: 'fake' }));
    const other = changeIndex(store, { type: 'new', name: 'Test' });
    const h = readCanvas(store, 'playground');
    assert.throws(() =>
        changeIndex(
            {
                ...store,
                setItem() {
                    throw Error('Quota');
                },
            },
            { type: 'new', name: 'Third' },
        ),
    );
    assert.deepEqual(readIndex(store), other);
    store.setItem('penbend.playground.v1', 'damaged');
    assert.throws(() => changeIndex(store, { type: 'open', id: 'playground' }));
    assert.deepEqual(readIndex(store), other);
    assert.throws(() => saveCanvas(store, 'playground', h.history, raw));
    assert.equal(store.getItem('penbend.playground.v1'), 'damaged');
});
