import assert from 'node:assert/strict';
import { test } from 'node:test';

import { textStyle, typePatch } from '../src/core/appearance.ts';
import { simpleStyle, styleEdit, validStyle } from '../src/core/elementStyle.ts';
import { add, atBreakpoint, empty } from '../src/core/model.ts';
import { exportVue, styleFor } from '../src/frameworks/vue/export.ts';
import { hexColor, toHex, toHSV } from '../src/ui/composables/color.ts';

test('existing text keeps its metrics and exports scoped type adjustments independently', () => {
    const page = empty();
    const layer = add(page, 'text', 0, 0);
    assert.equal(textStyle(layer)['line-height'], '1.2');
    Object.assign(
        layer,
        typePatch('letter-spacing', '-1.25px'),
        typePatch('line-height', '32px'),
        typePatch('font-style', 'italic'),
    );
    layer.responsive = {
        mobile: { size: 18, lineHeight: 24, spacing: 0, align: 'center', decoration: 'underline' },
    };
    const mobile = atBreakpoint(page, 'mobile');
    assert.equal(styleFor(mobile, mobile.nodes[0])['letter-spacing'], '0px');
    const [base, rule] = exportVue(page).split('@media (max-width: 639px)');
    assert.match(base, /letter-spacing: -1.25px/);
    assert.match(base, /font-style: italic/);
    assert.match(rule, /line-height: 24px/);
    assert.match(rule, /text-decoration-line: underline/);
    assert.match(rule, /text-align: center/);
});
test('inline typography is limited to typed CSS values and merges literal styles', () => {
    const styles = {
        'font-family': 'Georgia',
        'font-style': 'italic',
        'letter-spacing': '-0.8px',
        'line-height': '26px',
        'text-decoration-line': 'line-through',
        'text-align': 'center',
    };
    const result = styleEdit(
        0,
        { start: 1, end: 20, value: 'line-height: 22px; color: red' },
        styles,
    );
    assert.match(result.text, /line-height: 26px; color: red; font-family: Georgia;/);

    for (const [key, value] of Object.entries(styles)) {
        assert.equal(validStyle(key, value), true);
        assert.equal(validStyle(key, value + ';color:red'), false);
    }

    assert.equal(validStyle('font-family', 'Made Up'), false);
    assert.equal(validStyle('line-height', '-12px'), false);
    assert.equal(simpleStyle('line-height: 12px; font: 14px serif'), false);
    assert.equal(simpleStyle('text-decoration-line: underline; text-decoration: none'), false);
});
test('picker accepts short hex and preserves channel values when converting to and from HSV', () => {
    assert.equal(hexColor(' fA3 '), '#ffaa33');

    for (const style of [
        '#333333',
        '#0088ff',
        '#bb0022',
        '#279048',
        '#000000',
        '#ffffff',
        '#aef681',
        '#ac55bf',
    ]) {
        assert.equal(toHex(toHSV(style)), style);
    }

    for (const currentStyle of ['#ffeeee00', 'var(--accent)', 'red', '#12', 'bad;']) {
        assert.equal(hexColor(currentStyle), undefined);
    }
});
