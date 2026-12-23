import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { sandboxDocument } from '../../src/editor/preview/document.ts';
import { buildPreview, viteProject } from '../../src/frameworks/shared/vite.ts';
import { type FrameMessage, openBrowser } from '../support/browser.ts';

test('React preview reports live text, nested props, styles and projected children', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-runtime-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await fs.symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    await fs.writeFile(
        join(dir, 'vite.config.ts'),
        `
        import react from '@vitejs/plugin-react';
        export default { plugins: [react()] };
    `,
    );
    await fs.writeFile(
        join(dir, 'penbend.preview.ts'),
        `
        export default Object.assign(async (React, context) => {
            context.wrap = render => React.createElement('main', { title: context.path }, render())
        }, { choices: { Badge: { label: ['New', 'Old'] } } })
    `,
    );
    await fs.writeFile(
        join(dir, 'Badge.tsx'),
        `
        export default function Badge({ label = 'New', children }) {
            return <aside data-penbend-impact=""><b>{label}</b><i>{children}</i></aside>
        }
    `,
    );
    const source = `
        import Badge from './Badge';
        export default function Panel({ title = 'Demo', children }) {
            return <section>
                <h1>{title}</h1>
                <p style={{ margin: 0 }}>Static</p>
                <Badge label="Old">Saved</Badge>
                <footer>{children}</footer>
            </section>
        }
    `;
    await fs.writeFile(join(dir, 'Panel.tsx'), source);
    const { js, entry } = await buildPreview(await viteProject(dir), 'Panel.tsx');
    const badge = entry!.sites.find((s) => s.name === 'Badge')!.id;
    const paragraph = entry!.elements.find((s) => s.name === 'p')!.id;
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

    async function receive<Key extends keyof FrameMessage>(
        key: Key,
    ): Promise<NonNullable<FrameMessage[Key]>> {
        const handle = await page.waitForFunction(
            (key) => window.messages.find((message) => key in message || message.error),
            key,
        );
        const message = (await handle.jsonValue())!;
        assert.equal(message.error, undefined);

        return message[key]!;
    }

    function send(options: object): Promise<void> {
        return page.evaluate((options) => {
            window.messages = [];
            window.frames[0].postMessage({ action: 'props', values: {}, ...options }, '*');
        }, options);
    }

    assert.equal((await receive('fields')).find((f) => f.key === 'title')?.initial, 'Demo');
    await send({ measureOnly: true });
    assert.equal(await receive('measured'), true);
    assert.ok((await receive('h')) > 0);
    await send({
        values: { title: 'Preview' },
        slots: { default: 'Draft' },
        slotLayers: [{ id: 'icon', name: 'default', before: true, w: 17, h: 12 }],
        nested: { [badge]: { label: 'New' }, [paragraph]: { 'padding-top': '7px' } },
        texts: {
            [badge]: { $text: { Saved: 'Draft' } },
            [paragraph]: { $text: { Static: 'Changed' } },
        },
        classes: { [paragraph]: 'accent' },
        media: ['(min-width: 1px)'],
    });
    const sites = await receive('sites');
    const frame = page.frameLocator('iframe');
    assert.equal(
        await frame.locator('main[title="Panel.tsx"] > section > h1').innerText(),
        'Preview',
    );
    assert.equal(await frame.locator('section > aside > i').innerText(), 'Draft');
    assert.equal(await frame.locator('p.accent').innerText(), 'Changed');
    const para = sites.find((s) => s.id === paragraph)!;
    assert.equal(para.style['padding-top'], '7px');
    assert.equal(para.texts[0].value, 'Changed');
    const child = sites.find((s) => s.id === badge)!;
    assert.ok(child.w > 0 && child.h > 0);
    assert.deepEqual(child.fields?.find((f) => f.key === 'label')?.options, ['New', 'Old']);
    assert.equal(child.texts.find((hit) => hit.key === 'label')?.value, 'New');
    assert.equal(child.texts.find((hit) => hit.key === '$text')?.value, 'Draft');
    assert.equal((await receive('slotHits'))[0].value, 'Draft');
    assert.equal((await receive('slotBoxes'))[0].w, 17);
    assert.equal((await receive('media'))['(min-width: 1px)'], true);
    await page.evaluate(
        (target) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = (e) => window.messages.push(e.data);
            window.frames[0].postMessage({ action: 'edit-text', ...target }, '*', [channel.port2]);
        },
        { id: badge, scope: 'nested', key: 'label', label: 'label', value: 'New' },
    );
    await frame.getByRole('textbox').fill('Edited');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() =>
        window.messages.some((m) => m.action === 'commit' && m.value === 'Edited'),
    );
    await send({});
    await frame.getByText('Static', { exact: true }).waitFor();
    assert.equal(await frame.locator('section > aside > i').innerText(), 'Saved');
    assert.equal(await frame.locator('section > aside > b').innerText(), 'Old');
    await send({ compare: true, measureComponent: true });
    assert.equal(await receive('impact'), 1);
    assert.ok((await receive('componentHeight')) > 0);
    assert.equal(await fs.readFile(join(dir, 'Panel.tsx'), 'utf8'), source);
});
