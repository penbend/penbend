import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { editText, textTarget } from '../src/core/directText.ts';
import { previewEdits } from '../src/core/utilities.ts';
import { bundlePreview } from '../src/editor/preview/compile.ts';
import { startInlineEdit } from '../src/editor/preview/inlineEdit.ts';
import { readChildren } from '../src/editor/preview/session.ts';
import { type NestedValues, patchEntry } from '../src/frameworks/shared/nested.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { instrumentEntry, markPropText } from '../src/frameworks/vue/instrument.ts';

const source = `<script setup lang="ts">
const props=withDefaults(defineProps<{heading?:string; minutes?:number}>(),{heading:'Sunday'})
const label='Read only'
</script>
<template>
    <main>
        <p class="note">Hello &amp; welcome</p>
        <h1>{{ heading }}</h1>
        <span><i />{{ props.heading }}</span>
        <strong>{{label}}</strong>
        <b>{{ heading.toUpperCase() }}</b>
        <div>{{ minutes }} minutes</div>
        <p v-text="label">Ignored</p>
        <span v-for="item in []">Loop</span>
    </main>
</template>`;
test('texts belong to their layer, and only a fixed text can change the code', () => {
    const entry = instrumentEntry(source).entry;
    const [main, literal, heading, icon, , variable, computed, mixed, controlled] = entry.elements;
    assert.equal(literal.texts?.[0].places[0].value, 'Hello & welcome');
    assert.equal(heading.texts?.[0].prop, 'heading');
    assert.equal(icon.texts?.[0].prop, 'heading');
    assert.deepEqual(
        mixed.texts?.map((text) => [text.key, text.prop, text.places[0]?.value]),
        [
            ['$text', 'minutes', undefined],
            ['$text.1', undefined, 'minutes'],
        ],
    );
    // The loop has no key, so its text belongs to the layer around it.
    assert.equal(main.texts?.[0].places[0].value, 'Loop');

    for (const site of [variable, computed, mixed, controlled]) {
        assert.throws(() => patchEntry(entry, { [site.id]: { $text: 'Bad' } }), /text/i);
    }

    assert.throws(() => patchEntry(entry, { [heading.id]: { $text: 'Replace binding' } }), /text/i);
    assert.equal(markPropText(source).match(/data-canvas-prop="heading"/g)?.length, 2);
});
test('a prop keeps its name in an attribute and with an imported type', () => {
    function propsOf(script: string, tag: string): (string | undefined)[] {
        const { entry } = instrumentEntry(
            `<script setup lang="ts">import Field from './Field.vue';${script}</script><template><main>${tag}</main></template>`,
        );

        return [...entry.sites, ...entry.elements]
            .flatMap((site) => site.texts ?? [])
            .map((text) => text.prop);
    }

    const local = 'defineProps<{ label: string }>();';
    const imported =
        'import type { FieldProps } from \'./types\'; const props = defineProps<FieldProps & { size?: string }>();';
    assert.deepEqual(propsOf(local, '<Field :label="label" />'), ['label']);
    assert.deepEqual(propsOf(imported, '<Field :label="label" />'), ['label']);
    assert.deepEqual(propsOf(imported, '<Field :label="props.label" />'), ['label']);
    assert.deepEqual(propsOf(imported, '<b>{{ label }}</b>'), ['label']);
    // The names of the script and of the template around the text are not props.
    assert.deepEqual(propsOf(imported + 'const label = \'A\' + Date.now();', '<b>{{ label }}</b>'), [
        undefined,
    ]);
    assert.deepEqual(propsOf(imported, '<b v-for="label in rows()" :key="label">{{ label }}</b>'), [
        undefined,
    ]);
    // Without props, an unknown name can be a global value.
    assert.deepEqual(propsOf('', '<b>{{ label }}</b>'), [undefined]);
});
test('literal edits are plain text and coexist with tag edits in review', () => {
    const entry = instrumentEntry(source).entry;
    const id = entry.elements[1].id;
    const text = 'Hi <Vue> & {{ props.heading }}';
    const values = { [id]: { $text: text, color: '#123456' } };
    const patch = patchEntry(entry, values);
    assert.equal(
        patch.code,
        source.replace(
            'class="note">Hello &amp; welcome',
            'class="note" style="color: #123456;">Hi &lt;Vue&gt; &amp; &#123;&#123; props.heading &#125;&#125;',
        ),
    );
    assert.equal(patch.changes.length, 1);
    assert.match(patch.changes[0].after, /Hi &lt;Vue&gt;/);
    const preview = previewEdits(entry, values);
    assert.deepEqual(preview.nested[id], { color: '#123456' });
    assert.deepEqual(preview.texts[id], { $text: { 'Hello & welcome': text } });

    for (const invalid of ['', '  ', 'multi\nline', 42, 'x'.repeat(2001)]) {
        assert.throws(() => patchEntry(entry, { [id]: { $text: invalid } }), /text/i);
    }
});
test('prop text edits follow the instance and protect code-owned bindings', () => {
    const entry = instrumentEntry(source).entry;
    const id = entry.elements[2].id;
    const rect = { x: 10, y: 15, w: 120, h: 24 };
    const [heading] = readChildren(entry, [
        { id, ...rect, texts: [{ ...rect, key: '$text', value: 'Sunday', original: 'Sunday' }] },
    ]);
    const instance = { path: 'Page.vue', values: {} };
    const target = textTarget(heading, heading.texts[0], [
        { key: 'heading', kind: 'string', required: false },
    ])!;
    assert.deepEqual(editText(instance, target, 'Monday').values, { heading: 'Monday' });
    assert.equal(textTarget(heading, heading.texts[0], [])?.scope, 'item');
    const parent = instrumentEntry(
        '<script setup>import Card from \'./Card.vue\'</script><template><main><Card/><Card :title="label"/></main></template>',
    ).entry;
    const cards = readChildren(
        parent,
        parent.sites.map((site) => ({
            ...rect,
            id: site.id,
            fields: [{ key: 'title', kind: 'string', initial: 'Title' }],
            texts: [{ ...rect, key: 'title', value: 'Title' }],
        })),
    );
    const nested = textTarget(cards[0], cards[0].texts[0], [])!;
    assert.deepEqual(editText(instance, nested, 'First').nested, {
        [cards[0].id]: { title: 'First' },
    });
    assert.equal(textTarget(cards[1], cards[1].texts[0], []), undefined);
});
test('Vite applies reviewed text and nested props only in the page, folder previews mark prop text too', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'vue-text-'));
    context.after(() => rm(directory, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), directory, { recursive: true });
    await symlink(resolve('node_modules'), join(directory, 'node_modules'), 'dir');
    const project = await viteProject(directory);
    const path = 'src/components/Board.vue';
    const file = join(directory, path);
    const card = join(directory, 'src/components/SessionCard.vue');
    const child = await readFile(card, 'utf8');
    const original =
        '<script setup>import Card from \'../components/SessionCard.vue\'</script>\n<template><main><p>Hello</p><Card title="First" /></main></template>';
    await writeFile(file, original);
    const preview = await buildPreview(project, path);
    assert.match(preview.js, /"data-canvas-prop":\s*(["`])title\1/);
    const edits: NestedValues = {
        [preview.entry!.elements[1].id]: { $text: 'Hello & goodbye' },
        [preview.entry!.sites[0].id]: { title: 'Updated' },
    };
    assert.equal(await readFile(file, 'utf8'), original);
    const after = await applyPreview(project, path, preview.version!, edits, () => true);
    assert.equal(
        after.entry!.source,
        original.replace('Hello', 'Hello &amp; goodbye').replace('First', 'Updated'),
    );
    assert.equal(await readFile(file, 'utf8'), after.entry!.source);
    assert.equal(await readFile(card, 'utf8'), child);
    const folder = await bundlePreview(
        'weekend/components/Itinerary.vue',
        (path) => readFile('examples/vue/' + path, 'utf8'),
        true,
    );
    assert.match(folder.factory, /data-canvas-prop/);
});

test('the preview can update only its active text session and outside clicks finish once', async () => {
    const host = new EventTarget();
    const frame = new EventTarget();
    const classes = new Set<string>();
    let port: MessagePort;
    const sent: string[] = [];
    Object.assign(frame, {
        ownerDocument: { defaultView: host },
        contentWindow: {
            postMessage(
                message: { action: string },
                _origin: string,
                transfer: MessagePort[],
            ): void {
                sent.push(message.action);

                if (transfer) {
                    port = transfer[0];
                    port.onmessage = () => port.postMessage({ action: 'commit', value: 'New' });
                }
            },
        },
        classList: {
            add: (name: string) => classes.add(name),
            remove: (name: string) => classes.delete(name),
        },
        focus(): void {},
    });
    const target = {
        scope: 'slot',
        id: 'layer1',
        key: 'default',
        field: 'default',
        value: 'Old',
        x: 10,
        y: 12,
        w: 80,
        h: 20,
        size: 16,
        weight: 400,
    } as const;

    for (const action of ['commit', 'cancel', 'outside', 'invalid']) {
        const results: (string | undefined)[] = [];
        const updates: string[] = [];
        await new Promise<void>((resolve) => {
            startInlineEdit(
                frame as HTMLIFrameElement,
                target,
                'Default slot',
                (value) => {
                    results.push(value);
                    resolve();
                },
                (value) => {
                    updates.push(value);

                    if (action === 'outside') {
                        host.dispatchEvent(new Event('pointerdown'));
                    } else {
                        port.postMessage({
                            action,
                            value: action === 'invalid' ? 'x'.repeat(2001) : 'New',
                        });
                    }
                },
            );
            assert.ok(classes.has('editing-text'));
            port.postMessage({ action: 'input', value: 'New' });
        });
        host.dispatchEvent(new Event('pointerdown'));
        assert.deepEqual(updates, ['New']);
        assert.deepEqual(results, [
            action === 'outside' || action === 'commit' ? 'New' : undefined,
        ]);
        assert.equal(classes.size, 0);
        assert.deepEqual(sent.splice(0), ['edit-text', 'end-text']);
    }
});
