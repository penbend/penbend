import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf, eventually } from '../support/browser.ts';
import {
    atlasCanvas,
    componentAction,
    editSetting,
    gallery,
    labRow,
    scenario,
} from '../support/vueStudio.ts';

scenario(
    'studio pass extracts an edited heading and keeps the prop live until grouped Apply',
    async (ctx) => {
        const { page, btn, shot, board, root, initial } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'h1').click();
        await componentAction(page, 'Edit inline CSS');
        await btn('Italic').click();
        await page.keyboard.press('Control+Alt+k');
        const lab = page.locator('dialog.lab');
        await lab.getByLabel('Component name').fill('StudioTitle');
        await shot('extract', await boxOf(lab));
        await btn('Create in draft').click();
        await labRow(page, 'StudioTitle').waitFor();
        await live.locator('h1[style*="italic"]').waitFor();
        const dest = root + '/src/components/StudioTitle.vue';
        assert.equal(fs.existsSync(dest), false);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await btn('StudioTitle.vue').waitFor();
        await shot('extracted-review', await boxOf(page.locator('dialog.project-changes')));
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(dest, 'utf8'), /heading\?: string/);
        assert.match(fs.readFileSync(board, 'utf8'), /<StudioTitle :heading="heading"/);
    },
);

scenario('a font size that goes back over a class and a style leaves no change', async (ctx) => {
    const { page } = ctx;
    const live = await atlasCanvas(ctx);
    const title = live.locator('h2').filter({ hasText: 'Inside the studio' });

    // Vue leaves an empty attribute after the last style.
    async function markup(): Promise<string> {
        return (await title.evaluate((el) => el.outerHTML)).replace(' style=""', '');
    }

    const before = await markup();
    await page.locator('.tree-line .item').filter({ hasText: 'Inside the studio' }).last().click();
    const field = page.locator('aside.right').getByLabel('Font size', { exact: true });
    const review = page.getByRole('button', { name: /^Review \d+$/ });
    assert.equal(await field.inputValue(), '36');

    async function size(value: string): Promise<void> {
        await field.fill(value);
        await field.press('Enter');
    }

    // A new class needs a build of the project.
    function expectSize(value: string): Promise<void> {
        return eventually(async () => {
            const size = await title.evaluate((el) => getComputedStyle(el).fontSize);
            assert.equal(size, value, await markup());
        });
    }

    // The page shows a new class after a short time. The field does not go back in that time.
    await field.evaluate((input: HTMLInputElement) => {
        const seen = new Set<string>();
        Object.assign(window, { seen });
        requestAnimationFrame(function look() {
            seen.add(input.value);
            requestAnimationFrame(look);
        });
    });
    await size('48');
    await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.clear());
    await expectSize('48px');
    await page.waitForTimeout(200);
    assert.deepEqual(
        await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]),
        ['48'],
    );
    await size('36');
    await expectSize('36px');
    await review.first().waitFor({ state: 'detached' });

    // Tailwind has a class for 48 pixels, and not for 37.
    for (const steps of [['48'], ['37'], ['48', '37'], ['37', '48']]) {
        for (const step of steps) {
            await size(step);
            await expectSize(step + 'px');
            await review.first().waitFor();
        }

        await size('36');
        await expectSize('36px');
        await review.first().waitFor({ state: 'detached' });
        assert.equal(await markup(), before, steps.join(' → '));
    }
});

scenario('studio pass compares, saves, applies and promotes a component variant', async (ctx) => {
    const { page, btn, shot, root } = ctx;
    const live = await atlasCanvas(ctx);
    await labRow(page, 'SessionCard').click();
    await componentAction(page, 'View source');
    await page.locator('.source-view').waitFor();
    const panel = await boxOf(page.locator('.studio .right'));
    await shot('instance-controls', { ...panel, height: 435 });
    await componentAction(page, 'Explore variants');
    const lab = page.locator('dialog.lab');
    await lab.getByLabel('Variant name').fill('Evening');
    await lab.getByLabel('title', { exact: true }).fill('Evening workshop');
    await lab.frameLocator('iframe').last().getByText('Evening workshop').waitFor();
    await lab.frameLocator('iframe').first().getByText('Type in motion').waitFor();
    await page.getByLabel('Variant name').focus();
    await shot('variants', await boxOf(lab));
    await btn('Save variants').click();
    await componentAction(page, 'Explore variants');
    await btn('Use on instance').click();
    await live.getByText('Evening workshop').waitFor();
    await btn('Undo').click();
    await live.getByText('Type in motion').waitFor();
    await labRow(page, 'SessionCard').click();
    await componentAction(page, 'Explore variants');
    await btn('Set shared defaults').click();
    await page.locator('.component-path').getByText('Shared', { exact: true }).waitFor();
    await live.getByText('Evening workshop').waitFor();
    await btn('Done').click();
    await live.getByText('Evening workshop').waitFor();
    await live.getByText('Colour studies').waitFor();
    assert.doesNotMatch(
        fs.readFileSync(root + '/src/components/SessionCard.vue', 'utf8'),
        /Evening workshop/,
    );
    await page
        .locator('aside.right header')
        .getByRole('button', { name: /^Review(?: \d+)?$/ })
        .click();
    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to [^/]+\.(?:vue|tsx|jsx)$/ })
        .click();
    await btn('Confirm update').click();
    await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
    assert.match(
        fs.readFileSync(root + '/src/components/SessionCard.vue', 'utf8'),
        /Evening workshop/,
    );
    assert.equal(fs.readFileSync(ctx.board, 'utf8'), ctx.initial);
});

scenario(
    'studio pass targets the viewport and resets a single responsive override',
    async (ctx) => {
        const { page, btn, shot } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'main').click();
        await componentAction(page, 'Edit Tailwind classes');
        const bp = page.getByLabel('Tailwind breakpoint');
        assert.equal(await bp.inputValue(), '');
        await btn('Tablet').click();
        const padding = page.getByLabel('Tailwind md · Padding', { exact: true });
        await padding.waitFor();
        assert.equal(await bp.inputValue(), 'md');
        await padding.selectOption('md:p-12');
        await live.locator('main[class*="md:p-12"]').waitFor();
        await padding.scrollIntoViewIfNeeded();
        const box = await boxOf(page.locator('.right'));
        await shot('scope', box);
        await btn('All sizes').click();
        await page.locator('.world iframe').nth(2).waitFor();
        await page.frameLocator('.world iframe').nth(2).locator('main[class*="md:p-12"]').waitFor();
        const widths = [];

        for (let i = 0; i < 3; i++) {
            widths.push(
                await page
                    .frameLocator('.world iframe')
                    .nth(i)
                    .locator('main')
                    .evaluate((el) => getComputedStyle(el).paddingTop),
            );
        }

        assert.deepEqual(widths, ['48px', '48px', '32px']);
        await page.waitForTimeout(260);
        await shot('responsive');
        await btn('Tablet').click();
        await labRow(page, 'main').click();
        await componentAction(page, 'Edit Tailwind classes');
        await btn('Reset md · Padding').click();
        await live.locator('main:not([class*="md:p-12"])').waitFor();
        await btn('Mobile').click();
        await page.getByLabel('Tailwind Padding', { exact: true }).waitFor();
        assert.equal(await bp.inputValue(), '');
    },
);

scenario(
    'studio pass inspects token usage and applies a reviewed font without writing preview tokens',
    async (ctx) => {
        const { page, btn, shot, root } = ctx;
        const css = root + '/src/style.css';
        fs.appendFileSync(
            css,
            '\n:root { --radius-tile: 12px; --shadow-tile: 0 2px 6px #000; --space-panel: 10px; }\n',
        );
        const before = fs.readFileSync(css, 'utf8');
        const live = await atlasCanvas(ctx);
        await btn('Theme').click();
        const left = page.locator('.studio .left');

        for (const name of ['Spacing', 'Font family', 'Radius', 'Shadows', 'Colors']) {
            await left.locator('summary').filter({ hasText: name }).first().waitFor();
        }

        await btn('--font-display').click();
        await left
            .locator('.refs')
            .getByText(/Board.vue.*font-display/)
            .first()
            .waitFor();
        await editSetting(page, 'Value of --font-display', 'Arial, sans-serif');
        await live.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
        await page.waitForTimeout(100);
        assert.match(
            await live.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily),
            /Arial/,
        );
        await shot('tokens', { ...(await boxOf(left)), height: 555 });
        assert.equal(fs.readFileSync(css, 'utf8'), before);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await btn('Apply 1 change to style.css').click();
        await page.locator('dialog.review').waitFor({ state: 'hidden' });
        assert.equal(
            fs.readFileSync(css, 'utf8'),
            before.replace('Georgia, serif', 'Arial, sans-serif'),
        );
    },
);

scenario(
    'studio pass copies Vue style and Option-drags one component within the page grid',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'h1').click();
        await componentAction(page, 'Edit inline CSS');
        await btn('Italic').click();
        await page.keyboard.press('Control+Alt+c');
        await labRow(page, 'Design sessions').click();
        await page.keyboard.press('Control+Alt+v');
        await live.locator('header span[style*="italic"]').waitFor();
        const heading = page.locator('.world .site[data-site-name="h1"]').first();
        await heading.click({ button: 'right', modifiers: ['Meta'] });
        await page.getByText('Copy style', { exact: true }).first().waitFor();
        await shot('context');
        await shot(
            'commands',
            await page
                .getByRole('option', { name: /Copy style/ })
                .first()
                .evaluate((el) => el.closest('dialog')!.getBoundingClientRect().toJSON()),
        );
        await page.keyboard.press('Escape');
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        const origin = await boxOf(card);
        const target = await boxOf(
            page.locator('.world .site[data-site-name="WelcomeCard"]').first(),
        );
        const { mouse } = page;
        await mouse.move(origin.x + 24, origin.y + 23);
        await page.keyboard.down('Alt');
        await mouse.down();
        await mouse.move(target.x + 22, target.y + 28, { steps: 7 });
        await page.locator('.template-hint').filter({ hasText: 'Copy' }).waitFor();
        await shot('copy', { x: target.x - 48, y: target.y - 64, width: 545, height: 418 });
        await mouse.up();
        await page.keyboard.up('Alt');
        await live.locator('section > article.bg-lagoon:first-child').waitFor();
        assert.equal(await live.getByText('Type in motion').count(), 2);
        assert.equal(await page.locator('.world > [data-layer]:not(.board-name)').count(), 1);
        await btn('Undo').click();
        await live
            .locator('section > article.bg-lagoon:first-child')
            .waitFor({ state: 'detached' });
        await live.getByText('Type in motion', { exact: true }).first().waitFor();
        assert.equal(await live.getByText('Type in motion').count(), 1);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'studio pass resets one mobile drawing property and keeps the others',
    async ({ page, btn, shot }) => {
        await gallery(page);
        await btn('Row').click();
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await editSetting(page, 'Gap', 27);
        await editSetting(page, 'Padding', 24);
        const pad = page.locator('[data-tooltip="Reset Padding to Base"]');
        await pad.waitFor();
        await shot('drawing', {
            ...(await boxOf(page.locator('.studio .right'))),
            height: 555,
        });
        await pad.click();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '16');
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '27');
        await btn('Undo').click();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '24');
    },
);
