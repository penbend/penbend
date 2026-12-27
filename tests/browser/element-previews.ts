import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import { boxOf } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(framework + ' opens a component inside an opened component in place', async (t) => {
        const { page, frame, source, base } = await workspace(t, framework === 'React', 'nested');
        const rows = page.locator('.layer-tree .tree-line');
        const second = frame(0).getByText('Two').first();
        await rows.filter({ hasText: 'Info' }).first().dblclick();
        await rows.filter({ hasText: 'Pair' }).waitFor();
        const before = await boxOf(second);
        await rows.filter({ hasText: 'Badge' }).last().dblclick();
        const layer = rows.filter({ hasText: /^\s*b\s*Two/ });
        await layer.waitFor();
        assert.equal(await page.locator('.world iframe').count(), 1);
        assert.deepEqual(await boxOf(second), before);
        await layer.click();
        const box = await boxOf(page.locator('.selection'));
        assert.ok(Math.abs(box.x - before.x) < 2 && Math.abs(box.y - before.y) < 2);

        const radius = page.locator('aside.right').getByLabel('Radius', { exact: true }).first();
        await radius.fill('9');
        await radius.press('Enter');
        await frame(0).locator('b[style*="9px"]').nth(3).waitFor();

        await page.locator('.component-path').getByText('Info').click();
        await rows.filter({ hasText: 'Pair' }).dblclick();
        await rows.filter({ hasText: 'Right' }).waitFor();
        assert.deepEqual(
            await rows
                .allInnerTexts()
                .then((lines) => lines.map((line) => line.trim().replace(/\s+/g, ' '))),
            ['Pair', 'i Left', 'i Right'],
        );
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });

    test(
        framework + ' selects and opens a card of a list, without fields for its data',
        async (t) => {
            const { page, frame, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'cards',
            );
            const rows = page.locator('.layer-tree .tree-line');
            await rows.filter({ hasText: 'Info' }).nth(1).waitFor();
            assert.deepEqual(
                await rows.evaluateAll((lines: HTMLElement[]) =>
                    lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
                ),
                ['Message', 'main', 'h1 short', 'Info Red Open', 'Info Blue Open'],
            );

            // Click the second card on the canvas. Its parent was the only layer there before.
            await rows.filter({ hasText: 'h1' }).click();
            const blue = await boxOf(frame(0).locator('article').nth(1));
            await page.mouse.click(blue.x + blue.width - 9, blue.y + 9);
            await page
                .locator('.layer-tree [aria-current=true]')
                .filter({ hasText: 'Blue' })
                .waitFor();
            const inspector = page.locator('aside.right');
            await inspector.getByText('Edit component', { exact: true }).waitFor();
            assert.equal(await inspector.getByRole('textbox').count(), 0);
            await inspector.getByText('Set by Message', { exact: true }).waitFor();
            assert.deepEqual(await inspector.locator('.controlled dd').allInnerTexts(), ['Blue']);
            await shot('card');

            await page.mouse.dblclick(blue.x + blue.width - 9, blue.y + 9);
            await page.locator('.component-path').getByText('Done', { exact: true }).waitFor();
            await rows.filter({ hasText: 'Open' }).last().dblclick();
            await frame(0).getByRole('textbox').fill('View');
            await page.keyboard.press('Enter');
            await frame(0).getByText('View').nth(1).waitFor();
            assert.deepEqual(
                await frame(0).locator('article').allInnerTexts(),
                ['Red\nView', 'Blue\nView'].map((text) => text.replace('\n', '')),
            );
            assert.equal(await fs.readFile(source, 'utf8'), base);
        },
    );

    test(
        framework + ' keeps the page and its layers on screen while a changed preview loads',
        async (t) => {
            const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
            const tree = page.locator('.layer-tree');
            await tree.getByText('Info', { exact: true }).first().dblclick();
            await tree.getByText('button', { exact: true }).click();
            const text = page.locator('.world .site[data-site-name="button"] .text-hit');
            await text.waitFor();
            await page.evaluate(() => {
                function rows(): number {
                    return document.querySelectorAll('.layer-tree .tree-line').length;
                }

                window.start = rows();
                window.fewest = window.start;
                window.placeholders = 0;
                requestAnimationFrame(function sample() {
                    window.fewest = Math.min(window.fewest, rows());
                    window.placeholders += document.querySelectorAll('.world .view-loading').length;
                    requestAnimationFrame(sample);
                });
            });
            await text.dblclick();
            await frame(0).getByRole('textbox').fill('Close');
            await page.keyboard.press('Enter');
            await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
            await page.waitForFunction(
                () => document.querySelectorAll('.world iframe').length === 1,
            );
            const seen = await page.evaluate(() => [
                window.placeholders,
                window.fewest - window.start,
            ]);
            assert.deepEqual(seen, [0, 0]);
        },
    );

    test(framework + ' shows the logo until the edited components are on screen', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;
        await page.addInitScript(() => {
            window.look = () => ({
                rows: document.querySelectorAll('.layer-tree .tree-line').length,
                placeholders: document.querySelectorAll('.world .view-loading').length,
                pages: [...document.querySelectorAll<HTMLIFrameElement>('.world iframe')].map(
                    (view) => view.srcdoc.length,
                ),
            });
            requestAnimationFrame(function sample() {
                const logo = document.querySelector('[data-ui="splash"]');
                window.covered ||= !! logo;

                if (
                    document.querySelector('.studio') &&
                    (! logo || Number(getComputedStyle(logo).opacity) < 1)
                ) {
                    window.opened = window.look();
                } else {
                    requestAnimationFrame(sample);
                }
            });
        });
        await page.reload();
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        const [covered, opened, complete] = await page.evaluate(() => [
            window.covered,
            window.opened,
            window.look(),
        ]);
        assert.equal(covered, true);
        assert.deepEqual(opened, complete);
        assert.equal(complete.pages.length, 1);
        assert.ok(complete.rows > 1);

        // A preview that never answers does not keep the editor closed.
        await page.route('**/vite-preview', () => {});
        await page.clock.install();
        await page.reload();
        await page.locator('.world .view-loading').first().waitFor();
        assert.equal(await page.locator('[data-ui="splash"]').count(), 1);
        await page.clock.fastForward(10000);
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
    });

    test(framework + ' opens with one build and one page of the edited component', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;

        // The page arrives before its component, the slowest order.
        const builds: string[] = [];
        await page.route('**/vite-preview', async (route) => {
            const { path, shared, outline } = route.request().postDataJSON();

            // The layers of the component need no build.
            if (! outline) {
                builds.push(shared ? 'edited' : 'saved');
            }

            if (! shared && path.includes('Info')) {
                await new Promise((done) => setTimeout(done, 600));
            }

            await route.continue();
        });
        await page.addInitScript(() => {
            window.pages = new Set();
            new MutationObserver(() =>
                document
                    .querySelectorAll('.world iframe')
                    .forEach((view) => window.pages.add(view)),
            ).observe(document, { childList: true, subtree: true });
        });
        await page.reload();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        assert.ok(await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).isVisible());
        assert.deepEqual(builds, ['saved', 'edited']);
        assert.equal(await page.evaluate(() => window.pages.size), 1);
    });

    test(framework + ' keeps the saved page usable when its edits do not build', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;
        await page.route('**/vite-preview', (route) =>
            route.request().postDataJSON().shared
                ? route.fulfill({ status: 422, json: { error: 'No build for these edits.' } })
                : route.continue(),
        );
        await page.reload();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        await page.locator('.world').getByText('No build for these edits.').waitFor();
        await frame(0).locator('button').first().waitFor();
        await page.waitForFunction(
            () => document.querySelectorAll('.layer-tree .tree-line').length > 2,
        );
    });
}
