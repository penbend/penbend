import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { readChildren } from '../src/editor/preview/session.ts';
import { type NestedValues, patchEntry } from '../src/frameworks/shared/nested.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { classesWith, fieldsOf, utilitiesFor } from './tailwindClasses.ts';

test('inline layout captures computed styles and safely edits only supported layout values', () => {
    const { entry } = instrumentEntry(
        '<template><main style="display: flex; margin: 0"><div></div></main></template>',
    );
    const id = entry.elements[0].id;
    const style = {
        display: 'grid',
        gap: '12px',
        'grid-template-columns': 'repeat(3, minmax(0, 1fr))',
        'align-items': 'center',
        'justify-content': 'space-between',
        'flex-direction': 'column',
        'flex-wrap': 'wrap',
    };
    const [view] = readChildren(entry, [{ id, x: 0, y: 0, w: 200, h: 100, style }]);
    assert.deepEqual(view.element?.style, style);
    const result = patchEntry(entry, { [id]: style });
    assert.match(
        result.code,
        /style="display: grid; margin: 0; gap: 12px; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/,
    );

    for (const [key, value] of [
        ['display', 'none'],
        ['gap', '-1px'],
        ['justify-content', 'center; color:red'],
        ['grid-template-columns', 'repeat(9999, 1fr)'],
        ['flex-wrap', 'arbitrary'],
    ]) {
        assert.throws(() => patchEntry(entry, { [id]: { [key]: value } }), /unsupported/i);
    }
});

test('verified Tailwind layout adds and replaces classes, including existing breakpoint controls, and writes selected changes', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'vue-layout-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const path = 'src/Layout.vue';
    const file = join(directory, path);
    const source = `<script setup>const custom='flex'</script>
<template>
    <main>
        <section class='grid  gap-4 sm:grid-cols-2 hover:gap-8 md:gap-6'>Grid</section>
        <header class="flex items-center justify-between">Flex</header>
        <div :class="custom">Dynamic</div>
        <aside class="flex grid gap-[3rem] grid-cols-[1fr_auto]">Custom</aside>
    </main>
</template>`;
    await writeFile(file, source);
    const before = await buildPreview(project, path);
    const entry = before.entry!;
    const [main, grid, flex, dynamic, conflict] = entry.elements;
    const fields = fieldsOf(entry, grid);
    assert.ok(
        fields
            .find((utility) => utility.key === 'tw-sm-columns')
            ?.choices.includes('sm:grid-cols-3'),
    );
    assert.ok(fields.find((utility) => utility.key === 'tw-md-gap')?.choices.includes('md:gap-2'));
    // The class comes from the script, so the field knows it.
    assert.equal(
        fieldsOf(entry, dynamic).find((utility) => utility.key === 'tw-display:1')?.current,
        'flex',
    );
    const conflicting = fieldsOf(entry, conflict);
    assert.ok(! conflicting.some((utility) => utility.key === 'tw-display'));
    assert.deepEqual(
        ['tw-gap', 'tw-columns'].map(
            (key) => conflicting.find((utility) => utility.key === key)?.current,
        ),
        ['gap-[3rem]', 'grid-cols-[1fr_auto]'],
    );
    const edits: NestedValues = {
        [main.id]: {
            'tw-display': 'flex',
            'tw-direction': 'flex-col',
            'tw-p': 'p-4',
            'tw-gap': 'gap-3',
            'border-radius': '8px',
        },
        [grid.id]: {
            'tw-sm-columns': 'sm:grid-cols-3',
            'tw-gap': 'gap-8',
            'tw-columns': 'grid-cols-1',
        },
        [flex.id]: {
            'tw-items': 'items-end',
            'tw-justify': 'justify-center',
            'tw-wrap': 'flex-wrap',
        },
    };
    const draft = patchEntry(entry, edits);
    assert.equal(classesWith(entry, main, edits), 'flex flex-col p-4 gap-3');
    assert.equal(
        classesWith(entry, grid, edits),
        'grid gap-8 sm:grid-cols-3 hover:gap-8 md:gap-6 grid-cols-1',
    );
    assert.equal(classesWith(entry, flex, edits), 'flex items-end justify-center flex-wrap');
    assert.ok(draft.code.includes('class="flex flex-col p-4 gap-3"'));
    assert.ok(draft.code.includes('style="border-radius: 8px;"'));
    assert.equal(await readFile(file, 'utf8'), source);

    for (const value of [
        'sm:grid-cols-99',
        'md:grid-cols-2',
        'sm:grid-cols-2" @click="x',
        'hidden',
    ]) {
        assert.throws(
            () => patchEntry(entry, { [grid.id]: { 'tw-sm-columns': value } }),
            /utility/i,
        );
    }

    const selected = { ...edits, [grid.id]: { 'tw-sm-columns': 'sm:grid-cols-3' } };
    const result = await applyPreview(project, path, before.version!, selected, () => true);
    assert.equal(await readFile(file, 'utf8'), patchEntry(entry, selected).code);
    assert.match(result.entry!.source, /grid {2}gap-4 sm:grid-cols-3 hover:gap-8 md:gap-6/);
    assert.match(result.css, /grid-template-columns: repeat\(3,/);
    assert.equal((await buildPreview(project, path)).entry!.source, result.entry!.source);
});

test('visual alignment follows flex direction, reverse wrapping and RTL', async () => {
    const { alignmentAt } = await import('../src/core/layout.ts');
    assert.deepEqual(alignmentAt(2, 'row', 'nowrap'), { justify: 2, items: 0 });
    assert.deepEqual(alignmentAt(2, 'column', 'nowrap'), { justify: 0, items: 2 });
    assert.deepEqual(alignmentAt(2, 'column-reverse', 'wrap-reverse'), { justify: 2, items: 0 });
    assert.deepEqual(alignmentAt(2, 'row', 'nowrap', true), { justify: 0, items: 0 });
    assert.deepEqual(alignmentAt(4, 'row-reverse', 'wrap'), { justify: 1, items: 1 });
});

test('mixed and important layout values get no competing classes, and a custom value is replaced', async () => {
    const source =
        'flex hidden flex-row !flex-col gap-[3rem] grid-cols-2 grid-cols-[2fr_auto] sm:grid-cols-3 sm:grid-cols-[1fr_auto] [align-items:baseline]';
    const { fields } = (await utilitiesFor(source))(source);
    const base = fields.filter((utility) => ! utility.breakpoint);

    for (const property of ['display', 'flex-direction', 'grid-template-columns']) {
        assert.ok(! fields.some((utility) => utility.property === property), property);
    }

    assert.equal(base.find((utility) => utility.key === 'tw-gap')?.current, 'gap-[3rem]');
    assert.equal(
        base.find((utility) => utility.key === 'tw-items')?.current,
        '[align-items:baseline]',
    );
});

test('responsive fields follow project media rules and report the active viewport independently', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'vue-rules-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const file = join(directory, 'src/style.css');
    await writeFile(
        file,
        (await readFile(file, 'utf8')) +
            '\n@theme { --breakpoint-sm: 41rem; --breakpoint-reading: 50rem; }',
    );
    await writeFile(
        join(directory, 'src/Responsive.vue'),
        '<template><section class="grid sm:grid-cols-2 reading:gap-6">Page</section></template>',
    );
    const { entry } = await buildPreview(project, 'src/Responsive.vue');
    const site = entry!.elements[0];
    const fields = fieldsOf(entry!, site);
    const sm = fields.find((utility) => utility.key === 'tw-sm-columns')!;
    assert.match(sm.media ?? '', /41rem/);
    assert.match(fields.find((utility) => utility.key === 'tw-reading-gap')?.media ?? '', /50rem/);

    for (const active of [true, false]) {
        const [view] = readChildren(entry!, [{ id: site.id, x: 0, y: 0, w: 10, h: 10 }], {
            [sm.media!]: active,
        });
        assert.equal(
            view.element?.utilities?.find((utility) => utility.key === sm.key)?.matches,
            active,
        );
    }

    assert.equal(sm.matches, undefined);
});
test('add a new breakpoint override to an existing container without disturbing base or hover classes', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'vue-breakpoint-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const file = 'src/LayoutTest.vue';
    await writeFile(
        join(directory, file),
        '<template><section class="flex gap-2 hover:gap-6">Demo</section></template>',
    );
    const { entry } = await buildPreview(project, file);
    const site = entry!.elements[0];
    const field = fieldsOf(entry!, site).find((utility) => utility.key === 'tw-md-direction');
    assert.ok(field?.media);
    const patch = patchEntry(entry!, {
        [site.id]: { 'tw-md-direction': 'md:flex-col', 'tw-lg-gap': 'lg:gap-8' },
    });
    assert.match(patch.code, /flex gap-2 hover:gap-6 md:flex-col lg:gap-8/);
});
