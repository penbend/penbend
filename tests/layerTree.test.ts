import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exportVue } from '../resources/ts/playground/export.ts';
import { editRow, moveRows } from '../resources/ts/playground/layerActions.ts';
import {
    add,
    blockedLayer,
    children,
    cloneTree,
    copy,
    empty,
    frameAt,
    linkViews,
} from '../resources/ts/playground/model.ts';

test('moving siblings into a frame retains their order and visual spacing and prevents cycles', () => {
    const page = empty();
    const frame = add(page, 'frame', 100, 200);
    const inner = add(page, 'frame', 0, 0, frame.id);
    const a = add(page, 'rect', 150, 240);
    const b = add(page, 'text', 170, 260);
    assert.ok(moveRows(page, [b.id, a.id], { parent: frame.id, before: inner.id }));
    assert.deepEqual(children(page, frame.id), [a, b, inner]);
    assert.deepEqual([a.x, a.y, b.x, b.y], [50, 40, 70, 60]);
    const snapshot = copy(page);
    assert.equal(moveRows(page, [frame.id], { parent: inner.id }), false);
    assert.deepEqual(page, snapshot);
    assert.ok(moveRows(page, [a.id], { parent: null }));
    assert.deepEqual([a.x, a.y], [150, 240]);
});
test('locking and hiding are inherited without changing individual children', () => {
    const page = empty(),
        frame = add(page, 'frame', 0, 0),
        inner = add(page, 'frame', 0, 0, frame.id);
    editRow(page, inner.id, 'hidden');
    editRow(page, frame.id, 'locked');
    assert.ok(blockedLayer(page, inner.id));
    assert.equal(frameAt(page, 20, 20), null);
    assert.equal(editRow(page, inner.id, 'name', 'oops'), false);
    assert.equal(moveRows(page, [inner.id], { parent: null }), false);
    editRow(page, frame.id, 'locked');
    assert.equal(frameAt(page, 20, 20), frame.id);
    assert.equal(inner.hidden, true);
});
test('linked previews stay together when renamed, hidden and reordered', () => {
    const page = empty(),
        board = add(page, 'vue', 0, 0),
        frame = add(page, 'frame', 400, 0);
    board.source = { path: 'Board.vue', values: {} };
    linkViews(page, board.id);
    editRow(page, board.id, 'name', '  Schedule  ');
    editRow(page, board.id, 'hidden');
    const views = page.nodes.filter((n) => !! n.linked);
    assert.equal(views.length, 3);
    assert.ok(views.every((n) => n.name === 'Schedule' && n.hidden));
    editRow(page, board.id, 'hidden');
    assert.equal(moveRows(page, [board.id], { parent: frame.id }), false);
    assert.ok(moveRows(page, [board.id], { parent: null }));
    assert.deepEqual(page.nodes, [frame, ...views]);
});

test('editor visibility and locking leave component exports unchanged', () => {
    const page = empty(),
        frame = add(page, 'frame', 0, 0),
        text = add(page, 'text', 23, 30, frame.id);
    const source = exportVue(page, frame.id);
    editRow(page, text.id, 'hidden');
    editRow(page, frame.id, 'locked');
    assert.equal(exportVue(page, frame.id), source);
});
test('moving at a breakpoint uses measured layout and preserves relative overrides', () => {
    const page = empty(),
        first = add(page, 'frame', 100, 100),
        second = add(page, 'frame', 200, 200);
    const child = add(page, 'rect', 130, 120, first.id);
    child.responsive = { mobile: { x: 150, y: 160, w: 70 }, tablet: { x: 140 } };
    const measure = (id: string) => (id === child.id ? { x: 250, y: 260, w: 70, h: 90 } : undefined);
    assert.ok(moveRows(page, [child.id], { parent: second.id }, measure, 'mobile'));
    assert.deepEqual([child.x, child.y], [30, 20]);
    assert.deepEqual(child.responsive, { mobile: { x: 50, y: 60, w: 70 }, tablet: { x: 40 } });
    assert.ok(moveRows(page, [child.id], { parent: null }, measure, 'mobile'));
    assert.deepEqual([child.x, child.y], [250, 260]);
    assert.deepEqual(child.responsive.mobile, { w: 70 });
});

test('slot children keep their subtree, placement and instance identity through moves and copies', () => {
    const page = empty();
    const owner = add(page, 'vue', 0, 0);
    owner.source = { path: 'Button.vue', values: {}, slots: { default: 'Save' } };
    const icon = add(page, 'frame', 180, 0);
    const dot = add(page, 'circle', 0, 0, icon.id);
    const badge = add(page, 'rect', 300, 0);
    const dest = { parent: owner.id, slotName: 'default' };
    assert.equal(moveRows(page, [icon.id], { parent: owner.id }), false);
    assert.equal(moveRows(page, [icon.id], { ...dest, slotName: '__proto__' }), false);
    assert.ok(moveRows(page, [badge.id], dest));
    assert.ok(moveRows(page, [icon.id], { ...dest, beforeText: true }));
    assert.equal(moveRows(page, [owner.id], { parent: icon.id }), false);
    const code = exportVue(page);
    const slot = code.slice(code.indexOf('<template #default>'), code.indexOf('</template>'));
    assert.ok(slot.indexOf(dot.id) > 0 && slot.indexOf(dot.id) < slot.indexOf('Save'));
    assert.ok(slot.indexOf(badge.id) > slot.indexOf('Save'));
    const second = cloneTree(page, owner.id);
    const clone = children(page, second.id).find((n) => n.beforeText)!;
    assert.equal(clone.slotName, 'default');
    assert.notEqual(clone.id, icon.id);
    assert.equal(children(page, clone.id).length, 1);
    assert.ok(moveRows(page, [icon.id], { parent: null }));
    assert.equal(icon.slotName, undefined);
    assert.equal(icon.beforeText, undefined);
    assert.equal(dot.parent, icon.id);
    assert.equal(children(page, owner.id).length, 1);
    assert.equal(children(page, second.id).length, 2);
});
