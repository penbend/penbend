import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    adjustedValue,
    flowSlot,
    insertAtSlot,
    spacingPatch,
} from '../resources/ts/playground/directLayout.ts';
import { exportVue, styleFor } from '../resources/ts/playground/export.ts';
import { add, children, empty, ordered } from '../resources/ts/playground/model.ts';

const frame = { x: 10, y: 15, w: 420, h: 210 };
const cells = [0, 1, 2].map((i) => ({ id: String(i), x: 30 + i * 110, y: 35, w: 90, h: 70 }));
test('row and column guides use actual measured edges and skip the dragged child', () => {
    const row = flowSlot(frame, cells, 'row', '0', { x: 200, y: 40 });
    assert.equal(row.before, '2');
    assert.equal(row.marker.x, 240);
    assert.equal(row.marker.y, 35);
    assert.equal(row.marker.h, 70);
    const stack = cells.map((c) => ({ ...c, x: c.y, y: c.x, w: c.h, h: c.w }));
    const bottom = flowSlot(frame, stack, 'column', '0', { x: 40, y: 321 });
    assert.equal(bottom.before, undefined);
    assert.equal(bottom.marker.y, 340);
    assert.equal(flowSlot(frame, cells, 'row', '1', { x: 30, y: 0 }).before, '0');
});
test('reordering moves one sibling and preserves its subtree and unrelated layers', () => {
    const d = empty();
    const f = add(d, 'frame', 0, 0),
        a = add(d, 'frame', 0, 0, f.id),
        other = add(d, 'rect', 0, 0),
        child = add(d, 'text', 0, 0, a.id),
        b = add(d, 'rect', 0, 0, f.id),
        c = add(d, 'circle', 0, 0, f.id);
    const ids = () => children(d, f.id).map((n) => n.id);
    insertAtSlot(d, a.id, c.id);
    assert.deepEqual(ids(), [b.id, a.id, c.id]);
    assert.ok(d.nodes.indexOf(a) < d.nodes.indexOf(child));
    assert.deepEqual(
        ordered(d).map((n) => n.id),
        [f.id, b.id, a.id, child.id, c.id, other.id],
    );
    insertAtSlot(d, a.id);
    assert.deepEqual(ids(), [b.id, c.id, a.id]);
    const snapshot = JSON.stringify(d);
    insertAtSlot(d, a.id);
    assert.equal(JSON.stringify(d), snapshot);
});
test('direct handles use canvas units, reverse opposite padding edges, and bound radii', () => {
    assert.equal(adjustedValue('left', 16, 10, 7, 0.5, frame), 36);
    assert.equal(adjustedValue('bottom', 16, 10, 20, 1, frame), 0);
    assert.equal(adjustedValue('gap-y', 12, 20, 14, 2, frame), 19);
    assert.equal(adjustedValue('radius', 0, 250, 250, 1, frame), 105);
});

test('multi-line placement uses both coordinates, including when a grid item spans rows', () => {
    const second = cells.map((c) => ({ ...c, id: 'second' + c.id, y: c.y + 82 }));
    const wrapped = [...cells, ...second];
    assert.equal(flowSlot(frame, wrapped, 'row', '0', { x: 155, y: 130 }).before, 'second1');
    assert.equal(flowSlot(frame, wrapped, 'row', '0', { x: 331, y: 50 }).before, 'second0');
    const grid = [{ ...cells[0], h: 152 }, cells[1], second[1]];
    assert.equal(flowSlot(frame, grid, 'grid', '1', { x: 135, y: 147 }).before, 'second1');
    assert.equal(flowSlot(frame, grid, 'grid', '1', { x: 228, y: 147 }).before, undefined);
});
test('grid gaps and modified inset drags keep unrelated edges intact', () => {
    const n = add(empty(), 'frame', 0, 0);
    Object.assign(n, { layout: 'grid', gap: 12, padding: 16 });
    assert.deepEqual(spacingPatch(n, 'gap-x', 36, false, false), { gap: 36, rowGap: 12 });
    assert.deepEqual(spacingPatch(n, 'gap-y', 32, false, false), { rowGap: 32 });
    assert.deepEqual(spacingPatch(n, 'left', 28, true, false), { insets: [16, 16, 16, 28] });
    assert.deepEqual(spacingPatch(n, 'top', 8, false, true), { insets: [8, 16, 8, 16] });
    assert.equal(n.insets, undefined);
});
test('a Fill control contributes its size while the parent hugs and fills the exported wrapper', () => {
    const page = empty();
    const frame = add(page, 'frame', 0, 0);
    const button = add(page, 'vue', 0, 0, frame.id);
    button.source = { path: 'atlas/src/components/Button.vue', values: {} };
    Object.assign(frame, { layout: 'row', widthMode: 'hug', heightMode: 'hug' });
    Object.assign(button, { w: 102, h: 38, widthMode: 'fill', heightMode: 'fill' });
    for (const layout of ['row', 'column', 'grid'] as const) {
        frame.layout = layout;
        const style = styleFor(page, button);
        assert.equal(style['min-width'], '102px');
        assert.equal(style['min-height'], '38px');
    }
    assert.ok(
        exportVue(page).includes('.' + button.id + ' > :only-child {\n  width: 100%;\n  height: 100%;'),
    );
});
