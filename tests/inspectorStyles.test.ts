import assert from 'node:assert/strict';
import { test } from 'node:test';

import { colorAt, readShadows, writeShadows } from '../src/core/paint.ts';
import {
    isOff,
    readParts,
    replacePart,
    sideOf,
    toggleStyle,
    widthsFor,
    writeParts,
} from '../src/editor/inspector/appearance.ts';

const first = '0px 1px 3px 0px #0000001a';
const second = 'inset 0px 2px 4px 0px #336699';

test('a hidden shadow stays in the design but not in the visible style', () => {
    const parts = readParts({ 'box-shadow': first + ', ' + second }, 'box-shadow', readShadows)!;
    const hidden = writeParts(
        'box-shadow',
        replacePart(parts, parts[0], { ...parts[0], hidden: true }),
        writeShadows,
    );

    assert.deepEqual(hidden, { 'box-shadow': second, 'off:box-shadow': first });

    const again = readParts(hidden as Record<string, string>, 'box-shadow', readShadows)!;

    assert.deepEqual(
        again.map((part) => part.hidden),
        [false, true],
    );
    assert.deepEqual(writeParts('box-shadow', replacePart(again, again[1]), writeShadows), {
        'box-shadow': second,
        'off:box-shadow': undefined,
    });
});

test('a value that the fields cannot show has no parts', () => {
    assert.equal(
        readParts({ 'box-shadow': '0 1em 2px red' }, 'box-shadow', readShadows),
        undefined,
    );
    assert.deepEqual(readParts({}, 'box-shadow', readShadows), []);
});

test('the eye keeps a style and brings it back', () => {
    const values = { 'border-width': '0px 0px 1px' };
    const off = toggleStyle(values, 'border-width', '0px');

    assert.deepEqual(off, { 'border-width': '0px', 'off:border-width': '0px 0px 1px' });
    assert.equal(isOff(off as Record<string, string>, 'border-width'), true);
    assert.deepEqual(toggleStyle(off as Record<string, string>, 'border-width', '0px'), {
        'border-width': '0px 0px 1px',
        'off:border-width': undefined,
    });
});

test('a border can be on one side', () => {
    assert.equal(sideOf('1px'), 'all');
    assert.equal(sideOf('0px 0px 1px'), 'bottom');
    assert.equal(sideOf('0px 0px 0px 2px'), 'left');
    assert.equal(sideOf('1px 0px'), 'custom');
    assert.equal(widthsFor('all', 2), '2px');
    assert.equal(widthsFor('bottom', 2), '0px 0px 2px 0px');
});

test('a new stop of a gradient has the color at its place', () => {
    const stops = [
        { color: '#000000', at: 0 },
        { color: 'var(--end)', at: 100 },
    ];

    function resolve(color: string): string {
        return color === 'var(--end)' ? '#ffffff00' : color;
    }

    assert.equal(colorAt(stops, 50, resolve), '#80808080');
    assert.equal(colorAt(stops, 0, resolve), '#000000');
    assert.equal(colorAt([stops[0], { color: '#ffffff', at: 50 }], 80, resolve), '#ffffff');
});
