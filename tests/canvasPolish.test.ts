import assert from 'node:assert/strict';
import { test } from 'node:test';

import { planImports } from '../engine/componentImports.ts';
import { restructure } from '../engine/structure.ts';
import { componentHeight, fitFreeFrame } from '../resources/ts/playground/canvasSizing.ts';
import { absolute, add, empty, node } from '../resources/ts/playground/model.ts';
import { editInstance } from '../resources/ts/preview/instanceChanges.ts';
import { instrumentEntry } from '../resources/ts/preview/instrument.ts';
import { moveSteps } from '../resources/ts/preview/templateDrag.ts';
import { spacingChange, spacingField, spacingGrips } from '../resources/ts/preview/vueSpacing.ts';

import type { ChildView } from '../resources/ts/preview/session.ts';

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

test('spacing prefers existing axis utilities, handles active breakpoints and respects inline values', () => {
    const padding = {
        key: 'tw-p',
        label: 'Padding',
        property: 'padding',
        current: 'p-4',
        choices: ['p-2', 'p-4', 'p-6'],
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
    assert.equal(spacingChange('right', - 1).value, '0px');
    assert.equal(spacingChange('gap-y', 32).key, 'gap');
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
        grips.map((g) => g.side),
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
    const d = empty();
    const frame = add(d, 'frame', 30, 20);
    const a = add(d, 'rect', 40, 20, frame.id);
    a.w = 140;
    add(d, 'rect', - 200, 200, frame.id).hidden = true;
    const measure = (id: string) => ({ ...absolute(d, id), w: node(d, id)!.w, h: node(d, id)!.h });
    const before = measure(a.id);
    const fit = fitFreeFrame(d, frame, 'e', measure)!;
    assert.deepEqual(fit.patch, { x: 70, w: 140, widthMode: 'fixed' });
    Object.assign(frame, fit.patch);
    for (const item of fit.offsets) Object.assign(node(d, item.id)!, item);
    assert.deepEqual(measure(a.id), before);
});

test('layer drops can move into another container and cannot cross a conditional sibling', () => {
    const source =
        '<template><main><div><p>A</p></div><section><p>B</p><p v-if="ok">C</p><p>D</p></section></main></template>';
    const { entry } = instrumentEntry(source);
    const [, div, a, section, b, , d] = entry.elements;
    assert.equal(moveSteps(entry, b.id, d.id, 'after'), undefined);
    assert.equal(moveSteps(entry, div.id, a.id, 'inside'), undefined);
    assert.equal(moveSteps(entry, div.id, section.id, 'before'), undefined);
    const steps = moveSteps(entry, a.id, section.id, 'inside')!;
    assert.match(restructure(source, steps).entry.source, /<p>D<\/p><p>A<\/p><\/section>/);
});

async function swapped(tag: string, decl = 'title?: string') {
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
        async (p) => '/' + p,
        async (p) => p.slice(1),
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
