import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';

import {
    absolute,
    add,
    cloneTree,
    commit,
    descendants,
    drawBox,
    empty,
    frameAt,
    history,
    moveInto,
    ordered,
    removeTree,
    reorder,
    resizeBox,
    travel,
} from '../src/core/model.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';

test('the legacy Vue card can still be copied beside an export without editor imports', () => {
    const file = new URL('../src/editor/canvas/LegacyCard.vue', import.meta.url);
    const { descriptor, errors } = parse(readFileSync(file, 'utf8'));
    assert.deepEqual(errors, []);
    const script = compileScript(descriptor, { id: 'legacy-card', inlineTemplate: true });
    assert.doesNotMatch(script.content, /from ['"]\./);
});

test('legacy card defaults stay on cards', () => {
    const page = empty();

    for (const kind of ['rect', 'text', 'frame', 'vue'] as const) {
        assert.equal('country' in add(page, kind, 0, 0), false);
    }

    assert.equal(add(page, 'card', 0, 0).country, 'Italy');
});

test('a standalone frame exports only its own layers and exposes safe editable text props', () => {
    const page = empty();
    const frame = add(page, 'frame', 120, 140);
    const first = add(page, 'text', 16, 16, frame.id);
    first.name = 'Hero title';
    first.text = 'Nordic </script><script>void 0</script>';
    const second = add(page, 'text', 16, 56, frame.id);
    second.name = 'Hero title';
    second.text = 'Subheading';
    add(page, 'text', 1120, 56).text = 'Not part of this frame';
    const out = exportVue(page, frame.id);
    assert.doesNotMatch(out, /Not part|left: 120px|<script>void/);
    assert.match(out, /heroTitle\?: string/);
    assert.match(out, /heroTitle2\?: string/);
    assert.match(out, /v-text="props.heroTitle"/);
    const { descriptor, errors } = parse(out);
    assert.deepEqual(errors, []);
    assert.ok(
        compileScript(descriptor, { id: 'hero', inlineTemplate: true }).content.includes(
            'Subheading',
        ),
    );
});

test('drawing in reverse, constrained drawing and corner resizing preserve the anchored point', () => {
    assert.deepEqual(drawBox(100, 50, 45, 20, false), { x: 45, y: 20, w: 55, h: 30 });
    assert.deepEqual(drawBox(100, 50, 45, 20, true), { x: 45, y: -5, w: 55, h: 55 });
    assert.deepEqual(resizeBox({ x: 10, y: 15, w: 100, h: 50 }, 'nw', 150, 10), {
        x: 102,
        y: 25,
        w: 8,
        h: 40,
    });
});
test('nested frames respect local coordinates, preserve world position and forbid cycles', () => {
    const page = empty();
    const layer = add(page, 'frame', 50, 100);
    const currentLayer = add(page, 'frame', 20, 30, layer.id);
    const c = add(page, 'text', 80, 160);
    assert.equal(frameAt(page, 90, 165), currentLayer.id);
    moveInto(page, c.id, currentLayer.id);
    assert.deepEqual([c.x, c.y], [10, 30]);
    assert.deepEqual(absolute(page, c.id), { x: 80, y: 160 });
    moveInto(page, layer.id, currentLayer.id);
    assert.equal(layer.parent, null);
    assert.equal(frameAt(page, 100, 170, layer.id), null);
    moveInto(page, c.id, null);
    assert.deepEqual([c.x, c.y], [80, 160]);
});
test('copy and delete a whole subtree without disturbing its original', () => {
    const page = empty();
    const layer = add(page, 'frame', 0, 0);
    const currentLayer = add(page, 'frame', 10, 10, layer.id);
    add(page, 'rect', 3, 4, currentLayer.id);
    const copy = cloneTree(page, layer.id);
    assert.equal(descendants(page, copy.id).length, 2);
    assert.equal(new Set(page.nodes.map((n) => n.id)).size, 6);
    removeTree(page, currentLayer.id);
    assert.deepEqual(
        ordered(page).map((n) => n.name),
        ['Frame', 'Frame copy', 'Frame', 'Rectangle'],
    );
});
test('stack layout has deterministic padding, gap and ordering', () => {
    const page = empty();
    const layer = add(page, 'frame', 32, 40);
    layer.layout = 'row';
    layer.padding = 10;
    layer.gap = 12;
    const currentLayer = add(page, 'rect', 0, 0, layer.id);
    currentLayer.w = 54;
    const c = add(page, 'text', 0, 0, layer.id);
    assert.deepEqual(absolute(page, c.id), { x: 108, y: 50 });
    reorder(page, c.id, -1);
    assert.deepEqual(absolute(page, c.id), { x: 42, y: 50 });
});
test('history survives reload and branches after undo', () => {
    const currentHistory = history();
    const page = empty();
    add(page, 'circle', 2, 3);
    commit(currentHistory, page);
    const saved = JSON.parse(JSON.stringify(currentHistory));
    travel(saved, -1);
    assert.equal(saved.current.nodes.length, 0);
    travel(saved, 1);
    assert.equal(saved.current.nodes[0].kind, 'circle');
    travel(saved, -1);
    commit(saved, empty());
    assert.equal(saved.future.length, 1);
    commit(saved, page);
    assert.equal(saved.future.length, 0);
});
test('Vue export compiles, escapes user text and keeps hierarchy, tokens and real component imports', () => {
    const currentPage = empty();
    const layer = add(currentPage, 'frame', 450, 220);
    layer.layout = 'column';
    const currentLayer = add(currentPage, 'text', 0, 0, layer.id);
    currentLayer.text = '{{ danger() }} <script>" & </template>\nHello';
    add(currentPage, 'card', 50, 130, layer.id);
    const source = exportVue(currentPage);
    const { descriptor, errors } = parse(source);
    assert.deepEqual(errors, []);
    assert.match(source, /import PlaceCard from/);
    assert.match(source, /flex-direction: column/);
    assert.match(source, /var\(--ink\)/);
    assert.doesNotMatch(source, /left: 450px/);
    const result = compileTemplate({
        source: descriptor.template!.content,
        id: 'page',
        filename: 'Page.vue',
    });
    assert.deepEqual(result.errors, []);
    assert.doesNotMatch(result.code, /_ctx.danger/);
    assert.match(result.code, /danger/);
});
