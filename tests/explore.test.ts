import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    add,
    copy,
    empty,
    type Layer,
    linkViews,
    type Page,
    setSource,
} from '../src/core/model.ts';
import { activate, previews } from '../src/editor/preview/session.ts';
import { alternatives, createExploration, resolveDraft } from '../src/editor/review/explore.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

function setup(): { page: Page; phone: Layer; first: Layer } {
    const page = empty();
    const first = add(page, 'vue', 60, 50);
    first.name = 'Board';
    first.source = { vite: 'alpha', path: 'atlas/src/Board.vue', values: { title: 'Original' } };
    const other = add(page, 'vue', 60, 1200);
    other.source = { ...first.source, vite: 'different' };
    linkViews(page, first.id);
    const phone = page.nodes.at(-1)!;

    return { page, phone, first };
}

test('a named exploration keeps the selected size and its own overrides after reload', () => {
    const { page, phone, first } = setup();
    const view = createExploration(page, phone.id, '  Evening  ');
    assert.equal(view.name, 'Evening');
    assert.equal(view.w, 390);
    assert.ok(! view.linked);
    assert.ok(view.x >= phone.x + phone.w);
    assert.throws(() => createExploration(page, phone.id, 'evening'));
    assert.throws(() => createExploration(page, phone.id, '  '));
    setSource(page, phone, { ...phone.source!, values: { title: 'Updated' } });
    const restored = copy(page);
    const items = alternatives(restored, phone);
    assert.deepEqual(
        items.map((layer) => layer.name),
        ['Board', 'Evening'],
    );
    assert.equal(items[0].id, first.id);
    assert.equal(items[1].source!.values.title, 'Original');
    assert.equal(items[0].source!.values.title, 'Updated');
});
test('comparison separates loaded source, live edits, stale edits, and disconnected previews', () => {
    const { phone } = setup();
    const source = phone.source!;
    const entry = instrumentEntry('<template><main>Original</main></template>').entry;
    assert.throws(() => resolveDraft(source), /Reconnect/);
    activate({ source, entry, document: 'BASE', isPage: true });
    source.nested = { [entry.elements[0].id]: { $text: 'Edited' } };
    assert.deepEqual(resolveDraft(source).overrides?.texts[entry.elements[0].id], {
        $text: { Original: 'Edited' },
    });
    assert.deepEqual(resolveDraft(source, true).values, {});
    source.address = '/users/7';
    assert.equal(resolveDraft(source).address, '/users/7');
    assert.equal(resolveDraft(source, true).address, '/users/7');
    assert.equal(resolveDraft(source, true).overrides, undefined);
    source.nested = { old: { $text: 'Stale' } };
    assert.throws(() => resolveDraft(source), /changed/);
    assert.equal(resolveDraft(source, true).doc, 'BASE');
    previews.clear();
});
