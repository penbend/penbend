import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf, createGate, eventually } from '../support/browser.ts';
import {
    addBoard,
    componentAction,
    editSetting,
    projectAction,
    scenario,
} from '../support/vueStudio.ts';

scenario(
    'edit a component in place and review live shared changes with tokens',
    async ({ page, btn, shot, board, initial, root }) => {
        await addBoard(page);
        const live = page.frameLocator('.world iframe').first();
        await live.getByText('Type in motion').waitFor();
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await hit.dblclick({ position: { x: 10, y: 10 } });
        await page.getByRole('navigation', { name: 'Component path' }).waitFor();
        await page.locator('aside.left .item').filter({ hasText: 'article' }).first().click();
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind breakpoint').selectOption('md');
        await page.getByLabel('Tailwind md · Padding', { exact: true }).selectOption('md:p-8');
        await shot('tailwind-breakpoint');
        await componentAction(page, 'Edit inline CSS');
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('43');
        await radius.press('Enter');
        await btn('Independent corners').click();
        await editSetting(page, 'Bottom right radius', 20);
        await editSetting(page, 'Opacity', 85);
        await shot('in-place');
        const breadcrumb = await boxOf(page.locator('.component-path'));
        await shot('breadcrumb', {
            x: breadcrumb.x - 45,
            y: 0,
            width: breadcrumb.width + 90,
            height: 74,
        });
        await btn('Theme').click();
        await btn('--color-shell').click();
        const shell = page.getByLabel('--color-shell hex', { exact: true });
        await shell.fill('#fff6de');
        await shell.press('Enter');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => ! document.querySelector('.component-path'));
        const card = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        await card.locator('h2').waitFor();

        function checkCard(
            style: 'borderTopLeftRadius' | 'paddingTop',
            value: string,
        ): Promise<void> {
            return eventually(async () => {
                assert.equal(
                    await card.evaluate((el, key) => getComputedStyle(el)[key], style),
                    value,
                );
            });
        }

        await checkCard('borderTopLeftRadius', '43px');
        // The classes of a component come after its layers. The review can open before them.
        const styles = createGate();
        let update = Promise.resolve();
        await page.route('**/vite-preview', async (route) => {
            const { outline, shared } = route.request().postDataJSON();

            if (outline === 'styles') {
                await styles.opened;
            } else if (! shared) {
                await update;
            }

            await route.fallback();
        });
        await page.reload();
        await checkCard('borderTopLeftRadius', '43px');
        await checkCard('paddingTop', '32px');
        await btn('Theme').click();
        await btn('--color-shell').click();
        assert.equal(await shell.inputValue(), '#fff6de');
        await btn('--color-lagoon').click();
        const color = page.getByLabel('--color-lagoon hex', { exact: true });
        await color.fill('#623047');
        await color.press('Enter');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await review.getByText('Reading the classes of SessionCard…').waitFor();
        styles.open();
        await review.getByRole('button', { name: 'SessionCard.vue', exact: true }).waitFor();
        await review.getByRole('checkbox', { name: '--color-shell' }).uncheck();
        await review.getByRole('button', { name: 'style.css', exact: true }).click();
        await review.getByText('#623047', { exact: false }).first().waitFor();
        const panel = await boxOf(review);
        await shot('unified-review', panel);
        await shot('token-diff', { x: panel.x + 278, y: panel.y + 57, width: 490, height: 314 });
        const file = root + '/src/components/SessionCard.vue';
        assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /43px|opacity: 0\.85/);
        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#623047/);
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        // The page loads again after the update. The next review can open before that.
        const loaded = createGate();
        update = loaded.opened;
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(file, 'utf8'), /border-radius: 43px 43px 20px 43px/);
        assert.match(fs.readFileSync(file, 'utf8'), /opacity: 0\.85/);
        assert.match(fs.readFileSync(file, 'utf8'), /md:p-8/);
        assert.match(fs.readFileSync(root + '/src/style.css', 'utf8'), /#623047/);
        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#fff6de/);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const colors = page.locator('dialog.review');
        await colors.getByText('Refresh previews before reviewing colors.').waitFor();
        loaded.open();
        await btn('Apply 1 change to style.css').click();
        await colors.waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(root + '/src/style.css', 'utf8'), /#fff6de/);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'reuse a drawing in two components, edit its definition, and publish one responsive component',
    async ({ page, btn, shot, root }) => {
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
            const field = page.getByLabel(name, { exact: true });
            await field.fill(value);
            await field.blur();
        }

        await draw('f', 445, 321, 320, 178);
        await set('Layer name', 'Club banner');
        await set('Custom fill', '#67395c');
        await draw('t', 472, 347, 240, 58);
        const input = page.locator('.direct-text');
        await input.fill('Open club');
        await input.blur();
        await set('Custom fill', '#fff6db');
        await addBoard(page);
        const live = page.frameLocator('.world iframe').first();
        const target = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        await target.waitFor();
        const box = await boxOf(target);
        const origin = await boxOf(page.locator('.world .board-name').first());
        await page.mouse.move(origin.x + 10, origin.y + 7);
        await page.mouse.down();
        await page.mouse.move(box.x + 15, box.y + 13, { steps: 14 });
        await page.mouse.up();
        await live.getByText('Open club').waitFor();
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('details')
            .filter({ hasText: 'Lineup.vue' })
            .locator('..')
            .getByRole('button', { name: 'Run & insert' })
            .click();
        const other = page.frameLocator('.world iframe').nth(1);
        await other.getByText('Closing session').waitFor();
        await btn('Components').click();
        await btn('Insert ClubBanner draft').click();
        await other.getByText('Open club').waitFor();
        const hit = page.locator('.world .site[data-site-name="ClubBanner"]').first();
        // Hit the blank lower part of the component. Its top-left label starts an inline edit.
        const bounds = await boxOf(hit);
        const position = { x: bounds.width / 2, y: bounds.height * 0.8 };
        await hit.click({ position, modifiers: ['Meta'] });
        await hit.dblclick({ position });
        const nav = page.getByRole('navigation', { name: 'Component path' });
        await nav.waitFor();
        await btn('Row').click();
        await set('Gap', '22');
        await page.getByLabel('Align items', { exact: true }).selectOption('center');
        await page.getByLabel('Justify', { exact: true }).selectOption('center');
        await page.getByLabel('Width mode').selectOption('fill');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await btn('Column').click();
        await set('Gap', '8');
        await page.evaluate(async () => {
            await Promise.all(
                document
                    .querySelector('.world')!
                    .getAnimations()
                    .map((a) => a.finished),
            );
        });
        const [selection, drawing] = await Promise.all(
            ['.selection.blue', 'div[data-layer]:not(.board-name)'].map((sel) =>
                boxOf(page.locator('.world > ' + sel).first()),
            ),
        );

        for (const key of ['x', 'y', 'width', 'height'] as const) {
            assert.ok(Math.abs(selection[key] - drawing[key]) < 1, 'Misaligned selection ' + key);
        }

        await shot('responsive-drawing');
        const inspector = await boxOf(page.getByLabel('Edit breakpoint'));
        await shot('layout-controls', {
            x: inspector.x - 14,
            y: inspector.y - 57,
            width: 282,
            height: 502,
        });
        await page.getByLabel('Edit breakpoint').selectOption('base');
        await page.locator('aside.left .item').filter({ hasText: 'Open club' }).first().click();
        const text = page
            .locator('.world [data-layer]')
            .getByText('Open club', { exact: true })
            .first();
        await text.dblclick();
        await input.fill('Friday club');
        await input.blur();
        await btn('Done').click();
        await live.getByText('Friday club').waitFor();
        await other.getByText('Friday club').waitFor();
        await shot('shared-draft');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 3 files$/ })
            .waitFor();
        const proposed = review.frameLocator('iframe[title="src/components/Board.vue"]');
        const item = proposed.getByText('Friday club', { exact: true });
        await item.waitFor();

        for (const [width, dir, gap] of [
            [390, 'column', '8px'],
            [1440, 'row', '22px'],
        ]) {
            await review.getByRole('button', { name: String(width), exact: true }).click();
            await item.waitFor();
            assert.deepEqual(
                await item.evaluate((n) => {
                    const s = getComputedStyle(n.parentElement!);

                    return [s.flexDirection, s.gap];
                }),
                [dir, gap],
            );
        }

        await shot('shared-review', await boxOf(review));
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 3 files$/ })
            .click();
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden', timeout: 20000 });
        const source = fs.readFileSync(root + '/src/components/ClubBanner.vue', 'utf8');
        assert.match(source, /@media/);
        assert.match(source, /Friday club/);

        for (const name of ['Board', 'Lineup']) {
            assert.equal(
                (
                    fs
                        .readFileSync(root + '/src/components/' + name + '.vue', 'utf8')
                        .match(/<ClubBanner\b/g) ?? []
                ).length,
                1,
            );
        }
    },
);

scenario(
    'inspect a color-only draft in a read-only project and after disconnect',
    async ({ page, btn, root }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert', 'Theme');
        await btn('--color-lagoon').click();
        const input = page.getByLabel('--color-lagoon hex', { exact: true });
        await input.fill('#905744');
        await input.press('Enter');

        for (const message of ['Read-only connection', 'Reconnect']) {
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review(?: \d+)?$/ })
                .click();
            const review = page.locator('dialog.review');
            await review.getByText(message, { exact: false }).first().waitFor();
            await review.getByText('#905744', { exact: true }).waitFor();
            assert.equal(await review.getByRole('button', { name: /Apply/ }).count(), 0);
            await btn('Close review').click();

            if (message === 'Read-only connection') {
                await btn('Design').click();
                await projectAction(page, 'Project library', 'Clear');
                await page.reload();
            }
        }

        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#905744/);
    },
    { write: false },
);
