import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc';

import { exportVue } from '../resources/ts/playground/export.ts';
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
} from '../resources/ts/playground/model.ts';

test('a standalone frame exports only its own layers and exposes safe editable text props', () => {
    const d = empty();
    const frame = add(d, 'frame', 120, 140);
    const first = add(d, 'text', 16, 16, frame.id);
    first.name = 'Hero title';
    first.text = 'Nordic </script><script>void 0</script>';
    const second = add(d, 'text', 16, 56, frame.id);
    second.name = 'Hero title';
    second.text = 'Subheading';
    add(d, 'text', 1120, 56).text = 'Not part of this frame';
    const out = exportVue(d, frame.id);
    assert.doesNotMatch(out, /Not part|left: 120px|<script>void/);
    assert.match(out, /heroTitle\?: string/);
    assert.match(out, /heroTitle2\?: string/);
    assert.match(out, /v-text="props.heroTitle"/);
    const { descriptor, errors } = parse(out);
    assert.deepEqual(errors, []);
    assert.ok(
        compileScript(descriptor, { id: 'hero', inlineTemplate: true }).content.includes('Subheading'),
    );
});

test('drawing in reverse, constrained drawing and corner resizing preserve the anchored point', () => {
    assert.deepEqual(drawBox(100, 50, 45, 20, false), { x: 45, y: 20, w: 55, h: 30 });
    assert.deepEqual(drawBox(100, 50, 45, 20, true), { x: 45, y: - 5, w: 55, h: 55 });
    assert.deepEqual(resizeBox({ x: 10, y: 15, w: 100, h: 50 }, 'nw', 150, 10), {
        x: 102,
        y: 25,
        w: 8,
        h: 40,
    });
});
test('nested frames respect local coordinates, preserve world position and forbid cycles', () => {
    const doc = empty();
    const a = add(doc, 'frame', 50, 100);
    const b = add(doc, 'frame', 20, 30, a.id);
    const c = add(doc, 'text', 80, 160);
    assert.equal(frameAt(doc, 90, 165), b.id);
    moveInto(doc, c.id, b.id);
    assert.deepEqual([c.x, c.y], [10, 30]);
    assert.deepEqual(absolute(doc, c.id), { x: 80, y: 160 });
    moveInto(doc, a.id, b.id);
    assert.equal(a.parent, null);
    assert.equal(frameAt(doc, 100, 170, a.id), null);
    moveInto(doc, c.id, null);
    assert.deepEqual([c.x, c.y], [80, 160]);
});
test('copy and delete a whole subtree without disturbing its original', () => {
    const d = empty();
    const a = add(d, 'frame', 0, 0);
    const b = add(d, 'frame', 10, 10, a.id);
    add(d, 'rect', 3, 4, b.id);
    const copy = cloneTree(d, a.id);
    assert.equal(descendants(d, copy.id).length, 2);
    assert.equal(new Set(d.nodes.map((n) => n.id)).size, 6);
    removeTree(d, b.id);
    assert.deepEqual(
        ordered(d).map((n) => n.name),
        ['Frame', 'Frame copy', 'Frame', 'Rectangle'],
    );
});
test('stack layout has deterministic padding, gap and ordering', () => {
    const d = empty();
    const a = add(d, 'frame', 32, 40);
    a.layout = 'row';
    a.padding = 10;
    a.gap = 12;
    const b = add(d, 'rect', 0, 0, a.id);
    b.w = 54;
    const c = add(d, 'text', 0, 0, a.id);
    assert.deepEqual(absolute(d, c.id), { x: 108, y: 50 });
    reorder(d, c.id, - 1);
    assert.deepEqual(absolute(d, c.id), { x: 42, y: 50 });
});
test('history survives reload and branches after undo', () => {
    const h = history();
    const d = empty();
    add(d, 'circle', 2, 3);
    commit(h, d);
    const saved = JSON.parse(JSON.stringify(h));
    travel(saved, - 1);
    assert.equal(saved.current.nodes.length, 0);
    travel(saved, 1);
    assert.equal(saved.current.nodes[0].kind, 'circle');
    travel(saved, - 1);
    commit(saved, empty());
    assert.equal(saved.future.length, 1);
    commit(saved, d);
    assert.equal(saved.future.length, 0);
});
test('Vue export compiles, escapes user text and keeps hierarchy, tokens and real component imports', () => {
    const d = empty();
    const a = add(d, 'frame', 450, 220);
    a.layout = 'column';
    const t = add(d, 'text', 0, 0, a.id);
    t.text = '{{ danger() }} <script>" & </template>\nHello';
    add(d, 'card', 50, 130, a.id);
    const source = exportVue(d);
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
