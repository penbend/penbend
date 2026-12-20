import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { add, empty } from '../src/core/model.ts';
import { previewEdits } from '../src/core/utilities.ts';
import { rebaseDrafts } from '../src/editor/interactions/rebase.ts';
import { classFields, utilityFamilies } from '../src/frameworks/shared/tailwind.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { patchEntry } from '../src/frameworks/vue/nested.ts';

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

test('single-edge padding can extend a uniform utility without competing with other rules', () => {
    function offersLeftPadding(classes: string): boolean {
        const families = utilityFamilies('', classes);
        const fields = classFields(classes, undefined, families, true);

        return fields.some((field) => field.key === 'tw-pl' && field.choices.includes('pl-2'));
    }

    assert.ok(offersLeftPadding('p-4 md:p-8'));

    for (const classes of ['p-4!', 'p-4 p-6', 'p-4 ps-2', 'p-4 px-2', 'p-4 [padding-left:2px]']) {
        assert.equal(offersLeftPadding(classes), false, classes);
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
    const fields = card.element!.classes!.fields;
    assert.ok(fields.find((utility) => utility.key === 'tw-p')?.choices.includes('p-12'));
    assert.ok(fields.find((utility) => utility.key === 'tw-bg')?.choices.includes('bg-moss'));
    assert.ok(fields.find((utility) => utility.key === 'tw-color')?.choices.includes('text-peach'));
    assert.ok(
        heading
            .element!.classes!.fields.find((utility) => utility.key === 'tw-size')
            ?.choices.includes('text-4xl'),
    );
    assert.ok(! ambiguous.element!.classes?.fields.length);
    assert.ok(! dynamic.element!.classes?.fields.length);
    assert.ok(inline.element!.classes?.fields[0].shadowed);
    const aside = entry.elements[5].element!.classes!;
    assert.ok(
        aside.fields.find((utility) => utility.key === 'tw-bg')?.choices.includes('bg-rose-700'),
    );
    assert.ok(aside.fields.find((utility) => utility.key === 'tw-p')?.choices.includes('p-8'));
    assert.ok(! entry.elements[6].element?.classes?.fields.length);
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
    assert.match(live.classes[card.id], /p-12 {2}md:p-8 hover:bg-peach/);
    assert.equal(live.classes[heading.id], 'font-display text-4xl font-bold tracking-tight');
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
    const id = before.entry!.elements[0].id;
    const edits = {
        [id]: { 'tw-gap': 'gap-6!', 'tw-p': 'p-4!', 'tw-width': 'w-48!', 'tw-height': 'h-16!' },
    };
    const classes = 'subhead gap-6! p-4! w-48! h-16!';
    assert.equal(previewEdits(before.entry, edits).classes[id], classes);
    const result = await applyPreview(project, path, before.version!, edits, () => true);
    assert.equal(
        await readFile(file, 'utf8'),
        '<template><nav class="' + classes + '" /></template>',
    );
    const updatedId = result.entry!.elements[0].id;
    assert.equal(
        previewEdits(result.entry, { [updatedId]: { 'tw-gap': 'gap-3!' } }).classes[updatedId],
        classes.replace('gap-6!', 'gap-3!'),
    );
});
