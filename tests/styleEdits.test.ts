import assert from 'node:assert/strict';
import test from 'node:test';

import { metricStops, planStyles, withoutCode } from '../src/editor/inspector/styleEdits.ts';

const gap = {
    key: 'tw-gap',
    property: 'gap',
    current: 'gap-1',
    label: 'Gap',
    choices: ['gap-1', 'gap-2', 'gap-2!'],
    compiled: Object.fromEntries(
        ['gap-', 'w-', 'p-', 'pl-'].flatMap((prefix) =>
            [0, 1, 2, 4, 6].map((step) => [prefix + step, `calc(var(--spacing) * ${step})`]),
        ),
    ),
    shadowed: false,
};
const context = { values: {}, utilities: [gap], spacing: 3.25 };

test('design uses exact, verified utilities and resets the same draft key', () => {
    assert.deepEqual(planStyles(context, { gap: '6.5px' }), { changes: { 'tw-gap': 'gap-2' } });
    assert.deepEqual(
        planStyles({ ...context, values: { 'tw-gap': 'gap-2' } }, { gap: undefined }),
        { changes: { 'tw-gap': undefined } },
    );
    assert.equal(planStyles(context, { gap: '7px' }).conflict, 'gap');
    assert.equal(
        planStyles({ ...context, stylesheetProperties: ['gap'] }, { gap: '6.5px' }).conflict,
        'gap',
    );
});

test('inline edits keep a value without a class and responsive edits never leak to base', () => {
    const inline = { ...context, values: { gap: '3px' } };
    assert.deepEqual(planStyles(inline, { gap: '7px' }), { changes: { gap: '7px' } });
    assert.equal(planStyles({ ...context, scope: 'md' }, { gap: '7px' }).conflict, 'gap');
    const md = {
        ...gap,
        key: 'tw-md-gap',
        current: 'md:gap-1',
        breakpoint: 'md',
        choices: ['md:gap-2'],
    };
    assert.deepEqual(
        planStyles({ ...context, utilities: [gap, md], scope: 'md' }, { gap: '6.5px' }),
        { changes: { 'tw-md-gap': 'md:gap-2' } },
    );
});

test('a project with Tailwind gets a class by default, and a value without one a style', () => {
    const plain = { ...context, utilities: [{ ...gap, current: '' }] };
    assert.deepEqual(planStyles(plain, { gap: '6.5px' }), { changes: { 'tw-gap': 'gap-2' } });
    assert.deepEqual(planStyles(plain, { gap: '7px' }), { changes: { gap: '7px' } });
    assert.deepEqual(metricStops(plain, 'gap'), [3.25, 6.5]);
    // The class would lose from the stylesheet of the project.
    assert.deepEqual(planStyles({ ...plain, stylesheetProperties: ['gap'] }, { gap: '6.5px' }), {
        changes: { gap: '6.5px' },
    });
    // An earlier edit beats the class on the page, but not after the class replaces it.
    const beaten = { ...context, overriddenClasses: [{ name: 'gap-1', property: 'gap' }] };
    assert.deepEqual(planStyles({ ...beaten, values: { gap: '7px' } }, { gap: '6.5px' }), {
        changes: { 'tw-gap': 'gap-2', gap: undefined },
    });
    assert.equal(planStyles(beaten, { gap: '6.5px' }).conflict, 'gap');
    // The style of an earlier edit goes when a class has the new value.
    assert.deepEqual(planStyles({ ...plain, values: { gap: '7px' } }, { gap: '6.5px' }), {
        changes: { gap: undefined, 'tw-gap': 'gap-2' },
    });
    assert.deepEqual(planStyles({ values: {}, spacing: 4 }, { gap: '8px' }), {
        changes: { gap: '8px' },
    });
});

test('four equal sides are one class', () => {
    const padding = { ...gap, property: 'padding', key: 'tw-p', current: '', choices: ['p-2'] };
    const options = { ...context, utilities: [padding] };

    function linked(value: string): Record<string, string> {
        return Object.fromEntries(
            ['top', 'right', 'bottom', 'left'].map((side) => ['padding-' + side, value]),
        );
    }

    assert.deepEqual(planStyles(options, linked('6.5px')), { changes: { 'tw-p': 'p-2' } });
    assert.deepEqual(planStyles(options, linked('7px')), { changes: linked('7px') });
    assert.deepEqual(planStyles({ ...options, values: linked('7px') }, linked('6.5px')), {
        changes: {
            'tw-p': 'p-2',
            ...Object.fromEntries(Object.keys(linked('')).map((side) => [side, undefined])),
        },
    });
});

test('base edits protect active variants and never propose an ineffective inline override', () => {
    const responsive = {
        ...gap,
        key: 'tw-md-gap',
        current: 'md:gap-1',
        breakpoint: 'md',
        matches: true,
    };
    const plan = planStyles({ ...context, utilities: [responsive] }, { gap: '8px' });
    assert.equal(plan.conflict, 'gap');
    assert.equal(plan.canOverride, false);
    assert.equal(
        planStyles({ ...context, importantProperties: ['gap'] }, { gap: '13px' }).canOverride,
        false,
    );
    assert.equal(
        planStyles({ ...context, values: { 'tw-gap': 'gap-2!' } }, { gap: '6.5px' }).changes?.[
            'tw-gap'
        ],
        'gap-2!',
    );
});

test('gesture stops preserve CSS priority and the project scale', () => {
    assert.deepEqual(metricStops(context, 'gap'), [3.25, 6.5]);
    assert.deepEqual(metricStops({ ...context, values: { gap: '7px' } }, 'gap'), []);
    assert.deepEqual(metricStops({ ...context, values: { 'tw-gap': 'gap-2!' } }, 'gap'), [6.5]);
    assert.deepEqual(metricStops({ ...context, stylesheetProperties: ['gap'] }, 'gap'), []);
    const width = { ...gap, property: 'width', current: 'w-1', choices: ['w-0', 'w-1', 'w-2'] };
    assert.deepEqual(metricStops({ ...context, utilities: [width] }, 'width'), [3.25, 6.5]);
});

test('one padding side never rewrites the three others', () => {
    const padding = { ...gap, property: 'padding', key: 'tw-p', current: 'p-1' };
    const side = { ...gap, property: 'padding-left', key: 'tw-pl', current: '', choices: ['pl-2'] };
    const options = { ...context, utilities: [padding, side] };
    assert.deepEqual(planStyles(options, { 'padding-left': '6.5px' }).changes, { 'tw-pl': 'pl-2' });
    assert.equal(planStyles(options, { 'padding-left': '7px' }).conflict, 'padding-left');
});

test('resetting linked padding clears shorthand and edge edits only at this width', () => {
    const padding = { ...gap, property: 'padding', key: 'tw-p', current: 'p-1' };
    const side = { ...gap, property: 'padding-left', key: 'tw-pl', current: '' };
    const md = { ...padding, breakpoint: 'md', key: 'tw-md-p' };
    const overrides = { 'tw-p': 'p-6', 'tw-pl': 'pl-2', 'tw-md-p': 'md:p-4' };
    const options = { ...context, values: overrides, utilities: [padding, side, md] };
    const changes = planStyles(options, {
        'padding-left': undefined,
        'padding-top': undefined,
        'padding-right': undefined,
        'padding-bottom': undefined,
    }).changes!;
    assert.ok('tw-p' in changes && changes['tw-p'] === undefined);
    assert.ok('tw-pl' in changes && changes['tw-pl'] === undefined);
    assert.ok(! ('tw-md-p' in changes));
});

test('exact sizes follow the compiled project scale and preview root', () => {
    const size = {
        ...gap,
        key: 'tw-size',
        property: 'font-size',
        current: 'text-4xl',
        choices: ['text-xl', 'text-2xl', 'text-4xl'],
        compiled: { 'text-xl': '1.25rem', 'text-2xl': '22px' },
        rootSize: 20,
    };
    const project = { values: {}, utilities: [size] };
    assert.deepEqual(planStyles(project, { 'font-size': '25px' }).changes, {
        'tw-size': 'text-xl',
    });
    assert.deepEqual(planStyles(project, { 'font-size': '22px' }).changes, {
        'tw-size': 'text-2xl',
    });
    assert.equal(planStyles(project, { 'font-size': '20px' }).conflict, 'font-size');
});

test('an edit that goes back to the code is not a change', () => {
    const code = {
        visibility: { value: 'visible' },
        'box-shadow': {
            value: 'rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px',
        },
        'background-color': { value: 'rgba(0, 0, 0, 0)' },
        color: { value: 'rgb(255, 0, 0)' },
        gap: { value: 'normal' },
        // The fields show two decimals.
        'row-gap': { value: '8.125px', source: 'calc(var(--spacing) * 2)' },
        'border-radius': { value: '6.5px' },
        'border-width': { value: '2px 0px 0px' },
    };
    assert.deepEqual(
        withoutCode(
            {
                visibility: 'visible',
                'box-shadow': 'none',
                'background-color': 'transparent',
                color: '#ff0000',
                gap: '0px',
                'row-gap': '8.13px',
                'border-radius': '6.5px',
                'border-width': '2px 0px 0px 0px',
            },
            code,
        ),
        Object.fromEntries(Object.keys(code).map((key) => [key, undefined])),
    );
    const others = { visibility: 'hidden', color: '#ff0001', gap: '1px', 'border-radius': '6px' };
    assert.deepEqual(withoutCode(others, code), others);
    // The first edit of a style has nothing to compare with, and a hidden style is not CSS.
    const first = { opacity: '1', 'off:color': '#ff0000' };
    assert.deepEqual(withoutCode(first, code), first);
    assert.deepEqual(withoutCode(first), first);
});

test('a color token or a flexible size in the code is not equal to its current value', () => {
    const code = {
        color: { value: 'rgb(255, 0, 0)', source: 'var(--red)' },
        width: { value: '320px', source: 'auto' },
        height: { value: '36px', source: 'calc(var(--spacing) * 9)' },
        'max-width': { value: '320px', source: '100%' },
        'font-weight': { value: '500', source: 'var(--font-weight-medium)' },
    };
    const fixed = { color: '#ff0000', width: '320px', 'max-width': '320px' };
    assert.deepEqual(withoutCode(fixed, code), fixed);
    const same = { color: 'var(--red)', width: 'auto', height: '36px', 'font-weight': '500' };
    assert.deepEqual(withoutCode(same, code), {
        color: undefined,
        width: undefined,
        height: undefined,
        'font-weight': undefined,
    });
    const token = { color: 'var(--red)' };
    assert.deepEqual(withoutCode(token, { color: { value: 'rgb(255, 0, 0)' } }), token);
});

test('a line that the design adds and removes leaves no change', () => {
    const code = {
        'border-width': { value: '3px' },
        'border-style': { value: 'none' },
        'border-color': { value: 'rgb(0, 0, 0)' },
    };
    const removed = {
        'border-width': '0px',
        'border-style': undefined,
        'border-color': undefined,
    };
    // Without a style, a line of the code does not show, whatever its width is.
    assert.deepEqual(withoutCode(removed, code), { ...removed, 'border-width': undefined });
    const visible = { ...code, 'border-style': { value: 'solid' } };
    assert.deepEqual(withoutCode(removed, visible), removed);
    // The style of the design stays, so the width must stay too.
    const width = { 'border-width': '0px' };
    assert.deepEqual(withoutCode(width, code), width);
});

test('a class of the design goes away when the code already looks the same', () => {
    const utilities = [
        {
            key: 'tw-visibility',
            property: 'visibility',
            current: '',
            label: 'Visibility',
            choices: ['visible', 'invisible'],
            compiled: { visible: 'visible', invisible: 'hidden' },
            shadowed: false,
        },
        gap,
    ];
    const code = { 'tw-visibility': { value: 'visible' }, 'tw-gap': { value: '3.25px' } };
    const context = { values: {}, utilities, spacing: 3.25 };
    assert.deepEqual(
        withoutCode({ 'tw-visibility': 'visible', 'tw-gap': 'gap-1' }, code, context),
        { 'tw-visibility': undefined, 'tw-gap': undefined },
    );
    const other = { 'tw-visibility': 'invisible', 'tw-gap': 'gap-2' };
    assert.deepEqual(withoutCode(other, code, context), other);

    // The page measured the style before the design had a class for it.
    const plain = { visibility: { value: 'visible' }, gap: { value: '3.25px' } };
    assert.deepEqual(withoutCode({ 'tw-visibility': 'visible' }, plain, context), {
        'tw-visibility': undefined,
    });
    assert.deepEqual(withoutCode(other, plain, context), other);
    const color = {
        key: 'tw-color',
        property: 'color',
        current: '',
        label: 'Text color',
        choices: ['text-ink', 'text-brand'],
        compiled: { 'text-ink': '#1b302e', 'text-brand': '#1b302e' },
        tokens: { 'text-ink': 'var(--color-ink)', 'text-brand': 'var(--color-brand)' },
        shadowed: false,
    };
    const ink = { 'tw-color': 'text-ink' };
    const colors = { values: {}, utilities: [color] };
    const inherited = { color: { value: 'rgb(27, 48, 46)' } };
    assert.deepEqual(withoutCode(ink, inherited, colors), { 'tw-color': undefined });
    // A gap of zero is a change when the code gives no source.
    const zero = {
        ...gap,
        choices: ['gap-0', 'gap-1'],
        compiled: { 'gap-0': '0', 'gap-1': '4px' },
    };
    const none = { values: {}, utilities: [zero] };
    const empty = { 'tw-gap': 'gap-0' };
    assert.deepEqual(withoutCode(empty, { gap: { value: '3px' } }, none), empty);
    // Another token with the same color is a change.
    const branded = { color: { value: 'rgb(27, 48, 46)', source: 'var(--color-brand)' } };
    assert.deepEqual(withoutCode(ink, branded, colors), ink);
    // A fixed size is a change, also when it is as large as the automatic one.
    const flexibleGap = { gap: { value: '6.5px', source: '10%' } };
    const fixedGap = { 'tw-gap': 'gap-2' };
    assert.deepEqual(withoutCode(fixedGap, flexibleGap, context), fixedGap);
});

test('a value that comes from another edit is not the value of the code', () => {
    // The border of the code has the color of the text.
    const values = { color: 'red', 'border-color': 'blue' };
    const change = { 'border-color': 'rgb(255, 0, 0)' };
    const color = { value: 'rgb(255, 0, 0)' };
    const code = { 'border-color': { ...color, depends: true } };
    assert.deepEqual(withoutCode(change, code, { values }), change);
    assert.deepEqual(withoutCode(change, { 'border-color': color }, { values }), {
        'border-color': undefined,
    });

    const wide = { ...gap, current: 'gap-4', choices: ['gap-2', 'gap-4'] };
    const context = { values: { [gap.key]: 'gap-2' }, utilities: [wide] };
    const own = { [gap.key]: { value: '16px', depends: true } };
    assert.deepEqual(withoutCode({ [gap.key]: 'gap-4' }, own, context), { [gap.key]: undefined });
});

test('a line that the code does not draw keeps each width', () => {
    // The browser gives a line 3 pixels when it has no width of its own.
    for (const line of ['border', 'outline']) {
        const change = { [line + '-width']: '3px' };
        const values = { [line + '-style']: 'solid', [line + '-width']: '1px' };
        const width = { [line + '-width']: { value: '3px' } };
        const none = { ...width, [line + '-style']: { value: 'none' } };
        const solid = { ...width, [line + '-style']: { value: 'solid' } };
        assert.deepEqual(withoutCode(change, none, { values }), change);
        assert.deepEqual(withoutCode(change, solid, { values }), { [line + '-width']: undefined });
    }
});

test('the value of the code removes a style and a class of the design together', () => {
    const size = {
        ...gap,
        key: 'tw-size',
        property: 'font-size',
        current: 'text-display',
        label: 'Size',
        choices: ['text-display', 'text-5xl'],
        compiled: { 'text-display': 'var(--text-display)', 'text-5xl': 'var(--text-5xl)' },
    };
    const code = { 'font-size': { value: '32px', source: 'var(--text-display)' } };
    const context = { values: { 'tw-size': 'text-5xl' }, utilities: [size] };
    assert.deepEqual(withoutCode({ 'font-size': '32px' }, code, context), {
        'font-size': undefined,
        'tw-size': undefined,
    });
    assert.deepEqual(withoutCode({ 'font-size': '33px' }, code, context), { 'font-size': '33px' });
    assert.deepEqual(
        withoutCode({ 'font-size': '32px' }, code, { values: {}, utilities: [size] }),
        {
            'font-size': undefined,
        },
    );

    // A class for one width or for a pointer is a separate choice, so it stays.
    for (const variant of [{ breakpoint: 'md' }, { state: 'hover' as const }]) {
        const utilities = [{ ...size, ...variant }];
        const change = { 'font-size': '32px' };
        const kept = withoutCode(change, code, { ...context, utilities });
        assert.ok(! ('tw-size' in kept), JSON.stringify(variant));
    }
});
