import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { sandboxDocument } from '../../src/editor/preview/document.ts';
import { buildPreview, viteProject } from '../../src/frameworks/shared/vite.ts';
import { openBrowser } from '../support/browser.ts';

import type { BoxModel } from '../../src/editor/inspector/boxModel.ts';

const fixtures = {
    vue: `<script setup>
        import Button from './Button.vue';
        defineProps({ items: Array });
    </script>
    <template><nav><Button v-for="item in items" :key="item.id">
      <svg width="8" height="8" />{{ item.name }}
    </Button></nav></template>`,
    tsx: `import Button from './Button';
        export default function Menu({items}) {
            return <nav>{items.map(item => <Button key={item.id}><svg width="8" height="8"/>{item.name}</Button>)}</nav>
        }`,
};

for (const [extension, source] of Object.entries(fixtures)) {
    test(
        extension + ' rows retain preview labels by key and share props across the loop',
        async (t) => {
            const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-rows-'));
            t.after(() => fs.rm(dir, { recursive: true, force: true }));
            await fs.symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
            const vue = extension === 'vue';
            const plugin = vue ? 'vue' : 'react';
            await fs.writeFile(
                join(dir, 'vite.config.ts'),
                `
            import plugin from '@vitejs/plugin-${plugin}';
            export default { plugins: [plugin()] };
        `,
            );
            await fs.writeFile(
                join(dir, 'Button.' + extension),
                vue
                    ? '<script setup>defineProps({title: String})</script><template><button :title="title"><slot /></button></template>'
                    : 'export default function Button({title = "",children}) { return <button title={title}>{children}</button> }',
            );
            const path = 'Menu.' + extension;
            await fs.writeFile(join(dir, path), source);
            const { js, entry } = await buildPreview(await viteProject(dir), path);
            const template = entry!.sites.find((site) => site.name === 'Button')!.id;
            const browser = await openBrowser(t);
            const page = await browser.newPage();
            page.setDefaultTimeout(5000);
            await page.evaluate(
                (doc) => {
                    window.messages = [];
                    window.addEventListener('message', (e) => window.messages.push(e.data));
                    const frame = document.createElement('iframe');
                    frame.sandbox = 'allow-scripts';
                    frame.srcdoc = doc;
                    document.body.append(frame);
                },
                sandboxDocument({ module: js }),
            );
            await page.waitForFunction(() => window.messages.some((message) => message.fields));
            const items = [
                { id: 'a', name: 'Recent' },
                { id: 'b', name: 'Starred' },
            ];

            function send(options: object): Promise<void> {
                return page.evaluate((options) => {
                    window.messages = [];
                    window.frames[0].postMessage({ action: 'props', ...options }, '*');
                }, options);
            }

            const buttons = page.frameLocator('iframe').locator('button');
            await page.frames()[1].addStyleTag({
                content: `
            @layer base { nav button { padding: 66px; min-height: 7px } }
            nav { display: flex; padding: 0 12px; gap: 3px }
            nav > button { padding: 0 9px; margin-top: auto; min-height: 35px; border: 1px solid }
            button {min-height: 4px; padding: 20px}
            @media (max-width: 1px) { button { margin: 99px } }
        `,
            });
            await send({ values: { items } });
            await buttons.nth(1).waitFor();
            await page.waitForFunction(() =>
                window.messages.some((message) => message.sites?.length),
            );
            const hits = await page.evaluate(
                () => window.messages.find((message) => message.sites?.length)!.sites!,
            );
            const recent = hits.find((hit) => hit.label === 'Recent')!;
            assert.equal(recent.texts.find((text) => text.key === '$text')?.value, 'Recent');
            const box = await page.evaluate(
                (id) =>
                    new Promise<BoxModel | null>((resolve) => {
                        const { port1, port2 } = new MessageChannel();
                        port1.onmessage = (event) => resolve(event.data);
                        window.frames[0].postMessage({ action: 'inspect-box', id }, '*', [port2]);
                        setTimeout(() => resolve(null), 1200);
                    }),
                recent.id,
            );
            assert.ok(box);
            assert.equal(box.tag, 'button');
            assert.equal(box.padding[1], 9);
            assert.equal(box.border[0], 1);
            assert.equal(box.minHeight, '35px');
            assert.equal(box.parentGap, '3px');
            assert.ok(
                box.rules.some((rule) => rule.selector === 'nav > button' && rule.value === 'auto'),
            );
            assert.ok(! box.rules.some((rule) => /(?:99|66|20|4|7)px/.test(rule.value)));
            assert.ok(box.rules.some((rule) => rule.value === '3px' && rule.fromParent));
            assert.ok(
                await buttons
                    .first()
                    .evaluate((el) =>
                        Array.from(el.ownerDocument.styleSheets).every((sheet) =>
                            Array.from(sheet.cssRules).every(
                                (rule) => ! rule.cssText.includes('--penbend-inspect'),
                            ),
                        ),
                    ),
            );
            await send({
                values: { items: [...items].reverse() },
                itemLabels: { [recent.id]: 'History' },
                nested: { [template]: { title: 'Shared' } },
            });
            await buttons.filter({ hasText: 'History' }).waitFor();
            assert.deepEqual(await buttons.allTextContents(), ['Starred', 'History']);
            await page.waitForFunction(() =>
                window.messages.some((message) =>
                    message.sites?.some((site) => site.label === 'History'),
                ),
            );
            const reordered = await page.evaluate(
                () => window.messages.filter((message) => message.sites).at(-1)!.sites!,
            );
            assert.deepEqual(
                reordered.filter((site) => site.fields).map((site) => site.label),
                ['Starred', 'History'],
            );
            assert.deepEqual(
                await buttons.evaluateAll((list) => list.map((el) => (el as HTMLElement).title)),
                ['Shared', 'Shared'],
            );
            await send({ values: { items } });
            await buttons.filter({ hasText: 'Recent' }).waitFor();
            assert.deepEqual(await buttons.allTextContents(), ['Recent', 'Starred']);
            assert.equal(await fs.readFile(join(dir, path), 'utf8'), source);
        },
    );
}
