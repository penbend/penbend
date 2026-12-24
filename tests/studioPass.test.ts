import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parse } from '@vue/compiler-sfc';
import postcss from 'postcss';

import { snap } from '../src/core/geometry.ts';
import { activeBreakpoint, inheritedUtility, replaceUtilities } from '../src/core/utilities.ts';
import { capturePaint, pastePaint } from '../src/editor/inspector/styleClipboard.ts';
import { patchTheme, readTheme, tokenUsage } from '../src/frameworks/shared/theme.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { extractComponent } from '../src/frameworks/vue/extract.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { declaredProps, promoteDefaults } from '../src/frameworks/vue/props.ts';

test('extracts nested HTML as one Vue component with inline edits and escaped text defaults', () => {
    const source =
        '<template><main><article class="card"><h2>Plan</h2><p>Alpha</p><p>Beta</p></article><footer>End</footer></main></template><style scoped>.card{padding:10px}</style>';
    const { entry } = instrumentEntry(source);
    const [, article, title, paragraph] = entry.elements;
    const { code, tag } = extractComponent(
        entry,
        article,
        { [title.id]: { $text: '</script> & "tea"' }, [paragraph.id]: { 'font-size': '24px' } },
        'TourCard',
    );
    assert.equal(tag, '<TourCard />');
    assert.equal(parse(code).errors.length, 0);
    assert.deepEqual(declaredProps(code), {
        title: 'string',
        description: 'string',
        description2: 'string',
    });
    assert.match(code, /font-size: 24px/);
    assert.match(code, /\\u003c\/script>/);
    assert.match(code, /style scoped/);
    assert.doesNotMatch(code, /footer/);
});
test('extract refuses directives, page-local expressions, component boundaries and root selections', () => {
    for (const markup of [
        '<div @click="save">Save</div>',
        '<div>{{ format(today) }}</div>',
        '<div><Badge /></div>',
        '<div ref="node">Hello</div>',
    ]) {
        const { entry } = instrumentEntry('<template><main>' + markup + '</main></template>');
        assert.throws(() => extractComponent(entry, entry.elements[0], {}, 'Root'));
        assert.throws(() => extractComponent(entry, entry.elements[1], {}, 'Nested'));
    }
});
test('defaults change only matching literals and preserve nested element IDs', () => {
    const source =
        '<script setup lang="ts">withDefaults(defineProps<{title?:string; open?:boolean; size?:number}>(),{title:"Early",open:false,size:12})</script><template><main>{{title}}</main></template>';
    const { entry } = restructure(source, [
        { kind: 'defaults', id: 'defaults', changes: { title: '</script>', open: true } },
    ]);
    assert.match(entry.source, /title:"\\u003c\/script>",open:true,size:12/);
    assert.equal(entry.elements[0].id, instrumentEntry(source).entry.elements[0].id);
    assert.throws(() => promoteDefaults(source, { size: '12' }));
    assert.throws(() => promoteDefaults(source.replace('size:12', 'size:getSize()'), { size: 16 }));
    assert.throws(() => promoteDefaults(source, { unknown: true }));
});
test('breakpoints use compiled widths and removing a saved override preserves other variants', () => {
    const base = {
        property: 'gap',
        label: 'Gap',
        key: 'tw-gap',
        current: 'gap-3',
        choices: ['gap-3'],
        shadowed: false,
    };
    const small = {
        ...base,
        key: 'tw-tablet-gap',
        current: 'tablet:gap-6',
        breakpoint: 'tablet',
        media: '(width >= 44rem)',
        matches: true,
    };
    const wide = {
        ...base,
        key: 'tw-wide-gap',
        current: 'wide:gap-8',
        breakpoint: 'wide',
        media: '(min-width: 1000px)',
        matches: true,
    };
    const fields = [wide, base, small];
    assert.equal(activeBreakpoint([{ ...wide, current: '' }]), '');
    assert.equal(activeBreakpoint([base, { ...wide, current: '' }]), 'wide');
    assert.equal(activeBreakpoint(fields), 'wide');
    assert.equal(inheritedUtility(wide, fields, {}), 'tablet:gap-6');
    assert.equal(inheritedUtility(wide, fields, { [small.key]: '' }), 'gap-3');
    const list = {
        attrStart: 0,
        start: 0,
        end: 0,
        value: 'gap-3 tablet:gap-6 wide:gap-8 hover:flex',
        fields,
    };
    assert.equal(replaceUtilities(list, { [small.key]: '' }), 'gap-3  wide:gap-8 hover:flex');
    assert.throws(() => replaceUtilities(list, { [base.key]: '' }));
});
test('non-color token writes are restricted to unique project literals of a compatible kind', () => {
    const css =
        ':root{--space-card: 12px;--radius-card: .75rem;--font-display: Georgia, serif;--shadow-card: 0 2px 6px #000;--space-alt:var(--space-card);--space-x:1px}.dark{--space-x:4px}';
    const edits = {
        '--space-card': '16px',
        '--radius-card': '1rem',
        '--font-display': 'Arial, sans-serif',
        '--shadow-card': '0 4px 8px #111',
    };
    assert.deepEqual(Object.keys(readTheme(css, true)), Object.keys(edits));
    const patched = patchTheme(css, edits);

    for (const [key, currentValue] of Object.entries(edits)) {
        assert.equal(readTheme(patched, true)[key].value, currentValue);
    }

    for (const other of ['#001122', '14px; color:red', 'var(--other)', 'url(abc)', '12px']) {
        assert.throws(() => patchTheme(css, { '--space-card': other }));
    }

    assert.throws(() => patchTheme(css, { '--space-x': '2px' }));
});
test('token counts use classes in loaded files and literal var references', () => {
    const root = postcss.parse(
        '.p-4{padding:calc(var(--spacing)*4)}.p-8{padding:calc(var(--spacing)*8)}.unused{color:var(--other)}',
    );
    const usage = tokenUsage(
        root,
        new Map([
            ['Page.vue', '<template>\n<div class="p-4"/>\n</template>'],
            ['main.css', 'a{color:var(--ink)}'],
        ]),
    );
    assert.deepEqual(usage, { '--spacing': ['Page.vue:2 · p-4'], '--ink': ['main.css:1'] });
});
test('style transfer keeps utility tokens and leaves dimensions and content alone', () => {
    const field = {
        property: 'color',
        label: 'Text',
        key: 'tw-color',
        current: 'text-shell',
        choices: ['text-shell', 'text-ink'],
        shadowed: false,
    };
    const element = {
        style: { color: '#ffffff', width: '100px' },
        label: 'A',
        depth: 1,
        utilities: [field],
        links: {},
    };
    const paint = capturePaint(element);
    const destination = { ...element, utilities: [{ ...field, current: 'text-ink' }] };
    assert.deepEqual(pastePaint(paint, destination, ''), { 'tw-color': 'text-shell' });
    assert.deepEqual(
        pastePaint(paint, { ...element, utilities: [], style: { color: '#222222' } }, 'md'),
        {},
    );
});
test('copy style transfers border and effects without dimensions or unknown filters', () => {
    const appearance = {
        'border-width': '2px',
        'border-style': 'dashed',
        'border-color': '#333333',
        'box-shadow': '0px 1px 3px 0px #0000001a',
        filter: 'blur(3px)',
    };
    const element = {
        style: { ...appearance, width: '120px' },
        label: 'Example',
        depth: 1,
        links: {},
    };
    const destination = { ...element, style: { width: '40px' } };
    const copied = capturePaint(element);
    assert.deepEqual(pastePaint(copied, destination, ''), appearance);
    assert.deepEqual(pastePaint(copied, destination, 'md'), {});
    element.style.filter = 'blur(3px) url(#noise)';
    assert.equal(pastePaint(copied, element, '').filter, undefined);
    assert.ok(! capturePaint(element).some((entry) => entry.property === 'filter'));
});

test('copy style leaves out the color of a border without a line', () => {
    // The browser gives a border without a width the color of the text.
    const text = {
        style: {
            color: '#336699',
            'border-width': '0px',
            'border-style': 'none',
            'border-color': '#336699',
        },
        label: 'Title',
        depth: 1,
        links: {},
    };
    const card = {
        ...text,
        style: {
            color: '#111111',
            'border-width': '2px',
            'border-style': 'solid',
            'border-color': '#111111',
        },
    };
    const plain = {
        ...text,
        style: { ...text.style, color: '#111111', 'border-color': '#111111' },
    };

    assert.deepEqual(pastePaint(capturePaint(text), plain, ''), { color: '#336699' });
    assert.deepEqual(pastePaint(capturePaint(text), card, ''), {
        color: '#336699',
        'border-width': '0px',
        'border-style': 'none',
    });
    assert.equal(pastePaint(capturePaint(card), text, '')['border-color'], '#111111');
});

test('copy and paste style use the code when the last measurement still has a removed edit', () => {
    const element = {
        style: { color: '#336699', opacity: '0.4' },
        label: 'Title',
        depth: 1,
        links: {},
    };
    const code = { color: { value: 'rgb(18, 52, 86)' }, opacity: { value: '1' } };

    const copied = capturePaint(element, { opacity: '0.4' }, code);
    assert.deepEqual(
        copied.map(({ property, css }) => [property, css]),
        [
            ['opacity', '0.4'],
            ['color', '#123456'],
        ],
    );
    assert.deepEqual(pastePaint(copied, element, '', { opacity: '0.4' }, code), {});
    assert.deepEqual(pastePaint(copied, element, '', {}, code), { opacity: '0.4' });
});

test('copy style accepts the browser syntax of one or more shadows', () => {
    const shadow = 'rgba(0, 0, 0, 0.1) 0px 1px 3px 0px inset';
    const element = {
        style: { 'box-shadow': shadow },
        label: 'Card',
        depth: 1,
        links: {},
    };
    const copied = capturePaint(element);
    const layered = { ...element, style: { 'box-shadow': shadow + ', ' + shadow } };

    const css = 'inset 0px 1px 3px 0px #0000001a';

    assert.equal(copied[0]?.css, css);
    assert.equal(capturePaint(layered)[0]?.css, css + ', ' + css);
    assert.deepEqual(pastePaint(copied, layered, ''), { 'box-shadow': css });
    assert.deepEqual(pastePaint(copied, element, ''), {});
    const unknown = { ...element, style: { 'box-shadow': '0 1em 1px #000000' } };
    assert.deepEqual(pastePaint(copied, unknown, ''), { 'box-shadow': css });
});

test('snap shows an entire run of equally spaced neighbors', () => {
    function tile(x: number): { x: number; y: number; w: number; h: number } {
        return {
            x,
            y: 0,
            w: 40,
            h: 40,
        };
    }

    const response = snap(tile(203), [0, 50, 100, 150].map(tile), 1);
    assert.equal(response.dx, -3);
    assert.deepEqual(
        response.spacing.map((guide) => guide.to - guide.from),
        [10, 10, 10, 10],
    );
});
