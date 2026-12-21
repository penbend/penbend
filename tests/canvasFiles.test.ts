import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    changeIndex,
    clearCanvas,
    readCanvas,
    readIndex,
    saveCanvas,
} from '../src/core/canvasFiles.ts';
import { add, copy, history, travel } from '../src/core/model.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';

interface Fixture {
    store: {
        getItem: (key: string) => string | null;
        setItem: (key: string, value: string) => Map<string, string>;
    };
    raw: string;
    saved: Map<string, string>;
}

function fixture(): Fixture {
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
    assert.equal(initial.items[0].name, 'Canvas 1');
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
    const currentHistory = readCanvas(store, 'playground').history;
    const before = copy(currentHistory.current);
    clearCanvas(currentHistory);
    assert.equal(currentHistory.current.nodes.length, 0);
    assert.equal(currentHistory.current.viteTokens, undefined);
    assert.equal(currentHistory.current.serial, before.serial);
    travel(currentHistory, -1);
    assert.deepEqual(currentHistory.current, before);
    travel(currentHistory, 1);
    assert.equal(currentHistory.current.nodes.length, 0);
});
test('bad names, failed saves, damaged data and stale writes cannot replace a canvas', () => {
    const { store, raw } = fixture();

    for (const name of ['  ', 'CANVAS 1', 'x'.repeat(61)]) {
        assert.throws(() => changeIndex(store, { type: 'new', name }));
    }

    assert.throws(() => changeIndex(store, { type: 'open', id: 'fake' }));
    const other = changeIndex(store, { type: 'new', name: 'Test' });
    const currentHistory = readCanvas(store, 'playground');
    assert.throws(() =>
        changeIndex(
            {
                ...store,
                setItem(): never {
                    throw new Error('Quota');
                },
            },
            { type: 'new', name: 'Third' },
        ),
    );
    assert.deepEqual(readIndex(store), other);
    store.setItem('penbend.playground.v1', 'damaged');
    assert.throws(() => changeIndex(store, { type: 'open', id: 'playground' }));
    assert.deepEqual(readIndex(store), other);
    assert.throws(() => saveCanvas(store, 'playground', currentHistory.history, raw));
    assert.equal(store.getItem('penbend.playground.v1'), 'damaged');
});

test('existing sample cards can be edited, saved, reopened and exported', () => {
    const { store } = fixture();
    const id = 'playground';
    const original = readCanvas(store, id);
    add(original.history.current, 'card', 0, 0);
    saveCanvas(store, id, original.history, original.raw);

    const opened = readCanvas(store, id);
    const card = opened.history.current.nodes.find((layer) => layer.kind === 'card')!;
    assert.equal(card.country, 'Italy');
    card.country = 'Portugal';
    saveCanvas(store, id, opened.history, opened.raw);
    assert.match(exportVue(readCanvas(store, id).history.current), /country="Portugal"/);
});
