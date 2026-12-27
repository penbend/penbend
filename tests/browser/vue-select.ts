import assert from 'node:assert/strict';
import fs from 'node:fs';

import { type Box, boxOf, createGate } from '../support/browser.ts';
import { addBoard, openProjectMenu, projectAction, scenario } from '../support/vueStudio.ts';

import type { Locator, Page } from 'playwright-core';

scenario(
    'shallow select moves Board through a card, a double-click opens the card and Command selects it',
    async ({ page, shot, board, initial }) => {
        await addBoard(page);
        const world = page.locator('.world');
        const hit = world.locator('.site[data-site-name="SessionCard"]').first();
        await hit.waitFor();
        const row = page.locator('aside.left .item.selected');
        const card = await boxOf(hit);
        const x = card.x + 12;
        const y = card.y + 12;
        const root = world.locator('iframe').first();
        const before = await boxOf(root);
        await page.keyboard.press('v');
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 55, y - 32, { steps: 10 });
        await page.mouse.up();
        const after = await boxOf(root);
        assert.ok(
            Math.abs(after.x - before.x - 55) < 1 && Math.abs(after.y - before.y + 32) < 1,
            'Board should follow drag over SessionCard',
        );
        assert.equal(await row.count(), 0);
        await page.keyboard.press('Control+z');
        assert.ok(Math.abs((await boxOf(root)).x - before.x) < 1);
        await page.keyboard.press('Escape');
        await page.mouse.move(x, y);
        assert.equal(
            await hit.evaluate((el) => getComputedStyle(el).outlineStyle),
            'none',
            'ordinary hover should target Board',
        );
        assert.match(await page.locator('aside.left .item.pointed').innerText(), /Board/);
        await page.mouse.click(x, y);
        assert.match(await page.locator('aside.left .item.chosen').innerText(), /Board/);
        await shot('board');
        await page.keyboard.press('Enter');
        assert.match(await row.innerText(), /main/);
        await page.keyboard.press('Escape');

        // A double-click opens the component under the pointer, whatever is selected before it.
        await page.mouse.dblclick(x, y);
        await page.locator('.component-path b').getByText('SessionCard').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.component-path').waitFor({ state: 'hidden' });
        assert.match(await row.innerText(), /SessionCard/);
        await shot('drill');
        await page.keyboard.press('Escape');
        assert.match(await row.innerText(), /section/);
        await page.keyboard.press('Escape');
        assert.match(await row.innerText(), /main/);
        await page.keyboard.press('Escape');
        assert.equal(await row.count(), 0);
        await page.keyboard.down('Meta');
        assert.equal(await hit.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
        assert.match(await page.locator('aside.left .item.pointed').innerText(), /SessionCard/);
        await shot('deep-hover');
        await page.mouse.click(x, y);
        await page.keyboard.up('Meta');
        assert.match(await row.innerText(), /SessionCard/);
        assert.equal(await page.locator('.component-path').count(), 0);
        await page.mouse.dblclick(x, y);
        await page.locator('.component-path').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.component-path').waitFor({ state: 'hidden' });
        const title = world.locator('.site[data-site-name="h1"] .text-hit').first();
        await title.click({ modifiers: ['Meta'] });
        assert.match(await row.innerText(), /h1/);
        assert.equal(await world.locator('iframe.editing-text').count(), 0);
        await title.dblclick();
        await page.frameLocator('.world iframe').first().locator('h1 [contenteditable]').waitFor();
        await page.keyboard.press('Escape');
        const handle = world.locator('.board-name').filter({ hasText: 'Board' });
        const origin = await boxOf(handle);
        await page.mouse.move(origin.x + 8, origin.y + 5);
        await page.mouse.down();
        await page.mouse.move(origin.x + 38, origin.y + 5, { steps: 5 });
        await page.mouse.up();
        assert.ok(Math.abs((await boxOf(root)).x - before.x - 30) < 1);
        assert.equal(await row.count(), 0);
        await page.keyboard.press('h');
        await page.mouse.move(x + 30, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.press('v');
        await page.keyboard.press('Control+z');
        assert.ok(
            Math.abs((await boxOf(root)).x - before.x - 30) < 1,
            'Panning leaves the move undoable',
        );
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'shallow select moves a nested drawing as a unit and lets you descend into a rectangle',
    async ({ page }) => {
        async function draw(k: string, x: number, y: number, w: number, h: number): Promise<void> {
            await page.keyboard.press(k);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + w, y + h, { steps: 8 });
            await page.mouse.up();
        }

        await draw('f', 500, 270, 420, 345);
        await draw('f', 550, 310, 300, 230);
        await draw('r', 615, 350, 120, 112);
        const chosen = page.locator('aside.left .item.chosen');
        const layers = page.locator('aside.left .item').filter({ hasText: 'Frame' });
        await layers.first().click();
        const frame = page.locator('.world > [data-layer]:not(.board-name)').first();
        const b = await boxOf(frame);
        await page.mouse.move(655, 397);
        await page.mouse.down();
        await page.mouse.move(695, 427, { steps: 10 });
        await checkLiveOutline(page, frame);
        await page.mouse.up();
        assert.equal((await boxOf(frame)).x, b.x + 40);
        await page.mouse.dblclick(695, 427);
        assert.equal(await layers.nth(1).evaluate((el) => el.classList.contains('chosen')), true);
        await page.mouse.dblclick(695, 427);
        assert.match(await chosen.innerText(), /Rectangle/);
        await page.keyboard.press('Escape');
        assert.equal(await layers.nth(1).evaluate((el) => el.classList.contains('chosen')), true);
        await page.keyboard.press('Escape');
        await page.mouse.click(695, 427);
        assert.equal(await layers.first().evaluate((el) => el.classList.contains('chosen')), true);
        await page.keyboard.down('Control');
        await page.mouse.click(695, 427);
        // Keep Control down to bypass parent-center snapping during this precise move.
        assert.match(await chosen.innerText(), /Rectangle/);
        const rect = frame.locator('[data-layer] [data-layer]').last();
        const initial = await checkLiveOutline(page, rect);
        await page.mouse.down();
        await page.mouse.move(715, 443, { steps: 4 });
        const dragged = await checkLiveOutline(page, rect);
        assert.equal(dragged.x, initial.x + 20);
        assert.equal(dragged.y, initial.y + 16);
        await page.mouse.up();
        await page.keyboard.up('Control');
    },
);

async function checkLiveOutline(page: Page, layer: Locator): Promise<Box> {
    const [bounds, outline] = await Promise.all([
        boxOf(layer),
        boxOf(page.locator('.world .selection')),
    ]);

    for (const key of ['x', 'y', 'width', 'height'] as const) {
        assert.ok(
            Math.abs(bounds[key] - outline[key]) < 1,
            `Live selection ${key} is ${outline[key]}, expected ${bounds[key]}`,
        );
    }

    return bounds;
}

scenario(
    'live outline follows Board during a drag and resize at 49% zoom',
    async ({ page, shot }) => {
        await addBoard(page);
        const board = page.locator('.world iframe').first();
        await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();
        const stage = page.locator('main.free-canvas');
        const scale = (await boxOf(board)).width / 1440;
        await stage.dispatchEvent('wheel', {
            deltaY: Math.log(scale / 0.49) / 0.0016,
            clientX: 800,
            clientY: 460,
        });
        await page.locator('button[data-tooltip="Fit"]').filter({ hasText: '49%' }).waitFor();
        const before = await checkLiveOutline(page, board);
        const x = before.x + 175;
        const y = before.y + before.height - 85;
        await page.mouse.move(x, y);
        await page.mouse.down();

        for (const [dx, dy] of [
            [-25, -18],
            [-51, -50],
            [48, 30],
        ]) {
            await page.mouse.move(x + dx, y + dy, { steps: 5 });
            const bounds = await checkLiveOutline(page, board);
            assert.ok(
                Math.abs(bounds.x - before.x - dx) < 1 && Math.abs(bounds.y - before.y - dy) < 1,
            );

            if (dx === -51) {
                await shot('board-mid-drag');
            }
        }

        await page.mouse.up();
        const moved = await checkLiveOutline(page, board);
        const corner = await boxOf(page.locator('.selection [data-corner="se"]'));
        await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
        await page.mouse.down();
        await page.mouse.move(corner.x - 60, corner.y - 42, { steps: 6 });
        const resized = await checkLiveOutline(page, board);
        assert.ok(resized.width < moved.width - 50 && resized.height < moved.height - 35);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.deepEqual(await checkLiveOutline(page, board), moved);
    },
);

scenario(
    'restore previews for components and linked views once without inserting copies',
    async ({ page, btn, shot, board, initial, request }) => {
        await addBoard(page);
        const live = page.locator('.world iframe');
        await page.frameLocator('.world iframe').first().getByText('Type in motion').waitFor();
        const heading = page
            .locator('.right label.prop')
            .filter({ hasText: 'heading' })
            .locator('input')
            .first();
        await heading.fill('Restored session');
        await heading.blur();
        await btn('All sizes').click();

        for (const name of ['Lineup.vue', 'SessionCard.vue']) {
            await projectAction(page, 'Project library');
            await page
                .locator('details')
                .filter({ hasText: name })
                .locator('..')
                .getByRole('button', { name: 'Run & insert' })
                .click();
        }

        await live.nth(4).waitFor();

        function raw(): Promise<string | null> {
            return page.evaluate(() => localStorage.getItem('penbend.playground.v1'));
        }

        // The first picture of a component sets its size, so wait until the design is complete.
        let saved: string | null;

        do {
            saved = await raw();
            await page.waitForTimeout(400);
        } while (saved !== (await raw()));

        const calls: string[] = [];
        page.on('request', (req) => {
            if (req.url().endsWith('/vite-preview')) {
                calls.push(req.postDataJSON().path);
            }
        });
        await page.reload();
        await live.nth(4).waitFor();

        for (let i = 0; i < 3; i++) {
            await page
                .frameLocator('.world iframe[title$="/Board.vue"]')
                .nth(i)
                .getByText('Restored session')
                .waitFor();
        }

        await page
            .frameLocator('.world iframe[title$="/Lineup.vue"]')
            .getByText('Closing session')
            .waitFor();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]')
            .getByText('Type in motion')
            .waitFor();
        assert.deepEqual(calls.sort(), [
            'src/components/Board.vue',
            'src/components/Lineup.vue',
            'src/components/SessionCard.vue',
        ]);
        assert.equal(await live.count(), 5);
        assert.equal(await raw(), saved);
        await shot('auto-reconnect');
        await projectAction(page, 'Project library');
        await btn('Refresh previews').waitFor();
        assert.equal(await btn('Run & reconnect').count(), 0);

        // One missing entry must not block other files or force them to rebuild on retry.
        const index = await request({ action: 'index' });
        index.entries = index.entries.filter((e) => ! e.path.endsWith('/Lineup.vue'));
        await page.route('**/vite-project', (route) => route.fulfill({ json: index }), {
            times: 1,
        });
        calls.length = 0;
        await page.reload();
        await page.getByText('File missing from the project library.', { exact: false }).waitFor();
        await live.nth(3).waitFor();
        assert.deepEqual(calls.sort(), [
            'src/components/Board.vue',
            'src/components/SessionCard.vue',
        ]);
        calls.length = 0;
        await projectAction(page, 'Retry previews');
        await live.nth(4).waitFor();
        assert.deepEqual(calls, ['src/components/Lineup.vue']);
        assert.equal(await raw(), saved);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'restore previews only for the matching project, retry failures and respect Clear',
    async ({ page, btn, request }) => {
        await btn('New canvas').click();
        await page.locator('dialog.canvas-dialog').getByLabel('Canvas name').fill('Studio');
        await btn('Create canvas').click();
        await page.locator('dialog.canvas-dialog').waitFor({ state: 'hidden' });
        await addBoard(page);

        function ready(): Promise<void> {
            return page.frameLocator('.world iframe').first().getByText('Type in motion').waitFor();
        }

        await ready();
        let builds = 0;
        page.on('request', (req) => {
            if (req.url().endsWith('/vite-preview')) {
                builds++;
            }
        });
        const other = { ...(await request({ action: 'index' })), id: '0'.repeat(24) };
        await page.route('**/vite-project', (route) => route.fulfill({ json: other }));
        await page.reload();
        const menu = await openProjectMenu(page);
        await menu.getByRole('menuitem', { name: 'Retry previews' }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(builds, 0);
        assert.equal(await page.locator('.world iframe').count(), 0);
        await page.unroute('**/vite-project');
        await page.route(
            '**/vite-preview',
            (route) => route.fulfill({ status: 422, json: { error: 'Build unavailable' } }),
            { times: 1 },
        );
        await projectAction(page, 'Retry previews');
        await page.getByText('Build unavailable', { exact: false }).first().waitFor();
        await projectAction(page, 'Retry previews');
        await ready();
        assert.equal(builds, 2);
        await projectAction(page, 'Project library');
        await btn('Clear').click();
        await page.reload();
        await page.getByText('Reconnect in Project library', { exact: true }).waitFor();
        assert.equal(builds, 2);
        await projectAction(page, 'Project library', 'Local Vite', 'Run & reconnect');
        await ready();
        await page.reload();
        await ready();
        assert.equal(builds, 4);
        assert.equal(await page.locator('.canvases [aria-current=page]').innerText(), 'Studio');

        // A successful build arriving after Clear must not silently reconnect.
        const build = createGate();
        await page.route(
            '**/vite-preview',
            async (route) => {
                await build.opened;
                await route.fallback();
            },
            { times: 1 },
        );
        const started = page.waitForRequest('**/vite-preview');
        await page.clock.install();
        await page.reload();
        await started;
        const skeleton = page.locator('.world [aria-busy="true"] [data-ui="skeleton"]').first();
        await skeleton.waitFor();
        assert.equal(await page.locator('.world .view-status').count(), 0);
        assert.equal(await page.getByText('Restoring preview…', { exact: true }).count(), 0);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const isMoving = await skeleton.evaluate((element) =>
            element
                .getAnimations({ subtree: true })
                .some((animation) => animation.effect?.getTiming().iterations === Infinity),
        );
        assert.equal(isMoving, false);
        // The first screen leaves after some time, also without this preview.
        await page.clock.fastForward(10_000);
        await projectAction(page, 'Project library');
        await btn('Clear').click();
        await page.locator('[data-tooltip="Close library"]').click();
        const finished = page.waitForResponse('**/vite-preview');
        build.open();
        await (await finished).finished();
        await page.getByText('Reconnect in Project library', { exact: true }).waitFor();
        assert.equal(await skeleton.count(), 0);
        assert.equal(await page.locator('.world iframe').count(), 0);
    },
);

scenario(
    'restore previews for the built-in Weekend example without a Vite connection',
    async ({ page }) => {
        await projectAction(page, 'Project library', 'Try example', 'Run & insert');
        const heading = page.frameLocator('.world iframe').first().getByText('A weekend away');
        await heading.waitFor();
        const calls: string[] = [];
        page.on('request', (req) => {
            if (req.url().includes('/vite-')) {
                calls.push(req.url());
            }
        });
        await page.reload();
        await heading.waitFor();
        assert.deepEqual(calls, []);
        await projectAction(page, 'Project library');
        await page.getByText('Weekend · Vue 3', { exact: true }).waitFor();
    },
);
