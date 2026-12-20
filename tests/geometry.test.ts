import assert from 'node:assert/strict';
import { test } from 'node:test';

import { distances, intersects, snap, union } from '../src/core/geometry.ts';
import { resizeBox } from '../src/core/model.ts';

const firstBox = { x: 20, y: 10, w: 120, h: 60 };
test('marquee works backwards, ignores contact, and unions selected bounds', () => {
    const secondBox = { x: -40, y: 20, w: 60, h: 90 };
    assert.deepEqual(union([firstBox, secondBox]), { x: -40, y: 10, w: 180, h: 100 });
    assert.equal(intersects(firstBox, secondBox), false);
    assert.equal(intersects(firstBox, { ...secondBox, x: -39 }), true);
});
test('guides use screen tolerance, match centers and choose nearest edges per axis', () => {
    const otherBox = { x: 143, y: 22, w: 80, h: 40 };
    const { dx: deltaX, dy: deltaY, guides } = snap(otherBox, [firstBox], 1);
    assert.deepEqual([deltaX, deltaY], [-3, -2]);
    assert.deepEqual(
        guides.map((guide) => guide.at),
        [140, 40],
    );
    assert.equal(snap(otherBox, [firstBox], 2).dx, 0);
    assert.equal(snap({ ...otherBox, x: 149 }, [firstBox], 0.5).dx, -9);
    assert.equal(snap(otherBox, [firstBox, { ...firstBox, w: 122 }], 1).dx, -1);
    assert.equal(snap(otherBox, [], 1).guides.length, 0);
});
test('only moving edges snap when resizing', () => {
    const otherBox = { x: 143, y: 12, w: 80, h: 40 };
    assert.equal(snap(otherBox, [firstBox], 1, 'e').guides.length, 0);
    assert.equal(snap(otherBox, [firstBox], 1, 'w').dx, -3);
    assert.deepEqual(resizeBox(firstBox, 'w', 17, 12), { ...firstBox, x: 37, w: 103 });
    assert.deepEqual(resizeBox(firstBox, 'n', 12, 80), { ...firstBox, y: 62, h: 8 });
    assert.deepEqual(resizeBox(firstBox, 'se', 20, 5, true), { ...firstBox, w: 140, h: 70 });
    assert.deepEqual(resizeBox(firstBox, 'nw', -10, 0, true, true), { x: 10, y: 5, w: 140, h: 70 });
});
test('measure gaps, diagonal offsets and parent insets in canvas pixels', () => {
    function sizes(second: typeof firstBox): number[] {
        return distances(firstBox, second).map((guide) => guide.to - guide.from);
    }

    assert.deepEqual(sizes({ ...firstBox, x: 200 }), [60]);
    assert.deepEqual(sizes({ ...firstBox, x: 180, y: 100 }), [40, 30]);
    assert.deepEqual(sizes({ x: 0, y: 0, w: 200, h: 120 }), [20, 60, 10, 50]);
    assert.deepEqual(sizes(firstBox), []);
});

test('snap repeats the nearest visible gap on either side or splits a gap equally', () => {
    function tile(x: number, y = 0, width = 50): { x: number; y: number; w: number; h: number } {
        return { x, y, w: width, h: 40 };
    }

    const after = snap(tile(143), [tile(70), tile(0)], 1);
    assert.equal(after.dx, -3);
    assert.deepEqual(
        after.spacing.map((guide) => [guide.from, guide.to]),
        [
            [50, 70],
            [120, 140],
        ],
    );
    const before = snap(tile(-73), [tile(0), tile(70)], 1);
    assert.equal(before.dx, 3);
    const middle = snap(tile(83, 0, 30), [tile(0), tile(140)], 1);
    assert.equal(middle.dx, -3);
    assert.deepEqual(
        middle.spacing.map((guide) => guide.to - guide.from),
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
    assert.deepEqual([result.dx, result.dy], [-3, -4]);
    assert.deepEqual(
        result.spacing.map((guide) => [guide.vertical, guide.from, guide.to]),
        [
            [true, 40, 60],
            [true, 100, 120],
        ],
    );
    const closer = snap(item, [...peers, { ...item, x: 300, y: 123 }], 1);
    assert.equal(closer.dy, -1);
    assert.equal(closer.spacing.length, 0);
});
