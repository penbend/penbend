import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import {
    addBoard,
    drawAt,
    gallery,
    layoutClip,
    projectAction,
    pullHandle,
    scenario,
} from '../support/vueStudio.ts';

scenario(
    'studio shell reveals a nested selection, keeps context across tabs and remembers appearance',
    async ({ page, btn, shot }) => {
        await btn('Use light appearance').waitFor();
        await addBoard(page);
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.waitFor();
        const row = page.locator('aside.left .item').filter({ hasText: 'SessionCard' }).first();
        await row.hover();
        assert.equal(await hit.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
        await btn('Collapse Board').click();
        assert.equal(await row.count(), 0);
        await shot('studio-board');
        await hit.click({ position: { x: 10, y: 12 }, modifiers: ['Meta'] });
        await page.locator('.layer-tree .selected').filter({ hasText: 'SessionCard' }).waitFor();
        await page.locator('.right .instance').getByText('Instance', { exact: true }).waitFor();
        await shot('studio-selection');
        await shot(
            'studio-inspector',
            await boxOf(page.locator('aside.right')).then((b) => ({ ...b, height: 380 })),
        );
        await shot(
            'studio-layers',
            await boxOf(page.locator('aside.left')).then((b) => ({ ...b, height: 590 })),
        );
        await projectAction(page, 'Project library');
        await btn('Refresh previews').waitFor();
        await shot('studio-library');
        await page.locator('[data-tooltip="Close library"]').click();
        await btn('Components').click();
        await shot('studio-components');
        await shot(
            'studio-browser',
            await boxOf(page.locator('aside.left')).then((b) => ({ ...b, height: 500 })),
        );
        await btn('Theme').click();
        await btn('Search tokens').click();
        await page.getByLabel('Filter tokens').fill('lagoon');
        await btn('--color-lagoon').waitFor();
        assert.equal(await btn('--color-shell').count(), 0);
        await shot('studio-theme');
        await page.getByLabel('Filter tokens').fill('');
        await shot('studio-colors');
        await btn('Design').click();
        await page.locator('.layer-tree .selected').filter({ hasText: 'SessionCard' }).waitFor();
        await page.setViewportSize({ width: 1100, height: 740 });
        const toolbar = page.getByRole('group', { name: 'Responsive preview' });
        const tops = await toolbar
            .locator('button')
            .evaluateAll((nodes: HTMLElement[]) => nodes.map((el) => el.offsetTop));
        assert.equal(new Set(tops).size, 1, 'viewport buttons should stay on one row');
        await page.setViewportSize({ width: 1580, height: 970 });
        await btn('Use light appearance').click();
        await page.reload();
        await btn('Use dark appearance').waitFor();
        await hit.waitFor();
        await shot('studio-light');
        await btn('Components').click();
        await page.getByRole('searchbox', { name: 'Find a component' }).fill('Lineup');
        await btn('Add Lineup to canvas').click();
        await page
            .frameLocator('.world iframe[title$="/Lineup.vue"]')
            .getByText('Closing session')
            .waitFor();
        await btn('Components').click();
        await page.getByRole('searchbox', { name: 'Find a component' }).fill('SessionCard');
        await btn('Add SessionCard to canvas').click();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]')
            .getByText('Type in motion')
            .waitFor();
    },
);

scenario(
    'studio frame alignment follows flex direction and stroke edits undo',
    async ({ page, btn, shot }) => {
        await btn('Start with a frame F').click();
        await btn('Remove fill').click();
        const frame = page.locator('.world [data-layer]:not(.board-name)').first();
        assert.equal(
            await frame.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgba(0, 0, 0, 0)',
        );
        await btn('Add fill').click();
        assert.equal(
            await frame.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgb(255, 255, 255)',
        );
        await btn('Row').click();
        await btn('Align bottom left').click();
        const items = page.getByLabel('Align items', { exact: true });
        const justify = page.getByLabel('Justify', { exact: true });
        assert.equal(await items.inputValue(), 'flex-end');
        assert.equal(await justify.inputValue(), 'flex-start');
        await btn('Column').click();
        await btn('Align bottom left').click();
        assert.equal(await items.inputValue(), 'flex-start');
        assert.equal(await justify.inputValue(), 'flex-end');
        await btn('Add border').click();
        const stroke = page.getByLabel('Border width');
        assert.equal(await stroke.inputValue(), '1');
        await shot('studio-frame');
        await shot(
            'studio-layout',
            await boxOf(page.locator('aside.right')).then((b) => ({ ...b, height: 750 })),
        );
        await page.setViewportSize({ width: 1024, height: 740 });

        for (const panel of ['aside.left', 'aside.right']) {
            assert.ok(
                await page.locator(panel).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
                panel + ' overflows',
            );
        }

        await btn('Remove border').click();
        assert.equal(await stroke.count(), 0);
        await btn('Undo').click();
        assert.equal(await stroke.inputValue(), '1');
    },
);

scenario(
    'canvas gestures align nested siblings, measure insets and resize one edge',
    async ({ page, shot, btn }) => {
        await drawAt(page, 'f', 435, 205, 690, 460);
        await drawAt(page, 'r', 495, 275, 250, 180);
        await drawAt(page, 'o', 840, 485, 140, 140);
        const circle = page.locator('.world [data-layer] > [data-layer]').last();
        const { mouse, keyboard } = page;
        await mouse.move(910, 555);
        await mouse.down();
        await mouse.move(910, 349, { steps: 6 });
        assert.equal((await boxOf(circle)).y, 275);
        const clip = { x: 390, y: 155, width: 780, height: 560 };
        await shot('snap', clip);
        assert.ok(await page.locator('.canvas-guides .guide').count());
        await keyboard.down('Control');
        assert.equal((await boxOf(circle)).y, 279);
        await mouse.move(910, 348);
        assert.equal((await boxOf(circle)).y, 278);
        assert.equal(await page.locator('.canvas-guides .guide').count(), 0);
        await keyboard.up('Control');
        await mouse.move(910, 348);
        await mouse.up();
        await mouse.move(620, 354);
        await keyboard.down('Alt');
        const measures = page.locator('.distance span');
        assert.deepEqual(await measures.allTextContents(), ['95']);
        await shot('distance', clip);
        await mouse.move(1070, 590);
        assert.deepEqual(await measures.allTextContents(), ['405', '145', '70', '250']);
        await shot('insets', clip);
        await keyboard.up('Alt');
        assert.equal(await measures.count(), 0);
        await mouse.move(910, 415);
        await mouse.down();
        await mouse.move(925, 452, { steps: 4 });
        assert.deepEqual(await boxOf(circle), { x: 840, y: 275, width: 140, height: 180 });
        await mouse.up();
        await btn('Undo').click();
        assert.equal((await boxOf(circle)).height, 140);
        await mouse.move(980, 415);
        await keyboard.down('Shift');
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(1000, 425, { steps: 3 });
        assert.deepEqual(await boxOf(circle), { x: 820, y: 255, width: 180, height: 180 });
        await keyboard.press('Escape');
        await mouse.up();
        await keyboard.up('Alt');
        await keyboard.up('Shift');
        assert.equal((await boxOf(circle)).width, 140);
        await page
            .locator('.tree-line .item')
            .filter({ hasText: 'Rectangle' })
            .click({ modifiers: ['Shift'] });
        await btn('Align bottom').click();
        assert.equal((await boxOf(circle)).y, 315);
        await shot('align');
        await keyboard.press('Control+z');
        assert.equal((await boxOf(circle)).y, 275);
    },
);

scenario(
    'canvas gestures marquee, toggle, move and undo a group as one edit',
    async ({ page, shot, btn }) => {
        await drawAt(page, 'r', 460, 270, 160, 110);
        await drawAt(page, 'o', 790, 420, 120, 120);
        await drawAt(page, 'r', 980, 580, 120, 80);
        const { mouse, keyboard } = page;
        const layers = page.locator('.world > [data-layer]:not(.board-name)');
        const selected = page.locator('.tree-line .item.chosen');

        function coords(): Promise<number[][]> {
            return layers.evaluateAll((els) =>
                els.map((el) => {
                    const b = el.getBoundingClientRect();

                    return [b.x, b.y];
                }),
            );
        }

        const start = await coords();
        await mouse.move(940, 558);
        await mouse.down();
        await mouse.move(425, 232, { steps: 6 });
        assert.equal(await selected.count(), 2);
        assert.equal(await page.locator('.marquee').count(), 1);
        await shot('marquee');
        await mouse.up();
        await keyboard.down('Shift');
        await mouse.click(1030, 620);
        assert.equal(await selected.count(), 3);
        await mouse.click(1030, 620);
        await keyboard.up('Shift');
        assert.equal(await selected.count(), 2);
        await mouse.move(505, 315);
        await mouse.down();
        await mouse.move(535, 332, { steps: 4 });
        assert.deepEqual(await coords(), [[490, 287], [820, 437], start[2]]);
        await mouse.up();
        await btn('Undo').click();
        assert.deepEqual(await coords(), start);
        await keyboard.press('Shift+ArrowRight');
        assert.deepEqual(await coords(), [[470, 270], [800, 420], start[2]]);
        await keyboard.press('Control+d');
        assert.equal(await layers.count(), 5);
        await keyboard.press('Delete');
        assert.deepEqual(await coords(), [[470, 270], [800, 420], start[2]]);
        await keyboard.press('Control+z');
        assert.equal(await layers.count(), 5);
        await keyboard.press('Control+z');
        await keyboard.press('Control+z');
        assert.deepEqual(await coords(), start);
        await mouse.click(500, 310);
        await keyboard.down('Shift');
        await mouse.click(850, 480);
        await keyboard.up('Shift');
        assert.equal(await selected.count(), 2);
        await mouse.move(500, 310);
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(530, 328, { steps: 4 });
        assert.equal(await layers.count(), 5);
        await keyboard.press('Escape');
        await mouse.up();
        await keyboard.up('Alt');
        assert.deepEqual(await coords(), start);
        assert.equal(await selected.count(), 2);
    },
);

scenario(
    'canvas gestures show the CSS gap between live Vue cards at different zoom levels',
    async ({ page, btn, shot, board, initial }) => {
        await addBoard(page);
        const cards = page.locator('.world .site[data-site-name="SessionCard"]');
        await cards.last().waitFor();
        const first = await boxOf(cards.first());
        await page.keyboard.down('Meta');
        await page.mouse.click(first.x + 22, first.y + 28);
        await page.keyboard.up('Meta');
        const second = await boxOf(cards.last());
        await page.keyboard.down('Alt');
        await page.mouse.move(second.x + 30, second.y + 40);
        const gap = page.locator('.distance span');
        assert.deepEqual(await gap.allTextContents(), ['16']);
        await shot('vue-gap', {
            x: first.x - 28,
            y: first.y - 90,
            width: second.x + second.width - first.x + 56,
            height: first.height + 168,
        });
        const zoom = first.width;
        await btn('Zoom in').click();
        const after = await boxOf(cards.last());
        assert.ok(after.width > zoom);
        await page.mouse.move(after.x + 35, after.y + 44);
        assert.deepEqual(await gap.allTextContents(), ['16']);
        await page.keyboard.up('Alt');
        assert.equal(await gap.count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'canvas gestures move all three linked previews together without editing their source',
    async ({ page, btn, shot, board, initial }) => {
        await addBoard(page);
        await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();
        await btn('All sizes').click();
        const views = page.locator('.world iframe');
        await page
            .frameLocator('.world iframe')
            .nth(2)
            .getByText('Type in motion', { exact: true })
            .waitFor();
        await page
            .locator('.world')
            .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

        function boxes(): Promise<DOMRect[]> {
            return views.evaluateAll((items) =>
                items.map((el) => el.getBoundingClientRect().toJSON()),
            );
        }

        const start = await boxes();
        const { mouse } = page;
        await mouse.move(start[0].x - 18, start[0].y + 80);
        await mouse.down();
        await mouse.move(start[2].right + 18, start[0].y + 180, { steps: 10 });
        await mouse.up();
        assert.equal(await page.locator('.canvas-guides .member').count(), 3);
        await mouse.move(start[1].x + 50, start[1].y + 105);
        await mouse.down();
        await mouse.move(start[1].x + 63, start[1].y + 155, { steps: 5 });
        await mouse.up();
        const moved = await boxes();

        for (const [i, b] of moved.entries()) {
            assert.ok(Math.abs(b.x - start[i].x - 13) < 1);
            assert.ok(Math.abs(b.y - start[i].y - 50) < 1);
            assert.ok(Math.abs(b.width - start[i].width) < 0.001);
            assert.equal(await views.nth(i).evaluate((el) => el.clientWidth), [1440, 768, 390][i]);
        }

        await shot('linked-selection');
        await btn('Undo').click();
        assert.deepEqual(await boxes(), start);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'direct layout edits padding, gap and radius in one undo step each and respects responsive scope',
    async ({ page, btn, shot }) => {
        const images = await gallery(page);
        await btn('Row').click();
        await pullHandle(page, 'left', 28, 0);
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        assert.equal((await boxOf(images.first())).x, 484);
        await shot('padding', layoutClip);
        await page.mouse.up();
        await pullHandle(page, 'gap-x', 20, 0);
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '32');
        assert.equal((await boxOf(images.last())).x, 908);
        await shot('gap', layoutClip);
        await page.mouse.up();
        await btn('Undo').click();
        assert.equal((await boxOf(images.last())).x, 868);
        await btn('Redo').click();
        assert.equal((await boxOf(images.last())).x, 908);
        await pullHandle(page, 'bottom', 0, -14);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        await pullHandle(page, 'radius', 32, 32);
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '32');
        await shot('radius', layoutClip);
        await page.mouse.up();
        await shot('gallery');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await pullHandle(page, 'right', 16, 0);
        await page.mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '28');
        await page.getByLabel('Edit breakpoint').selectOption('base');
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        await page.reload();
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '32');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '28');
        await btn('Export').click();
        const source = await page.locator('pre.vue-source').innerText();
        assert.match(source, /padding:\s*44px[^]*@media \(max-width: 639px\)[^]*padding:\s*28px/);

        for (const rule of [/gap:\s*32px/, /border-radius:\s*32px/]) {
            assert.match(source, rule);
        }
    },
);

scenario(
    'direct layout shows a stable insertion marker in rows and columns, undo restores sibling order',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);

        function ids(): Promise<(string | undefined)[]> {
            return items.evaluateAll((els) => els.map((el) => el.dataset.layer));
        }

        const [a, b, c] = await ids();
        await btn('Row').click();
        await page.getByLabel('Padding', { exact: true }).fill('44');
        await page.getByLabel('Padding', { exact: true }).press('Enter');
        await page.getByLabel('Gap', { exact: true }).fill('32');
        await page.getByLabel('Gap', { exact: true }).press('Enter');
        const { mouse, keyboard } = page;
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).first().click();

        async function move(): Promise<void> {
            await mouse.move(535, 390);
            await mouse.down();
            await mouse.move(886, 403, { steps: 10 });
        }

        const beforeDrag = await boxOf(items.nth(1));
        await move();
        const marker = page.locator('.flow-marker');
        await marker.waitFor();
        const m = await boxOf(marker);
        assert.ok(Math.abs(m.x + m.width / 2 - 892) < 1);
        assert.deepEqual(await ids(), [a, b, c]);
        assert.ok((await boxOf(items.nth(1))).x < beforeDrag.x - 100);
        const outline = await boxOf(page.locator('.world .selection'));
        assert.ok(Math.abs(outline.x - (await boxOf(items.first())).x) < 2);
        await shot('reorder', layoutClip);
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal(await marker.count(), 0);
        assert.deepEqual(await boxOf(items.nth(1)), beforeDrag);
        assert.deepEqual(await ids(), [a, b, c]);
        await move();
        await mouse.up();
        assert.deepEqual(await ids(), [b, a, c]);
        await btn('Undo').click();
        assert.deepEqual(await ids(), [a, b, c]);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Column').click();
        await page.getByLabel('Height mode').selectOption('hug');
        await pullHandle(page, 'gap-y', 0, -20);
        await mouse.up();
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '12');
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).first().click();
        await mouse.move(540, 370);
        await mouse.down();
        await mouse.move(532, 695, { steps: 6 });
        assert.ok((await boxOf(marker)).width > 170);
        await mouse.up();
        assert.deepEqual(await ids(), [b, a, c]);
    },
);

scenario(
    'direct layout balances real free-frame photo gaps and toggles snapping mid-drag',
    async ({ page, shot }) => {
        const items = await gallery(page);
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).nth(1).click();
        const { mouse, keyboard } = page;
        await mouse.move(742, 383);
        await mouse.down();
        await mouse.move(762, 383, { steps: 4 });
        assert.equal(await page.locator('.distance').count(), 0);
        await mouse.move(746, 383, { steps: 4 });
        assert.equal((await boxOf(items.nth(1))).x, 696);
        assert.deepEqual(await page.locator('.distance span').allTextContents(), ['32', '32']);
        await shot('equal', layoutClip);
        await keyboard.down('Meta');
        assert.equal(await page.locator('.distance').count(), 0);
        assert.equal((await boxOf(items.nth(1))).x, 700);
        await keyboard.up('Meta');
        await mouse.up();
        assert.equal((await boxOf(items.nth(1))).x, 696);
        assert.equal(await page.locator('.distance').count(), 0);
    },
);

scenario(
    'direct layout maps zoomed drags to canvas units and inserts an outside layer between siblings',
    async ({ page, btn }) => {
        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 450, 260, 560, 270);
        await drawAt(page, 'r', 480, 300, 120, 100);
        await drawAt(page, 'r', 670, 300, 120, 100);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Row').click();
        const stage = page.locator('main.free-canvas');

        async function zoom(from: number, to: number): Promise<void> {
            await stage.dispatchEvent('wheel', {
                deltaY: Math.log(from / to) / 0.0016,
                clientX: 740,
                clientY: 395,
            });
            await page
                .locator('button[data-tooltip="Fit"]')
                .filter({ hasText: Math.round(100 * to) + '%' })
                .waitFor();
        }

        await zoom(1, 0.5);
        await pullHandle(page, 'top', 0, 8);
        await mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '32');
        await zoom(0.5, 1.5);
        await pullHandle(page, 'gap-x', 30, 0);
        await mouse.up();
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '32');
        await keyboard.down('Meta');
        assert.equal(await page.locator('.layout-grip').count(), 0);
        await keyboard.up('Meta');
        await zoom(1.5, 1);
        await drawAt(page, 'o', 1060, 380, 100, 100);
        const items = page.locator('.world > [data-layer]:not(.board-name) > [data-layer]');
        const circle = page.locator('.world > [data-layer]:not(.board-name)').last();
        const id = await circle.getAttribute('data-layer');
        await mouse.move(1110, 430);
        await mouse.down();
        await mouse.move(620, 330, { steps: 10 });
        await page.locator('.flow-marker').waitFor();
        await mouse.up();
        assert.equal(await items.count(), 3);
        assert.equal(await items.nth(1).getAttribute('data-layer'), id);
        assert.equal((await boxOf(items.nth(1))).x, 634);
        await btn('Undo').click();
        assert.equal(await items.count(), 2);
        assert.equal((await boxOf(circle)).x, 1060);
    },
);

scenario(
    'direct layout generates a new Vue file with base CSS and a separate mobile override',
    async ({ page, btn, dialog, label, root }) => {
        await drawAt(page, 'f', 480, 220, 590, 300);
        await drawAt(page, 'r', 530, 280, 140, 130);
        await drawAt(page, 'o', 730, 270, 120, 120);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Row').click();
        await pullHandle(page, 'top', 0, 20);
        await page.mouse.up();
        await pullHandle(page, 'gap-x', 10, 0);
        await page.mouse.up();
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await pullHandle(page, 'left', -16, 0);
        await page.mouse.up();
        await pullHandle(page, 'radius', 14, 14);
        await page.mouse.up();
        await projectAction(page, 'New Vue component');
        await label('Component name').fill('DirectLayoutSample');
        const file = root + '/src/components/DirectLayoutSample.vue';
        await btn('Build & review').click();
        const create = btn('Create component');
        await create.waitFor();
        assert.equal(fs.existsSync(file), false);
        await create.click();
        await dialog.waitFor({ state: 'hidden' });
        const source = fs.readFileSync(file, 'utf8');
        const [base, mobile] = source.split('@media (max-width: 639px)');
        assert.match(base, /padding:\s*36px/);
        assert.match(base, /gap:\s*22px/);
        assert.match(mobile, /padding:\s*20px/);
        assert.match(mobile, /border-radius:\s*14px/);
    },
);
