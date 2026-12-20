import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alternatives, explore, resolveDraft } from '../resources/ts/playground/explore.ts';
import { add, copy, empty, linkViews, setSource } from '../resources/ts/playground/model.ts';
import { instrumentEntry } from '../resources/ts/preview/instrument.ts';
import { activate, previews } from '../resources/ts/preview/session.ts';
function setup() {
    const page = empty(),
        first = add(page, 'vue', 60, 50);
    first.name = 'Board';
    first.source = { vite: 'alpha', path: 'atlas/src/Board.vue', values: { title: 'Original' } };
    const other = add(page, 'vue', 60, 1200);
    other.source = { ...first.source, vite: 'different' };
    linkViews(page, first.id);
    const phone = page.nodes.at(- 1)!;
    return { page, phone, first };
}
test('a named exploration keeps the selected size and its own overrides after reload', () => {
    const { page, phone, first } = setup();
    const view = explore(page, phone.id, '  Evening  ');
    assert.equal(view.name, 'Evening');
    assert.equal(view.w, 390);
    assert.ok(! view.linked);
    assert.ok(view.x >= phone.x + phone.w);
    assert.throws(() => explore(page, phone.id, 'evening'));
    assert.throws(() => explore(page, phone.id, '  '));
    setSource(page, phone, { ...phone.source!, values: { title: 'Updated' } });
    const restored = copy(page);
    const items = alternatives(restored, phone);
    assert.deepEqual(
        items.map((n) => n.name),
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
    assert.equal(resolveDraft(source).overrides?.texts[entry.elements[0].id], 'Edited');
    assert.deepEqual(resolveDraft(source, true).values, {});
    assert.equal(resolveDraft(source, true).overrides, undefined);
    source.nested = { old: { $text: 'Stale' } };
    assert.throws(() => resolveDraft(source), /changed/);
    assert.equal(resolveDraft(source, true).doc, 'BASE');
    previews.clear();
});
