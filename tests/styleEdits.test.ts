import assert from 'node:assert/strict';
import test from 'node:test';

import { metricStops, planStyles } from '../src/editor/inspector/styleEdits.ts';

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

test('inline edits win over preferences and responsive edits never leak to base', () => {
    const inline = { ...context, preference: 'tailwind' as const, values: { gap: '3px' } };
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

test('new properties use the project preference without inventing modifiers', () => {
    const plain = { ...context, utilities: [{ ...gap, current: '' }] };
    assert.deepEqual(planStyles(plain, { gap: '6.5px' }), { changes: { gap: '6.5px' } });
    assert.deepEqual(planStyles({ ...plain, preference: 'tailwind' }, { gap: '6.5px' }), {
        changes: { 'tw-gap': 'gap-2' },
    });
    assert.equal(
        planStyles(
            { ...plain, preference: 'tailwind', stylesheetProperties: ['gap'] },
            { gap: '6.5px' },
        ).conflict,
        'gap',
    );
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
