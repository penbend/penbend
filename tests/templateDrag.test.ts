import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dropTarget, type DropTarget } from '../src/editor/canvas/templateDrag.ts';
import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const source = `<template>
    <main>
        <p>One</p>
        <p>Two</p>
        <p>Three</p>
        <section><span>Alpha</span><span>Beta</span></section>
        <div v-if="show">Conditional</div>
        <footer><p>End</p></footer>
    </main>
</template>`;
const entry = instrumentEntry(source).entry;
const [root, one, two, three, section, alpha, beta, conditional, footer, end] = targets(entry);

function rect(
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
): { id: string; x: number; y: number; w: number; h: number } {
    return {
        id,
        x,
        y,
        w: width,
        h: height,
    };
}

const views = [
    rect(root.id, 0, 0, 400, 400),
    rect(one.id, 10, 10, 380, 30),
    rect(two.id, 10, 50, 380, 30),
    rect(three.id, 10, 90, 380, 30),
    rect(section.id, 10, 130, 380, 100),
    rect(alpha.id, 20, 155, 140, 50),
    rect(beta.id, 180, 155, 140, 50),
    rect(conditional.id, 10, 240, 380, 30),
    rect(footer.id, 10, 280, 380, 100),
    rect(end.id, 20, 310, 360, 40),
];

function drop(id: string, x: number, y: number): DropTarget | undefined {
    return dropTarget(entry, views, id, { x, y });
}

test('vertical drop reorders multiple siblings and keeps draft styles with their site', () => {
    const target = drop(one.id, 150, 115)!;
    assert.equal(target.placement, 'after');
    assert.deepEqual(target.marker, { x: 10, y: 120, w: 380, h: 0 });
    const draft = restructure(source, target.steps).entry;
    assert.deepEqual(
        targets(draft)
            .slice(1, 4)
            .map((site) => site.id),
        [two.id, three.id, one.id],
    );
    assert.match(
        patchEntry(draft, { [one.id]: { color: '#123456' } }).code,
        /<p style="color: #123456;">One/,
    );
    assert.equal(drop(three.id, 120, 14)?.placement, 'before');
});
test('a drop names its target as the layer tree does', () => {
    const named = views.map((view) =>
        view.id === section.id ? { ...view, title: 'cards' } : view,
    );
    const target = dropTarget(entry, named, one.id, { x: 200, y: 215 });
    assert.equal(target?.id, section.id);
    assert.equal(target?.name, 'cards');
    assert.equal(drop(one.id, 200, 215)?.name, 'section');
});
test('horizontal drop uses the left and right edges of a row and ignores unchanged order', () => {
    const left = drop(beta.id, 21, 175)!;
    assert.deepEqual(left.marker, { x: 20, y: 155, w: 0, h: 50 });
    assert.match(restructure(source, left.steps).entry.source, /<span>Beta<\/span><span>Alpha/);
    assert.equal(drop(alpha.id, 315, 175)?.placement, 'after');
    assert.equal(drop(alpha.id, 181, 175), undefined);
});
test('drop inside a container or at a specific position within another parent', () => {
    const inside = drop(one.id, 355, 180)!;
    assert.equal(inside.placement, 'inside');
    assert.equal(inside.id, section.id);
    assert.match(
        restructure(source, inside.steps).entry.source,
        /<span>Beta<\/span><p>One<\/p><\/section>/,
    );
    const before = drop(one.id, 21, 170)!;
    assert.match(restructure(source, before.steps).entry.source, /<section><p>One<\/p><span>Alpha/);
    const edge = drop(one.id, 230, 226)!;
    assert.equal(edge.placement, 'after');
    assert.equal(edge.id, section.id);
    assert.match(restructure(source, edge.steps).entry.source, /<\/section>\s*<p>One/);
});
test('invalid targets, self, cycles, conditional boundaries and empty space produce no action', () => {
    for (const [id, x, y] of [
        [one.id, 60, 15],
        [section.id, 100, 170],
        [one.id, 440, 440],
        [root.id, 350, 180],
        [conditional.id, 100, 12],
        [one.id, 45, 245],
        [one.id, 180, 282],
        [two.id, 150, 38],
    ] as const) {
        assert.equal(drop(id, x, y), undefined);
    }
});
test('the gap between adjacent items is a slot in rows and columns', () => {
    const vertical = drop(one.id, 110, 85)!;
    assert.equal(vertical.placement, 'after');
    assert.equal(vertical.id, two.id);
    assert.deepEqual(vertical.marker, { x: 10, y: 85, w: 380, h: 0 });
    const row = drop(one.id, 170, 170)!;
    assert.deepEqual(row.marker, { x: 170, y: 155, w: 0, h: 50 });
    assert.match(
        restructure(source, row.steps).entry.source,
        /<span>Alpha<\/span><p>One<\/p><span>Beta/,
    );
    assert.equal(drop(two.id, 120, 85), undefined);
});
test('reversed rows map visual edges back to the correct source order', () => {
    const reversed = views.map((value) => {
        if (value.id === alpha.id) {
            return { ...value, x: 180 };
        }

        if (value.id === beta.id) {
            return { ...value, x: 20 };
        }

        return value;
    });
    const target = dropTarget(entry, reversed, beta.id, { x: 315, y: 160 })!;
    assert.equal(target.placement, 'before');
    assert.deepEqual(target.marker, { x: 320, y: 155, w: 0, h: 50 });
});

test('a hidden neighbor has no place, so it does not reverse the drop', () => {
    const hidden = views.map((view) => (view.id === beta.id ? rect(beta.id, 0, 0, 0, 0) : view));
    assert.equal(dropTarget(entry, hidden, one.id, { x: 90, y: 200 })?.placement, 'after');
});

test('a drawn frame gets a placement without inventing a component path or mutating a template', () => {
    for (const [x, y] of [
        [15, 11],
        [210, 205],
        [160, 180],
        [205, 118],
    ]) {
        const saved = dropTarget(entry, views, { path: 'src/components/Card.vue' }, { x, y })!;
        assert.ok(saved);
        const frame = dropTarget(entry, views, { frame: true }, { x, y });
        assert.deepEqual(frame, { ...saved, steps: [] });
    }
});
