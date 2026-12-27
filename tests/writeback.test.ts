import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { add, empty } from '../src/core/model.ts';
import { rebaseDrafts } from '../src/editor/review/rebase.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';

import type { NestedValues } from '../src/frameworks/shared/nested.ts';

test('reviewed writes rebuild an isolated project and keep other props and variants in draft', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-write-'));
    context.after(() => rm(root, { force: true, recursive: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/Board.vue';
    const file = join(root, path);
    const original = await readFile('tests/fixtures/Board.vue', 'utf8');
    await writeFile(file, original);
    const preview = await buildPreview(project, path);
    const [first, second] = preview.entry!.sites;
    const version = preview.version!;
    assert.equal(first.props?.title, 'string');
    assert.equal(second.props?.afternoon, 'boolean');
    const edits: NestedValues = {
        [first.id]: { title: '  "A" & <B>  ' },
        [second.id]: { minutes: 0, afternoon: false, host: '' },
    };
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    const currentLayer = add(page, 'vue', 200, 0);
    const c = add(page, 'vue', 400, 0);
    const source = { path: 'atlas/' + path, vite: project.id, values: { heading: 'Draft' } };
    layer.source = {
        ...source,
        nested: { ...edits, [second.id]: { ...edits[second.id], title: 'Keep me' } },
    };
    currentLayer.source = { ...source, nested: { [first.id]: { title: 'Another' } } };
    c.source = { ...currentLayer.source, vite: 'different' };

    for (const invalid of [
        { onClick: 'x' },
        { fake: 'x' },
        { minutes: 'no' },
        { title: {} },
        { title: ['x'] },
        { title: null },
    ]) {
        await assert.rejects(
            applyPreview(
                project,
                path,
                version,
                { [first.id]: invalid } as unknown as NestedValues,
                () => true,
            ),
            /prop|value/i,
        );
    }

    await assert.rejects(
        applyPreview(project, path, version, edits, () => false),
        /connection changed/,
    );
    assert.equal(await readFile(file, 'utf8'), original);
    let allowed = true;
    await assert.rejects(
        applyPreview(project, path, version, edits, () => {
            const approved = allowed;
            allowed = false;

            return approved;
        }),
        /connection changed/,
    );
    assert.equal(await readFile(file, 'utf8'), original);
    const result = await applyPreview(project, path, version, edits, () => true);
    const expected = original
        .replace('<SessionCard />', '<SessionCard title="  &quot;A&quot; &amp; &lt;B&gt;  " />')
        .replace(':minutes="60"', ':minutes="0"')
        .replace('host="Alex Vega"', 'host=""')
        .replace('    afternoon\n', '    :afternoon="false"\n');
    assert.equal(await readFile(file, 'utf8'), expected);
    assert.equal(result.entry!.source, expected);
    assert.notEqual(result.version, version);
    const [one, two] = result.entry!.sites;
    rebaseDrafts(page, layer.id, edits, preview.entry!, result.entry!);
    assert.deepEqual(layer.source.nested, { [two.id]: { title: 'Keep me' } });
    assert.deepEqual(currentLayer.source.nested, { [one.id]: { title: 'Another' } });
    assert.deepEqual(c.source.nested, { [first.id]: { title: 'Another' } });
    assert.equal(layer.source.values.heading, 'Draft');
    await assert.rejects(
        applyPreview(project, path, version, edits, () => true),
        /changed/,
    );
    await writeFile(file, original);
    await writeFile(join(root, 'vite.config.ts'), 'throw Error("broken build")');
    await assert.rejects(
        applyPreview(project, path, version, edits, () => true),
        /broken build/,
    );
    assert.equal(await readFile(file, 'utf8'), original);
});

test('write permissions are limited to verifiable primitive props', async () => {
    const { declaredProps } = await import('../src/frameworks/vue/props.ts');
    assert.deepEqual(
        declaredProps(`<script setup>defineProps({
        amount: Number, text: {type:String}, active:Boolean,
        'v-html':String, innerHTML:String, ref:String, onClick:String, options:Object, mixed:[String,Number]
    })</script>`),
        { amount: 'number', text: 'string', active: 'boolean' },
    );
});
