import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import {
    addBoard,
    componentAction,
    drawAt,
    editSetting,
    pickFont,
    projectAction,
    pullHandle,
    scenario,
} from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

scenario(
    'inspector groups Tailwind properties and insets dropdown arrows in both themes',
    async ({ page, btn, shot }) => {
        await addBoard(page);
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await hit.dblclick({ position: { x: 10, y: 10 } });
        await page.getByRole('navigation', { name: 'Component path' }).waitFor();
        await page.locator('aside.left .item').filter({ hasText: 'article' }).first().click();
        const panel = page.locator('aside.right');

        async function image(name: string): Promise<void> {
            await page.mouse.move(360, 139);
            const issues = await panel.evaluate((el) => {
                const bad = [];

                if (el.scrollWidth > el.clientWidth) {
                    bad.push('horizontal overflow');
                }

                for (const select of el.querySelectorAll('select')) {
                    const s = getComputedStyle(select);

                    // These lie on top of another field.
                    if (! select.offsetWidth || select.closest('.sized, .with-icon')) {
                        continue;
                    }

                    if (
                        ! ['none', 'base-select'].includes(s.appearance) ||
                        s.backgroundImage === 'none' ||
                        ! ['right ' + s.paddingLeft, 'calc(100% - ' + s.paddingLeft + ')'].includes(
                            s.backgroundPositionX,
                        )
                    ) {
                        bad.push([
                            select.getAttribute('aria-label'),
                            s.paddingLeft,
                            s.backgroundPositionX,
                        ]);
                    }
                }

                for (const value of el.querySelectorAll('.reading')) {
                    if (value.scrollWidth > value.clientWidth) {
                        bad.push(value.textContent);
                    }
                }

                return bad;
            });
            assert.deepEqual(issues, [], name + ' ' + JSON.stringify(issues));
            await shot(name, await boxOf(panel));
        }

        await componentAction(page, 'Edit Tailwind classes');

        function field(name: string): Locator {
            return panel.getByLabel('Tailwind ' + name, { exact: true });
        }

        await panel.getByRole('button', { name: 'Flex', exact: true }).click();
        await field('Wrap').waitFor();
        await field('Radius').selectOption('rounded-4xl');
        await panel.getByText('32px', { exact: true }).first().waitFor();
        assert.deepEqual(await panel.locator('.utility-group h4').allTextContents(), [
            'Size',
            'Spacing',
            'Typography',
            'Appearance',
        ]);
        assert.equal(await panel.locator('.utility button').count(), 1);
        await image('article');
        const clip = await boxOf(panel.locator('.instance'));
        await shot('tailwind', clip);
        await shot(
            'spacing',
            await boxOf(panel.getByRole('group', { name: 'Spacing', exact: true })),
        );
        await shot('workspace');
        const radiusMenu = field('Radius');
        await radiusMenu.click();
        await page.locator('select:open').waitFor();
        await page.mouse.move(400, 200);
        const trigger = await boxOf(radiusMenu);
        const last = await boxOf(radiusMenu.locator('option').last());
        assert.ok(last.y + last.height < trigger.y && last.x + last.width <= 1580);
        await shot('radius-menu', await boxOf(panel));
        await page.keyboard.press('Escape');
        assert.equal(await radiusMenu.inputValue(), 'rounded-4xl');
        await field('Padding').click();
        await page.locator('select:open').waitFor();
        await page.keyboard.press('End');
        const bottom = await boxOf(field('Padding').locator('option').last());
        assert.ok(bottom.y > 0 && bottom.y + bottom.height <= 970);
        await page.keyboard.press('Escape');
        assert.equal(await field('Padding').inputValue(), 'p-6');
        await btn('Use light appearance').click();
        await image('light');
        await shot('tailwind-light', clip);
        await page.setViewportSize({ width: 1250, height: 1030 });
        await image('narrow');
        await page.setViewportSize({ width: 1580, height: 970 });
        await btn('Use dark appearance').click();
        await panel.locator('[data-tooltip="Reset rounded-2xl"]').click();
        assert.equal(await field('Radius').inputValue(), 'rounded-2xl');
        await field('breakpoint').selectOption('md');
        await image('responsive');
        await field('md · Padding').selectOption('md:p-8');
        await field('breakpoint').selectOption('');
        assert.equal(await field('Padding').inputValue(), 'p-6');
        await field('Align items').selectOption('items-center');
        await panel.locator('[data-tooltip="Reset Align items"]').click();
        assert.equal(await field('Align items').inputValue(), '');
        await componentAction(page, 'Edit inline CSS');
        await image('inline');
    },
);

scenario(
    'searchable dropdown keeps readable hover and keyboard states in both themes',
    async ({ page, btn, shot }) => {
        await drawAt(page, 't', 440, 260, 490, 142);
        const area = page.locator('.direct-text');
        await area.fill('Field notes');
        await area.blur();

        for (const theme of ['dark', 'light']) {
            if (theme === 'light') {
                await btn('Use light appearance').click();
            }

            await page.mouse.move(400, 200);
            await btn('Font').click();
            const list = page.getByRole('listbox', { name: 'Font', exact: true });
            const search = page.getByRole('combobox', { name: 'Search fonts' });
            const row = list.getByRole('option', { name: 'sans-serif', exact: true });

            function color(): Promise<string> {
                return row.evaluate((el) => getComputedStyle(el).color);
            }

            function background(): Promise<string> {
                return row.evaluate((el) => getComputedStyle(el).backgroundColor);
            }

            const ink = await list.evaluate((el) => getComputedStyle(el).color);
            const selected = list.getByRole('option', { selected: true });
            const original = await selected.innerText();
            await row.hover();
            assert.equal(await selected.innerText(), original);
            assert.equal(
                await selected.evaluate((el) => getComputedStyle(el, '::before').width),
                '10px',
            );
            await shot(
                'font-' + theme,
                await boxOf(page.getByRole('dialog', { name: 'Font', exact: true })),
            );
            assert.equal(await color(), ink);
            const hover = await background();
            assert.notEqual(hover, 'rgba(0, 0, 0, 0)');
            await search.hover();
            await search.fill('sans-serif');
            await search.press('ArrowDown');
            assert.equal(await color(), ink);
            assert.equal(await background(), hover);
            assert.equal(
                await search.getAttribute('aria-activedescendant'),
                await row.getAttribute('id'),
            );
            await search.press('Escape');
            await list.waitFor({ state: 'hidden' });
        }
    },
);

scenario(
    'dropdown menus show the current option, support keyboard and pointer, and follow the theme',
    async ({ page, btn, shot }) => {
        await drawAt(page, 't', 440, 260, 490, 142);
        const area = page.locator('.direct-text');
        await area.fill('Field notes');
        await area.blur();
        const weight = page.getByLabel('Font weight', { exact: true });

        async function open(select: Locator, name: string): Promise<void> {
            await select.click();
            await page.locator('select:open').waitFor();
            await page.mouse.move(400, 200);
            const box = await boxOf(select);
            const clip = { x: box.x - 17, y: box.y - 15, width: box.width + 36, height: 313 };
            const style = await select.evaluate((el: HTMLSelectElement) => {
                const picker = getComputedStyle(el, '::picker(select)');

                return [
                    getComputedStyle(el).appearance,
                    picker.borderRadius,
                    picker.backgroundColor,
                    getComputedStyle(el.selectedOptions[0], '::before').width,
                ];
            });
            assert.deepEqual(style, [
                'base-select',
                '12px',
                name === 'light-menu' ? 'rgb(255, 255, 255)' : 'rgb(41, 41, 41)',
                '10px',
            ]);
            await shot(name, clip);
        }

        await open(weight, 'weight');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Escape');
        assert.equal(await weight.inputValue(), '400');
        await weight.click();
        await weight.getByRole('option', { name: 'Medium', exact: true }).click();
        assert.equal(await weight.inputValue(), '500');
        await weight.press('Space');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        assert.equal(await weight.inputValue(), '600');
        await btn('Use light appearance').click();
        await open(weight, 'light-menu');
        await page.keyboard.press('Escape');
        await projectAction(page, 'New Vue component');
        const files = page.locator('dialog.new-files');
        const start = files.getByLabel('Start from', { exact: true });
        await start.click();
        await files.locator('select:open').waitFor();
        await page.keyboard.press('Escape');
        assert.ok(await files.isVisible());
        await start.click();
        await start.locator('option', { hasText: 'Title and description' }).click();
        assert.equal(await start.inputValue(), '');
    },
);

scenario(
    'editing pass groups, frames, copies nested layers across canvases and pastes styles',
    async ({ page, btn, shot }) => {
        const { mouse, keyboard } = page;
        const rows = page.locator('.tree-line .item');
        const menu = page.locator('dialog.commands');
        const roots = page.locator('.world > [data-layer]:not(.board-name)');
        await drawAt(page, 'i', 474, 288, 312, 371);
        await btn('Kyoto').click();
        await editSetting(page, 'Radius', 23);
        await keyboard.press('Control+Alt+c');
        await drawAt(page, 'i', 806, 288, 312, 371);
        await btn('Lake Braies').click();
        await keyboard.press('Control+Alt+v');
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '23');
        await keyboard.down('Shift');
        await mouse.click(630, 427);
        await keyboard.up('Shift');
        assert.equal(await page.locator('.tree-line .chosen').count(), 2);
        await mouse.click(930, 350, { button: 'right' });
        await menu.waitFor();
        await menu.getByRole('option', { name: /Group selection/ }).hover();
        await shot('context');
        await shot('menu', await boxOf(menu));
        await menu.getByRole('option', { name: /Group selection/ }).click();
        assert.equal(await roots.count(), 1);
        assert.equal(await rows.first().innerText(), 'Group');
        assert.equal(await roots.locator('[data-layer]').count(), 2);
        await keyboard.press('Control+Shift+g');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Control+Alt+g');
        assert.equal(await rows.first().innerText(), 'Frame');
        await rows.first().click({ button: 'right' });
        await menu
            .getByRole('option', { name: /Copy Ctrl|Copy ⌘/ })
            .first()
            .click();
        await keyboard.press('Control+v');
        await keyboard.press('Control+v');
        assert.equal(await roots.count(), 3);
        assert.ok((await boxOf(roots.nth(1))).x < (await boxOf(roots.last())).x);
        await keyboard.press('Control+z');
        await keyboard.press('Control+z');
        await keyboard.press('Control+Shift+v');
        assert.equal(await roots.count(), 2);
        assert.deepEqual(await boxOf(roots.first()), await boxOf(roots.last()));
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 1);
        await btn('New canvas').click();
        await page.getByLabel('Canvas name').fill('Postcards');
        await btn('Create canvas').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await keyboard.press('Control+v');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.locator('[data-layer]').count(), 2);
        await keyboard.press('Control+x');
        assert.equal(await roots.count(), 0);
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 1);
    },
);

scenario(
    'editing pass handles per-edge styles, scrub cancellation, linked dimensions and opacity',
    async ({ page, btn, shot }) => {
        function edit(label: string, n: string | number): Promise<void> {
            return editSetting(page, label, n);
        }

        function value(name: string): Promise<string> {
            return page.getByLabel(name, { exact: true }).inputValue();
        }

        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 441, 283, 700, 400);
        await edit('Layer name', 'Gallery');
        await btn('Link dimensions').click();
        await edit('W', 630);
        assert.equal(await value('H'), '360');
        await btn('Undo').click();
        const width = page.locator('.metric span').getByText('W', { exact: true });

        async function drag(dx: number): Promise<void> {
            const box = await boxOf(width);
            await mouse.move(box.x + 4, box.y + 6);
            await mouse.down();
            await mouse.move(box.x + 4 + dx, box.y + 6, { steps: 5 });
        }

        await drag(70);
        assert.equal(await value('H'), '440');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal(await value('W'), '700');
        await btn('Row').click();
        await btn('Independent padding').click();
        await edit('Left padding', 42);
        await edit('Top padding', 32);
        const track = await boxOf(page.getByLabel('Radius slider'));
        await mouse.click(track.x + track.width * 0.5, track.y + 6);
        assert.equal(await value('Radius'), '50');
        await btn('Undo').click();
        assert.equal(await value('Radius'), '0');
        await btn('Independent corners').click();
        await edit('Top left radius', 48);
        await edit('Bottom right radius', 48);
        const root = page.locator('.world > [data-layer]:not(.board-name)').first();

        function css(): Promise<string[]> {
            return root.evaluate((el) => [
                getComputedStyle(el).padding,
                getComputedStyle(el).borderRadius,
            ]);
        }

        assert.deepEqual(await css(), ['32px 16px 16px 42px', '48px 0px']);
        await pullHandle(page, 'right', -8, 0);
        await mouse.up();
        assert.equal(await value('Right padding'), '24');
        await mouse.move(350, 120);
        await shot('inspector', await boxOf(page.locator('aside.right')));
        await btn('Export').click();
        const source = await page.locator('.vue-source').innerText();
        assert.match(source, /padding: 32px 24px 16px 42px/);
        assert.match(source, /border-radius: 48px 0px 48px 0px/);
    },
);

scenario(
    'editing pass searches commands, project files and tokens and identifies shared scope',
    async ({ page, btn, shot, board, initial }) => {
        await addBoard(page);
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.waitFor();
        const { keyboard } = page;

        async function search(term: string): Promise<void> {
            await keyboard.press('Meta+k');
            const input = page.getByLabel('Search commands', { exact: true });
            await input.fill(term);
        }

        const panel = page.locator('aside.right');
        await search('vue');
        await shot('palette');
        await shot('search', await boxOf(page.locator('dialog.commands')));
        await keyboard.press('Escape');
        await search('lagoon');
        await keyboard.press('Enter');
        assert.equal(await page.getByLabel('Filter tokens').inputValue(), '--color-lagoon');
        await btn('Design').click();
        await card.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await componentAction(page, 'View source');
        await panel
            .locator('.source-view')
            .getByText('SessionCard', { exact: false })
            .first()
            .waitFor();
        await shot('instance', { ...(await boxOf(panel)), height: 400 });
        await card.click({ position: { x: 10, y: 10 }, button: 'right' });
        await page.getByRole('option', { name: 'Edit component', exact: true }).click();
        await page.getByRole('navigation', { name: 'Component path' }).waitFor();
        await page.locator('.tree-line .item').filter({ hasText: 'article' }).first().click();
        await panel.locator('.instance').getByText('Shared', { exact: true }).waitFor();
        await shot('shared', { ...(await boxOf(panel)), height: 400 });
        await componentAction(page, 'Edit inline CSS');
        await btn('Independent corners').click();
        await editSetting(page, 'Top left radius', 32);
        await editSetting(page, 'Opacity', 74);
        await btn('Independent padding').click();
        await editSetting(page, 'Padding left', 36);
        await btn('Link dimensions').click();
        await editSetting(page, 'Width', 420);
        await shot('inline-metrics', await boxOf(panel));
        await btn('Done').click();
        const live = page.frameLocator('.world iframe').first();
        await live.locator('article[style*="420px"]').first().waitFor();
        const article = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        assert.deepEqual(
            await article.evaluate((el) => [
                el.style.borderTopLeftRadius,
                el.style.opacity,
                el.style.paddingLeft,
                el.style.width,
                !! el.style.height,
            ]),
            ['32px', '0.74', '36px', '420px', true],
        );
        await search('SessionCard.vue');
        await keyboard.press('Enter');
        await page.locator('.world iframe').nth(1).waitFor();
        await search('Lineup.vue');
        await keyboard.press('Enter');
        await page.locator('.world iframe[title$="/Lineup.vue"]').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'editing pass converts a group into a frame and navigates the light menu with the keyboard',
    async ({ page, btn, shot }) => {
        const { mouse, keyboard } = page;
        await btn('Use light appearance').click();
        await drawAt(page, 'i', 474, 288, 312, 371);
        await btn('Kyoto').click();
        await drawAt(page, 'i', 806, 288, 312, 371);
        await btn('Lake Braies').click();
        await keyboard.down('Shift');
        await mouse.click(630, 427);
        await keyboard.up('Shift');
        await keyboard.press('Meta+g');
        const rows = page.locator('.tree-line .item');
        assert.equal(await rows.first().innerText(), 'Group');
        await mouse.click(1050, 620, { button: 'right' });
        const menu = page.locator('dialog.commands');
        await menu.waitFor();
        const box = await boxOf(menu);
        assert.ok(box.y + box.height <= page.viewportSize()!.height);
        await menu.getByRole('option', { name: 'Convert to frame' }).hover();
        await shot('group-light');
        await shot('group-menu', box);
        await keyboard.press('ArrowDown');
        assert.match(await menu.locator('[aria-selected=true]').innerText(), /Ungroup/);
        await keyboard.press('ArrowUp');
        await keyboard.press('Enter');
        assert.equal(await rows.first().innerText(), 'Frame');
        await keyboard.press('Meta+Shift+g');
        assert.equal(await rows.count(), 2);
        await keyboard.press('Meta+z');
        assert.equal(await rows.first().innerText(), 'Frame');
    },
);

scenario(
    'canvas polish hugs content, formats text, previews fonts and follows breadcrumbs',
    async ({ page, btn, shot }) => {
        await drawAt(page, 'f', 431, 233, 738, 487);
        await editSetting(page, 'Layer name', 'Postcard');
        await editSetting(page, 'Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 827, 248, 327, 456);
        await btn('Kyoto').click();
        await editSetting(page, 'Radius', 12);
        await drawAt(page, 't', 488, 376, 320, 123);
        const area = page.locator('.direct-text');
        await area.fill('Kyoto');
        await area.blur();
        await editSetting(page, 'Layer name', 'Destination');
        assert.equal(await page.getByRole('toolbar', { name: 'Format text layer' }).count(), 0);
        await pickFont(page, 'serif');
        await editSetting(page, 'Font size', 72);
        const weight = page.getByLabel('Font weight', { exact: true });
        await weight.selectOption('700');
        const text = page.locator('.world [data-layer] > [data-layer]').last();

        function style(): Promise<string[]> {
            return text.evaluate((el) => [
                getComputedStyle(el).fontWeight,
                getComputedStyle(el).fontFamily,
            ]);
        }

        assert.deepEqual(await style(), ['700', 'serif']);
        await weight.click();
        await weight.locator('option[value="300"]').hover();
        assert.deepEqual(await style(), ['300', 'serif']);
        await page.keyboard.press('Escape');
        await page.waitForFunction(
            () =>
                getComputedStyle(
                    [...document.querySelectorAll('.world [data-layer] > [data-layer]')].at(-1)!,
                ).fontWeight === '700',
        );
        await page.locator('[data-corner="se"]').dblclick();
        assert.ok((await boxOf(text)).width < 300);
        assert.ok((await boxOf(text)).height < 120);
        await page.mouse.move(368, 121);
        await shot('drawn-text');
        const path = page.getByRole('navigation', { name: 'Selection path' });
        await path.getByRole('button', { name: 'Postcard' }).click();
        await page.locator('[data-corner="se"]').dblclick();
        assert.ok(
            (await boxOf(page.locator('.world > [data-layer]:not(.board-name)').first())).width <
                732,
        );
        await btn('Undo').click();
        assert.equal(
            (await boxOf(page.locator('.world > [data-layer]:not(.board-name)').first())).width,
            738,
        );
    },
);
