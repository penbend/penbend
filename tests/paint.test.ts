import assert from 'node:assert/strict';
import { test } from 'node:test';

import { computedColor, validStyle } from '../src/core/elementStyle.ts';
import { ratioOf, readPosition, sameRatio } from '../src/core/imageSize.ts';
import { layerPatch, layerStyle } from '../src/core/layerStyle.ts';
import { add, empty, type Layer, type Page } from '../src/core/model.ts';
import {
    readFilters,
    readGradient,
    readShadows,
    writeFilters,
    writeGradient,
    writeShadows,
} from '../src/core/paint.ts';
import { imageTag, styleFor } from '../src/frameworks/shared/export.ts';

const drop = { inset: false, x: 0, y: 2, blur: 3, spread: 0, color: '#00000033' };

test('a shadow from the code and from the browser has the same fields', () => {
    assert.deepEqual(readShadows('0 2px 3px #00000033'), [drop]);
    assert.deepEqual(readShadows('rgba(0, 0, 0, 0.2) 0px 2px 3px 0px'), [drop]);
    assert.deepEqual(readShadows('inset 0 2px 3px 0 #00000033'), [{ ...drop, inset: true }]);
    assert.deepEqual(readShadows('rgba(0, 0, 0, 0.2) 0px 2px 3px 0px inset'), [
        { ...drop, inset: true },
    ]);
    assert.deepEqual(readShadows('0 2px 3px var(--ink), inset 0 1px 0 #fff'), [
        { ...drop, color: 'var(--ink)' },
        { inset: true, x: 0, y: 1, blur: 0, spread: 0, color: '#ffffff' },
    ]);
});

test('the empty shadows of Tailwind are not in the list', () => {
    assert.deepEqual(readShadows('none'), []);
    assert.deepEqual(
        readShadows('rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.2) 0px 2px 3px 0px'),
        [drop],
    );
});

test('a shadow with another unit stays as it is', () => {
    assert.equal(readShadows('0 1em 3px #000'), undefined);
    assert.equal(readShadows('0 1px 3px url(x)'), undefined);
});

test('shadows go back to valid CSS', () => {
    const css = writeShadows([drop, { ...drop, inset: true, y: -1, spread: 4 }]);
    assert.equal(css, '0px 2px 3px 0px #00000033, inset 0px -1px 3px 4px #00000033');
    assert.ok(validStyle('box-shadow', css));
    assert.equal(writeShadows([]), 'none');
});

test('filters have an amount in the unit of the field', () => {
    assert.deepEqual(readFilters('blur(4px) brightness(1.2) hue-rotate(90deg)'), [
        { name: 'blur', amount: 4 },
        { name: 'brightness', amount: 120 },
        { name: 'hue-rotate', amount: 90 },
    ]);
    assert.deepEqual(readFilters('none'), []);
    assert.equal(readFilters('url(#noise)'), undefined);
    const css = writeFilters([
        { name: 'blur', amount: 4 },
        { name: 'grayscale', amount: 100 },
    ]);
    assert.equal(css, 'blur(4px) grayscale(100%)');
    assert.ok(validStyle('filter', css));
});

test('a gradient keeps its type, angle and colors', () => {
    const gradient = {
        kind: 'linear' as const,
        angle: 90,
        stops: [
            { color: '#d0d0d0', at: 20 },
            { color: '#a4a4a480', at: 100 },
        ],
    };
    const css = writeGradient(gradient);
    assert.equal(css, 'linear-gradient(90deg, #d0d0d0 20%, #a4a4a480 100%)');
    assert.deepEqual(readGradient(css), gradient);
    assert.ok(validStyle('background-image', css));
    assert.deepEqual(
        readGradient('linear-gradient(to right, rgb(208, 208, 208) 20%, rgba(164, 164, 164, 0.5))'),
        gradient,
    );
    assert.deepEqual(readGradient('radial-gradient(#ffffff, #000000)'), {
        kind: 'radial',
        angle: 0,
        stops: [
            { color: '#ffffff', at: 0 },
            { color: '#000000', at: 100 },
        ],
    });
    assert.equal(readGradient('none'), undefined);
    assert.equal(readGradient('url(x.png)'), undefined);
});

test('stops without a place are at equal distances', () => {
    assert.deepEqual(
        readGradient('conic-gradient(#000000, #111111, #222222 80%, #333333)')?.stops.map(
            ({ at }) => at,
        ),
        [0, 40, 80, 100],
    );
});

test('the color fields read every color that a browser reports', () => {
    assert.equal(computedColor('rgb(255, 0, 0)'), '#ff0000');
    assert.equal(computedColor('rgba(255, 0, 0, 0.5)'), '#ff000080');
    assert.equal(computedColor('rgba(0, 0, 0, 0)'), 'transparent');
    assert.equal(computedColor('oklch(0.627955 0.257683 29.2339)'), '#ff0000');
    assert.equal(computedColor('oklab(0 0 0 / 0.2)'), '#00000033');
    assert.equal(computedColor('color(srgb 1 0 0 / 0.5)'), '#ff000080');
    assert.equal(computedColor('var(--ink)'), 'var(--ink)');
});

test('only plain values go into the code of a style', () => {
    for (const [key, value] of [
        ['object-fit', 'contain'],
        ['object-position', 'left top'],
        ['object-position', '20% 80%'],
        ['aspect-ratio', '16 / 9'],
        ['aspect-ratio', 'auto'],
        ['mix-blend-mode', 'multiply'],
        ['scale', '-1 1'],
        ['outline-offset', '-2px'],
        ['border-width', '1px 0px 0px 0px'],
        ['background-color', '#ff000080'],
        ['visibility', 'hidden'],
    ]) {
        assert.ok(validStyle(key, value), key + ': ' + value);
    }

    for (const [key, value] of [
        ['object-fit', 'cover; color: red'],
        ['object-position', 'url(x)'],
        ['background-image', 'url(https://example.com/x.png)'],
        ['background-image', 'linear-gradient(red, expression(1))'],
        ['mix-blend-mode', 'none'],
        ['scale', '2; x'],
        ['filter', 'url(#a)'],
        ['box-shadow', '0 0 1px red}'],
    ]) {
        assert.ok(! validStyle(key, value), key + ': ' + value);
    }
});

function layerIn(
    page: Page,
    kind: 'frame' | 'image' | 'rect',
    parent: string | null = null,
): Layer {
    return add(page, kind, 20, 30, parent);
}

test('a canvas layer has the same CSS values as an element of a page', () => {
    const layer = layerIn(empty(), 'rect');
    Object.assign(layer, { fill: '#dddddd', radius: 8, opacity: 50, stroke: 2, border: '#112233' });
    const style = layerStyle(layer);

    assert.equal(style['background-color'], '#dddddd');
    assert.equal(style['border-radius'], '8px');
    assert.equal(style.opacity, '0.5');
    assert.equal(style['border-width'], '2px');
    assert.equal(style['border-style'], 'solid');
    assert.equal(style['border-color'], '#112233');
});

test('an edit goes to the fields of the layer, and other CSS to its styles', () => {
    const layer = layerIn(empty(), 'rect');
    Object.assign(
        layer,
        layerPatch(layer, {
            'background-color': '#ff0000',
            'border-radius': '1px 2px 3px 4px',
            opacity: '0.25',
            'border-width': '3px',
            'box-shadow': '0px 1px 2px 0px #000000',
        }),
    );
    assert.equal(layer.fill, '#ff0000');
    assert.deepEqual(layer.corners, [1, 2, 3, 4]);
    assert.equal(layer.opacity, 25);
    assert.equal(layer.stroke, 3);
    assert.deepEqual(layer.styles, { 'box-shadow': '0px 1px 2px 0px #000000' });

    Object.assign(layer, layerPatch(layer, { 'border-radius': '6px', 'box-shadow': undefined }));
    assert.equal(layer.radius, 6);
    assert.equal(layer.corners, null);
    assert.equal(layer.styles, undefined);
});

test('a border on one side keeps its width for the other sides', () => {
    const layer = layerIn(empty(), 'rect');
    Object.assign(layer, layerPatch(layer, { 'border-width': '2px 0px 0px 0px' }));
    assert.equal(layerStyle(layer)['border-width'], '2px 0px 0px 0px');
    assert.equal(layer.stroke, 2);
    Object.assign(layer, layerPatch(layer, { 'border-width': '4px' }));
    assert.equal(layerStyle(layer)['border-width'], '4px');
    assert.equal(layer.styles, undefined);
});

test('the canvas and the code show the border, and a child keeps its place', () => {
    const page = empty();
    const frame = layerIn(page, 'frame');
    const child = layerIn(page, 'rect', frame.id);
    frame.stroke = 4;
    const css = styleFor(page, frame);

    assert.equal(css.border, '4px solid ' + frame.border);
    assert.equal(css['box-shadow'], undefined);
    assert.equal(styleFor(page, child).left, '16px');
    assert.equal(styleFor(page, child).top, '26px');
});

test('a hidden style stays in the design and is not in the CSS', () => {
    const page = empty();
    const layer = layerIn(page, 'rect');
    Object.assign(
        layer,
        layerPatch(layer, { 'box-shadow': 'none', 'off:box-shadow': '0px 1px 2px 0px #000000' }),
    );
    const css = styleFor(page, layer);

    assert.equal(layerStyle(layer)['off:box-shadow'], '0px 1px 2px 0px #000000');
    assert.ok(! Object.keys(css).some((key) => key.startsWith('off:')));
});

test('an image fills its box until the person chooses another fit', () => {
    const page = empty();
    const layer = layerIn(page, 'image');
    layer.image = 'beach-3f9a1c2e.png';
    assert.equal(styleFor(page, layer)['object-fit'], 'cover');
    Object.assign(
        layer,
        layerPatch(layer, { 'object-fit': 'contain', 'background-color': '#ffffff' }),
    );
    assert.equal(styleFor(page, layer)['object-fit'], 'contain');
    assert.equal(styleFor(page, layer)['background-color'], '#ffffff');
});

test('an image has its text for screen readers in the code', () => {
    const layer = layerIn(empty(), 'image');
    layer.image = 'beach-3f9a1c2e.png';
    assert.match(imageTag(layer, 'class="a"')!, / alt=""/);
    layer.alt = 'The "beach" & the sea';
    assert.match(imageTag(layer, 'class="a"')!, / alt="The &quot;beach&quot; &amp; the sea"/);
});

test('the position of a picture has two percentages', () => {
    assert.deepEqual(readPosition('center'), [50, 50]);
    assert.deepEqual(readPosition('top'), [50, 0]);
    assert.deepEqual(readPosition('left bottom'), [0, 100]);
    assert.deepEqual(readPosition('bottom left'), [0, 100]);
    assert.deepEqual(readPosition('25% 0'), [25, 0]);
    assert.equal(readPosition('10px 20px'), undefined);
    assert.equal(readPosition('right 3% bottom 3%'), undefined);
});

test('a ratio ignores a part of a pixel', () => {
    assert.equal(sameRatio(1170 / 2082, ratioOf('1170 / 2082')), true);
    assert.equal(sameRatio(1600 / 901, ratioOf('16 / 9')), true);
    assert.equal(sameRatio(4 / 3, ratioOf('3 / 2')), false);
});
