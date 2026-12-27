import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import {
    atlasCanvas,
    drawAt,
    frameNumber,
    frameRoots,
    gallery,
    labRow,
    projectAction,
    scenario,
} from '../support/vueStudio.ts';

scenario(
    'project components drop into a zoomed nested row and click into a selected frame',
    async ({ page, btn, root, shot }) => {
        fs.writeFileSync(
            root + '/src/components/Action.vue',
            '<template><button style="width: 86px; height: 34px;">Action</button></template>',
        );
        await drawAt(page, 'f', 450, 180, 620, 450);
        await drawAt(page, 'f', 500, 240, 470, 260);
        await drawAt(page, 'r', 550, 300, 150, 80);
        const outer = page.locator('.world > [data-layer]:not(.board-name)').first();
        const inner = outer.locator(':scope > [data-layer]').first();
        const rows = page.locator('.tree-line .item').filter({ hasText: 'Frame' });
        await rows.nth(1).click();
        await btn('Row').click();
        await page
            .locator('main.free-canvas')
            .dispatchEvent('wheel', { deltaY: Math.log(2) / 0.0016, clientX: 740, clientY: 395 });
        await page.locator('button[data-tooltip="Fit"]').filter({ hasText: '50%' }).waitFor();
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        const grip = await boxOf(
            page.locator('.library .component-grip[data-tooltip*="Action.vue"]'),
        );
        const target = await boxOf(inner);
        await page.mouse.move(grip.x + 12, grip.y + 10);
        await page.mouse.down();
        await page.mouse.move(target.x + 14, target.y + 16, { steps: 10 });
        await shot('nested-hover');
        await page.locator('.template-marker[data-direction=vertical]').waitFor();
        await page.mouse.up();
        const kids = inner.locator(':scope > [data-layer]');
        await kids.first().frameLocator('iframe').getByText('Action').waitFor();
        assert.equal(await kids.count(), 2);
        assert.equal((await boxOf(kids.first())).width, 43);
        await rows.nth(1).click();
        await btn('Components').click();
        await page.locator('.component-grip[data-tooltip$="/Action.vue"]').click();
        await kids.nth(2).frameLocator('iframe').getByText('Action').waitFor();
        assert.equal(await kids.count(), 3);
    },
    { write: false },
);

scenario(
    'wrap shortcuts preserve frames and infer flex order, direction and gap',
    async ({ page, btn, shot }) => {
        const { keyboard, mouse } = page;
        const roots = page.locator('.world > [data-layer]:not(.board-name)');
        await keyboard.press('Shift+f');
        await mouse.click(470, 208);
        assert.equal(await roots.count(), 0);
        await drawAt(page, 'i', 810, 292, 246, 308);
        await btn('Kyoto').click();
        await drawAt(page, 'i', 538, 292, 246, 308);
        await btn('Lake Braies').click();
        await keyboard.down('Shift');
        await mouse.click(952, 467);
        await keyboard.up('Shift');
        const left = await boxOf(roots.nth(1));
        const right = await boxOf(roots.first());
        await keyboard.press('Shift+f');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.evaluate((el) => el.style.display), '');
        const children = roots.locator(':scope > [data-layer]');
        assert.deepEqual(await boxOf(children.first()), right);
        assert.deepEqual(await boxOf(children.last()), left);
        await keyboard.press('Control+Shift+g');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Shift+a');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.evaluate((el) => getComputedStyle(el).flexDirection), 'row');
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '26');
        assert.deepEqual(await boxOf(children.first()), left);
        assert.deepEqual(await boxOf(children.last()), right);
        await mouse.move(460, 178);
        await shot('flex-row');
        await page.getByLabel('Gap', { exact: true }).focus();
        await keyboard.press('Shift+f');
        await keyboard.press('Shift+a');
        assert.equal(await children.count(), 2);
        await keyboard.press('Tab');
        await mouse.click(410, 110);
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Control+Shift+z');
        await page.reload();
        assert.equal(await roots.count(), 1);
        assert.equal(await children.count(), 2);
        await page.locator('.tree-line .item').first().click({ button: 'right' });
        const menu = page.locator('dialog.commands');
        await menu.getByRole('option', { name: /Wrap in flex/ }).hover();
        await shot('wrap-shortcuts', await boxOf(menu));
    },
);

scenario('wrap shortcuts edit a Vue layer in the draft only', async (ctx) => {
    const { page, board, initial } = ctx;
    const live = await atlasCanvas(ctx);
    page.setDefaultTimeout(12000);
    await labRow(page, 'h1').click();
    await page.keyboard.press('Shift+a');
    await live.locator('div[class="flex"] > h1').waitFor();
    await labRow(page, 'h1').click();
    await page.keyboard.press('Shift+f');
    await live.locator('div[class="flex"] > div > h1').waitFor();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});

scenario(
    'frame tools offer device and custom sizes without nesting or overlap',
    async ({ page, btn, shot }) => {
        const roots = frameRoots(page);
        await page.keyboard.press('f');
        await shot('presets');

        for (const [name, w, h] of [
            ['Desktop', 1440, 960],
            ['Tablet', 768, 1024],
            ['Mobile', 390, 844],
        ]) {
            if (name !== 'Desktop') {
                await page.keyboard.press('f');
            }

            await btn('Create ' + name + ' frame').click();
            assert.deepEqual(
                await roots.last().evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight]),
                [w, h],
            );
        }

        await page.keyboard.press('f');
        await btn('Custom').click();
        await page.getByLabel('Frame width').fill('880');
        await page.getByLabel('Frame height').fill('558');
        await btn('Create frame').click();
        const boxes = await roots.evaluateAll((els: HTMLElement[]) =>
            els.map((el) => [el.offsetLeft, el.offsetWidth, el.offsetHeight]),
        );
        assert.equal(boxes.length, 4);
        assert.deepEqual(boxes.at(-1)?.slice(1), [880, 558]);
        boxes.slice(1).forEach(([x], i) => assert.ok(x >= boxes[i][0] + boxes[i][1]));
        await page.keyboard.press('1');
        await page.mouse.move(411, 128);
        await shot('sizes');
    },
);

scenario(
    'frame tools wrap, constrain, span and restore a gallery grid',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        const frame = frameRoots(page).first();
        await page.getByLabel('HTML tag').selectOption('section');
        await btn('Row').click();
        await page.getByLabel('Wrap', { exact: true }).check();
        await page.getByLabel('Height mode').selectOption('hug');
        await page.locator('.size-limits summary').click();
        await frameNumber(page, 'Max width', 404);
        assert.equal((await boxOf(frame)).width, 404);
        assert.equal((await boxOf(items.last())).y - (await boxOf(items.first())).y, 212);
        assert.equal((await boxOf(page.locator('.world .selection'))).width, 404);
        await shot('wrap');
        await frameNumber(page, 'Max width', '');
        await page.locator('.size-limits summary').click();
        await btn('Grid').click();
        await frameNumber(page, 'Rows', 2);
        await frameNumber(page, 'Row gap', 16);
        await frameNumber(page, 'Column gap', 16);
        // All three fill children still contribute their natural sizes while the parent hugs.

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
        assert.equal((await boxOf(frame)).height, 448);
        await page.getByLabel('Height mode').selectOption('fixed');
        await page.mouse.move(480, 119);
        await shot('grid');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await frameNumber(page, 'Columns', 1);
        await page.locator('.size-limits summary').click();
        await frameNumber(page, 'Max width', 390);
        assert.equal((await boxOf(frame)).width, 390);
        await btn('Export').click();
        const source = await page.locator('.vue-source').innerText();
        assert.ok(source.includes('<section class='));
        assert.ok(source.includes('grid-row: span 2'));
        assert.ok(source.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'));
        assert.ok(source.split('@media (max-width: 639px)')[1].includes('max-width: 390px'));
        await page.reload();
        assert.equal(await frame.getAttribute('data-tag'), 'section');
        assert.deepEqual(
            await items.evaluateAll((els: HTMLElement[]) =>
                els.map((el) => [el.offsetWidth, el.offsetHeight]),
            ),
            [
                [322, 416],
                [322, 200],
                [322, 200],
            ],
        );
    },
);

scenario(
    'frame tools reorder across grid rows before release, with cancel and undo',
    async ({ page, btn }) => {
        const images = await gallery(page);
        await btn('Grid').click();
        await frameNumber(page, 'H', 480);
        await frameNumber(page, 'Rows', 2);

        function ids(): Promise<(string | undefined)[]> {
            return images.evaluateAll((els) => els.map((el) => el.dataset.layer));
        }

        const [a, b, c] = await ids();
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).last().click();
        const first = await boxOf(images.first());
        const last = await boxOf(images.last());

        async function drag(): Promise<void> {
            await page.mouse.move(last.x + 45, last.y + 60);
            await page.mouse.down();
            await page.mouse.move(first.x + 16, first.y + 64, { steps: 9 });
            assert.deepEqual(await boxOf(images.last()), first);
            assert.deepEqual(await ids(), [a, b, c]);
        }

        await drag();
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.deepEqual(await boxOf(images.last()), last);
        await drag();
        await page.mouse.up();
        assert.deepEqual(await ids(), [c, a, b]);
        await btn('Undo').click();
        assert.deepEqual(await ids(), [a, b, c]);
    },
);
