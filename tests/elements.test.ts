import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { createSSRApp } from 'vue';
import * as Vue from 'vue';
import { renderToString } from 'vue/server-renderer';

import { borderValue } from '../src/core/elementStyle.ts';
import { add, empty } from '../src/core/model.ts';
import { bundlePreview } from '../src/editor/preview/compile.ts';
import { rebaseDrafts } from '../src/editor/review/rebase.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import {
    applyPreview,
    buildPreview,
    reviewPreview,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { fieldsOf, tableFor } from './tailwindClasses.ts';

const source = `<script setup>
import Tile from './Tile.vue'
const title = 'Details'
</script>
<template>
    <article class="card">
        <h2 style="margin: 0; color: red">{{ title }}</h2>
        <Tile label="Old" />
        <p :style="dynamic">Bound</p>
        <aside v-bind="other" />
        <div v-for="i in list"><strong>Repeated</strong></div>
        <span ref="label">Label</span>
    </article>
</template>`;

test('static elements and component instances share an ordered patch without rewriting classes or expressions', () => {
    const { entry } = instrumentEntry(source);
    assert.deepEqual(
        entry.elements.map((site) => site.name),
        ['article', 'h2'],
    );
    const [card, heading] = entry.elements;
    const tile = entry.sites[0];
    const patch = patchEntry(entry, {
        [card.id]: {
            'padding-top': '12px',
            'border-radius': '24px',
            'background-color': 'var(--brand)',
        },
        [heading.id]: { 'font-size': '28px', color: '#ddeeff' },
        [tile.id]: { label: 'New' },
    });
    assert.deepEqual(
        patch.changes.map((change) => change.line),
        [card.line, heading.line, tile.line],
    );
    assert.equal(
        patch.code,
        source
            .replace(
                'class="card"',
                'class="card" style="padding-top: 12px; border-radius: 24px; background-color: var(--brand);"',
            )
            .replace('color: red', 'color: #ddeeff; font-size: 28px;')
            .replace('label="Old"', 'label="New"'),
    );

    for (const [name, value] of [
        ['position', 'fixed'],
        ['color', 'red; display:none'],
        ['font-size', '12px" @click="1'],
        ['color', 'url(x)'],
        ['padding-left', '-10px'],
        ['color', 'var(--brand);'],
        ['font-weight', '1100'],
    ]) {
        assert.throws(() => patchEntry(entry, { [card.id]: { [name]: value } }), /style/i);
    }
});

test('Vue runtime merges visual edits with existing declarations and reset restores defaults', async () => {
    const file = '<template><main style="color: red; margin: 0"><h1>Preview</h1></main></template>';
    const bundle = await bundlePreview('demo/Card.vue', async () => file, true);
    const [main, title] = bundle.entry!.elements;

    async function render(override: boolean): Promise<string> {
        const app = createSSRApp(Function('Vue', 'return ' + bundle.factory)(Vue));
        app.config.globalProperties.$canvasRef = () => () => {};

        app.config.globalProperties.$canvasText = (_: string, __: string, value: unknown) => value;

        app.config.globalProperties.$canvasProps = (id: string) => {
            if (! override) {
                return {};
            }

            if (id === main.id) {
                return { color: '#112233' };
            }

            if (id === title.id) {
                return { 'font-size': '32px' };
            }

            return {};
        };

        return renderToString(app);
    }

    const html = await render(true);
    assert.match(html, /color:#112233/);
    assert.match(html, /margin:0/);
    assert.match(html, /font-size:32px/);
    assert.match(await render(false), /color:red/);
});

test('only native branches of a polymorphic control can be styled', () => {
    for (const expression of [
        'widget',
        'link ? \'a\' : Button',
        'link ? \'button\' : \'custom-element\'',
    ]) {
        const { entry } = instrumentEntry(`<template><component :is="${expression}" /></template>`);
        assert.equal(entry.elements.length, 0);
    }
});

test('native switches expose their child layers without renumbering existing siblings', () => {
    const source = `<template>
        <main>
            <component :is="link ? 'a' : 'button'"><span><slot /></span></component>
            <p>After</p>
        </main>
    </template>`;
    const { entry } = instrumentEntry(source);
    const wrapper = entry.elements.find((site) => site.name === 'component');
    const child = entry.elements.find((site) => site.name === 'span');
    const sibling = entry.elements.find((site) => site.name === 'p');

    assert.ok(wrapper && child && sibling);
    assert.equal(child.selectionParent, wrapper.id);
    assert.match(sibling.id, /^e2_/);
    assert.equal(
        patchEntry(entry, { [child.id]: { gap: '8px' } }).code,
        source.replace('<span>', '<span style="gap: 8px;">'),
    );
});

test('editing the Penbend button preserves the dynamic tag, classes and slot', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-button-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const path = 'src/components/Button.vue';
    const file = join(root, path);
    const original = await readFile('src/editor/controls/Button.vue', 'utf8');
    await writeFile(file, original);
    const project = await viteProject(root);
    const before = await buildPreview(project, path);
    const button = before.entry!.elements[0];
    assert.equal(button.name, 'component');
    const edits = { [button.id]: { 'border-radius': '18px' } };
    const patch = patchEntry(before.entry!, edits);
    assert.equal(await readFile(file, 'utf8'), original);
    assert.equal(patch.code.replace(' style="border-radius: 18px;"', ''), original);
    await applyPreview(project, path, before.version!, edits, () => true);
    assert.equal(await readFile(file, 'utf8'), patch.code);
});

test('reviewing a component style changes only the chosen property, preserving other drafts and the page', async (context) => {
    const root = await mkdtemp(join(tmpdir(), 'canvas-element-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await cp(resolve('examples/vue/atlas'), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const project = await viteProject(root);
    const path = 'src/components/SessionCard.vue';
    const pagePath = 'src/components/Board.vue';
    const pageText = await readFile(join(root, pagePath), 'utf8');
    const file = join(root, path);
    await writeFile(
        file,
        '<script setup lang="ts">defineProps<{title?:string}>()</script>\n<template><article class="p-6"><h2>{{title}}</h2></article></template>',
    );
    const before = await buildPreview(project, path);
    const [card, title] = before.entry!.elements;
    const edits = { [title.id]: { 'font-size': '38px' } };
    const page = empty();
    const layer = add(page, 'vue', 0, 0);
    layer.source = {
        path: 'atlas/' + path,
        vite: project.id,
        values: {},
        nested: {
            ...edits,
            [card.id]: { 'border-radius': '12px' },
            [title.id]: { ...edits[title.id], color: '#eeeeee' },
        },
    };
    await assert.rejects(
        applyPreview(
            project,
            path,
            before.version!,
            { [title.id]: { onclick: 'alert(1)' } },
            () => true,
        ),
        /style/i,
    );
    const after = await applyPreview(project, path, before.version!, edits, () => true);
    assert.equal(
        await readFile(file, 'utf8'),
        before.entry!.source.replace('<h2>', '<h2 style="font-size: 38px;">'),
    );
    assert.equal(await readFile(join(root, pagePath), 'utf8'), pageText);
    rebaseDrafts(page, layer.id, edits, before.entry!, after.entry!);
    const [nextCard, nextTitle] = after.entry!.elements;
    assert.deepEqual(layer.source.nested, {
        [nextCard.id]: { 'border-radius': '12px' },
        [nextTitle.id]: { color: '#eeeeee' },
    });
    const board = await buildPreview(project, pagePath);
    assert.equal(
        board.entry!.sites.find((site) => site.name === 'SessionCard')?.componentPath,
        path,
    );
    assert.match(board.js, /38px/);
});

test('the inspector reports exact sRGB values, keeps saved token links and ignores injected fields', async () => {
    const { readChildren } = await import('../src/editor/preview/session.ts');
    const { entry } = instrumentEntry(
        '<template><main style="color: var(--color-shell);">Hello</main></template>',
    );
    const [main] = entry.elements;
    const [view] = readChildren(entry, [
        {
            id: main.id,
            name: 'fake',
            componentPath: 'untrusted.vue',
            x: 0,
            y: 0,
            w: 200,
            h: 100,
            style: {
                color: 'rgb(247, 246, 241)',
                'background-color': 'rgba(0, 0, 0, 0)',
                position: 'fixed',
            },
        },
    ]);
    assert.equal(view.name, 'main');
    assert.equal(view.componentPath, undefined);
    assert.deepEqual(view.element?.style, { color: '#f7f6f1', 'background-color': 'transparent' });
    assert.equal(view.element?.links.color, 'var(--color-shell)');
});

test('a border reports the color and style of the sides that have one', () => {
    function color(width: string, value: string): string | undefined {
        return borderValue({ 'border-width': width, 'border-color': value }, 'border-color');
    }

    const [ink, line] = ['rgb(248, 247, 242)', 'rgba(255, 255, 255, 0.1)'];

    assert.equal(color('1px', line), line);
    assert.equal(color('0px 0px 1px', `${ink} ${ink} ${line}`), line);
    assert.equal(color('0px 1px', `${ink} ${line}`), line);
    assert.equal(color('0px 0px 0px 2px', `${ink} ${ink} ${ink} ${line}`), line);
    assert.equal(color('1px', `${ink} ${line}`), undefined);
    assert.equal(
        borderValue(
            { 'border-width': '0px 0px 1px', 'border-style': 'none none solid' },
            'border-style',
        ),
        'solid',
    );
});

test('style writes reject empty, conflicting and unsupported values', () => {
    const { entry } = instrumentEntry(
        '<template><div/><div v-pre><strong>Raw</strong></div><span style="font-size: 20px; font: 14px serif"/><p style="color: red !important" /></template>',
    );
    assert.deepEqual(
        entry.elements.map((site) => site.name),
        ['div'],
    );
    assert.throws(() => patchEntry(entry, { [entry.elements[0].id]: {} }), /style/i);
});

test('scoped component roots accept styles without rewriting their slot or bound props', async () => {
    const project = await viteProject('.', 'src/editor/local/app.css');
    const path = 'src/editor/controls/TextField.vue';
    const original = await readFile(path, 'utf8');
    const base = await buildPreview(project, path);
    const [field, ...content] = base.entry!.elements;
    assert.equal(field.name, 'Field');
    assert.ok(content.length && content.every((element) => element.slot === 'default'));
    assert.ok(field.element?.forwarded);
    const { readChildren } = await import('../src/editor/preview/session.ts');
    const hit = { id: field.id, x: 0, y: 0, w: 376, h: 96 };
    // Its styles belong to the layers in its own file, and `Field` opens to show these.
    const [component] = readChildren(base.entry!, [{ ...hit, style: { display: 'grid' } }]);
    assert.equal(component.componentPath, 'src/editor/controls/Field.vue');
    assert.equal(component.element, undefined);
    assert.deepEqual(
        component.controlled.map((prop) => prop.key),
        ['label', 'id', 'hint', 'error'],
    );
    // A design that already has styles on the tag must be able to change and remove them.
    const drafts = { [field.id]: { display: 'grid' } };
    const [view] = readChildren(
        base.entry!,
        [{ ...hit, style: { display: 'grid' } }],
        undefined,
        drafts,
    );
    assert.equal(view.element?.style.display, 'grid');
    // Without attribute fallthrough the runtime can measure the node but cannot style it.
    assert.equal(readChildren(base.entry!, [hit], undefined, drafts)[0].element, undefined);
    const fields = fieldsOf(base.entry!, field);

    for (const key of [
        'tw-p',
        'tw-gap',
        'tw-rounded',
        'tw-bg',
        'tw-color',
        'tw-size',
        'tw-weight',
    ]) {
        assert.ok(
            fields.some((item) => item.key === key),
            key,
        );
    }

    const review = await reviewPreview(project, path, base.version!, {
        [field.id]: { 'tw-p': 'p-1', 'border-radius': '8px' },
    });
    assert.ok(review.entry);
    assert.equal(
        review.entry.source.replace(' class="p-1"', '').replace(' style="border-radius: 8px;"', ''),
        original,
    );
    assert.match(review.entry.source, /class="p-1"/);
    assert.match(review.entry.source, /style="border-radius: 8px;"/);
    assert.equal(await readFile(path, 'utf8'), original);

    for (const binding of ['ref="existing"', ':style="computedStyle"', 'v-bind="attrs"']) {
        const complex = original.replace('<Field\n', '<Field ' + binding + '\n');
        const { elements } = instrumentEntry(complex).entry;
        assert.ok(! elements.some((element) => element.name === 'Field'));
    }
});

test('spacing preserves asymmetric padding and supports reviewed margin overrides', async () => {
    const { paddingReading, simpleStyle } = await import('../src/core/elementStyle.ts');
    const style = {
        'padding-top': '0px',
        'padding-right': '12px',
        'padding-bottom': '0px',
        'padding-left': '12px',
    };
    assert.equal(paddingReading(style, 'padding'), '0px 12px');
    assert.equal(paddingReading({ ...style, 'padding-left': '4px' }, 'padding-inline'), '4px 12px');
    assert.equal(paddingReading({ ...style, 'padding-bottom': '8px' }, 'padding'), '0px 12px 8px');
    const { entry } = instrumentEntry(source);
    const id = entry.elements[1].id;
    const patch = patchEntry(entry, { [id]: { 'margin-top': 'auto', 'margin-left': '-2.5px' } });
    assert.match(patch.code, /margin: 0; color: red; margin-top: auto; margin-left: -2.5px;/);
    assert.equal(simpleStyle('margin-left: 1px; margin: 0'), false);
    assert.throws(() => patchEntry(entry, { [id]: { 'margin-right': 'auto; color: red' } }));
});

test('generic wrappers use readable classes without replacing source tags', async () => {
    const { readChildren } = await import('../src/editor/preview/session.ts');
    const { entry } = instrumentEntry('<template><div><div>Group</div></div></template>');
    const views = readChildren(
        entry,
        entry.elements.map((element, index) => ({
            id: element.id,
            x: 0,
            y: 0,
            w: 160,
            h: 40,
            classes: index ? 'grid p-4 gap-3' : 'flex py-2 team-row',
            style: { 'margin-bottom': '18px' },
        })),
    );
    assert.equal(views[0].name, 'div');
    assert.equal(views[0].title, 'team-row');
    assert.equal(views[0].element?.style['margin-bottom'], '18px');
    assert.equal(views[1].title, undefined);
});

test('a class that Tailwind makes is not a name, and a dynamic tag has the name of its element', async () => {
    const { layerName, readChildren } = await import('../src/editor/preview/session.ts');
    const { entry } = instrumentEntry(
        `<template>
            <div class="end-1 flex" /><div class="order-2 text-caption" />
            <div class="text-brand team-row" /><component :is="href ? 'a' : 'button'">Go</component>
        </template>`,
        true,
    );
    entry.utilities = await tableFor('text-red-500');
    entry.utilities.classes['text-brand'] = entry.utilities.classes['text-red-500'];
    const views = readChildren(
        entry,
        entry.elements.map((element, index) => ({
            id: element.id,
            x: 0,
            y: 0,
            w: 160,
            h: 40,
            tag: index === 3 ? 'button' : 'div',
            classes: element.element?.classes?.places[0].value,
            style: { display: 'block' },
        })),
    );
    assert.deepEqual(views.map(layerName), ['div', 'div', 'team-row', 'button']);
    assert.equal(views[3].name, 'component');
});
