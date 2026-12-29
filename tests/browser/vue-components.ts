import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import { atlasCanvas, componentAction, editSetting, scenario } from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

scenario(
    'canvas polish drags a Tailwind gap, cancels it and changes padding only in the inspector',
    async (ctx) => {
        const { page, btn, shot, initial, board } = ctx;
        const live = await atlasCanvas(ctx);

        function row(name: string): Locator {
            return page.locator('.tree-line .item').filter({ hasText: name }).first();
        }

        await row('section').click();

        async function grip(side: string, dx: number, dy: number): Promise<void> {
            const g = page.locator('[data-vue-spacing="' + side + '"]').first();
            await g.waitFor();
            const b = await boxOf(g);
            const z = await page
                .locator('.world')
                .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
            await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
            await page.mouse.down();
            await page.mouse.move(b.x + b.width / 2 + z * dx, b.y + b.height / 2 + z * dy, {
                steps: 5,
            });
        }

        await grip('gap-x', 16, 0);
        await live.locator('section.gap-8').waitFor();
        await shot('gap');
        const gapButton = await boxOf(page.locator('[data-vue-spacing="gap-x"]').first());
        await shot('gap-detail', {
            x: gapButton.x - 220,
            y: gapButton.y - 156,
            width: 480,
            height: 355,
        });
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await live.locator('section.gap-4').waitFor();
        await page.locator('[data-vue-spacing="gap-y"][data-value="16"]').first().waitFor();
        await grip('gap-y', 0, 8);
        await page.mouse.up();
        await live.locator('section.gap-6').waitFor();
        const review = page.getByRole('button', { name: /^Review/ });
        await review.first().waitFor();
        await page.locator('[data-vue-spacing="gap-y"][data-value="24"]').first().waitFor();
        await grip('gap-y', 0, -8);
        await page.mouse.up();
        await live.locator('section.gap-4').waitFor();
        await review.first().waitFor({ state: 'detached' });
        await btn('Undo').click();
        await live.locator('section.gap-6').waitFor();
        await btn('Undo').click();
        await live.locator('section.gap-4').waitFor();
        await row('main').click();
        await componentAction(page, 'Edit Tailwind classes');
        const padding = page.getByLabel('Tailwind Padding', { exact: true });
        await padding.selectOption('p-12');
        await live.locator('main.p-12').waitFor();
        const bars = await page
            .locator('[data-vue-spacing]')
            .evaluateAll((list) => list.map((bar) => bar.getAttribute('data-vue-spacing')));
        assert.deepEqual(
            bars.filter((side) => ! side?.startsWith('gap')),
            [],
        );
        await padding.click();
        await page.locator('select:open option[value="p-3"]').hover();
        await live.locator('main.p-3').waitFor();
        await shot('preview');
        await page.keyboard.press('Escape');
        await live.locator('main.p-12').waitFor();
        await page
            .locator('.world .site[data-site-name="h1"] .text-hit')
            .first()
            .click({ modifiers: ['Meta'] });
        await componentAction(page, 'Edit inline CSS');
        await page.getByLabel('CSS width', { exact: true }).selectOption('fit-content');
        await live.locator('h1[style*="fit-content"],h1.w-fit').waitFor();
        await btn('Undo').click();
        await live.locator('h1:not([style*="fit-content"]):not(.w-fit)').waitFor();
        await btn('Italic').click();
        await live.locator('h1[style*="italic"]').waitFor();
        await shot('vue-type');
        const path = page.locator('.trail');
        const b = await boxOf(path);
        await shot('path', {
            x: b.x - 12,
            y: b.y - 12,
            width: b.width + 24,
            height: b.height + 24,
        });
        await path.getByRole('button', { name: 'main' }).click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('main.p-12')
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(board, 'utf8'), /bg-shell p-12/);
    },
);

scenario(
    'canvas polish swaps a Vue usage, preserves compatible overrides and applies only after review',
    async (ctx) => {
        const { page, btn, shot, initial, board } = ctx;
        const live = await atlasCanvas(ctx);
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await editSetting(page, 'title', 'Summer studio');
        await componentAction(page, 'Swap component');
        const dialog = page.locator('dialog.swap');
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog
            .frameLocator('iframe')
            .locator('h2')
            .filter({ hasText: 'Summer studio' })
            .waitFor();
        await dialog.getByText(/Drops incompatible props/).waitFor();
        await dialog.locator('button.primary:enabled').waitFor();
        await shot('swap', await boxOf(dialog));
        await btn('Swap').click();
        await live.locator('article.note h2').filter({ hasText: 'Summer studio' }).waitFor();
        await btn('Undo').click();
        await live.locator('article.bg-lagoon h2').filter({ hasText: 'Summer studio' }).waitFor();
        await btn('Redo').click();
        await live.locator('article.note h2').filter({ hasText: 'Summer studio' }).waitFor();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('article.note h2')
            .filter({ hasText: 'Summer studio' })
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        const result = fs.readFileSync(board, 'utf8');
        assert.match(result, /<WelcomeCard title="Summer studio"/);
        assert.doesNotMatch(result, /:afternoon="false"/);
        assert.match(result, /Colour studies/);
    },
);

scenario('canvas polish moves Vue siblings from Layers with undo and cancellation', async (ctx) => {
    const { page, shot, btn, board, initial } = ctx;
    const live = await atlasCanvas(ctx);

    function row(name: string): Locator {
        return page.locator('.tree-line .item').filter({ hasText: name }).first();
    }

    async function drag(): Promise<void> {
        const a = await boxOf(row('SessionCard'));
        const b = await boxOf(row('WelcomeCard'));
        await page.mouse.move(a.x + 14, a.y + 12);
        await page.mouse.down();
        await page.mouse.move(b.x + 15, b.y + 6, { steps: 5 });
        await page.locator('.tree-line.drop-before').waitFor();
    }

    await drag();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await live.locator('section > article.note:first-child').waitFor();
    await drag();
    assert.equal(await page.locator('.drop-root').count(), 0);
    await shot('layers', { x: 0, y: 186, width: 264, height: 464 });
    await page.mouse.up();
    await live.locator('section > article.bg-lagoon:first-child').waitFor();
    await btn('Undo').click();
    await live.locator('section > article.note:first-child').waitFor();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});

scenario(
    'canvas polish checks conditional swaps and standalone previews without writing',
    async (ctx) => {
        const { page, btn, board, initial, shot } = ctx;
        const live = await atlasCanvas(ctx);
        await page
            .locator('.world .site[data-site-name="SessionCard"]')
            .last()
            .click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await componentAction(page, 'Swap component');
        const dialog = page.locator('dialog.swap');
        await dialog.getByRole('button', { name: 'Track', exact: true }).click();
        await dialog.getByText(/Missing required props/).waitFor();
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog.locator('button.primary:enabled').waitFor();
        await dialog
            .frameLocator('iframe')
            .locator('article.note h2')
            .filter({ hasText: 'Colour studies' })
            .waitFor();
        await shot('conditional', await boxOf(dialog));
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await live.locator('article.bg-lagoon h2').filter({ hasText: 'Colour studies' }).waitFor();
        await page.keyboard.press('Meta+k');
        await page.getByLabel('Search commands', { exact: true }).fill('SessionCard.vue');
        await page.keyboard.press('Enter');
        await page.locator('.world iframe[title$="/SessionCard.vue"]').waitFor();
        await editSetting(page, 'title', 'Late summer');
        await componentAction(page, 'Swap component');
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog
            .frameLocator('iframe')
            .locator('article.note h2')
            .filter({ hasText: 'Late summer' })
            .waitFor();
        await btn('Swap').click();
        await page
            .frameLocator('.world iframe[title$="/WelcomeCard.vue"]:not(.incoming)')
            .locator('article.note h2')
            .filter({ hasText: 'Late summer' })
            .waitFor();
        await btn('Undo').click();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]:not(.incoming)')
            .getByText('Late summer')
            .waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'canvas polish previews tokens and radius on a shared component and cancels cleanly',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await btn('Edit component').click();
        const item = page.locator('.tree-line .item').filter({ hasText: 'article' }).first();
        await item.click();

        function article(selector: string): Locator {
            return live.locator('article' + selector).filter({ hasText: 'Type in motion' });
        }

        await componentAction(page, 'Edit Tailwind classes');
        const radius = page.getByLabel('Tailwind Radius', { exact: true });
        await radius.click();
        await radius.locator('option[value="rounded-4xl"]').hover();
        await article('[style*="--radius-4xl"]').waitFor();
        await shot('radius');
        await page.keyboard.press('Escape');
        await article('.rounded-2xl:not([style*="--radius-4xl"])').waitFor();
        await componentAction(page, 'Edit inline CSS');
        await btn('Choose fill token').click();
        const token = page.locator('.paint-picker:popover-open [data-tooltip="--color-peach"]');
        await token.hover();
        await article('[style*="--color-peach"]').waitFor();
        await shot('color');
        await page.keyboard.press('Escape');
        await article(':not([style*="--color-peach"])').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'canvas polish shows a drop line and moves a Vue component into another container on the canvas',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);

        function el(name: string): Locator {
            return page.locator('.world .site[data-site-name="' + name + '"]').first();
        }

        await el('SessionCard').click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        const { mouse } = page;
        const start = await boxOf(el('SessionCard'));
        const first = await boxOf(el('WelcomeCard'));
        await mouse.move(start.x + 24, start.y + 25);
        await mouse.down();
        await mouse.move(first.x + 22, first.y + 28, { steps: 7 });
        await page.locator('.template-marker:not(.inside)').waitFor();
        await shot('drop', { x: first.x - 48, y: first.y - 64, width: 545, height: 418 });
        const header = await boxOf(el('header'));
        await mouse.move(header.x + header.width / 2, header.y + header.height / 2, { steps: 8 });
        await page.locator('.template-marker.inside').waitFor();
        await shot('inside');
        await mouse.up();
        await live.locator('header article.bg-lagoon').waitFor();
        await btn('Undo').click();
        await live.locator('section article.bg-lagoon').first().waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
