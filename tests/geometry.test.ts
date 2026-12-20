import assert from 'node:assert/strict';
import { test } from 'node:test';

import { distances, intersects, snap, union } from '../resources/ts/playground/geometry.ts';
import { resizeBox } from '../resources/ts/playground/model.ts';

const a = { x: 20, y: 10, w: 120, h: 60 };
test('marquee works backwards, ignores contact, and unions selected bounds', () => {
    const b = { x: - 40, y: 20, w: 60, h: 90 };
    assert.deepEqual(union([a, b]), { x: - 40, y: 10, w: 180, h: 100 });
    assert.equal(intersects(a, b), false);
    assert.equal(intersects(a, { ...b, x: - 39 }), true);
});
test('guides use screen tolerance, match centers and choose nearest edges per axis', () => {
    const b = { x: 143, y: 22, w: 80, h: 40 };
    const { dx, dy, guides } = snap(b, [a], 1);
    assert.deepEqual([dx, dy], [- 3, - 2]);
    assert.deepEqual(
        guides.map((g) => g.at),
        [140, 40],
    );
    assert.equal(snap(b, [a], 2).dx, 0);
    assert.equal(snap({ ...b, x: 149 }, [a], 0.5).dx, - 9);
    assert.equal(snap(b, [a, { ...a, w: 122 }], 1).dx, - 1);
    assert.equal(snap(b, [], 1).guides.length, 0);
});
test('only moving edges snap when resizing', () => {
    const b = { x: 143, y: 12, w: 80, h: 40 };
    assert.equal(snap(b, [a], 1, 'e').guides.length, 0);
    assert.equal(snap(b, [a], 1, 'w').dx, - 3);
    assert.deepEqual(resizeBox(a, 'w', 17, 12), { ...a, x: 37, w: 103 });
    assert.deepEqual(resizeBox(a, 'n', 12, 80), { ...a, y: 62, h: 8 });
    assert.deepEqual(resizeBox(a, 'se', 20, 5, true), { ...a, w: 140, h: 70 });
    assert.deepEqual(resizeBox(a, 'nw', - 10, 0, true, true), { x: 10, y: 5, w: 140, h: 70 });
});
test('measure gaps, diagonal offsets and parent insets in canvas pixels', () => {
    const sizes = (b: typeof a) => distances(a, b).map((g) => g.to - g.from);
    assert.deepEqual(sizes({ ...a, x: 200 }), [60]);
    assert.deepEqual(sizes({ ...a, x: 180, y: 100 }), [40, 30]);
    assert.deepEqual(sizes({ x: 0, y: 0, w: 200, h: 120 }), [20, 60, 10, 50]);
    assert.deepEqual(sizes(a), []);
});

test('snap repeats the nearest visible gap on either side or splits a gap equally', () => {
    const tile = (x: number, y = 0, w = 50) => ({ x, y, w, h: 40 });
    const after = snap(tile(143), [tile(70), tile(0)], 1);
    assert.equal(after.dx, - 3);
    assert.deepEqual(
        after.spacing.map((g) => [g.from, g.to]),
        [
            [50, 70],
            [120, 140],
        ],
    );
    const before = snap(tile(- 73), [tile(0), tile(70)], 1);
    assert.equal(before.dx, 3);
    const middle = snap(tile(83, 0, 30), [tile(0), tile(140)], 1);
    assert.equal(middle.dx, - 3);
    assert.deepEqual(
        middle.spacing.map((g) => g.to - g.from),
        [30, 30],
    );
    assert.equal(snap(tile(143), [tile(70), tile(0)], 2).spacing.length, 0);
    assert.equal(snap(tile(143), [tile(70), tile(0)], 1, 'w').spacing.length, 0);
    assert.equal(snap(tile(143), [tile(70), tile(0, 200)], 1).spacing.length, 0);
});
test('vertical spacing coexists with horizontal center snapping and yields to a closer edge', () => {
    const peers = [
        { x: 0, y: 0, w: 60, h: 40 },
        { x: 0, y: 60, w: 60, h: 40 },
    ];
    const item = { x: 13, y: 124, w: 40, h: 30 };
    const result = snap(item, peers, 1);
    assert.deepEqual([result.dx, result.dy], [- 3, - 4]);
    assert.deepEqual(
        result.spacing.map((g) => [g.vertical, g.from, g.to]),
        [
            [true, 40, 60],
            [true, 100, 120],
        ],
    );
    const closer = snap(item, [...peers, { ...item, x: 300, y: 123 }], 1);
    assert.equal(closer.dy, - 1);
    assert.equal(closer.spacing.length, 0);
});
