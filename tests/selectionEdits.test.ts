import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validStyle } from '../src/core/elementStyle.ts';
import {
    absolute,
    add,
    atBreakpoint,
    children,
    copy,
    empty,
    node,
    type Point,
    resizeBox,
} from '../src/core/model.ts';
import {
    copyLayers,
    exportSelection,
    pasteLayers,
    pasteStyle,
    unwrapSelection,
    wrapFlexSelection,
    wrapSelection,
} from '../src/core/selectionEdits.ts';
import { exportReact } from '../src/frameworks/react/export.ts';
import { styleFor } from '../src/frameworks/shared/export.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';

test('selection export preserves nested positions without siblings or duplicate descendants', () => {
    const page = empty();
    const parent = add(page, 'frame', 150, 300);
    const first = add(page, 'frame', 10, 25, parent.id);
    const child = add(page, 'text', 1, 2, first.id);
    child.text = 'Inside';
    const second = add(page, 'frame', 710, 25, parent.id);
    add(page, 'text', 0, 0, parent.id).text = 'Excluded';
    const selected = exportSelection(page, [second.id, child.id, first.id]);

    assert.deepEqual(
        selected.nodes.map((item) => item.id),
        [first.id, child.id, second.id],
    );
    assert.equal(first.parent, parent.id);

    for (const code of [exportReact(selected), exportVue(selected)]) {
        assert.match(code, /Inside/);
        assert.doesNotMatch(code, /Excluded/);
        assert.match(code, /left: 700px/);
    }
});

test('grouping nested siblings keeps document order and world positions at both sizes', () => {
    const page = empty();
    const frame = add(page, 'frame', 100, -50);
    const layer = add(page, 'rect', 40, 70, frame.id);
    const currentLayer = add(page, 'rect', 5, 0, frame.id);
    const c = add(page, 'text', 120, 90, frame.id);
    layer.responsive = { mobile: { x: 80, y: 50 } };

    function locations(): Point[] {
        return [
            absolute(page, layer.id),
            absolute(atBreakpoint(page, 'mobile'), layer.id),
            absolute(page, currentLayer.id),
        ];
    }

    const before = locations();
    const id = wrapSelection(page, [currentLayer.id, layer.id], true)!;
    assert.equal(node(page, id)?.group, true);
    assert.deepEqual(
        children(page, frame.id).map((n) => n.id),
        [id, c.id],
    );
    assert.deepEqual(locations(), before);
    assert.deepEqual(unwrapSelection(page, id), [layer.id, currentLayer.id]);
    assert.deepEqual(locations(), before);
    assert.deepEqual(children(page, frame.id), [layer, currentLayer, c]);
    frame.layout = 'row';
    assert.equal(wrapSelection(page, [layer.id, currentLayer.id], true), undefined);
    assert.equal(wrapSelection(page, [frame.id, c.id], false), undefined);
});

test('cross-canvas paste remaps descendants, preserves token appearance and isolates the clipboard', () => {
    const page = empty();
    const frame = add(page, 'frame', 40, 10);
    const layer = add(page, 'rect', 10, 10, frame.id);
    page.tokens.card = '#123456';
    layer.fill = 'var(--card)';
    layer.responsive = { mobile: { fill: 'var(--accent)' } };
    const clip = copyLayers(page, [frame.id]);
    const snapshot = copy(clip);
    const currentPage = empty();
    currentPage.tokens.accent = '#000000';
    const container = add(currentPage, 'frame', 30, 20);
    const [id] = pasteLayers(currentPage, clip, container.id, { x: -30, y: -20 });
    const [child] = children(currentPage, id);
    assert.notEqual(child.id, layer.id);
    assert.deepEqual(absolute(currentPage, child.id), absolute(page, layer.id));
    assert.equal(child.fill, layer.fill);
    assert.equal(currentPage.tokens.card, '#123456');
    assert.equal(currentPage.tokens.accent, '#000000');
    assert.equal(child.responsive?.mobile?.fill, page.tokens.accent);
    child.fill = '#ffffff';
    assert.deepEqual(clip, snapshot);
    assert.equal(layer.fill, 'var(--card)');
});

test('paste style changes responsive corners without replacing dimensions, content or padding', () => {
    const page = empty();
    const layer = add(page, 'rect', 10, 20);
    layer.corners = [1, 2, 3, 4];
    const currentLayer = add(page, 'frame', 40, 40);
    currentLayer.layout = 'row';
    currentLayer.insets = [12, 16, 24, 32];
    const original = copy(currentLayer);
    pasteStyle(page, [currentLayer.id], layer, page.tokens, 'mobile');
    assert.equal(currentLayer.w, original.w);
    assert.equal(currentLayer.fill, original.fill);
    assert.equal(currentLayer.text, original.text);
    assert.equal(styleFor(page, currentLayer).padding, '12px 16px 24px 32px');
    const mobile = atBreakpoint(page, 'mobile');
    assert.equal(
        styleFor(mobile, node(mobile, currentLayer.id)!)['border-radius'],
        '1px 2px 3px 4px',
    );
    assert.match(exportVue(page), /border-radius: 1px 2px 3px 4px/);
});

test('a copied style has its effects and the colors that they use', () => {
    const page = empty();
    const layer = add(page, 'rect', 10, 20);
    page.tokens.shade = '#00000033';
    page.tokens.accent = '#123456';
    layer.styles = {
        'box-shadow': '0px 2px 6px 0px var(--shade)',
        'background-image': 'linear-gradient(90deg, var(--accent) 0%, #ffffff 100%)',
        'object-fit': 'contain',
    };
    const target = empty();
    target.tokens.accent = '#000000';
    const box = add(target, 'rect', 0, 0);
    const picture = add(target, 'image', 0, 0);
    box.styles = { filter: 'blur(4px)' };
    picture.styles = { 'object-fit': 'fill' };
    pasteStyle(target, [box.id, picture.id], layer, page.tokens, 'base');
    assert.deepEqual(box.styles, {
        'box-shadow': '0px 2px 6px 0px var(--shade)',
        'background-image': 'linear-gradient(90deg, #123456 0%, #ffffff 100%)',
    });
    assert.deepEqual(picture.styles, {
        'object-fit': 'fill',
        'box-shadow': '0px 2px 6px 0px var(--shade)',
    });
    assert.equal(target.tokens.shade, '#00000033');

    const [id] = pasteLayers(empty(), copyLayers(page, [layer.id]), null, { x: 0, y: 0 });
    assert.ok(id);
});

test('linked dimensions also constrain a single edge and centered resizing', () => {
    const otherBox = { x: 30, y: 60, w: 100, h: 50 };
    assert.equal(resizeBox(otherBox, 'e', 40, 0, true).h, 70);
    assert.deepEqual(resizeBox(otherBox, 's', 0, 10, true, true), { x: 10, y: 50, w: 140, h: 70 });
});

test('inline radius and opacity edits accept only supported CSS values', () => {
    for (const value of ['0', '0.74', '1']) {
        assert.ok(validStyle('opacity', value));
    }

    for (const value of ['-1', '1.1', '0.5!important', '0;display:none']) {
        assert.equal(validStyle('opacity', value), false);
    }

    assert.ok(validStyle('border-radius', '0px 10px 12.5px 15px'));

    for (const value of ['-2px', '1px 2px 3px 4px 5px', '4px; color: red']) {
        assert.equal(validStyle('border-radius', value), false);
    }
});

test('flex wraps a vertical selection in visual order and infers the common center', () => {
    const page = empty();
    const frame = add(page, 'frame', 100, 50);
    const bottom = add(page, 'rect', 40, 110, frame.id);
    const top = add(page, 'rect', 20, 30, frame.id);
    Object.assign(bottom, { w: 100, h: 40 });
    Object.assign(top, { w: 140, h: 60 });
    const wrapper = node(page, wrapFlexSelection(page, [bottom.id, top.id])!)!;
    assert.equal(wrapper.parent, frame.id);
    assert.deepEqual([wrapper.x, wrapper.y, wrapper.w, wrapper.h], [20, 30, 140, 120]);
    assert.deepEqual(children(page, wrapper.id), [top, bottom]);
    assert.equal(wrapper.gap, 20);
    assert.equal(styleFor(page, wrapper)['align-items'], 'center');
    assert.match(exportVue(page), /flex-direction: column/);
    assert.equal(wrapFlexSelection(page, [bottom.id, top.id]), undefined);
});

test('resize limits preserve the opposite edge, center and linked ratio', () => {
    const bounds = { x: 100, y: 120, w: 200, h: 100 };
    assert.deepEqual(resizeBox(bounds, 'w', 180, 0, false, false, { minWidth: 120 }), {
        x: 180,
        y: 120,
        w: 120,
        h: 100,
    });
    assert.deepEqual(resizeBox(bounds, 'se', 400, 300, true, true, { maxHeight: 150 }), {
        x: 50,
        y: 95,
        w: 300,
        h: 150,
    });
});
