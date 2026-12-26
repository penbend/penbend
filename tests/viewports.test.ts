import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    add,
    cloneTree,
    commit,
    copy,
    empty,
    forExport,
    history,
    type Layer,
    layerRows,
    linkViews,
    moveInto,
    type Page,
    removeTree,
    setSource,
    setViewport,
    travel,
    unlinkView,
} from '../src/core/model.ts';
import { rebaseDrafts } from '../src/editor/review/rebase.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

function setup(): { page: Page; layer: Layer } {
    const page = empty();
    const layer = add(page, 'vue', 30, 20);
    layer.source = {
        path: 'atlas/src/components/Board.vue',
        vite: 'atlas',
        values: { heading: 'A' },
    };

    return { page, layer };
}

test('three viewports are a single undoable change and avoid overlapping existing layers', () => {
    const { page, layer } = setup();
    const other = add(page, 'rect', 500, 20);
    const currentHistory = history();
    commit(currentHistory, copy(page));
    linkViews(page, layer.id);
    commit(currentHistory, page);
    const views = page.nodes.filter((layer) => !! layer.linked);
    assert.deepEqual(
        views.map((layer) => layer.w),
        [1440, 768, 390],
    );
    assert.ok(layer.x >= other.x + other.w);

    for (const [index, currentLayer] of views.entries()) {
        if (index) {
            assert.ok(currentLayer.x >= views[index - 1].x + views[index - 1].w);
        }
    }

    linkViews(page, layer.id);
    assert.equal(page.nodes.length, 4);
    travel(currentHistory, -1);
    assert.equal(currentHistory.current.nodes.length, 2);
    travel(currentHistory, 1);
    assert.equal(currentHistory.current.nodes.length, 4);
});
test('links survive serialization, keep geometry separate and export one source and one usage', () => {
    const { page, layer } = setup();
    linkViews(page, layer.id);
    const saved = copy(page);
    const phone = saved.nodes[2];
    phone.h = 981;
    setSource(saved, phone, {
        ...phone.source!,
        values: { heading: 'B' },
        nested: { n0: { title: 'Sunrise' } },
    });
    assert.ok(saved.nodes.every((layer) => layer.source?.values.heading === 'B'));
    assert.notEqual(saved.nodes[0].h, 981);
    assert.equal(forExport(saved).nodes.length, 1);
    const code = exportVue(saved);
    assert.equal(code.match(/<ProjectBoard\d+/g)?.length, 1);
    assert.match(code, /heading="&quot;B&quot;"/);
    const fork = cloneTree(saved, phone.id);
    assert.ok(! fork.linked);
    unlinkView(saved, phone);
    setSource(saved, saved.nodes[0], { ...phone.source!, values: { heading: 'C' } });
    assert.equal(saved.nodes[1].source!.values.heading, 'C');
    assert.equal(phone.source!.values.heading, 'B');
    assert.equal(fork.source!.values.heading, 'B');
    removeTree(saved, saved.nodes[1].id);
    assert.ok(! saved.nodes[0].linked);
});
test('nesting a linked view makes it independent and a reviewed edit clears only its linked peers', () => {
    const { page, layer } = setup();
    const before = instrumentEntry('<template><p>Hello</p></template>').entry;
    const after = instrumentEntry('<template><p>World</p></template>').entry;
    const edits = { [before.elements[0].id]: { $text: 'World' } };
    layer.source!.nested = edits;
    linkViews(page, layer.id);
    const fork = page.nodes[2];
    moveInto(page, fork.id, add(page, 'frame', 0, 0).id);
    assert.ok(! fork.linked);
    rebaseDrafts(page, layer.id, edits, before, after);
    assert.ok(page.nodes.filter((layer) => layer.linked).every((layer) => ! layer.source?.nested));
    assert.equal(fork.source!.nested![after.elements[0].id].$text, 'World');
});

test('a text that is only in the design follows its layer to the next revision', () => {
    const { page, layer } = setup();
    const before = instrumentEntry('<template><p>Hello</p><b>{{ now() }}</b></template>').entry;
    const after = instrumentEntry('<template><p>World</p><b>{{ now() }}</b></template>').entry;
    const [was, is] = [before, after].map((entry) => entry.elements[1].id);
    layer.source!.itemLabels = { [was]: 'Noon', [was + '~row_2~/$text.1']: 'Later' };
    rebaseDrafts(page, layer.id, {}, before, after);
    assert.deepEqual(layer.source!.itemLabels, { [is]: 'Noon', [is + '~row_2~/$text.1']: 'Later' });
});

test('switching one draft between a single width and All sizes preserves the source and other pages', () => {
    const { page, layer } = setup();
    const other = add(page, 'vue', 1800, 20);
    other.source = copy(layer.source!);
    const saved = copy(other);
    setViewport(page, layer.id, 390);
    assert.deepEqual([layer.w, layer.h], [390, 844]);
    setViewport(page, layer.id, 'all');
    const views = page.nodes.filter((layer) => layer.linked);
    assert.deepEqual(
        views.map((layer) => layer.w),
        [1440, 768, 390],
    );
    const phone = views[2];
    assert.deepEqual(
        layerRows(page, phone.id).map((layer) => layer.id),
        [phone.id, other.id],
    );
    phone.h = 1180;
    setSource(page, phone, {
        ...phone.source!,
        values: { heading: 'Shared' },
        nested: { a: { title: 'Edited' } },
    });
    const after = copy(page);
    assert.equal(setViewport(after, phone.id, 768), layer.id);
    assert.equal(after.nodes.length, 2);
    assert.equal(after.nodes[0].w, 768);
    assert.equal(after.nodes[0].x, 30);
    assert.deepEqual(after.nodes[0].source, phone.source);
    assert.deepEqual(after.nodes[1], saved);
    setViewport(after, layer.id, 'all');
    assert.deepEqual(
        after.nodes.filter((layer) => layer.linked).map((layer) => [layer.w, layer.h]),
        [
            [1440, 960],
            [768, 1024],
            [390, 1180],
        ],
    );
    assert.equal(forExport(after).nodes.length, 2);
    assert.deepEqual(after.nodes[1], saved);
});
test('custom widths and legacy comparisons survive switching and a fork stays independent', () => {
    const { page, layer } = setup();
    linkViews(page, layer.id);
    const tablet = page.nodes[1];
    tablet.w = 712;
    tablet.y += 40;
    setViewport(page, tablet.id, 390);
    setViewport(page, layer.id, 526);
    assert.equal(layer.w, 526);
    setViewport(page, layer.id, 'all');
    assert.equal(page.nodes[1].w, 712);
    assert.equal(page.nodes[1].y, tablet.y);
    const fork = page.nodes[2];
    unlinkView(page, fork);
    const snapshot = copy(fork);
    setViewport(page, layer.id, 1440);
    setViewport(page, layer.id, 'all');
    assert.deepEqual(fork, snapshot);
    assert.equal(page.nodes.filter((layer) => layer.linked).length, 3);
});
