import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import { addBoard, projectAction, scenario } from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

scenario(
    'switch the responsive toolbar between one viewport and all sizes without losing edits',
    async ({ page, btn, shot, board, initial }) => {
        const bar = page.getByRole('group', { name: 'Responsive preview' });
        assert.equal(await bar.count(), 0);
        await addBoard(page);
        await page.locator('.text-hit').first().waitFor();
        const views = page.locator('.world iframe');
        const rows = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

        function device(name: string): Locator {
            return bar.getByRole('button', { name, exact: true });
        }

        const width = bar.getByLabel('Viewport width');

        async function check(name: string, sizes: number[]): Promise<void> {
            await page.mouse.move(301, 60);
            await page.waitForTimeout(260);
            assert.equal(await device(name).getAttribute('aria-pressed'), 'true');
            assert.deepEqual(
                await views.evaluateAll((frames) => frames.map((f) => f.clientWidth)),
                sizes,
            );
            assert.equal(await rows.count(), 2);
            const canvas = await boxOf(page.locator('main.free-canvas'));
            const toolbar = await boxOf(bar);

            for (const view of await views.all()) {
                const grid = view.contentFrame().locator('main section.grid');
                await grid.waitFor();
                const dimensions = await grid.evaluate((el) => [el.clientWidth, el.scrollWidth]);
                assert.equal(
                    dimensions[0],
                    dimensions[1],
                    name + ' keeps the Atlas cards inside their grid',
                );
                const box = await boxOf(view);
                assert.ok(
                    box.x >= canvas.x && box.x + box.width <= canvas.x + canvas.width,
                    name + ' fits horizontally',
                );
                assert.ok(box.y >= toolbar.y + toolbar.height, name + ' clears the toolbar');
            }
        }

        await check('Desktop', [1440]);
        await shot('responsive-desktop');
        await device('Tablet').click();
        await check('Tablet', [768]);
        await shot('responsive-tablet');
        await device('Mobile').click();
        await check('Mobile', [390]);
        await shot('responsive-mobile');
        await shot('responsive-switch', await boxOf(bar));
        await width.fill('540');
        await width.press('Enter');
        assert.equal(await views.first().evaluate((f) => f.clientWidth), 540);
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        await shot('responsive-all');
        await btn('390').click();
        await rows.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();
        await field.fill('Paper in motion');
        await field.blur();

        function preview(i: number): Locator {
            return page
                .frameLocator('.world iframe')
                .nth(i)
                .getByText('Paper in motion', { exact: true });
        }

        for (let i = 0; i < 3; i++) {
            await preview(i).waitFor();
        }

        assert.equal(await page.locator('.linked-outline').count(), 2);
        await page.mouse.move(301, 60);
        await shot('responsive-selection');
        await device('Mobile').click();
        await check('Mobile', [390]);
        await preview(0).waitFor();
        assert.equal(await field.inputValue(), 'Paper in motion');
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        assert.equal(await btn('390').getAttribute('aria-pressed'), 'true');
        assert.equal(await field.inputValue(), 'Paper in motion');
        await device('Desktop').click();
        await check('Desktop', [1440]);
        await preview(0).waitFor();
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        await page.reload();

        for (let i = 0; i < 3; i++) {
            await preview(i).waitFor();
        }

        await page.locator('aside.left .item').filter({ hasText: 'Board' }).first().click();
        await check('All sizes', [1440, 768, 390]);
        await shot('restored-linked');
        await device('Tablet').click();
        await check('Tablet', [768]);
        await btn('Undo').click();
        await check('All sizes', [1440, 768, 390]);
        await btn('Redo').click();
        await check('Tablet', [768]);
        await page.setViewportSize({ width: 930, height: 740 });
        await device('Mobile').click();
        await check('Mobile', [390]);
        await page.keyboard.press('Escape');
        assert.equal(await bar.count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'start a new canvas, switch back to a Vue draft, rename, clear and undo after reload',
    async ({ page, btn, shot, label, board, initial }) => {
        const menu = page.locator('dialog.canvas-dialog');
        const name = menu.getByLabel('Canvas name');

        function original(): Promise<string | null> {
            return page.evaluate(() => localStorage.getItem('penbend.playground.v1'));
        }

        function active(): Promise<string> {
            return page.locator('.canvases [aria-current=page]').innerText();
        }

        await addBoard(page);
        await page.locator('.text-hit').first().waitFor();
        await btn('Mobile').click();
        const rows = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });
        await rows.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();
        await field.fill('Studio open house');
        await field.blur();
        const preview = page
            .frameLocator('.world iframe')
            .first()
            .getByText('Studio open house', { exact: true });
        await preview.waitFor();
        await projectAction(page, 'New Vue component');
        await label('Component name').fill('SpecialEdition');
        await btn('Close new files').click();
        const before = await original();
        assert.ok(before?.includes('Studio open house'));
        await btn('New canvas').click();
        await name.fill('Canvas 1');
        await btn('Create canvas').click();
        await menu.getByRole('alert').waitFor();
        await name.fill('Summer collection');
        await page.mouse.move(350, 55);
        await shot('canvas-new', await boxOf(menu));
        await name.press('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await active(), 'Summer collection');
        assert.equal(await original(), before);
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        assert.equal(await page.locator('.world iframe').count(), 0);
        assert.ok(await btn('Undo').isDisabled());
        await shot('canvas-blank');
        await shot('canvas-sidebar', { x: 0, y: 0, width: 265, height: 274 });
        await projectAction(page, 'New Vue component');
        assert.notEqual(await label('Component name').inputValue(), 'SpecialEdition');
        await btn('Close new files').click();
        await page.getByRole('button', { name: /Start with a frame/ }).click();
        const title = page.getByLabel('Layer name');
        await title.fill('Clean design');
        await title.blur();
        await btn('Canvas options').click();
        await name.fill('New season');
        await btn('Rename').click();
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await active(), 'New season');
        await btn('Export').click();
        await btn('Whole page').click();
        const download = page.waitForEvent('download');
        await btn('Download .vue').click();
        assert.equal((await download).suggestedFilename(), 'NewSeason.vue');
        await btn('Close').click();
        await btn('Canvas 1').click();
        await preview.waitFor();
        assert.equal(
            await page
                .locator('.world iframe')
                .first()
                .evaluate((f) => f.clientWidth),
            390,
        );
        assert.equal(await original(), before);
        await projectAction(page, 'New Vue component');
        assert.equal(await label('Component name').inputValue(), 'SpecialEdition');
        await btn('Close new files').click();
        await btn('New season').click();
        await btn('Clean design').waitFor();
        await btn('Canvas options').click();
        await btn('Clear canvas…').click();
        await page.mouse.move(350, 55);
        await shot('canvas-clear', await boxOf(menu));
        await btn('Cancel').click();
        await btn('Clean design').waitFor();
        await btn('Canvas options').click();
        await btn('Clear canvas…').click();
        await btn('Clear canvas').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await page.reload();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        assert.equal(await active(), 'New season');
        await btn('Undo').click();
        await btn('Clean design').waitFor();
        await btn('Redo').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await btn('Canvas options').click();
        assert.ok(await btn('Clear canvas…').isDisabled());
        await btn('Cancel').click();
        assert.equal(await original(), before);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'drag a drawn frame into Board as an undoable draft and apply later from Vue',
    async ({ page, btn, shot, dialog, root, board, initial }) => {
        async function draw(
            key: string,
            x: number,
            y: number,
            w: number,
            h: number,
        ): Promise<void> {
            await page.keyboard.press(key);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + w, y + h, { steps: 10 });
            await page.mouse.up();
        }

        async function set(name: string, value: string): Promise<void> {
            const input = page.getByLabel(name, { exact: true });
            await input.fill(value);
            await input.blur();
        }

        await draw('f', 445, 321, 320, 178);
        await set('Layer name', 'Poster club');
        await set('Custom fill', '#67395c');
        await draw('t', 472, 347, 258, 58);
        const input = page.locator('.direct-text');
        await input.fill('Poster club');
        await input.blur();
        await set('Layer name', 'Event title');
        await set('Custom fill', '#fff6db');
        await draw('o', 673, 424, 50, 50);
        await set('Custom fill', '#f9ca8d');
        await addBoard(page);
        await page.locator('.text-hit').first().waitFor();
        const frame = page.locator('.world .board-name').filter({ hasText: 'Poster club' });
        const original = await boxOf(frame);
        const live = page.frameLocator('.world iframe').first();
        const card = live.locator('article').filter({ hasText: 'Type in motion' }).first();

        async function start(): Promise<void> {
            // Chrome can return unscaled child bounds for an out-of-process
            // iframe. Map the point through the visible, zoomed preview.
            const viewport = await boxOf(live.owner());
            const point = await card.evaluate((element) => {
                const rect = element.getBoundingClientRect();

                return {
                    x: (rect.left + rect.width * 0.18) / innerWidth,
                    y: (rect.top + rect.height * 0.42) / innerHeight,
                };
            });
            const origin = await boxOf(frame);
            await page.mouse.move(origin.x + 10, origin.y + 7);
            await page.mouse.down();
            await page.mouse.move(
                viewport.x + viewport.width * point.x,
                viewport.y + viewport.height * point.y,
                {
                    steps: 16,
                },
            );
        }

        const dest = root + '/src/components/PosterClub.vue';

        async function clean(): Promise<void> {
            assert.equal(fs.readFileSync(board, 'utf8'), initial);
            assert.ok(! fs.existsSync(dest));
            assert.deepEqual(await boxOf(frame), original);
        }

        await start();
        await page.locator('.template-marker').waitFor();
        assert.match(await page.locator('.template-hint').innerText(), /before SessionCard/i);
        const hint = await boxOf(page.locator('.frame-hint'));
        assert.ok(hint.height < 56 && hint.width > 120);
        await shot('frame-drop');
        await shot('frame-drop-detail', {
            x: hint.x - 155,
            y: hint.y - 112,
            width: 480,
            height: 240,
        });
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await clean();
        assert.equal(await dialog.count(), 0);
        await page.keyboard.down('Shift');
        await start();
        await page.mouse.up();
        await page.keyboard.up('Shift');
        assert.equal(await dialog.count(), 0);
        assert.notDeepEqual(await boxOf(frame), original);
        await btn('Undo').click();
        await clean();
        // A drop should compose with earlier edits to this page.
        await page.locator('aside.left .item').filter({ hasText: 'SessionCard' }).first().click();
        const host = page
            .locator('.right label.prop')
            .filter({ hasText: 'host' })
            .locator('input')
            .first();
        await host.fill('Robin Lee');
        await host.blur();
        await live.getByText('Robin Lee').waitFor();
        await start();
        await page.mouse.up();

        function checkFiles(): void {
            assert.equal(fs.readFileSync(board, 'utf8'), initial);
            assert.ok(! fs.existsSync(dest));
        }

        await page
            .locator('.world .board-name')
            .filter({ hasText: 'Poster club' })
            .waitFor({ state: 'hidden' });
        const visible = live.getByText('Poster club', { exact: true });
        await visible.waitFor();
        assert.equal(await page.locator('dialog[open]').count(), 0);
        checkFiles();
        await btn('Undo').click();
        await card.waitFor();
        await clean();
        await btn('Redo').click();
        await visible.waitFor();
        assert.equal(await frame.count(), 0);
        await page.locator('aside.left .item').filter({ hasText: 'PosterClub' }).first().click();
        const prop = page
            .locator('.right label.prop')
            .filter({ hasText: 'eventTitle' })
            .locator('input')
            .first();
        await prop.fill('Print night');
        await prop.blur();
        await live.getByText('Print night').waitFor();
        await page.mouse.move(301, 60);
        await live.getByText('Robin Lee').waitFor();
        await shot('draft-on-page');
        await shot('draft-inspector', { x: 1297, y: 0, width: 283, height: 660 });
        checkFiles();
        await page.reload();
        await live.getByText('Print night').waitFor();
        assert.equal(await frame.count(), 0);
        const review = page.locator('dialog.project-changes');
        const proposed = review.frameLocator('iframe[title="src/components/Board.vue"]');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await proposed.getByText('Print night').waitFor();
        await btn('PosterClub.vue').waitFor();
        await review.getByText('Applying creates the new components', { exact: false }).waitFor();
        checkFiles();
        await shot('draft-review', await boxOf(review));
        await btn('Show patch').click();
        const patch = (await review.locator('pre').textContent()) ?? '';
        assert.match(patch, /\+import PosterClub/);
        assert.match(patch, /Print night/);
        assert.match(patch, /Robin Lee/);
        await btn('Close project changes').click();
        await live.getByText('Print night').waitFor();
        checkFiles();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await proposed.getByText('Print night').waitFor();
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        checkFiles();
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden' });
        await live.getByText('Print night').waitFor();
        assert.match(fs.readFileSync(dest, 'utf8'), /eventTitle\?: string/);
        const final = fs.readFileSync(board, 'utf8');
        assert.equal(final.match(/<PosterClub\b/g)?.length, 1);
        assert.ok(final.indexOf('<PosterClub') < final.indexOf('<SessionCard'));
        assert.match(final, /Print night/);
        assert.match(final, /Robin Lee/);
        assert.equal(await frame.count(), 0);
        assert.equal(await page.locator('.world iframe:not(.incoming)').count(), 1);
        await shot('draft-applied');
    },
);
