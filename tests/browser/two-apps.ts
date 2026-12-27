import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';
import { twoApps } from '../support/twoApps.ts';

import type { DesignDoc } from '../../src/core/document.ts';
import type { Locator, Page } from 'playwright-core';

interface Studio {
    page: Page;
    dir: string;
    root: string;
    button: (name: string) => Locator;
    padding: (text: string) => Promise<string>;
}

async function openProject(
    t: TestContext,
    change?: (root: string) => Promise<void>,
): Promise<Studio> {
    const { root, config, storage } = await twoApps(t);
    await change?.(root);
    const dir = join(storage, 'designs');
    await mkdir(dir);
    const { id, name } = await viteProject(root);
    const server = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: [{ id, name, config, root, writable: true }],
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (error) => console.log(error.message));
    await page.goto(server.url);

    function button(label: string): Locator {
        return page.getByRole('button', { name: label, exact: true });
    }

    // The text of each file is different, so it names the preview.
    async function padding(text: string): Promise<string> {
        for (const frame of await page.locator('.world iframe').all()) {
            const card = frame.contentFrame().locator('.card', { hasText: text });

            if (await card.count()) {
                return card.evaluate((element) => getComputedStyle(element).padding);
            }
        }

        return '';
    }

    return { page, dir, root, button, padding };
}

async function wait(check: () => Promise<boolean>, message: string): Promise<void> {
    for (let i = 0; i < 160; i++) {
        // A new build replaces the frame, also in the middle of a check.
        if (await check().catch(() => false)) {
            return;
        }

        await new Promise((done) => setTimeout(done, 50));
    }

    assert.fail(message);
}

test('two apps of one project stand on one canvas, each with its own styles', async (t) => {
    const { page, dir, button, padding } = await openProject(t);
    await button('Browse components').click();
    const app = page.getByRole('combobox', { name: 'App', exact: true });
    await app.waitFor();
    assert.deepEqual(
        (await app.locator('option').allTextContents()).map((text) => text.trim()),
        ['Shop', 'Panel'],
    );
    assert.equal(await button('Add Orders to canvas').count(), 0);
    await button('Add Cart to canvas').click();
    await wait(async () => (await padding('Cart')) === '1px', 'the shop page has the shop styles');

    await page.getByRole('button', { name: 'Components', exact: true }).first().click();
    await app.selectOption('Panel');
    assert.equal(await button('Add Cart to canvas').count(), 0);
    await button('Add Orders to canvas').click();
    await wait(async () => (await padding('Orders')) === '2px', 'the panel page has its styles');
    assert.equal(await padding('Cart'), '1px');

    // A shared component shows in the chosen app, until a person chooses another one.
    await page.getByRole('button', { name: 'Components', exact: true }).first().click();
    await button('Add Badge to canvas').click();
    await wait(async () => (await padding('New')) === '2px', 'the component starts in the panel');
    const shown = page.getByRole('combobox', { name: 'Shown in' });

    if (process.env.SHOTS) {
        await page.screenshot({ path: join(process.env.SHOTS, 'two-apps.png') });
    }

    await shown.selectOption('Shop');
    await wait(async () => (await padding('New')) === '1px', 'the component moves to the shop');

    await page.keyboard.press('Control+s');
    await page.getByLabel('File name').fill('Both');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/#file=Both.penbend/);
    const design: DesignDoc = JSON.parse(await readFile(join(dir, 'Both.penbend'), 'utf8'));
    assert.deepEqual(
        design.canvases[0].page.nodes.map(({ source }) => [source?.app, source?.stylesheet]),
        [
            ['ts/shop/index.ts', 'css/shop/index.css'],
            ['ts/panel/index.ts', 'css/panel/index.css'],
            ['ts/shop/index.ts', 'css/shop/index.css'],
        ],
    );
    await page.reload();
    await wait(async () => (await padding('Orders')) === '2px', 'the panel returns');
    await wait(async () => (await padding('Cart')) === '1px', 'the shop returns');
    await wait(async () => (await padding('New')) === '1px', 'the component returns');
});

test('an app without known styles says so, and a person can choose them', async (t) => {
    const { page, button, padding } = await openProject(t, (root) =>
        writeFile(
            join(root, 'vite.config.js'),
            `import vue from '@vitejs/plugin-vue';
            export default { plugins: [vue()], build: { rollupOptions: { input: [
                'ts/shop/index.ts', 'ts/panel/index.ts',
            ] } } };`,
        ),
    );
    await button('Browse components').click();
    await page.getByText('Penbend did not find the styles of this app.').waitFor();
    await button('Add Cart to canvas').click();
    await wait(async () => (await padding('Cart')) === '0px', 'the page shows without styles');
    await page.getByRole('button', { name: 'Components', exact: true }).first().click();
    await page.getByRole('combobox', { name: 'Choose styles' }).selectOption('css/shop/index.css');
    await wait(async () => (await padding('Cart')) === '1px', 'the page gets the chosen styles');
    assert.equal(await page.getByText('Penbend did not find the styles').count(), 0);

    // Each app has its own choice.
    await page.getByRole('combobox', { name: 'App', exact: true }).selectOption('Panel');
    await page.getByText('Penbend did not find the styles of this app.').waitFor();
});
