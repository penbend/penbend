import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fromChannels, fromHsv, hexColor, toChannels, toHsv } from '../src/core/color.ts';
import { simpleStyle, styleEdit, validStyle } from '../src/core/elementStyle.ts';
import { googleFonts, googleImport, googleUrl } from '../src/core/googleFonts.ts';
import { add, atBreakpoint, empty } from '../src/core/model.ts';
import { textStyle, typePatch } from '../src/core/typography.ts';
import { sandboxStyles } from '../src/editor/preview/document.ts';
import { exportReact } from '../src/frameworks/react/export.ts';
import { styleFor } from '../src/frameworks/shared/export.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';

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

    for (const font of ['Made Up', '\'Exo 2\', sans-serif', 'var(--font-heading)', '設計']) {
        assert.equal(validStyle('font-family', font), true);
        assert.equal(simpleStyle('font-family: ' + font + '; color: red'), true);
    }

    for (const font of [
        'bad; display:none',
        'url(test)',
        'a\nb',
        'bad/*',
        'a,,b',
        'var(--x);',
        '</style>',
        '${name}',
        'bad"',
    ]) {
        assert.equal(validStyle('font-family', font), false);
    }

    assert.equal(validStyle('line-height', '-12px'), false);
    assert.equal(simpleStyle('line-height: 12px; font: 14px serif'), false);
    assert.equal(simpleStyle('text-decoration-line: underline; text-decoration: none'), false);
});
test('editing one gap leaves the other side of a shorthand and relative units intact', () => {
    const original = { start: 0, end: 27, value: 'gap: 26px var(--gutter);' };
    const result = styleEdit(0, original, { 'row-gap': '32px', 'line-height': '1.75' });

    assert.match(result.text, /gap: 26px var\(--gutter\); row-gap: 32px; line-height: 1.75;/);
    assert.equal(validStyle('column-gap', '12.5px'), true);
    assert.equal(validStyle('column-gap', '12px 20px'), false);
    assert.equal(validStyle('line-height', '1.5;color:red'), false);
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
        const [red, green, blue, alpha] = toChannels(style);
        assert.equal(fromChannels([...fromHsv(toHsv([red, green, blue])), alpha]), style);
    }

    for (const currentStyle of ['var(--accent)', 'red', '#12', 'bad;']) {
        assert.equal(hexColor(currentStyle), undefined);
    }
});

test('font previews use a supported style and never request an arbitrary family', () => {
    assert.match(googleUrl('DM Sans', 700, true)!, /DM[+]Sans:ital,wght@1,700/);
    assert.match(googleUrl('Lobster', 900, true)!, /Lobster:wght@400/);
    assert.equal(googleUrl('constructor', 400, false), undefined);
    assert.throws(() => googleImport('Unknown&family=Roboto'));

    for (const name of googleFonts) {
        assert.match(name, /^[a-zA-Z0-9 ]+$/);
        assert.ok(googleUrl(name, 400, false));
    }
});

test('both exporters include each Google family once across responsive text layers', () => {
    const page = empty();
    const text = add(page, 'text', 0, 0);
    text.font = 'DM Sans';
    text.responsive = { mobile: { font: '\'Exo 2\'' } };
    add(page, 'text', 0, 50).font = 'DM Sans';
    add(page, 'text', 0, 100).font = 'Inter, sans-serif';

    for (const output of [exportVue(page), exportReact(page)]) {
        assert.ok(output.includes(googleImport('DM Sans')));
        assert.ok(output.includes(googleImport('Exo 2')));
        assert.equal(output.match(/@import/g)?.length, 2);
    }
});

test('saved Google imports are loaded by the host while the sandbox keeps project rules', () => {
    const families = new Map<string, string[]>();
    const rule = '.title { font-family: DM Sans; }';
    const css = googleImport('DM Sans') + googleImport('Exo 2') + rule;
    assert.equal(sandboxStyles(css, families), rule);
    assert.deepEqual([...families.keys()], ['DM Sans', 'Exo 2']);
    // The project can use a version with other weights than the catalogue of the editor.
    const own = 'https://fonts.googleapis.com/css2?family=Inter:wght@100..900&family=Lora';
    const imported = new Map<string, string[]>();
    assert.equal(sandboxStyles(`@import url('${own}');` + rule, imported), rule);
    assert.deepEqual(
        [...imported],
        [
            ['Inter', [own]],
            ['Lora', [own]],
        ],
    );
    const older = 'https://fonts.googleapis.com/css?family=Inter:400,700|Lora';
    sandboxStyles(`@import "${older}";`, imported);
    assert.deepEqual(imported.get('Lora'), [own, older]);
    assert.equal(sandboxStyles('@import "project.css";' + rule), '@import "project.css";' + rule);
});
