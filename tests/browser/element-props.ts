import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { type Locator } from 'playwright-core';

import { boxOf } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(
        framework +
            ' font picker discovers project families and applies a Google font through review',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'fonts',
            );
            const requests: string[] = [];
            const headers = { 'Access-Control-Allow-Origin': '*' };
            await page.route('https://fonts.googleapis.com/**', (route) => {
                requests.push(route.request().url());

                return route.fulfill({
                    contentType: 'text/css',
                    headers,
                    body: '@font-face {font-family: \'DM Sans\'; font-weight: 400; font-style: normal; src: url(https://fonts.gstatic.com/s/test.ttf)}',
                });
            });
            await page.route('https://fonts.gstatic.com/**', (route) =>
                process.env.PB_FONT
                    ? route.fulfill({ path: process.env.PB_FONT, headers })
                    : route.abort(),
            );
            await page.locator('.layer-tree').getByText('main', { exact: true }).first().click();
            const picker = page.getByRole('button', { name: 'Font', exact: true });

            function option(name: string): Locator {
                return page.getByRole('option', { name, exact: true });
            }

            const search = page.getByRole('combobox', { name: 'Search fonts' });
            const request = page.waitForRequest((request) =>
                request.url().includes('DM+Sans:wght@400'),
            );
            await picker.click();
            await option('Brand Face').waitFor();
            await search.fill('Lobster');
            await option('Lobster').click();
            await frame(0).locator('main[style*="Lobster"]').waitFor();
            await picker.click();
            await option('--font-brand').click();
            const main = frame(0).locator('main');
            await frame(0).locator('main[style*="--font-brand"]').waitFor();
            assert.match(
                await main.evaluate((node) => getComputedStyle(node).fontFamily),
                /Brand Face/,
            );
            await picker.click();
            await search.fill('dm sans');
            await option('DM Sans').waitFor();
            await search.press('ArrowDown');
            await request;
            await frame(0).locator('main[style*="DM Sans"]').waitFor();
            await search.press('Escape');
            await frame(0).locator('main[style*="--font-brand"]').waitFor();
            await picker.click();
            await search.fill('dm sans');
            await option('DM Sans').click();
            await frame(0).locator('main[style*="DM Sans"]').waitFor();
            // The project has this font. The list also shows Lobster Two, which comes from Google.
            assert.ok(! requests.some((url) => url.includes('family=Lobster:')));

            if (process.env.PB_FONT) {
                const preview = await (await page
                    .locator('.world iframe')
                    .first()
                    .elementHandle())!.contentFrame();
                await preview!.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
                await picker.click();
                await search.fill('DM Sans');
                await page.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
                await shot('font-menu');
                await search.press('Escape');
            }

            assert.equal(await fs.readFile(source, 'utf8'), base);
            const title = page.locator('aside.right header span.truncate').first();
            assert.ok((await boxOf(title)).width >= 40);
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.locator('dialog.project-changes');
            const include = dialog.getByRole('checkbox', { name: 'Import from Google Fonts' });
            await include.uncheck();
            await button(
                'Apply 1 change to Message.' + (framework === 'Vue' ? 'vue' : 'tsx'),
            ).waitFor();
            await include.check();
            await dialog
                .frameLocator('iframe')
                .first()
                .locator('#preview')
                .locator('main[style*="DM Sans"]')
                .waitFor();
            await button('Apply 2 changes to 2 files').click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            const css = join(source, '../..', framework === 'React' ? 'theme.css' : 'style.css');
            assert.match(
                await fs.readFile(css, 'utf8'),
                /^@import url\("https:\/\/fonts.googleapis.com\/css2\?family=DM[+]Sans:/,
            );
            assert.match(await fs.readFile(source, 'utf8'), /font(?:-family|Family).*DM Sans/);
            await page.reload();
            await frame(0).locator('main[style*="DM Sans"]').waitFor();

            if (process.env.PB_FONT) {
                const preview = await (await page
                    .locator('.world iframe')
                    .first()
                    .elementHandle())!.contentFrame();
                await preview!.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
            }
        },
    );

    test(
        framework + ' styles a conditional child like its parent and saves only explicit edits',
        async (t) => {
            const { page, frame, button, source, base } = await workspace(
                t,
                framework === 'React',
                'styles',
            );
            const inspector = page.locator('aside.right');

            function field(name: string): Locator {
                return inspector.getByLabel(name, { exact: true });
            }

            const main = frame(0).locator('main');
            await button('Desktop').click();
            await page.waitForFunction(
                () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 1440,
            );

            for (const name of ['div', 'main']) {
                await page.locator('.layer-tree').getByText(name, { exact: true }).first().click();
                await inspector.getByRole('group', { name: 'Layout' }).waitFor();
                assert.equal(await field('Font size').inputValue(), '17');
                assert.equal(await field('Gap').count(), 0);
                assert.equal(await field('Tailwind breakpoint').count(), 0);
            }

            await inspector.locator('.layout').getByText('Flex', { exact: true }).click();
            const points = inspector.locator('.points button');

            function positions(): Promise<number[][]> {
                return points.evaluateAll((buttons) =>
                    buttons.map((button) => {
                        const { x, y, width, height } = button.getBoundingClientRect();

                        return [x, y, width, height];
                    }),
                );
            }

            await points.first().waitFor();
            const initial = await positions();

            for (const point of await points.all()) {
                await point.hover();
                assert.deepEqual(await positions(), initial);
            }

            await field('Gap').fill('12');
            await field('Gap').press('Enter');
            await field('Font size').fill('21');
            await field('Font size').press('Enter');
            await frame(0).locator('main[style*="21px"]').waitFor();
            assert.deepEqual(
                await main.evaluate((node) => {
                    const style = getComputedStyle(node);

                    return [style.display, style.gap, style.fontSize];
                }),
                ['flex', '12px', '21px'],
            );
            await button('Reset typography').click();
            await frame(0).locator('main[style*="21px"]').waitFor({ state: 'detached' });
            assert.equal(await main.evaluate((node) => getComputedStyle(node).fontSize), '17px');
            await field('Font size').fill('22');
            await field('Font size').press('Enter');
            await frame(0).locator('main[style*="22px"]').waitFor();
            assert.equal(await fs.readFile(source, 'utf8'), base);
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.locator('dialog.project-changes');
            await dialog
                .locator('label.change')
                .filter({ hasText: 'font-size' })
                .getByRole('checkbox')
                .uncheck();
            await dialog
                .frameLocator('iframe')
                .locator('#preview')
                .locator('main:not([style*="22px"])')
                .and(dialog.frameLocator('iframe').locator('main.gap-3, main[style*="12px"]'))
                .waitFor();
            await dialog.getByRole('button', { name: /Apply \d+ change/ }).click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            const saved = await fs.readFile(source, 'utf8');
            assert.equal(saved.replace(/<main .*?>/, '<main>'), base);
            const edited = saved.match(/<main .*?>/)![0];
            assert.match(edited, /flex/);
            // Only the Vue project uses Tailwind.
            assert.match(edited, framework === 'React' ? /gap.*12/ : /gap-3/);
            assert.doesNotMatch(edited, /font|width|height/);
            await frame(0).locator('main[style*="22px"]').waitFor();
            await page
                .locator('aside.right header')
                .getByRole('button', { name: 'Review 1', exact: true })
                .waitFor();
        },
    );

    test(
        framework + ' edits structured instance props and keeps history through reload',
        async (t) => {
            const { page, frame, button, select, shot } = await workspace(
                t,
                framework === 'React',
                false,
            );
            const inspector = page.locator('aside.right');
            await inspector.locator('summary').filter({ hasText: 'options' }).click();
            const title = inspector.getByRole('textbox', { name: 'title', exact: true });
            await title.fill('Header');
            await title.press('Tab');
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Add item').click();
            const labels = inspector.getByRole('textbox', { name: 'label', exact: true });
            await labels.first().fill('Studio');
            await labels.first().press('Tab');
            await button('Add item').click();
            await labels.last().fill('Contact');
            await labels.last().press('Tab');
            await frame(0)
                .getByText(/Header Studio, Contact/)
                .waitFor();
            await inspector.getByRole('button', { name: 'Move item up' }).last().click();
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await shot('props');
            await inspector.getByRole('button', { name: 'Remove item' }).first().click();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.getByText('Saved', { exact: true }).first().waitFor();
            await page.reload();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await select();
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Reset links').click();
            await frame(0)
                .getByText(/short Header\s*$/)
                .waitFor();
        },
    );
}
