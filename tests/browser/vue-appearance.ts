import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf, eventually } from '../support/browser.ts';
import {
    addBoard,
    componentAction,
    drawAt,
    editSetting,
    pickFont,
    scenario,
} from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

scenario(
    'appearance tools edit text metrics, scrub a preview, reuse canvas colors and export responsive CSS',
    async ({ page, btn, shot }) => {
        function edit(name: string, value: string | number): Promise<void> {
            return editSetting(page, name, value);
        }

        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 386, 208, 826, 546);
        await edit('Layer name', 'Field Notes');
        await edit('Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 803, 226, 391, 510);
        await btn('Lake Braies').click();
        await edit('Radius', 10);

        async function textAt(
            y: number,
            h: number,
            name: string,
            text: string,
            size: number,
        ): Promise<void> {
            await drawAt(page, 't', 427, y, 349, h);
            const area = page.locator('.direct-text');
            await area.fill(text);
            await area.blur();
            await edit('Layer name', name);
            await edit('Font size', size);
        }

        await textAt(252, 32, 'Edition', 'FIELD NOTES    /    04', 12);
        await edit('Letter spacing', 2);
        await edit('Custom fill', 'a34923');
        await textAt(671, 53, 'Location', 'Lago di Braies   ↗\nSouth Tyrol, Italy', 15);
        await edit('Line height', 22);
        await textAt(380, 171, 'Headline', 'Quiet\nhorizons.', 76);
        await pickFont(page, 'serif');
        await edit('Line height', 73);
        await edit('Letter spacing', -2.5);
        await btn('Italic').click();
        await edit('Custom fill', '#164b40');
        const hero = page
            .locator('.world [data-layer]')
            .getByText('Quiet horizons.', { exact: true })
            .first();

        function style(): Promise<string[]> {
            return hero.evaluate((el) => {
                const s = getComputedStyle(el);

                return [s.fontStyle, s.fontSize, s.lineHeight, s.letterSpacing, s.color];
            });
        }

        assert.deepEqual(await style(), ['italic', '76px', '73px', '-2.5px', 'rgb(22, 75, 64)']);
        await mouse.move(220, 500);
        await shot('typography');
        await shot('type-panel', { x: 1295, y: 0, width: 285, height: 670 });
        const start = await boxOf(page.locator('.type-drag').first());

        async function scrub(): Promise<void> {
            await mouse.move(start.x + 9, start.y + 9);
            await mouse.down();
            await mouse.move(start.x - 15, start.y + 9, { steps: 5 });
        }

        await scrub();
        assert.equal((await style())[1], '64px');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await style())[1], '76px');
        await scrub();
        await mouse.up();
        await btn('Undo').click();
        assert.equal((await style())[1], '76px');
        const picker = page.locator('.paint-picker:popover-open');
        await btn('Edit text color').click();
        await picker.waitFor();
        const square = await boxOf(picker.locator('.spectrum'));
        await mouse.move(square.x + 25, square.y + 20);
        await mouse.down();
        await mouse.move(square.x + 160, square.y + 45, { steps: 6 });
        assert.notEqual((await style())[4], 'rgb(22, 75, 64)');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await style())[4], 'rgb(22, 75, 64)');
        await mouse.click(square.x + 94, square.y + 76);
        assert.notEqual((await style())[4], 'rgb(22, 75, 64)');
        await btn('Close text color picker').click();
        await btn('Undo').click();
        assert.equal((await style())[4], 'rgb(22, 75, 64)');
        await btn('Choose text color token').click();
        await btn('Save as canvas token').click();
        await edit('New token name', 'pine');
        await btn('Create and link token').click();
        const link = page.locator('.paint-field .linked');
        assert.equal(await link.innerText(), 'pine');
        await shot('color-editor');
        await shot('color-panel', await boxOf(picker));
        await keyboard.press('Escape');
        await picker.waitFor({ state: 'hidden' });
        await btn('Detach color token').click();
        assert.equal(await link.count(), 0);
        await btn('Undo').click();
        assert.equal(await link.innerText(), 'pine');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await edit('Letter spacing', -0.8);
        await btn('Align text center').click();
        await btn('Underline').click();
        await btn('Export').click();
        const code = await page.locator('.vue-source').innerText();
        assert.match(code, /--pine: #164b40/);
        assert.match(code, /color: var\(--pine\)/);
        assert.match(code, /font-style: italic/);
        assert.match(code, /@media [^]*letter-spacing: -0.8px/);
        assert.match(code, /@media [^]*text-decoration-line: underline/);
        await page.reload();
        await page.locator('.tree-line .item').filter({ hasText: 'Headline' }).click();
        assert.equal(await link.innerText(), 'pine');
        await page.locator('.tree-line .item').filter({ hasText: 'Field Notes' }).first().click();
        await btn('Add border').click();
        await btn('Choose border color token').click();
        await picker.locator('[data-tooltip="--pine"]').click();
        assert.match(
            await page
                .locator('.world > [data-layer]:not(.board-name)')
                .first()

                .evaluate((el) => el.getAttribute('style') ?? ''),
            /border[^;]*var\(--pine\)/,
        );
        await btn('Undo').click();
        assert.equal(
            await page.getByLabel('Border color', { exact: true }).inputValue(),
            '#000000',
        );
    },
);

scenario(
    'appearance tools style a live Board heading, link project tokens and only apply on review',
    async ({ page, btn, shot, board, initial }) => {
        await addBoard(page);
        await page
            .locator('.world .site[data-site-name="h1"] .text-hit')
            .first()
            .click({ modifiers: ['Meta'] });
        await componentAction(page, 'Edit inline CSS');
        const heading = page.frameLocator('.world iframe').first().locator('h1');
        // The live preview reports measured values asynchronously after each edit.
        const preview = await (await page
            .locator('.world iframe')
            .first()
            .elementHandle())!.contentFrame();

        async function rendered(property: string, value: string): Promise<void> {
            await preview!.waitForFunction(
                ([key, expected]) => {
                    const h1 = document.querySelector('h1');

                    return (
                        h1 && getComputedStyle(h1)[key as keyof CSSStyleDeclaration] === expected
                    );
                },
                [property, value],
            );
        }

        await pickFont(page, 'monospace');
        await rendered('fontFamily', 'monospace');
        await editSetting(page, 'Line height', 62);
        const tracking = page.getByLabel('Letter spacing', { exact: true });
        await tracking.fill('-1.6');
        await rendered('lineHeight', '62px');
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
        );
        assert.equal(await tracking.inputValue(), '-1.6');
        await tracking.blur();
        await rendered('letterSpacing', '-1.6px');
        await btn('Italic').click();
        await page.waitForFunction(
            () =>
                document
                    .querySelector('.type-controls button[data-tooltip="Italic"]')
                    ?.getAttribute('aria-pressed') === 'true',
        );
        await btn('Edit text color').click();
        const picker = page.locator('.paint-picker:popover-open');
        await picker.waitFor();
        await shot('vue-picker');
        await picker.getByRole('button', { name: 'Tokens', exact: true }).click();
        await picker.locator('[data-tooltip="--color-lagoon"]').click();
        await rendered('color', 'rgb(22, 83, 77)');

        function css(): Promise<string[]> {
            return heading.evaluate((el) => {
                const s = getComputedStyle(el);

                return [s.fontStyle, s.lineHeight, s.letterSpacing, s.fontFamily, s.color];
            });
        }

        assert.deepEqual(await css(), ['italic', '62px', '-1.6px', 'monospace', 'rgb(22, 83, 77)']);
        await page.mouse.move(260, 620);
        await shot('vue-typography');
        await shot('vue-type-panel', { x: 1295, y: 0, width: 285, height: 747 });
        await btn('Reset typography').click();
        assert.equal(await btn('Reset typography').count(), 0);
        await btn('Undo').click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('h1')
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        const source = fs.readFileSync(board, 'utf8');

        for (const value of [
            'font-family: monospace',
            'letter-spacing: -1.6px',
            'line-height: 62px',
            'font-style: italic',
            'color: var(--color-lagoon)',
        ]) {
            assert.ok(source.includes(value), value);
        }
    },
);

scenario(
    'appearance tools grow click-created labels and keep token previews isolated from editor chrome',
    async ({ page, btn, shot }) => {
        await page.keyboard.press('t');
        await page.mouse.click(590, 345);
        const area = page.locator('.direct-text');
        assert.ok(
            await area.evaluate(
                (el: HTMLElement) =>
                    el.isContentEditable && el.parentElement?.hasAttribute('data-layer'),
            ),
        );
        await area.fill('Type\nstudy');
        await area.blur();
        const label = page.locator('.world > [data-layer]:not(.board-name)').first();
        await label.dblclick({ position: { x: 30, y: 12 } });
        await area.fill('Cancel this');
        await area.press('Escape');
        await area.waitFor({ state: 'hidden' });
        assert.equal(await label.innerText(), 'Type\nstudy');
        await editSetting(page, 'Font size', 64);
        await editSetting(page, 'Line height', 72);
        assert.equal((await boxOf(label)).height, 144);
        assert.equal(await page.getByLabel('H', { exact: true }).inputValue(), '144');
        await page.getByLabel('Height mode').selectOption('fixed');
        assert.equal((await boxOf(label)).height, 144);
        await btn('Undo').click();
        assert.equal(await page.getByLabel('Height mode').inputValue(), 'hug');
        await btn('Use light appearance').click();
        await editSetting(page, 'Custom fill', '05a');
        await btn('Choose text color token').click();
        await btn('Save as canvas token').click();
        await editSetting(page, 'New token name', 'z');
        await btn('Create and link token').click();
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.paint-field .linked').innerText(), 'z');
        // The pointer can still show another color of the list for a moment.
        await eventually(async () =>
            assert.equal(
                await label.evaluate((el) => getComputedStyle(el).color),
                'rgb(0, 85, 170)',
            ),
        );
        assert.equal(
            await page
                .locator('.world')
                .evaluate((el) => getComputedStyle(el).getPropertyValue('--z').trim()),
            '1',
        );
        await btn('Edit text color').click();
        await shot('light-type');
        await page.keyboard.press('Escape');
        await btn('Undo').click();
        assert.equal(await page.locator('.paint-field .linked').count(), 0);
        await btn('Choose text color token').click();
        await page.locator('.token-list button').first().waitFor();
        assert.equal(await page.locator('.token-list [data-tooltip="--z"]').count(), 0);
    },
);

scenario(
    'layers panel renames, nests, reorders, hides and locks drawings',
    async ({ page, btn, shot }) => {
        const { mouse, keyboard } = page;

        function edit(name: string, value: string | number): Promise<void> {
            return editSetting(page, name, value);
        }

        const rows = page.locator('.tree-line .item');

        function row(name: string): Locator {
            return rows.filter({ hasText: name }).first();
        }

        const field = page.getByLabel('Rename layer', { exact: true });

        async function action(name: string, verb: string): Promise<void> {
            await row(name).hover();
            await btn(verb + ' ' + name).click();
        }

        async function drag(name: string, target: string, fraction = 0.5): Promise<void> {
            const start = await boxOf(row(name));
            const end = await boxOf(row(target));
            await mouse.move(start.x + 34, start.y + 12);
            await mouse.down();
            await mouse.move(end.x + 38, end.y + end.height * fraction, { steps: 5 });
        }

        await drawAt(page, 'f', 392, 219, 814, 522);
        await row('Frame').dblclick();
        await field.fill('Alpine journal');
        await keyboard.press('Enter');
        await edit('Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 802, 235, 388, 490);
        await btn('Dolomites').click();
        await edit('Radius', 12);
        await keyboard.press('F2');
        await field.fill('Cover photo');
        await keyboard.press('Enter');
        await action('Cover photo', 'Lock');
        await keyboard.down('Meta');
        await mouse.click(951, 514);
        await keyboard.up('Meta');
        assert.equal(await page.locator('.tree-line .chosen').innerText(), 'Alpine journal');
        await drawAt(page, 'f', 418, 252, 360, 437);
        await edit('Layer name', 'Story');
        await btn('Remove fill').click();

        async function label(
            y: number,
            h: number,
            name: string,
            text: string,
            size: number,
        ): Promise<void> {
            await drawAt(page, 't', 438, y, 330, h);
            const area = page.locator('.direct-text');
            await area.fill(text);
            await area.blur();
            await edit('Layer name', name);
            await edit('Font size', size);
        }

        await label(265, 43, 'Issue', 'ON FOOT     /     08', 13);
        await edit('Letter spacing', 2);
        await edit('Custom fill', '9d4619');
        await label(386, 184, 'Title', 'Into the\nDolomites', 68);
        await pickFont(page, 'serif');
        await edit('Letter spacing', -2.8);
        await edit('Line height', 65);
        await edit('Custom fill', '253d36');
        await label(633, 43, 'Location', 'Alta Via 1    ↗', 18);
        await drawAt(page, 'o', 475, 80, 54, 54);
        await edit('Layer name', 'Marker');
        await edit('Custom fill', 'd78958');
        await drag('Marker', 'Story');
        assert.equal(await page.locator('.drop-inside').count(), 1);
        await shot('nest');
        await shot('nest-panel', { x: 0, y: 181, width: 265, height: 277 });
        await mouse.up();

        function childIds(): Promise<number> {
            return page
                .locator(
                    '.world > div[data-layer]:not(.board-name) > div[data-layer] > div[data-layer]',
                )
                .count();
        }

        assert.equal(await childIds(), 4);
        await btn('Undo').click();
        assert.equal(await childIds(), 3);
        await drag('Marker', 'Story');
        await mouse.up();
        await drag('Marker', 'Issue', 0.15);
        assert.equal(await page.locator('.drop-before').count(), 1);
        await shot('reorder', { x: 0, y: 181, width: 265, height: 277 });
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await rows.allInnerTexts()).at(-1), 'Marker');
        await drag('Marker', 'Issue', 0.15);
        await mouse.up();
        assert.equal((await rows.allInnerTexts())[3], 'Marker');
        await action('Marker', 'Hide');
        assert.equal(await childIds(), 3);
        await row('Title').click();
        await row('Title').hover();
        await shot('workspace');
        await shot('panel', { x: 0, y: 0, width: 265, height: 550 });
        await btn('Use light appearance').click();
        await row('Title').hover();
        await shot('light');
        await shot('light-panel', { x: 0, y: 181, width: 265, height: 250 });
        await btn('Use dark appearance').click();
        await row('Title').dblclick();
        await field.fill('Chapter title');
        await shot('rename', { x: 0, y: 0, width: 265, height: 550 });
        await keyboard.press('Escape');
        assert.equal(await row('Title').count(), 1);
        await action('Story', 'Lock');
        assert.equal(await row('Title').isDisabled(), true);
        await keyboard.press('Backspace');
        await page.reload();
        await btn('Unlock Story').click();
        await btn('Show Marker').click();
        assert.equal(await childIds(), 4);
        await drag('Marker', 'Alpine journal');
        const root = await boxOf(page.locator('.drop-root'));
        await mouse.move(root.x + 44, root.y + 10);
        await mouse.up();
        assert.equal(await childIds(), 3);
        assert.equal((await rows.allInnerTexts()).at(-1), 'Marker');
        await btn('Unlock Cover photo').click();
        await row('Issue').click();
        await row('Location').click({ modifiers: ['Shift'] });
        await drag('Location', 'Alpine journal');
        await mouse.up();
        assert.equal(await childIds(), 1);
        await btn('Undo').click();
        assert.equal(await childIds(), 3);
        await action('Alpine journal', 'Lock');
        await mouse.move(345, 160);
        await mouse.down();
        await mouse.move(1245, 790, { steps: 5 });
        await mouse.up();
        assert.equal(await row('Alpine journal').isDisabled(), true);
        assert.equal(await page.locator('.tree-line .chosen').count(), 1);
        assert.equal(await page.locator('.tree-line .chosen').innerText(), 'Marker');
    },
);

scenario(
    'layers panel keeps linked Vue views together and source untouched',
    async ({ page, btn, shot, board, initial }) => {
        await addBoard(page);
        await page.locator('.text-hit').first().waitFor();
        await btn('All sizes').click();
        const views = page.locator('.world iframe');
        await views.nth(2).waitFor();
        const row = page.locator('.tree-line .item').first();
        await row.dblclick();
        await page.getByLabel('Rename layer').fill('Programme');
        await page.keyboard.press('Enter');
        await row.hover();
        await btn('Lock Programme').click();
        assert.equal(await page.locator('.world [inert] iframe').count(), 3);
        await shot('linked');
        await btn('Unlock Programme').click();
        await row.hover();
        await btn('Hide Programme').click();
        assert.equal(await views.count(), 0);
        await btn('Show Programme').click();
        await views.nth(2).waitFor();
        await page.locator('.text-hit').first().waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'layers panel scrolls to distant frame and reveals its new child',
    async ({ page, btn }) => {
        await btn('Use light appearance').click();
        await drawAt(page, 'f', 450, 260, 650, 420);
        await editSetting(page, 'Layer name', 'Destinations');
        await drawAt(page, 'r', 400, 115, 130, 45);

        for (let i = 0; i < 32; i++) {
            await page.keyboard.press('Control+d');
        }

        await editSetting(page, 'Layer name', 'Featured');
        const rows = page.locator('.tree-line .item');
        const scroll = page.locator('.tree-scroll');
        const box = await boxOf(scroll);
        await rows.last().hover();
        assert.ok(await scroll.evaluate((el) => el.scrollTop > 0));
        await page.mouse.down();
        await page.mouse.move(90, box.y + 6, { steps: 10 });
        await page.waitForFunction(
            () => document.querySelector('.tree-scroll')?.scrollTop === 0,
            null,
            {},
        );
        const first = await boxOf(rows.first());
        await page.mouse.move(first.x + 45, first.y + first.height / 2);
        await page.mouse.up();
        assert.equal(await rows.nth(1).innerText(), 'Featured');
        await btn('Collapse Destinations').click();
        await page.keyboard.press('F2');
        await page.getByLabel('Rename layer').waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await rows.nth(1).innerText(), 'Featured');
    },
);
