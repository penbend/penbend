import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { type NestedValues, patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import * as structure from '../src/frameworks/shared/structure.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';

const source = `<script setup>import Card from './Card.vue'</script>
<template>
    <main>
        <section>
            <p>Hello</p>
            <Card title="First" />
        </section>
        <footer>End</footer>
    </main>
</template>`.replaceAll('\n', '\r\n');
const base = instrumentEntry(source).entry;
const [root, group, text, card, footer] = targets(base);
test('a duplicate preserves formatting and copies draft values once, with independent layer identities', () => {
    const steps: structure.Step[] = [{ kind: 'duplicate', id: group.id }];
    const draft = restructure(source, steps).entry;
    const raw = source.slice(group.start, group.tree!.end);
    assert.equal(draft.source, source.replace(raw, raw + '\r\n        ' + raw));
    assert.deepEqual(
        targets(draft).map((site) => site.id),
        [root.id, group.id, text.id, card.id, 'n0', 'n0_1', 'n0_2', footer.id],
    );
    const values: NestedValues = {
        [group.id]: { 'tw-gap': 'gap-5' },
        [text.id]: { $text: 'Hi', color: '#223344' },
        [card.id]: { title: 'Title' },
    };
    const edits = structure.duplicateEdits(base, group.id, 0, values);
    assert.deepEqual(edits.n0, values[group.id]);
    assert.deepEqual(edits.n0_1, values[text.id]);
    assert.deepEqual(edits.n0_2, values[card.id]);
    edits.n0_2.title = 'New';
    assert.equal(values[card.id].title, 'Title');
    const again = restructure(source, [
        ...steps,
        { kind: 'duplicate', id: 'n0_2' },
        { kind: 'remove', id: group.id },
    ]).entry;
    const next = structure.duplicateEdits(draft, 'n0_2', 1, edits);
    assert.deepEqual(next.n1, { title: 'New' });
    assert.deepEqual(
        targets(again).map((site) => site.id),
        [root.id, 'n0', 'n0_1', 'n0_2', 'n1', footer.id],
    );
    assert.match(
        patchEntry(again, { n1: { title: 'Only this copy' } }).code,
        /<Card title="First" \/>\s+<Card title="Only this copy" \/>/,
    );
});
test('duplicating an inline element then removing the original preserves the surviving edits', () => {
    const html = '<template><main><p>Hello</p></main></template>';
    const original = instrumentEntry(html).entry;
    const id = original.elements[1].id;
    const steps: structure.Step[] = [
        { kind: 'duplicate', id },
        { kind: 'remove', id },
    ];
    const draft = restructure(html, steps).entry;
    const result = structure.resolveDraft(
        original,
        draft,
        { version: 'v', steps },
        { [id]: { $text: 'Original' }, n0: { $text: 'Copy' } },
        'n0',
    );
    assert.deepEqual(result, {
        structure: undefined,
        focus: id,
        nested: { [id]: { $text: 'Copy' } },
    });
});
test('duplicate protects roots, controlled branches, explicit identity attributes and template refs', () => {
    assert.throws(() => restructure(source, [{ kind: 'duplicate', id: root.id }]), /root/);

    for (const attribute of [
        'id="fixed"',
        ':id="identity"',
        'ref="name"',
        ':key="key"',
        'v-bind="attrs"',
        'v-bind:[key]="value"',
    ]) {
        const html =
            '<template><main><section><p ' + attribute + '>One</p></section></main></template>';
        const id = instrumentEntry(html).entry.elements[1].id;
        assert.throws(() => restructure(html, [{ kind: 'duplicate', id }]), /cannot duplicate/i);
    }

    const html = '<template><main><p v-if="ok">Yes</p><p v-else>No</p></main></template>';
    const id = instrumentEntry(html).entry.elements[1].id;
    assert.throws(() => restructure(html, [{ kind: 'duplicate', id }]), /controlled/);
});
test('fit height includes content pushed below the viewport without shrinking the preview', () => {
    assert.equal(
        structure.expandedHeight(480, [
            { y: 15, h: 40 },
            { y: 0, h: 650.3 },
            { y: 400, h: 200 },
        ]),
        651,
    );
    assert.equal(structure.expandedHeight(480, [{ y: 0, h: 480.4 }]), undefined);
    assert.equal(structure.expandedHeight(480, [{ y: 0, h: 89 }]), undefined);
});

test('Atlas duplicates the reviewed SessionCard usage without touching the imported file', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'vue-duplicate-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const path = 'src/pages/Board.vue';
    const page = join(directory, path);
    const component = join(directory, 'src/components/SessionCard.vue');
    const before = await readFile(page, 'utf8');
    const shared = await readFile(component, 'utf8');
    const preview = await buildPreview(project, path);
    const index = preview.entry!.sites.findIndex((site) => site.name === 'SessionCard');
    assert.ok(index >= 0);
    const original = preview.entry!.sites[index];
    const plan: structure.Structure = {
        version: preview.version!,
        steps: [{ kind: 'duplicate', id: original.id }],
    };
    const draft = await buildPreview(project, path, { draft: plan });
    assert.equal(draft.entry!.sites[index + 1].id, 'n0');
    assert.equal(draft.entry!.sites[index + 1].componentPath, original.componentPath);
    assert.equal(await readFile(page, 'utf8'), before);
    const edits = { n0: { title: 'Shape lab', host: 'Sam Chen', time: '12:00' } };
    const expected = patchEntry(draft.entry!, edits).code;
    const result = await applyPreview(project, path, plan.version, edits, () => true, {
        ...plan,
        reviewed: draft.version!,
    });
    assert.equal(result.entry!.source, expected);
    assert.equal(await readFile(page, 'utf8'), expected);
    assert.equal(await readFile(component, 'utf8'), shared);
    assert.equal(expected.match(/import SessionCard/g)?.length, 1);
    assert.equal(expected.match(/<SessionCard\b/g)?.length, 3);
    assert.equal(expected.match(/title="Shape lab"/g)?.length, 1);
});
