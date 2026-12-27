import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

import { boxOf, createGate } from '../support/browser.ts';
import {
    addBoard,
    componentAction,
    openProjectMenu,
    projectAction,
    scenario,
    type Studio,
} from '../support/vueStudio.ts';

import type { FrameLocator, Locator } from 'playwright-core';

interface SharedDraft {
    dialog: Locator;
    frame: FrameLocator;
    pg: FrameLocator;
    rad: () => Promise<string>;
    away: () => Promise<void>;
}

async function sharedDraft({ page, btn }: Studio): Promise<SharedDraft> {
    await addBoard(page);
    await page.locator('.text-hit').first().waitFor();
    const frame = page.frameLocator('iframe').first();
    const panels = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

    async function choose(): Promise<void> {
        return panels.first().click();
    }

    const copy = page.locator('button.duplicate');

    function away(): Promise<void> {
        return page.mouse.move(302, 32);
    }

    await choose();
    await btn('Structure').click();
    await copy.click();
    await panels.nth(2).waitFor();
    const titleEdit = page
        .locator('.right label.prop')
        .filter({ hasText: 'title' })
        .locator('input')
        .first();
    await titleEdit.fill('Shape lab');
    await titleEdit.blur();
    await frame.getByText('Shape lab').waitFor();
    await choose();
    await componentAction(page, 'Open SessionCard.vue');
    await page.locator('.left .item').filter({ hasText: 'article' }).first().click();
    await componentAction(page, 'Edit inline CSS');
    const radius = page.getByLabel('Radius', { exact: true });
    await radius.fill('58');
    await radius.press('Enter');

    await projectAction(page, 'Project changes');
    const dialog = page.locator('dialog.project-changes');
    const pg = dialog.frameLocator('iframe[title="src/components/Board.vue"]');
    await pg.getByText('Shape lab', { exact: true }).waitFor();

    async function rad(): Promise<string> {
        return pg
            .locator('article')
            .filter({ hasText: 'Shape lab' })
            .evaluate((n) => getComputedStyle(n).borderTopLeftRadius);
    }

    assert.equal(await rad(), '58px');
    await away();
    await page.waitForTimeout(300);

    return { dialog, frame, pg, rad, away };
}

scenario('project review refreshes automatically and drops stale previews', async (context) => {
    const { page, btn, board, initial } = context;
    const { dialog, pg, rad } = await sharedDraft(context);
    assert.equal(await btn('Preview together').count(), 0);
    const source = dialog.getByLabel('atlas/src/components/Board.vue');
    const answer = createGate();
    let reviews = 0;
    // Keep one route. Playwright can lose a new route while it removes a route that is complete.
    await page.route('**/vite-changes', async (route) => {
        reviews++;

        if (reviews > 2) {
            await route.fallback();

            return;
        }

        const isFirst = reviews === 1;

        if (isFirst) {
            await answer.opened;
        }

        const error = isFirst ? 'Stale preview' : 'Preview unavailable';
        await route.fulfill({ status: 422, json: { error } });
    });
    const started = page.waitForRequest('**/vite-changes');
    await dialog.getByLabel('atlas/src/components/SessionCard.vue').uncheck();
    await started;
    await source.uncheck();
    await dialog.getByText('Select a source file to preview its changes.').waitFor();
    answer.open();
    assert.ok(await btn('Download patch').isDisabled());
    await source.check();
    await dialog.getByText(/Preview unavailable/).waitFor();
    await btn('Retry').click();
    await pg.getByText('Shape lab', { exact: true }).waitFor();
    assert.notEqual(await rad(), '58px');
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});

scenario('review a subset and validate a downloaded Git patch', async (context) => {
    const { page, btn, shot, initial, board, root } = context;
    const { dialog, pg, rad } = await sharedDraft(context);
    const box = await boxOf(dialog);
    await shot('set', box);
    await shot('joint', { x: box.x + 326, y: box.y + 198, width: 768, height: 430 });
    await btn('Show patch').click();
    await dialog.locator('pre').getByText('Shape lab', { exact: false }).first().waitFor();
    const download = page.waitForEvent('download');
    await btn('Download patch').click();
    const file = await download;
    const text = fs.readFileSync(await file.path(), 'utf8');
    assert.match(text, /58px/);
    assert.match(text, /Shape lab/);
    execFileSync('git', ['apply', '--check', '-'], { cwd: root, input: text });
    await shot('patch', await boxOf(dialog));
    await dialog.getByLabel('atlas/src/components/SessionCard.vue').uncheck();
    assert.ok(await btn('Download patch').isDisabled());
    await btn('Show preview').click();
    await pg.getByText('Shape lab', { exact: true }).waitFor();
    assert.notEqual(await rad(), '58px');
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    assert.equal(await btn('Review this file alone').count(), 0);
    await dialog.locator('label.change').first().waitFor();
});

scenario('cancel a combined update, confirm it and refresh both sources', async (context) => {
    const { page, btn, shot, initial, board, root, request } = context;
    const { dialog, frame, away } = await sharedDraft(context);
    await shot('set', await boxOf(dialog));

    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
        .click();
    const component = root + '/src/components/SessionCard.vue';
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    await shot('confirm', await boxOf(dialog));
    await btn('Cancel').click();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
        .click();
    await btn('Confirm update').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.match(fs.readFileSync(board, 'utf8'), /Shape lab/);
    assert.match(fs.readFileSync(component, 'utf8'), /58px/);
    assert.equal((await request({ action: 'index' })).interrupted, undefined);
    await frame.getByText('Shape lab', { exact: true }).waitFor();
    assert.equal(
        await frame
            .locator('article')
            .filter({ hasText: 'Shape lab' })
            .evaluate((n) => getComputedStyle(n).borderTopLeftRadius),
        '58px',
    );
    const menu = await openProjectMenu(page);
    assert.equal(await menu.getByRole('menuitem', { name: /Project changes/ }).count(), 0);
    await page.keyboard.press('Escape');
    await away();
    await shot('applied');
});
