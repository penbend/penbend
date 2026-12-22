import assert from 'node:assert/strict';
import { test } from 'node:test';

import { componentHeight, fitFreeFrame } from '../src/core/canvasSizing.ts';
import { editInstance } from '../src/core/instanceChanges.ts';
import { absolute, add, empty, node } from '../src/core/model.ts';
import { spacingChange, spacingField, spacingGrips } from '../src/editor/canvas/spacing.ts';
import { moveSteps } from '../src/editor/canvas/templateDrag.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { planImports } from '../src/frameworks/vue/componentImports.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

import type { ChildView } from '../src/editor/preview/session.ts';
import type { EntrySource } from '../src/frameworks/shared/nested.ts';

test('component measurements are transient and respect explicit canvas sizing', () => {
    const field = add(empty(), 'vue', 0, 0);
    field.source = { path: 'TextField.vue', values: {} };
    field.h = 86;
    const heights = new Map<string, number>();
    assert.equal(componentHeight(field, heights), field);
    heights.set(field.id, 96);
    assert.deepEqual(componentHeight(field, heights), { ...field, h: 96, heightMode: 'hug' });
    heights.set(field.id, 71);
    assert.equal(componentHeight(field, heights).h, 71);
    assert.equal(field.h, 86);
    assert.equal(field.heightMode, undefined);

    for (const heightMode of ['fixed', 'fill'] as const) {
        const sized = { ...field, heightMode };
        assert.equal(componentHeight(sized, heights), sized);
    }
});

function steps(prefix: string): Record<string, string> {
    return Object.fromEntries(
        [1, 2, 4, 6, 8].map((step) => [prefix + step, `calc(var(--spacing) * ${step})`]),
    );
}

test('spacing prefers existing axis utilities, handles active breakpoints and respects inline values', () => {
    const padding = {
        key: 'tw-p',
        label: 'Padding',
        property: 'padding',
        current: 'p-4',
        choices: ['p-2', 'p-4', 'p-6'],
        compiled: steps('p-'),
        shadowed: false,
    };
    const px = { ...padding, property: 'padding-inline', key: 'tw-px', current: 'px-2' };
    const md = {
        ...padding,
        key: 'tw-md-p',
        breakpoint: 'md',
        matches: true,
        current: 'md:p-4',
        choices: ['md:p-4', 'md:p-8'],
    };
    const fields = [padding, md, px];
    assert.equal(spacingField(fields, {}, 'left'), px);
    assert.equal(spacingField(fields, {}, 'top'), md);
    assert.equal(spacingField(fields, { 'padding-top': '8px' }, 'top'), undefined);
    assert.equal(spacingField([{ ...padding, shadowed: true }], {}, 'bottom'), undefined);
    assert.equal(spacingChange('top', 38, md, 5).value, 'md:p-8');
    assert.equal(spacingChange('top', 22, md, 5).value, undefined);
    const fractional = { ...padding, choices: ['p-1', 'p-2'] };
    assert.equal(spacingChange('top', 4.8, fractional, 3.25).value, 'p-1');
    assert.equal(spacingChange('top', 4.9, fractional, 3.25).value, 'p-2');
    assert.equal(spacingChange('right', -1).value, '0px');
    assert.equal(spacingChange('gap-y', 32).key, 'gap');
});

test('dragging a spacing grip preserves the active Tailwind priority', () => {
    const gap = {
        key: 'tw-gap',
        label: 'Gap',
        property: 'gap',
        current: 'gap-2',
        choices: ['gap-2', 'gap-4', 'gap-2!', 'gap-4!'],
        compiled: steps('gap-'),
        shadowed: false,
    };

    const draft = spacingField([gap], { 'tw-gap': 'gap-2!' }, 'gap-y');
    assert.equal(spacingChange('gap-y', 16, draft).value, 'gap-4!');
    const plain = spacingField([gap], {}, 'gap-y');
    assert.equal(spacingChange('gap-y', 16, plain).value, 'gap-4');
    const blocked = spacingField([gap], {}, 'gap-y', ['gap']);
    assert.deepEqual(spacingChange('gap-y', 16, blocked), {
        key: 'gap',
        value: '16px',
        label: '16 px',
    });
});

test('Vue handles use real grid gaps, excluding margins and descendants', () => {
    const view = {
        id: 'a',
        x: 10,
        y: 15,
        w: 240,
        h: 120,
        element: { style: { display: 'grid', gap: '8px', 'padding-top': '12px' } },
    } as ChildView;
    const child = { x: 20, y: 27, w: 50, h: 60, parentId: 'a' } as ChildView;
    const grips = spacingGrips(view, [
        child,
        { ...child, x: 78 },
        { ...child, x: 136, parentId: 'b' },
        { ...child, x: 160 },
    ]);
    assert.deepEqual(
        grips.map((grip) => grip.side),
        ['top', 'gap-x'],
    );
    assert.deepEqual(grips[1].area, { x: 60, y: 12, w: 8, h: 60 });
});

test('a gesture builds an independent Vue draft and resetting the last field removes the override', () => {
    const initial = {
        path: 'Board.vue',
        values: { title: 'Example' },
        nested: { a: { gap: '8px' }, b: { key: 3 } },
    };
    const next = editInstance(initial, 'a', { gap: '24px' });
    assert.deepEqual(next.nested?.a, { gap: '24px' });
    assert.deepEqual(initial.nested.a, { gap: '8px' });
    assert.deepEqual(editInstance(next, 'a', { gap: undefined }).nested, { b: { key: 3 } });
});

test('fit one axis to free children without moving them or exposing hidden content', () => {
    const page = empty();
    const frame = add(page, 'frame', 30, 20);
    const layer = add(page, 'rect', 40, 20, frame.id);
    layer.w = 140;
    add(page, 'rect', -200, 200, frame.id).hidden = true;

    function measure(id: string): { w: number; h: number; x: number; y: number } {
        return {
            ...absolute(page, id),
            w: node(page, id)!.w,
            h: node(page, id)!.h,
        };
    }

    const before = measure(layer.id);
    const fit = fitFreeFrame(page, frame, 'e', measure)!;
    assert.deepEqual(fit.patch, { x: 70, w: 140, widthMode: 'fixed' });
    Object.assign(frame, fit.patch);

    for (const item of fit.offsets) {
        Object.assign(node(page, item.id)!, item);
    }

    assert.deepEqual(measure(layer.id), before);
});

test('layer drops can move into another container and cannot cross a conditional sibling', () => {
    const source =
        '<template><main><div><p>A</p></div><section><p>B</p><p v-if="ok">C</p><p>D</p></section></main></template>';
    const { entry } = instrumentEntry(source);
    const [, div, site, section, currentSite, , d] = entry.elements;
    assert.equal(moveSteps(entry, currentSite.id, d.id, 'after'), undefined);
    assert.equal(moveSteps(entry, div.id, site.id, 'inside'), undefined);
    assert.equal(moveSteps(entry, div.id, section.id, 'before'), undefined);
    const steps = moveSteps(entry, site.id, section.id, 'inside')!;
    assert.match(restructure(source, steps).entry.source, /<p>D<\/p><p>A<\/p><\/section>/);
});

async function swapped(tag: string, decl = 'title?: string'): Promise<EntrySource> {
    const source =
        '<script setup>import Old from "./Old.vue"</script>\n<template><main>' +
        tag +
        '</main></template>';
    const site = instrumentEntry(source).entry.sites[0];
    const steps = [{ kind: 'swap' as const, id: site.id, path: 'New.vue' }];
    const imports = await planImports(
        source,
        '/Board.vue',
        steps,
        async (path) => '/' + path,
        async (path) => path.slice(1),
        async (file) =>
            '<script setup lang="ts">defineProps<{' +
            (file === '/Old.vue' ? 'title?:string;count?:number' : decl) +
            '}>()</script><template><p /></template>',
    );

    return restructure(source, steps, undefined, imports).entry;
}

test('a swap preserves compatible bound props, conditionals, events and component identity', async () => {
    const result = await swapped(
        '<Old v-if="visible" :title="heading" :count="2" @click="select"></Old>',
    );
    assert.match(result.source, /import New from ".\/New.vue"/);
    assert.match(result.source, /<New v-if="visible" :title="heading" @click="select"><\/New>/);
    assert.doesNotMatch(result.source, /:count/);
    assert.equal(result.sites[0].name, 'New');
});
test('swap protects expressions, incompatible required props and slots', async () => {
    await assert.rejects(swapped('<Old :count="counter"/>'), /bound prop/);
    await assert.rejects(swapped('<Old title="Test"/>', 'title: number'), /required props/);
    await assert.rejects(swapped('<Old><p>Slot</p></Old>'), /slot content/);
});
