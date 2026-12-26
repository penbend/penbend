import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { chromium, type Locator } from 'playwright-core';

import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { failed } from '../support/browser.ts';

for (const framework of ['vue', 'react']) {
    test(
        framework + ' previews states and reviews local styles without writing drafts',
        async (t) => {
            const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-styles-'));
            const root = join(dir, 'studio');
            t.after(() =>
                fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }),
            );
            await fs.mkdir(join(root, 'src/components'), { recursive: true });
            await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
            await fs.writeFile(
                join(root, 'vite.config.ts'),
                'import host from "@vitejs/plugin-' +
                    framework +
                    '"; import tailwind from "@tailwindcss/vite"; export default { plugins: [host(), tailwind()] };',
            );
            const react = framework === 'react';
            const content =
                '<button class="w-[320px] bg-blue-500 hover:bg-blue-400 md:hover:bg-blue-600 focus:bg-blue-700 disabled:bg-blue-800">Reserve a seat</button>';
            const source = react
                ? 'export default function Booking(){return ' +
                  content.replace('class=', 'className=') +
                  '}'
                : '<template>' + content + '</template>';
            const sheet =
                '@import "tailwindcss";\n:root {--brand: var(--accent); --accent: #ffddaa;}\n.dark {--accent: oklch(70% 0.1 220);}\nbody {line-height:1.5;}\nbutton { display:grid; grid-template-columns:repeat(auto-fill, minmax(100px, 1fr)); gap:26px 20px; margin-inline:auto; margin-block:1rem; line-height:inherit; color:var(--brand); padding:12px; border-radius:12px; }';
            const file = join(root, 'src/components/Booking.' + (react ? 'tsx' : 'vue'));
            const css = join(root, 'src/style.css');
            await fs.writeFile(file, source);
            await fs.writeFile(css, sheet);
            const folders = await connections(dir, [{ dir: root, writable: true }], dir, dir);
            const server = await launch({
                dir,
                dist: 'dist',
                port: 0,
                projects: folders.projects,
                folders,
            });
            t.after(() => server.close());
            const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
            const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });

            async function shot(name: string): Promise<void> {
                if (process.env.SHOTS) {
                    await page.screenshot({
                        path: join(process.env.SHOTS, framework + '-style-' + name + '.png'),
                    });
                }
            }

            t.after(async () => {
                if (failed(t)) {
                    console.log((await page.locator('body').innerText()).slice(-800));
                    await shot('failed');
                }

                await browser.close();
            });
            page.on('pageerror', (error) => console.log(error.message));
            page.setDefaultTimeout(7500);

            function button(name: string): Locator {
                return page.getByRole('button', { name, exact: true }).first();
            }

            function label(name: string): Locator {
                return page.getByLabel(name, { exact: true }).first();
            }

            await page.goto(server.url);
            await button('Browse components').click();
            await button('Add Booking to canvas').click();
            const target = page.frameLocator('.world iframe').first().locator('button');
            await target.waitFor();
            await page.locator('.layer-tree').getByText('button', { exact: true }).first().click();
            await button('Desktop').click();

            async function tool(name: string): Promise<void> {
                await button('Component actions').click();
                await page.getByRole('menuitem', { name, exact: true }).click();
            }

            assert.equal(await button('Inline CSS').count(), 0);
            assert.equal(await button('Tailwind').count(), 0);
            const dimensions = page.locator('.instance .sized select');
            const autoHeight = dimensions
                .nth(1)
                .locator('option:checked')
                .filter({ hasText: 'Auto' });
            await autoHeight.waitFor({ state: 'attached' });
            assert.equal(await dimensions.first().inputValue(), '320px');
            assert.equal(await label('Row gap').inputValue(), '26');
            assert.equal(await label('Column gap').inputValue(), '20');
            await page.locator('.edges').getByText('1rem', { exact: true }).first().waitFor();
            const lineHeight = page.locator('.type-grid input[aria-label="Line height"]').first();
            assert.equal(await lineHeight.inputValue(), '1.5');
            await label('Tailwind breakpoint').selectOption('');
            await label('Row gap').fill('32');
            await label('Row gap').press('Enter');
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="row-gap: 32px"]')
                .waitFor();
            assert.equal(await target.evaluate((node) => getComputedStyle(node).gap), '32px 20px');
            await button('Reset gap').click();
            await lineHeight.fill('1.75');
            await lineHeight.press('Enter');
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="line-height: 1.75"]')
                .waitFor();
            assert.equal(await target.evaluate((node) => node.style.lineHeight), '1.75');
            await button('Reset typography').click();
            await shot('design');
            await button('Add border').click();
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="border"]')
                .waitFor();
            assert.equal(
                await target.evaluate((node) => getComputedStyle(node).borderTopWidth),
                '1px',
            );
            await button('Reset border').click();
            await button('Add shadow').click();
            await button('Shadow size').click();
            await page.getByRole('menuitemradio', { name: 'Medium', exact: true }).click();
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="box-shadow"]')
                .waitFor();
            await button('Reset shadow').click();
            await button('Add filter').click();
            await label('Blur').fill('3');
            await label('Blur').press('Enter');
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="blur(3px)"]')
                .waitFor();
            await button('Reset filters').click();
            await page.locator('details.limits summary').click();
            await label('Min width').fill('128');
            // The preview reports a new size before the user finishes the value.
            const site = page.locator('.world .site').first();
            const place = await site.getAttribute('style');
            await target.evaluate((node) => (node.style.paddingTop = '40px'));
            await site.and(page.locator(':not([style="' + place + '"])')).waitFor();
            assert.equal(await label('Min width').inputValue(), '128');
            await label('Min width').press('Enter');
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="min-width: 128px"]')
                .waitFor();
            await page.locator('details.limits').getByRole('button', { name: 'Reset' }).click();
            await page.locator('details.limits summary').click();

            // A new size in a selected field stays selected, so the next number replaces it.
            const height = label('Height').first();
            const shown = await height.inputValue();
            await height.focus();
            await page.keyboard.press('ControlOrMeta+A');
            await target.evaluate((node) => (node.style.paddingTop = '64px'));

            for (let i = 0; i < 100 && (await height.inputValue()) === shown; i++) {
                await page.waitForTimeout(20);
            }

            assert.notEqual(await height.inputValue(), shown);
            await page.keyboard.type('50');
            assert.equal(await height.inputValue(), '50');
            await page.keyboard.press('Escape');
            await tool('View source');
            await page
                .locator('.source-view mark')
                .getByText(/Reserve a seat/)
                .waitFor();
            await button('Close details').click();
            await dimensions.nth(1).selectOption('fit-content');
            await dimensions
                .nth(1)
                .locator('option:checked')
                .filter({ hasText: 'Hug' })
                .waitFor({ state: 'attached' });
            await button('Reset size').click();
            await autoHeight.waitFor({ state: 'attached' });
            await tool('Inherited styles');
            await page
                .locator('.rules')
                .getByText(/line-height: 1.5/)
                .first()
                .waitFor();

            function color(): Promise<string> {
                return target.evaluate((node) => getComputedStyle(node).backgroundColor);
            }

            await tool('Edit inline CSS');
            await page
                .locator('.instance summary')
                .filter({ hasText: 'Size, grid and effects' })
                .click();
            const size = page.locator('.detail input[aria-label="min-width"]');
            await size.fill('22rem');
            await size.press('Enter');
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="22rem"]')
                .waitFor();
            await size.locator('..').getByRole('button').click();
            await page
                .frameLocator('.world iframe')
                .first()
                .locator('button[style*="22rem"]')
                .waitFor({ state: 'detached' });
            await tool('Edit Tailwind classes');
            await label('Tailwind breakpoint').selectOption('');
            await button('Size, grid and effects').click();
            await label('Tailwind Overflow').selectOption('overflow-clip');
            const clipped = page
                .frameLocator('.world iframe')
                .first()
                .locator('button.overflow-clip');
            await clipped.waitFor();
            assert.equal(await clipped.evaluate((node) => getComputedStyle(node).overflow), 'clip');
            await button('Reset Overflow').click();
            await clipped.waitFor({ state: 'detached' });
            const normal = await color();

            for (const state of ['focus', 'disabled', 'hover']) {
                await label('State').selectOption(state);
                await page
                    .frameLocator('.world iframe')
                    .first()
                    .locator('[data-penbend-state=' + state + ']')
                    .waitFor();
                assert.notEqual(await color(), normal);
            }

            await label('Tailwind breakpoint').selectOption('md');
            const initialHover = await color();
            await label('Tailwind hover · md · Fill').selectOption('md:hover:bg-blue-700');
            const changed = page
                .frameLocator('.world iframe')
                .first()
                .locator('[class~="md:hover:bg-blue-700"]');
            await changed.waitFor();
            assert.notEqual(await color(), initialHover);
            await shot('hover');
            await page.keyboard.press('ControlOrMeta+z');
            await changed.waitFor({ state: 'detached' });
            assert.equal(await color(), initialHover);
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await changed.waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await changed.waitFor({ state: 'detached' });
            await label('State').selectOption('');
            assert.equal(await color(), normal);
            await tool('View CSS');
            await page
                .locator('.rules button')
                .filter({ hasText: 'padding: 12px' })
                .first()
                .click();
            await label('New value').fill('24px');
            await page
                .locator('dialog')
                .getByRole('button', { name: 'Review', exact: true })
                .click();
            const preview = page.frameLocator('dialog iframe[title="After"]').locator('button');
            await preview.waitFor();
            assert.equal(await preview.evaluate((node) => getComputedStyle(node).padding), '24px');
            await shot('impact');
            await page
                .locator('dialog')
                .getByRole('button', { name: 'Reset', exact: true })
                .click();
            assert.equal(await label('New value').inputValue(), '12px');
            await page
                .locator('dialog')
                .getByRole('button', { name: 'Close', exact: true })
                .click();
            assert.equal(await fs.readFile(file, 'utf8'), source);
            assert.equal(await fs.readFile(css, 'utf8'), sheet);
            await page
                .locator('aside.left')
                .getByRole('button', { name: 'Theme', exact: true })
                .click();
            await page.getByText('Theme scopes and aliases', { exact: true }).click();
            await label('Theme scope').selectOption('.dark');
            const alias = page
                .locator('details')
                .filter({ has: page.locator('summary').filter({ hasText: '--brand · oklch' }) })
                .last();
            await alias.locator('summary').first().click();
            await alias.getByRole('button').first().click();
            await label('New value').fill('oklch(80% 0.14 350)');
            await page
                .locator('dialog')
                .getByRole('button', { name: 'Review', exact: true })
                .click();
            await preview.waitFor();
            assert.match(
                await preview.evaluate((node) => getComputedStyle(node).color),
                /oklch\(0.8 /,
            );
            await shot('theme');
            await button('Apply to source').click();
            await page.locator('dialog.comparison').waitFor({ state: 'detached' });
            assert.equal(
                await fs.readFile(css, 'utf8'),
                sheet.replace('70% 0.1 220', '80% 0.14 350'),
            );
            await button('Design').click();
            await button('All sizes').click();
            await page.locator('.world iframe').nth(2).waitFor();
            await page.locator('.layer-tree').getByText('button', { exact: true }).first().click();

            if (! (await label('State').isVisible())) {
                await tool('Edit Tailwind classes');
            }

            await label('State').selectOption('hover');
            await label('Tailwind breakpoint').selectOption('md');
            await label('Tailwind hover · md · Fill').selectOption('md:hover:bg-blue-700');

            function linked(): Promise<void[]> {
                return Promise.all(
                    [0, 1, 2].map((index) =>
                        page
                            .frameLocator('.world iframe')
                            .nth(index)
                            .locator('[class~="md:hover:bg-blue-700"]')
                            .waitFor(),
                    ),
                );
            }

            await linked();
            await page.keyboard.press('Control+s');
            await page.getByLabel('File name').fill('Styles');
            await button('Save').click();
            await page.waitForURL(/#file=Styles.penbend/);
            await page.reload();
            await linked();
            assert.equal(await target.getAttribute('data-penbend-state'), null);
            assert.equal(await fs.readFile(file, 'utf8'), source);
        },
    );
}
