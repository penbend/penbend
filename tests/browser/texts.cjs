const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

// Each case is one layer with the layers directly inside it. The letters show where an edit goes:
// c = the code, p = the prop of the component, d = only the design.
const shared = [
    ['Save', 'Save c'],
    ['<i/>Save', 'Save c'],
    ['Before<svg width="8" height="8"/>After', 'Before c, After c'],
    ['Read <b>this</b> now', 'Read c, now c, this c'],
    ['<select><option>One</option></select>', ''],
];
const cases = {
    vue: [
        ...shared,
        ['{{ `Hi ${name}, bye` }}', 'Hi c, Ann c, , bye c'],
        ['Hello {{ name }}!', 'Hello c, Ann c, ! c'],
        ['Dear&nbsp;{{ name }}', 'Dear c, Ann c'],
        ['{{ state }}', 'Ready c'],
        ['{{ ok ? "Yes" : "No" }}', 'Yes c'],
        ['{{ heading }}', 'Title p'],
        ['{{ `Hi ${heading}` }}', 'Hi c, Title p'],
        ['{{ now() }}', 'Now 1 d'],
        ['Total {{ count }} items', 'Total c, 3 d, items c'],
        ['<b v-html="state" />', 'Ready c'],
        ['<b v-html="rich" />', ''],
        ['<RouterThing>Inside</RouterThing>', 'Inside c'],
        ['<slot>Fallback</slot>', 'Fallback c'],
        ['A &amp; B', 'A & B c'],
        ['One<br>Two', 'One c, Two c'],
    ],
    react: [
        ...shared,
        ['{`Hi ${name}, bye`}', 'Hi c, Ann c, , bye c'],
        ['Hello {name}!', 'Hello c, Ann c, ! c'],
        ['Dear&nbsp;{name}', 'Dear c, Ann c'],
        ['{state}', 'Ready c'],
        ['{ok ? "Yes" : "No"}', 'Yes c'],
        ['{heading}', 'Title p'],
        ['{`Hi ${heading}`}', 'Hi c, Title p'],
        ['{now()}', 'Now 1 d'],
        ['Total {count} items', 'Total c, 3 d, items c'],
        ['A &amp; B', 'A & B c'],
        ['One<br/>Two', 'One c, Two c'],
    ],
};
const pages = {
    vue: rows => `<script setup>
        import { h, ref } from 'vue';
        defineProps({ heading: { type: String, default: 'Title' } });
        const RouterThing = (_, { slots }) => h('u', slots.default());
        const rich = '<em>Rich</em> text', name = 'Ann', state = ref('Ready'), ok = true, count = 3;
        const now = () => 'Now ' + count / 3;
        </script><template><main>${rows}<input placeholder=" Search"></main></template>`,
    react: rows => `import { useState } from 'react';
        const name = 'Ann', ok = true, count = 3;
        const now = () => 'Now ' + count / 3;
        export default function Page({ heading = 'Title' }) {
            const [state] = useState('Ready');
            return <main>${rows}<input placeholder=" Search"/></main>;
        }`,
};

for (const [framework, list] of Object.entries(cases)) {
    test(framework + ' shows, edits and resets every text in its own place', async t => {
        const { buildPreview, viteProject } = await import('../../src/frameworks/shared/vite.ts');
        const { sandboxDocument } = await import('../../src/editor/preview/document.ts');
        const { readChildren } = await import('../../src/editor/preview/session.ts');
        const { editText, textTarget } = await import('../../src/core/directText.ts');
        const { previewEdits } = await import('../../src/core/utilities.ts');
        const { patchEntry, targets } = await import('../../src/frameworks/shared/nested.ts');
        const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-texts-'));
        t.after(() => fs.rm(dir, { recursive: true, force: true }));
        await fs.symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
        await fs.writeFile(join(dir, 'vite.config.ts'), `
            import plugin from '@vitejs/plugin-${framework}';
            export default { plugins: [plugin()] };
        `);
        const path = 'Page.' + (framework === 'vue' ? 'vue' : 'tsx');
        const rows = list.map(([body]) => '<div>' + body + '</div>').join('\n');
        await fs.writeFile(join(dir, path), pages[framework](rows));
        const { js, entry } = await buildPreview(await viteProject(dir), path);
        const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
        t.after(() => browser.close());
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        await page.evaluate(doc => {
            window.messages = [];
            window.addEventListener('message', e => window.messages.push(e.data));
            const frame = document.createElement('iframe');
            Object.assign(frame, { width: 900, height: 900, srcdoc: doc });
            frame.sandbox = 'allow-scripts';
            document.body.append(frame);
        }, sandboxDocument({ module: js }));
        await page.waitForFunction(() => window.messages.some(message => message.fields));

        const fields = [{ key: 'heading', kind: 'string', required: false }];
        const boxes = page.frameLocator('iframe').locator('main > div');
        async function show(source) {
            await page.evaluate(data => {
                window.messages = [];
                window.frames[0].postMessage({ action: 'props', ...data }, '*');
            }, {
                values: source.values,
                itemLabels: source.itemLabels,
                ...previewEdits(entry, source.nested ?? {}),
            });
            const handle = await page.waitForFunction(() =>
                window.messages.find(message => message.sites?.length || message.error));
            const message = await handle.jsonValue();
            assert.equal(message.error, undefined);
            return readChildren(entry, message.sites);
        }

        const original = { path, values: {} };
        const views = await show(original);
        const before = await boxes.allTextContents();
        assert.ok(before.includes('Dear\u00a0Ann'), 'a fixed space stays');
        const layers = views.filter(view => view.level === 1 && view.name === 'div');
        const letters = { literal: 'c', instance: 'p', item: 'd' };
        assert.equal(layers.length, list.length);

        for (const [index, layer] of layers.entries()) {
            const [body, expected] = list[index];
            const found = [layer, ...views.filter(view => view.parentId === layer.id)]
                .flatMap(view => view.texts.map(hit => textTarget(view, hit, fields)));
            assert.equal(
                found.map(target => target.value + ' ' + letters[target.scope]).join(', '),
                expected,
                body,
            );

            for (const target of found) {
                assert.ok(target.w > 0 && target.h > 0, body);
                assert.equal(!! target.reason, target.scope === 'item', body);
                const edited = editText(original, target, 'Changed', targets(entry));
                await show(edited);
                const after = await boxes.nth(index).textContent();
                assert.ok(after.includes('Changed'), body + ' → ' + after);
                assert.equal(after.replace('Changed', target.value), before[index], body);

                if (target.scope === 'literal') {
                    assert.match(patchEntry(entry, edited.nested).code, /Changed/);
                }
            }
        }

        // The editor can explain a text that it cannot edit. Only that layer has the mark.
        assert.deepEqual(
            views.filter(view => view.element?.fixedText).map(view => view.name),
            framework === 'vue' ? ['b'] : [],
        );
        assert.equal(views.find(view => view.name === 'main').element.label, '');

        const input = views.find(view => view.name === 'input');
        const [placeholder] = input.texts;
        assert.equal(placeholder.value, 'Search');
        assert.equal(
            await page.frameLocator('iframe').locator('input').getAttribute('placeholder'),
            ' Search',
        );
        assert.ok(! placeholder.hidden);

        // An edit on the canvas changes only the part under the pointer.
        await show(original);
        const mixed = layers.find(layer => layer.texts.some(hit => hit.value === 'Hello'));
        const target = textTarget(mixed, mixed.texts[0], fields);
        for (const item of [target, textTarget(input, placeholder, fields)]) {
            await page.evaluate(data => {
                const channel = new MessageChannel();
                channel.port1.onmessage = e => window.messages.push(e.data);
                window.frames[0].postMessage(
                    { action: 'edit-text', label: 'Text', ...data }, '*', [channel.port2],
                );
            }, item);
            const editor = item === target
                ? page.frameLocator('iframe').getByRole('textbox', { name: 'Edit Text' })
                : page.frameLocator('iframe').locator('input');
            await editor.fill('Bye');
            assert.match(
                await boxes.nth(layers.indexOf(mixed)).textContent(),
                item === target ? /Bye Ann!/ : /Hello Ann!/,
            );
            await page.keyboard.press('Enter');
            await page.waitForFunction(() =>
                window.messages.some(message => message.action === 'commit' && message.value === 'Bye'));
            await page.evaluate(() => { window.messages = []; });
        }
        await show(original);
        assert.deepEqual(await boxes.allTextContents(), before);
    });
}
