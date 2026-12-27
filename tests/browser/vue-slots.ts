import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { boxOf } from '../support/browser.ts';
import {
    addBoard,
    componentAction,
    drawAt,
    frameNumber,
    frameRoots,
    gallery,
    labRow,
    layoutClip,
    projectAction,
    pullHandle,
    scenario,
} from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

scenario(
    'review uses the selected canvas props and slot text without patching them',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original = `<script setup lang="ts">defineProps<{ error?: string }>()</script>
<template><div class="grid"><div style="height:32px"><slot>Fallback</slot></div>
<div v-if="error" style="height:22px">{{ error }}</div></div></template>`;
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library', 'Local Vite');
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const slot = page.getByLabel('Default slot', { exact: true });
        await slot.fill('First label');
        await slot.blur();
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind Height', { exact: true }).selectOption('h-auto');
        await btn('Close details').click();
        await page
            .locator('aside.right')
            .getByRole('button', { name: 'Duplicate layer', exact: true })
            .click();
        await slot.fill('Second label');
        await slot.blur();
        const error = page
            .locator('.right label.prop')
            .filter({ hasText: /^error/ })
            .locator('input');
        await error.fill('Missing name');
        await error.blur();
        const canvas = page.locator('.world iframe[title$="Action.vue"]').last();
        await canvas.contentFrame().getByText('Missing name').waitFor();
        const width = await canvas.evaluate((el) => el.clientWidth);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const dialog = page.locator('dialog.project-changes');
        const result = dialog.locator('iframe[title$="Action.vue"]');
        await result.contentFrame().getByText('Second label').waitFor();
        await result.contentFrame().getByText('Missing name').waitFor();
        await dialog.locator('.size-label').waitFor();
        assert.deepEqual(await result.evaluate((el) => [el.clientWidth, el.clientHeight]), [
            width,
            54,
        ]);
        await btn('Show patch').click();
        const patch = await dialog.locator('pre').innerText();
        assert.match(patch, /h-auto/);
        assert.doesNotMatch(patch, /First label|Second label|Missing name/);
        await dialog.getByLabel(/Choose draft for/).selectOption({ index: 1 });
        await btn('Show preview').click();
        await result.contentFrame().getByText('First label').waitFor();
        assert.equal(await result.contentFrame().getByText('Missing name').count(), 0);
        await btn('Close project changes').click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const single = page.locator('dialog.project-changes').frameLocator('iframe');
        await single.getByText('Second label').waitFor();
        await single.getByText('Missing name').waitFor();
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
);

scenario(
    'component height follows CSS and content until explicitly fixed',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original = `<script setup lang="ts">defineProps<{ error?: string }>()</script>
<template><div class="grid"><div style="height:32px">Name</div>
<div v-if="error" style="height:22px">{{ error }}</div></div></template>`;
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const frame = page.locator('.world iframe[title$="Action.vue"]');

        async function expectHeight(h: number): Promise<void> {
            await page.waitForFunction(
                (height) =>
                    document.querySelector('.world iframe[title$="Action.vue"]')?.clientHeight ===
                    height,
                h,
            );
            assert.equal(await btn('Fit height').count(), 0);
        }

        await expectHeight(32);
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind Height', { exact: true }).selectOption('h-auto');
        await btn('Close details').click();
        const message = page
            .locator('.right label.prop')
            .filter({ hasText: /^error/ })
            .locator('input');
        await message.fill('Required');
        await message.blur();
        await expectHeight(54);
        const mode = page.getByLabel('Height mode', { exact: true });
        assert.equal(await mode.inputValue(), 'hug');
        await mode.selectOption('fixed');
        await message.fill('');
        await message.blur();
        await frame.contentFrame().getByText('Required').waitFor({ state: 'hidden' });
        assert.equal(await frame.evaluate((el) => el.clientHeight), 54);
        await mode.selectOption('hug');
        await expectHeight(32);
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
);

scenario(
    'instance slots support named text, fallback, cancellation and reset in local Vue',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original =
            '<template><button><slot name="icon" /> <slot>Try it</slot></button></template>';
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const slot = page.getByLabel('Default slot', { exact: true });
        const icon = page.getByLabel('icon slot', { exact: true });
        assert.equal(await slot.inputValue(), 'Try it');
        await icon.fill('★');
        await icon.press('Enter');
        const button = page.frameLocator('.world iframe').getByRole('button');
        await button.filter({ hasText: '★' }).waitFor();
        await slot.fill('Cancel me');
        await slot.press('Escape');
        assert.equal(await slot.inputValue(), 'Try it');
        await slot.fill('Save & close');
        await slot.press('Enter');
        await button.filter({ hasText: 'Save & close' }).waitFor();
        assert.ok((await button.innerText()).includes('★'));
        await btn('Reset icon slot').click();
        await button.filter({ hasNotText: '★' }).waitFor();
        await btn('Reset default slot').click();
        await button.filter({ hasText: 'Try it' }).waitFor();
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
    { write: false },
);

scenario(
    'slot layers accept a frame in an empty named outlet from Layers',
    async ({ page, btn, root, shot }) => {
        const file = root + '/src/components/Action.vue';
        const original =
            '<template><div style="width: 260px;height:120px;display:flex;align-items:center;gap:12px;background:#d3d8fb;padding:8px"><slot name="icon"/><slot>Fallback</slot></div></template>';
        fs.writeFileSync(file, original);

        try {
            await drawAt(page, 'f', 450, 185, 640, 390);
            await projectAction(page, 'Project library');
            await btn('Local Vite').click();
            await page
                .locator('.library button')
                .filter({ hasText: /^Components \d+/ })
                .first()
                .click();
            await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
            const outlet = page.locator('.tree-line[data-outlet=icon]');
            await outlet.waitFor();
            assert.match(await outlet.innerText(), /Empty/);
            await drawAt(page, 'f', 810, 630, 56, 56);
            await drawAt(page, 'o', 822, 642, 32, 32);
            await frameNumber(page, 'Custom fill', '#3540dd');
            const handle = page.locator('.tree-line .item').filter({ hasText: 'Frame' }).last();
            await handle.dragTo(outlet);
            const content = page
                .locator('.world iframe')
                .first()
                .locator('..')
                .locator(':scope > [data-layer]');
            await content.locator('[data-layer]').waitFor();
            assert.doesNotMatch(await outlet.innerText(), /Empty/);
            await shot('named');
            await outlet.locator('.item').click({ button: 'right' });
            await page.getByRole('option', { name: /Reset icon slot/ }).click();
            assert.equal(await content.count(), 0);
            await btn('Undo').click();
            await content.locator('[data-layer]').waitFor();
            await handle.click();
            const box = await boxOf(content);
            await page.mouse.move(box.x + 28, box.y + 42);
            await page.mouse.down();
            await page.mouse.move(900, 680, { steps: 10 });
            await page.mouse.up();
            assert.equal(await content.count(), 0);
            assert.equal(await frameRoots(page).count(), 2);
            assert.match(await outlet.innerText(), /Empty/);
            await btn('Undo').click();
            await content.waitFor();
            await drawAt(page, 'o', 560, 646, 20, 20);
            await drawAt(page, 'r', 624, 646, 20, 20);
            await page.keyboard.down('Shift');
            await page.mouse.click(570, 656);
            await page.keyboard.up('Shift');
            assert.equal(await page.locator('.tree-line .item.chosen').count(), 2);
            const target = await boxOf(page.locator('.world iframe').first());

            async function drop(): Promise<void> {
                await page.mouse.move(570, 656);
                await page.mouse.down();
                await page.mouse.move(target.x + target.width - 18, target.y + 50, { steps: 12 });
                await page.locator('.slot-hint').waitFor();
            }

            await drop();
            await page.keyboard.press('Escape');
            await page.mouse.up();
            assert.equal(await content.count(), 1);
            await drop();
            await page.mouse.up();
            await content.nth(2).waitFor();
            assert.equal(await frameRoots(page).count(), 1);
            await btn('Undo').click();
            assert.equal(await frameRoots(page).count(), 3);
            assert.equal(fs.readFileSync(file, 'utf8'), original);
        } catch (e) {
            await shot('failed-named');
            throw e;
        }
    },
    { write: false },
);

scenario(
    'canvas six adjusts grid tracks and splits padding on demand',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        await btn('Grid').click();
        await frameNumber(page, 'Rows', 2);
        await frameNumber(page, 'Row gap', 16);
        await frameNumber(page, 'Column gap', 16);
        const rows = page.locator('.tree-line .item').filter({ hasText: 'Image' });

        for (let i = 0; i < 3; i++) {
            await rows.nth(i).click();
            await page.getByLabel('Width mode').selectOption('fill');
            await page.getByLabel('Height mode').selectOption('fill');

            if (! i) {
                await frameNumber(page, 'Row span', 2);
            }
        }

        await labRow(page, 'Frame').click();
        await pullHandle(page, 'gap-y', 0, 16);
        await shot('grid-spacing', layoutClip);
        await page.mouse.up();
        assert.equal(await page.getByLabel('Row gap', { exact: true }).inputValue(), '32');
        assert.equal(await page.getByLabel('Column gap', { exact: true }).inputValue(), '16');
        await pullHandle(page, 'left', 24, 0);
        await page.keyboard.down('Alt');
        await page.mouse.up();
        await page.keyboard.up('Alt');
        const last = await boxOf(items.last());
        assert.equal((await boxOf(items.first())).x, 480);
        assert.equal(last.x + last.width, 1116);
    },
    { write: false },
);

scenario(
    'canvas six changes sizing in place and navigates siblings',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        await btn('Row').click();
        await frameNumber(page, 'Padding', 36);
        await frameNumber(page, 'Gap', 24);
        await labRow(page, 'Image').click();
        const chip = page.getByRole('button', { name: 'Cycle width sizing' });
        await chip.click();
        assert.equal(await page.getByLabel('Width mode').inputValue(), 'fill');
        await chip.hover();
        await shot('sizing', layoutClip);
        const width = (await boxOf(items.first())).width;
        assert.ok(width > 180);
        await chip.click();
        assert.equal(await page.getByLabel('Width mode').inputValue(), 'fixed');
        assert.equal((await boxOf(items.first())).width, width);
        await items.first().click();
        await page.keyboard.press('Tab');
        await page.mouse.move(988, 400);

        async function x(): Promise<number> {
            return (await boxOf(page.locator('.world .selection'))).x;
        }

        assert.equal(await x(), (await boxOf(items.nth(1))).x);
        await shot('siblings', layoutClip);
        await page.keyboard.press('Shift+Tab');
        assert.equal(await x(), (await boxOf(items.first())).x);
        await page.mouse.move(528, 383);
        await page.mouse.down();
        await page.mouse.move(856, 397, { steps: 10 });
        assert.match(await page.locator('.destination').innerText(), /2 of 3/);
        await shot('destination', layoutClip);
        await page.mouse.up();
        await page.keyboard.press('Control+d');
        assert.equal(await items.count(), 4);
        assert.equal((await boxOf(items.nth(2))).width, width);
    },
    { write: false },
);

scenario(
    'canvas six repeats snapped copies and moves a selection into a frame',
    async ({ page, btn, shot }) => {
        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 440, 250, 692, 288);
        await drawAt(page, 'o', 500, 338, 112, 112);
        await mouse.move(560, 396);
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(712, 396, { steps: 9 });
        await mouse.up();
        await keyboard.up('Alt');
        await keyboard.press('Control+d');
        await keyboard.press('Control+d');
        const items = page.locator('.world > [data-layer]:not(.board-name) > [data-layer]');

        function xs(): Promise<number[]> {
            return items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
        }

        assert.deepEqual(await xs(), [500, 652, 804, 956]);
        await mouse.move(389, 115);
        await shot('copies', layoutClip);
        await drawAt(page, 'f', 440, 614, 692, 238);
        await btn('Row').click();
        await items.first().click({ modifiers: ['Control'] });
        await items.nth(1).click({ modifiers: ['Shift'] });
        await mouse.move(709, 393);
        await mouse.down();
        await mouse.move(665, 721, { steps: 12 });
        await mouse.up();

        function count(): Promise<number> {
            return frameRoots(page).last().locator(':scope > [data-layer]').count();
        }

        assert.equal(await count(), 2);
        await btn('Undo').click();
        assert.equal(await count(), 0);
    },
    { write: false },
);

scenario(
    'compact controls support keyboard navigation and toolbar hints',
    async ({ page, shot }) => {
        const segments = page.locator('.browser-head [data-ui="segments"]');
        const design = segments.getByRole('button', { name: 'Design' });
        const components = segments.getByRole('button', { name: 'Components' });
        await design.focus();
        await page.keyboard.press('ArrowRight');
        assert.ok(await components.evaluate((el) => el === document.activeElement));
        assert.equal(await design.getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('Space');
        assert.equal(await components.getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('Home');
        await page.keyboard.press('Enter');
        assert.equal(await design.getAttribute('aria-pressed'), 'true');

        const tools = page.getByRole('group', { name: 'Drawing tools' });
        const select = tools.getByRole('button', { name: 'Select (V)' });
        await select.focus();
        await page.keyboard.press('Tab');
        const hint = page.getByRole('tooltip');
        await hint.waitFor();
        assert.equal(await hint.innerText(), 'Pan (H or Space)');
        await shot('keyboard-tools', { x: 199, y: 0, width: 270, height: 384 });
        await page.keyboard.press('Escape');
        await hint.waitFor({ state: 'hidden' });
        assert.equal(await select.getAttribute('aria-pressed'), 'true');
    },
);

scenario('bundled travel artwork loads locally without remote requests', async ({ page }) => {
    const scenes = fs
        .readdirSync('public/photos')
        .filter((name) => name.endsWith('.svg'))
        .sort();
    assert.deepEqual(scenes, ['0.svg', '4.svg', '6.svg', '7.svg', '9.svg']);

    for (const scene of scenes) {
        const size = await page.evaluate(async (file) => {
            const image = new Image();
            image.src = '/photos/' + file;
            await image.decode();

            return [image.naturalWidth, image.naturalHeight];
        }, scene);
        assert.deepEqual(size, [1200, 768]);
    }
});

scenario(
    'drill into linked Vue layers, return to the parent, and restore the draft after reload',
    async ({ page, root, config, board, btn }) => {
        const widgets = path.join(path.dirname(root), 'widgets');
        fs.mkdirSync(widgets);
        fs.symlinkSync(path.resolve('node_modules'), path.join(widgets, 'node_modules'), 'dir');
        fs.writeFileSync(
            config,
            JSON.stringify({
                root: fs.realpathSync(root),
                write: true,
                links: [{ name: 'widgets', root: fs.realpathSync(widgets) }],
            }),
        );
        fs.writeFileSync(
            board,
            `<script setup>
        import { Panel } from '../../../widgets/ui'
    </script><template><Panel /></template>`,
        );
        fs.writeFileSync(widgets + '/ui.ts', 'export { default as Panel } from \'./Panel.vue\'');
        fs.writeFileSync(
            widgets + '/Panel.vue',
            `<script setup>
        import PanelTitle from './PanelTitle.vue'
    </script><template><main ref="stage"><PanelTitle /></main></template>`,
        );
        const original = '<template><header><span>Demo title</span></header></template>';
        fs.writeFileSync(widgets + '/PanelTitle.vue', original);

        await addBoard(page);

        function row(name: string): Locator {
            return page.locator('.layer-tree').getByText(name, { exact: true }).first();
        }

        await row('Panel').dblclick();
        await row('main').waitFor();
        await row('PanelTitle').dblclick();
        await row('header').click();
        await componentAction(page, 'Edit inline CSS');
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('37');
        await radius.press('Tab');
        await page.keyboard.press('Escape');
        await row('main').waitFor();

        const title = page.frameLocator('.world iframe').last().locator('header[style*="37px"]');
        await title.waitFor();
        await btn('Done').click();
        await title.waitFor();
        await page.reload();
        await title.waitFor();
        assert.equal(
            await title.evaluate((element) => getComputedStyle(element).borderRadius),
            '37px',
        );
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: 'Download patch' }).waitFor();
        assert.equal(await review.getByRole('button', { name: /Apply/ }).count(), 0);
        assert.equal(fs.readFileSync(widgets + '/PanelTitle.vue', 'utf8'), original);
    },
);

scenario(
    'project menu keeps the wordmark at its natural aspect ratio in both appearances',
    async ({ page }) => {
        const logo = page.locator('aside.left header [aria-label="Penbend"] svg');

        for (const [appearance, color] of [
            ['dark', 'rgb(198, 188, 255)'],
            ['light', 'rgb(81, 53, 246)'],
        ]) {
            await page.evaluate(
                (value) => localStorage.setItem('penbend.appearance', value),
                appearance,
            );
            await page.reload();
            const box = await boxOf(logo);
            assert.ok(box.width >= 112 && Math.abs(box.width / box.height - 664 / 120) < 0.1);
            assert.equal(await logo.evaluate((svg) => getComputedStyle(svg).fill), color);
        }
    },
);

scenario(
    'a storage prefix from the host opens its own canvases and appearance',
    async ({ page }) => {
        await page.route(
            (url) => url.pathname === '/',
            async (route) => {
                const response = await route.fetch();
                const meta = '<head><meta name="browser-storage-prefix" content="previous">';
                const body = (await response.text()).replace('<head>', meta);
                await route.fulfill({ response, body });
            },
        );
        await page.evaluate(() => {
            localStorage.setItem(
                'previous.canvases.v1',
                JSON.stringify({
                    active: 'playground',
                    items: [{ id: 'playground', name: 'Existing drafts' }],
                }),
            );
            localStorage.setItem('previous.appearance', 'light');
            localStorage.setItem('penbend.appearance', 'dark');
        });
        await page.reload();
        await page
            .locator('aside.left')
            .getByText('Existing drafts', { exact: true })
            .first()
            .waitFor();
        const logo = page.locator('aside.left header [aria-label="Penbend"] svg');
        assert.equal(await logo.evaluate((svg) => getComputedStyle(svg).fill), 'rgb(81, 53, 246)');
        assert.equal(await page.evaluate(() => localStorage.getItem('penbend.appearance')), 'dark');
    },
);
