import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { parse } from 'postcss';

import { add, empty } from '../src/core/model.ts';
import { elementClasses, previewEdits } from '../src/core/utilities.ts';
import { planStyles } from '../src/editor/inspector/styleEdits.ts';
import { rebaseDrafts } from '../src/editor/review/rebase.ts';
import { readClasses } from '../src/frameworks/shared/compiledClasses.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import {
    classTable,
    compiledFamilies,
    utilityFamilies,
} from '../src/frameworks/shared/tailwind.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { classesWith, fieldsOf, utilitiesFor } from './tailwindClasses.ts';

const source = `<script setup lang="ts">const dark=false</script>
<template>
    <article class='relative p-6  md:p-8 hover:bg-peach
        rounded-2xl bg-lagoon text-shell'>
        <h2 class="font-display text-[32px] font-semibold tracking-tight">Hello</h2>
        <div class="p-6 p-8" />
        <span class="text-ink" :class="dark ? 'text-white' : ''">Dynamic</span>
        <div class="rounded-xl" style="border-radius: 9px" />
        <aside class="p-[20px] bg-rose-600 hover:bg-rose-950" />
        <div class="p-6 p-[20px]" />
    </article>
</template>`;

test('single-edge padding extends an earlier class and never competes with a stronger one', async () => {
    async function leftPadding(classes: string): Promise<string | undefined> {
        const { fields } = (await utilitiesFor(classes))(classes);

        return fields.find((field) => field.key === 'tw-pl')?.current;
    }

    for (const classes of ['p-4 md:p-8', 'p-4 px-2', 'p-4 ps-2', 'p-4 p-6', 'md:p-8', 'flex']) {
        assert.equal(await leftPadding(classes), '', classes);
    }

    assert.equal(await leftPadding('p-4 [padding-left:2px]'), '[padding-left:2px]');

    for (const classes of ['p-4!', 'px-2!', 'pl-2 pl-4']) {
        assert.equal(await leftPadding(classes), undefined, classes);
    }
});

test('important choices are offered only when they suppress no other class', async () => {
    for (const [classes, expected] of [
        ['p-4', true],
        ['p-4!', true],
        ['p-4 px-2', false],
        ['p-4 md:p-8', false],
        ['p-4 hover:pl-2', false],
        ['p-4 md:gap-2', true],
    ] as const) {
        const { fields } = (await utilitiesFor(classes))(classes);
        const padding = fields.find((field) => field.key === 'tw-p')!;
        assert.equal(padding.choices.includes('p-6!'), expected, classes);
    }
});

test('a design edit replaces the class that already controls the property', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-tw-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');

    function margins(value: string): Record<string, string> {
        return Object.fromEntries(
            ['top', 'right', 'bottom', 'left'].map((side) => ['margin-' + side, value]),
        );
    }

    const cases: [classes: string, edits: Record<string, string>, expected: string | undefined][] =
        [
            ['text-xl leading-none', { 'line-height': '1.25' }, 'text-xl leading-tight'],
            ['leading-6', { 'line-height': '32px' }, 'leading-8'],
            ['leading-[1.1]', { 'line-height': '1.5' }, 'leading-normal'],
            ['leading-none', { 'line-height': '1.23' }, undefined],
            ['tracking-tight', { 'letter-spacing': '0px' }, 'tracking-normal'],
            ['tracking-normal', { 'letter-spacing': '-0.5px' }, 'tracking-tight'],
            ['tracking-[-0.02em]', { 'letter-spacing': '0.5px' }, 'tracking-wide'],
            ['w-80 text-left', { 'text-align': 'center' }, 'w-80 text-center'],
            ['italic', { 'font-style': 'normal' }, 'not-italic'],
            ['underline', { 'text-decoration-line': 'none' }, 'no-underline'],
            ['underline', { 'text-decoration-line': 'line-through' }, 'line-through'],
            ['opacity-50', { opacity: '0.72' }, 'opacity-72'],
            ['opacity-50', { opacity: '1' }, 'opacity-100'],
            ['mt-4', { 'margin-top': '8px' }, 'mt-2'],
            ['mt-4', { 'margin-top': '-8px' }, '-mt-2'],
            ['-mt-2', { 'margin-top': '0px' }, 'mt-0'],
            ['ml-auto', { 'margin-left': '4px' }, 'ml-1'],
            ['m-4', margins('8px'), 'm-2'],
            ['m-4', { 'margin-left': '8px' }, 'm-4 ml-2'],
            ['mx-4', { 'margin-left': '8px' }, 'mx-4 ml-2'],
            ['px-4', { 'padding-left': '24px' }, 'px-4 pl-6'],
            ['flex gap-x-4 gap-y-2', { 'row-gap': '16px' }, 'flex gap-x-4 gap-y-4'],
            ['font-sans', { 'font-family': 'var(--font-display)' }, 'font-display'],
            ['font-sans font-bold', { 'font-weight': '400' }, 'font-sans font-normal'],
            ['max-w-80', { 'max-width': '384px' }, 'max-w-96'],
            ['max-w-[600px]', { 'max-width': '320px' }, 'max-w-80'],
            ['text-[1.5rem]', { 'font-size': '20px' }, 'text-xl'],
            ['border-[3px]', { 'border-width': '2px' }, 'border-2'],
            ['shadow-sm', { 'box-shadow': 'none' }, 'shadow-none'],
            ['flex gap-[3rem]', { gap: '16px' }, 'flex gap-4'],
            ['bg-black/50', { 'background-color': 'var(--color-ink)' }, 'bg-ink'],
            // Tailwind places these after the class that also sets the property.
            ['size-5', { width: '48px' }, 'size-5 w-12'],
            ['text-xl', { 'line-height': '1.25' }, 'text-xl leading-tight'],
            ['border', { 'border-style': 'dashed' }, 'border border-dashed'],
            // No choice has this effect, so the editor must ask first.
            ['size-5', { width: '49px' }, undefined],
            ['blur-sm', { filter: 'blur(12px)' }, undefined],
            ['border-b', { 'border-width': '2px' }, undefined],
            ['rounded-t-lg', { 'border-radius': '8px' }, undefined],
            ['text-xl/6', { 'font-size': '24px' }, undefined],
            ['inline-12', { width: '24px' }, undefined],
            // One side has its own class, so a class for all sides would miss it.
            ['rounded-lg rounded-r-3xl', { 'border-radius': '12px' }, undefined],
            ['border border-x-4', { 'border-width': '2px' }, undefined],
            ['flex hidden', { display: 'grid' }, undefined],
            // A class for another style is no reason to ask.
            ['size-5', { opacity: '0.5' }, 'size-5 opacity-50'],
            ['size-5', { opacity: '0.505' }, 'inline'],
        ];
    const path = 'src/Styles.vue';
    const template = cases.map(([classes]) => `<p class="${classes}">Text</p>`).join('\n');
    await writeFile(join(root, path), `<template><main>\n${template}\n</main></template>`);
    const { entry } = await buildPreview(await viteProject(root), path);
    const [, ...elements] = entry!.elements;

    for (const [index, [classes, edits, expected]] of cases.entries()) {
        const site = elements[index];
        const label = classes + ' ' + JSON.stringify(edits);
        const plan = planStyles(
            {
                values: {},
                utilities: fieldsOf(entry!, site).map((field) => ({ ...field, rootSize: 16 })),
                classStyles: elementClasses(entry!.utilities, site.element!)?.classStyles,
                spacing: 4,
                styleValues: { 'font-size': '20px' },
            },
            edits,
        );

        if (expected === 'inline') {
            assert.deepEqual(plan.changes, edits, label);
            continue;
        }

        if (! expected) {
            assert.ok(plan.conflict, label);
            continue;
        }

        const changes = plan.changes as Record<string, string>;
        assert.ok(changes, label);
        assert.equal(classesWith(entry!, site, { [site.id]: changes }), expected, label);
        assert.deepEqual(previewEdits(entry, { [site.id]: changes }).nested[site.id], {}, label);
    }
});

test('static utility choices are compiled by Tailwind and preserve variants, whitespace and draft overrides', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-tw-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/Card.vue';
    const file = join(root, path);
    const cssFile = join(root, project.css!);
    const sheet = await readFile(cssFile, 'utf8');
    await writeFile(file, source);
    const before = await buildPreview(project, path);
    const entry = before.entry!;
    const [card, heading, ambiguous, dynamic, inline] = entry.elements;
    const fields = fieldsOf(entry, card);
    assert.equal(entry.utilities?.compiled['rounded-xl'], '.75rem');
    assert.equal(entry.utilities?.compiled['text-xl'], '1.25rem');
    assert.equal(entry.utilities?.compiled['font-bold'], '700');

    const scoped = readClasses(
        parse(`
            .nested { --radius-xl: 2rem }
            :root { --radius-xl: .75rem }
            @layer utilities { .rounded-xl { border-radius: var(--radius-xl) } }
        `),
    );
    const scopedFamilies = compiledFamilies(utilityFamilies('', ''), scoped, '');
    assert.equal(classTable(scopedFamilies, scoped, '').compiled['rounded-xl'], undefined);

    assert.ok(fields.find((utility) => utility.key === 'tw-p')?.choices.includes('p-12'));
    assert.ok(fields.find((utility) => utility.key === 'tw-bg')?.choices.includes('bg-moss'));
    assert.ok(fields.find((utility) => utility.key === 'tw-color')?.choices.includes('text-peach'));
    assert.ok(
        fieldsOf(entry, heading)
            .find((utility) => utility.key === 'tw-size')
            ?.choices.includes('text-4xl'),
    );
    assert.ok(! fieldsOf(entry, ambiguous).some((field) => field.key === 'tw-p'));

    // The page shows which of the two classes this element has.
    for (const [shown, key] of [
        ['text-ink', 'tw-color'],
        ['text-ink text-white', undefined],
    ] as const) {
        const color = fieldsOf(entry, dynamic, shown).find(({ property }) => property === 'color');
        assert.equal(color?.key, key);
    }

    assert.ok(fieldsOf(entry, inline).find((utility) => utility.key === 'tw-rounded')?.shadowed);
    const aside = fieldsOf(entry, entry.elements[5]);
    assert.ok(aside.find((utility) => utility.key === 'tw-bg')?.choices.includes('bg-rose-700'));
    assert.ok(aside.find((utility) => utility.key === 'tw-p')?.choices.includes('p-8'));
    assert.ok(! fieldsOf(entry, entry.elements[6]).some((field) => field.key === 'tw-p'));
    assert.match(before.css, /\.p-12\s*\{/);
    assert.match(before.css, /\.text-4xl\s*\{/);
    const selected = { [card.id]: { 'tw-p': 'p-12', 'tw-bg': 'bg-moss' } };
    const all = {
        ...selected,
        [heading.id]: { 'tw-size': 'text-4xl', 'tw-weight': 'font-bold', 'padding-top': '10px' },
    };
    const draft = patchEntry(entry, all);
    const expected = source.replace('p-6  md:p-8', 'p-12  md:p-8').replace('bg-lagoon', 'bg-moss');
    assert.equal(
        draft.code,
        expected.replace(
            'text-[32px] font-semibold tracking-tight"',
            'text-4xl font-bold tracking-tight" style="padding-top: 10px;"',
        ),
    );
    const live = previewEdits(entry, all);
    assert.match(classesWith(entry, card, all), /p-12 md:p-8 hover:bg-peach/);
    assert.equal(
        classesWith(entry, heading, all),
        'font-display text-4xl font-bold tracking-tight',
    );
    assert.deepEqual(live.nested[heading.id], { 'padding-top': '10px' });
    assert.deepEqual(previewEdits(entry, {}).classes, {});

    for (const invalid of [
        'p-9" @click="alert(1)',
        'text-lg',
        'md:p-4',
        'p-6 bg-moss',
        'p-[url(x)]',
    ]) {
        assert.throws(() => patchEntry(entry, { [card.id]: { 'tw-p': invalid } }), /utility/i);
    }

    await assert.rejects(
        applyPreview(
            project,
            path,
            before.version!,
            { [card.id]: { 'tw-bg': 'bg-not-a-color' } },
            () => true,
        ),
        /utility/i,
    );
    assert.equal(await readFile(file, 'utf8'), source);
    const result = await applyPreview(project, path, before.version!, selected, () => true);
    assert.equal(await readFile(file, 'utf8'), expected);
    assert.equal(await readFile(cssFile, 'utf8'), sheet);
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    layer.source = { path: 'demo/' + path, vite: project.id, values: {}, nested: all };
    rebaseDrafts(page, layer.id, selected, entry, result.entry!);
    assert.equal(patchEntry(result.entry!, layer.source.nested!).code, draft.code);
    const fresh = await buildPreview(project, path);
    assert.equal(fresh.entry!.source, expected);
    assert.match(fresh.js, /p-12/);
    assert.match(fresh.css, /\.bg-moss\s*\{/);
    // Build the temporary app without the editor's preview plugin or in-memory palette.
    const { build } = await import('vite');
    const normal = await build({
        root,
        configLoader: 'runner',
        logLevel: 'silent',
        build: { write: false, minify: false },
    });
    assert.ok(! Array.isArray(normal) && 'output' in normal);
    const css = normal.output.find(
        (asset) => asset.type === 'asset' && asset.fileName.endsWith('.css'),
    );
    assert.ok(css?.type === 'asset');
    assert.match(String(css.source), /\.p-12\s*\{/);
    await writeFile(cssFile, ':root { --ink:#000 }');
    const plain = await buildPreview(project, path);
    assert.ok(! plain.entry!.elements[0].element?.classes);
    assert.ok(! plain.entry!.utilities);
    await assert.rejects(
        applyPreview(
            project,
            path,
            plain.version!,
            { [plain.entry!.elements[0].id]: { 'tw-p': 'p-2' } },
            () => true,
        ),
        /utility/i,
    );
});

test('spacing and size overrides round trip through source and preview', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-size-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/Sidebar.vue';
    const file = join(root, path);
    await writeFile(file, '<template><nav class="subhead gap-6 p-32" /></template>');
    const before = await buildPreview(project, path);
    const [site] = before.entry!.elements;
    const { id } = site;
    const edits = {
        [id]: { 'tw-gap': 'gap-6!', 'tw-p': 'p-4!', 'tw-width': 'w-48!', 'tw-height': 'h-16!' },
    };
    const classes = 'subhead gap-6! p-4! w-48! h-16!';
    assert.equal(classesWith(before.entry!, site, edits), classes);
    const result = await applyPreview(project, path, before.version!, edits, () => true);
    assert.equal(
        await readFile(file, 'utf8'),
        '<template><nav class="' + classes + '" /></template>',
    );
    const [updated] = result.entry!.elements;
    assert.equal(
        classesWith(result.entry!, updated, { [updated.id]: { 'tw-gap': 'gap-3!' } }),
        classes.replace('gap-6!', 'gap-3!'),
    );
});
