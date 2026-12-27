import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { add, empty } from '../src/core/model.ts';
import { rebaseDrafts, templateConflict } from '../src/editor/review/rebase.ts';
import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { resolveDraft, type Step } from '../src/frameworks/shared/structure.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const source = `<script setup lang="ts">const title='First'</script>
<template>
    <article>
        <p>{{ title }}</p>
        <p>Second</p>
        <footer><span>End</span></footer>
        <h2 v-if="title">Conditional</h2>
        <h2 v-else>Empty</h2>
    </article>
</template>
<style scoped>p { color: red }</style>`;
const original = instrumentEntry(source).entry;
const [root, first, second, footer, end, conditional] = targets(original);
const steps: Step[] = [
    { kind: 'up', id: second.id },
    { kind: 'nest', id: first.id, parent: footer.id },
    { kind: 'wrap', id: second.id },
    { kind: 'insert', id: 'n2', tag: 'h3', text: 'Hi <Vue> & {{ title }}' },
    { kind: 'remove', id: end.id },
];
test('structure operations retain identities, code and safe literal text', () => {
    const draft = restructure(source, steps).entry;
    const code = draft.source;
    assert.deepEqual(
        targets(draft).map((site) => site.id),
        [
            root.id,
            'n2',
            second.id,
            'n3',
            footer.id,
            first.id,
            conditional.id,
            original.elements.at(-1)!.id,
        ],
    );
    assert.match(
        code,
        /<div>\s*<p>Second<\/p>\s*<h3>Hi &lt;Vue&gt; &amp; &#123;&#123; title &#125;&#125;<\/h3>\s*<\/div>/,
    );
    assert.match(code, /<footer>\s*<p>{{ title }}<\/p>\s*<\/footer>/);
    assert.ok(code.endsWith(source.slice(source.indexOf('<h2 v-if'))));
    assert.ok(code.startsWith(source.slice(0, source.indexOf('<article>'))));
    assert.match(
        patchEntry(draft, { [first.id]: { color: '#112233' } }).code,
        /<p style="color: #112233;">{{ title }}/,
    );
    assert.equal(
        restructure(source, [
            { kind: 'down', id: first.id },
            { kind: 'up', id: first.id },
        ]).entry.source,
        source,
    );
});

test('rejects root deletion, conditional moves, cycles, raw tags and invalid targets', () => {
    for (const step of [
        { kind: 'remove', id: root.id },
        { kind: 'remove', id: conditional.id },
        { kind: 'nest', id: footer.id, parent: end.id },
        { kind: 'nest', id: first.id, parent: first.id },
        { kind: 'insert', id: first.id, tag: 'script', text: 'bad' },
        { kind: 'insert', id: root.id, tag: 'script', text: 'bad' },
        { kind: 'remove', id: 'stale' },
        { kind: 'replace', id: second.id, code: 'raw' },
        { kind: 'down', id: footer.id },
    ]) {
        assert.throws(() => restructure(source, [step as Step]));
    }
});

test('a structural Vite draft builds without writing, applies once, and rebases another variant by identity', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'canvas-tree-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const path = 'src/Example.vue';
    const file = join(directory, path);
    await writeFile(file, source);
    const base = await buildPreview(project, path);
    const structure = { version: base.version!, steps };
    const draft = await buildPreview(project, path, { draft: structure });
    assert.equal(draft.entry!.source, restructure(source, steps).entry.source);
    assert.match(draft.js, /Hi <Vue> & {{ title }}/);
    assert.equal(await readFile(file, 'utf8'), source);
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 0, 400);
    const shared = { path: 'demo/' + path, vite: project.id, values: {} };
    layer.source = { ...shared, structure, nested: { n3: { 'font-size': '24px' } } };
    currentLayer.source = { ...shared, nested: { [first.id]: { color: '#123456' } } };
    await assert.rejects(
        applyPreview(project, path, base.version!, {}, () => false, structure),
        /connection changed/,
    );
    const after = await applyPreview(project, path, base.version!, {}, () => true, structure);
    assert.equal(await readFile(file, 'utf8'), draft.entry!.source);
    rebaseDrafts(page, layer.id, {}, draft.entry!, after.entry!);
    assert.equal(layer.source.structure, undefined);
    assert.match(
        patchEntry(after.entry!, layer.source.nested!).code,
        /<h3 style="font-size: 24px;">Hi/,
    );
    assert.match(
        patchEntry(after.entry!, currentLayer.source.nested!).code,
        /<p style="color: #123456;">{{ title }}/,
    );
    await assert.rejects(
        applyPreview(project, path, base.version!, {}, () => true, structure),
        /changed/,
    );
});

test('swapping identical tags moves pending styles and focus even when template text is unchanged', () => {
    const same = '<template><main><p>Hello</p><p>Hello</p></main></template>';
    const base = instrumentEntry(same).entry;
    const [, site, currentSite] = targets(base);
    const structure = { version: 'v1', steps: [{ kind: 'down' as const, id: site.id }] };
    const draft = restructure(same, structure.steps).entry;
    const style = { color: '#123456' };
    const result = resolveDraft(base, draft, structure, { [site.id]: style }, site.id);
    assert.equal(result.focus, currentSite.id);
    assert.equal(result.structure, undefined);
    assert.deepEqual(result.nested, { [currentSite.id]: style });
});

test('applying a template guards independent variants and edits on removed sites', () => {
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 0, 400);
    const shared = { path: 'demo/Example.vue', vite: 'vite', values: {} };
    const draft = restructure(source, steps).entry;
    layer.source = { ...shared, structure: { version: 'v1', steps } };
    currentLayer.source = { ...shared, nested: { [end.id]: { color: '#123456' } } };
    assert.match(templateConflict(page, layer, draft), /removed/);
    currentLayer.source = { ...shared, structure: { version: 'v1', steps: steps.slice(0, 1) } };
    assert.match(templateConflict(page, layer, draft), /different template/);
    currentLayer.source = { ...shared, nested: { [first.id]: { color: '#123456' } } };
    assert.equal(templateConflict(page, layer, draft), '');
});

test('style writes rebase only template drafts that share the current baseline', () => {
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 0, 400);
    const c = add(page, 'vue', 0, 800);
    const shared = { path: 'demo/Example.vue', vite: 'vite', values: {} };
    const edits = { [first.id]: { color: '#123456' } };
    const after = instrumentEntry(patchEntry(original, edits).code).entry;
    layer.source = { ...shared, nested: edits };
    currentLayer.source = { ...shared, structure: { version: 'v1', steps } };
    c.source = { ...shared, structure: { version: 'stale', steps } };
    rebaseDrafts(page, layer.id, edits, original, after, 'v2', 'v1');
    assert.equal(c.source.structure!.version, 'stale');
    assert.equal(currentLayer.source.structure!.version, 'v2');
    const draft = restructure(after.source, currentLayer.source.structure!.steps);
    assert.match(draft.entry.source, /<footer><p style="color: #123456;">{{ title }}/);
});

test('a pending text edit survives new children, and a text without a place blocks the change', () => {
    const template = '<template><main><div>Original</div></main></template>';
    const base = instrumentEntry(template).entry;
    const id = base.elements[1].id;
    const structure = {
        version: 'v1',
        steps: [{ kind: 'insert', id, tag: 'span', text: 'Extra' }] as Step[],
    };
    const draft = restructure(template, structure.steps).entry;
    const kept = resolveDraft(base, draft, structure, { [id]: { $text: 'Pending' } }, id);
    assert.match(patchEntry(draft, kept.nested).code, /<div>Pending\s*<span>Extra<\/span>/);
    const nested = { [id]: { '$text.1': 'Pending' } };
    assert.throws(() => resolveDraft(base, draft, structure, nested, id), /text edit/i);
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 0, 400);
    const shared = { path: 'demo/Example.vue', vite: 'vite', values: {} };
    layer.source = { ...shared, structure };
    currentLayer.source = { ...shared, nested };
    assert.match(templateConflict(page, layer, draft), /text edit/i);
});

test('flex wrappers use the project styling mode and leave plain wrappers unchanged', () => {
    const wrap: Step = { kind: 'wrap', id: second.id, layout: 'flex' };
    assert.ok(
        restructure(source, [wrap]).entry.source.includes(
            '<div style="display: flex"><p>Second</p></div>',
        ),
    );
    assert.ok(
        restructure(source, [wrap], () => ({ fields: [], classStyles: [] })).entry.source.includes(
            '<div class="flex"><p>Second</p></div>',
        ),
    );
    assert.ok(
        restructure(source, [{ kind: 'wrap', id: second.id }]).entry.source.includes(
            '<div><p>Second</p></div>',
        ),
    );
});
