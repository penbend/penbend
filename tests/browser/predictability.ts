import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';

import type { Locator, Page } from 'playwright-core';

interface OpenEditor {
    page: Page;
    button: (name: string) => Locator;
    row: (name: string) => Locator;
    field: (name: string) => Locator;
    nav: Locator;
    key: (value: string) => Promise<void>;
}

test('common actions preserve the selection and match the rendered result', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-interactions-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const root = join(dir, 'atlas');
    await fs.cp('examples/vue/atlas', root, { recursive: true });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await fs.writeFile(
        join(root, 'src/components/EventLabel.vue'),
        '<template><div><span>10:00</span><span>Type in motion</span></div></template>',
    );
    await fs.writeFile(
        join(root, 'src/components/Notice.vue'),
        '<script setup>import EventLabel from \'./EventLabel.vue\'</script><template><nav class="flex gap-4 p-4"><aside class="rounded-2xl"><h2 class="text-4xl leading-none">Inside the studio</h2></aside><div class="uppercase"><span>Archive</span></div><EventLabel /></nav></template>',
    );
    const folders = await connections(dir, [{ dir: root, writable: false }], dir, dir);
    const server = await launch({
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);

    async function open(t: TestContext, component = false): Promise<OpenEditor> {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        t.after(() => page.close());
        page.setDefaultTimeout(5000);

        function button(name: string): Locator {
            return page.getByRole('button', { name, exact: true }).first();
        }

        function field(name: string): Locator {
            return page.locator('aside.right').getByLabel(name, { exact: true }).first();
        }

        function row(name: string): Locator {
            return page.locator('.layer-tree').getByText(name, { exact: true }).first();
        }

        const nav = page.frameLocator('iframe').first().locator('nav');
        await page.goto(server.url);

        if (component) {
            await button('Browse components').click();
            await button('Add Notice to canvas').click();
            await nav.waitFor();
            await row('nav').click();
            await field('Gap').waitFor();
        } else {
            await button('New file').click();
            await page.getByText('Start with a frame').waitFor();
        }

        function key(value: string): Promise<void> {
            return page.keyboard.press(value);
        }

        return { page, button, row, field, nav, key };
    }

    await t.test(
        'a click on a component name adds it to the canvas or to the selected frame',
        async (t) => {
            const { page, button } = await open(t);
            const world = page.locator('.world');
            const name = page.locator('.component-grip').filter({ hasText: /^Notice$/ });
            await button('Browse components').or(button('Components')).first().click();
            await name.click();
            await world.locator('iframe').contentFrame().locator('nav').waitFor();
            assert.equal(await world.locator('> [data-layer]:not(.board-name)').count(), 1);

            await page.keyboard.press('ControlOrMeta+z');
            await world.locator('iframe').waitFor({ state: 'detached' });
            await page.getByText('Start with a frame').click();
            await button('Components').click();
            await name.click();
            await world.locator('iframe').contentFrame().locator('nav').waitFor();
            assert.equal(await world.locator('> [data-layer]:not(.board-name)').count(), 1);
            assert.equal(await world.locator('[data-layer] [data-layer] iframe').count(), 1);
        },
    );

    await t.test('opening the palette does not arm Cut', async (t) => {
        const { page, key, row } = await open(t, true);
        await row('Notice').click();
        await key('ControlOrMeta+k');
        const palette = page.locator('dialog.commands');
        await palette.waitFor();
        await key('Enter');
        assert.ok(await palette.isVisible());
        const query = palette.locator('input');
        await query.fill('Cut');
        await query.fill('');
        await key('Enter');
        assert.ok(await palette.isVisible());
        await key('ArrowUp');
        const enabled = palette.locator('[role=option]:enabled');
        assert.equal(await enabled.last().getAttribute('aria-selected'), 'true');
        await key('Escape');
        await row('Notice').waitFor();
    });

    await t.test('verified class edits fit the inspector and update the canvas', async (t) => {
        const { page, field, row, key } = await open(t, true);
        const frame = page.frameLocator('iframe').first();
        await field('Gap').fill('20');
        await key('Enter');
        await frame.locator('.gap-5').waitFor();
        const title = page.locator('aside.right header span.truncate').first();
        assert.ok((await boxOf(title)).width >= 40);
        await row('h2').click();
        // Wait for the measured cascade, which decides whether a class still applies.
        await page.locator('aside.right').getByText('text-4xl', { exact: true }).first().waitFor();
        await field('Font size').fill('20');
        await key('Enter');
        await frame.locator('h2.text-xl.leading-none').waitFor();
        await field('Line height').fill('1.25');
        await key('Enter');
        await frame.locator('h2.text-xl.leading-tight').waitFor();
        await row('aside').click();
        await field('Radius').fill('12');
        await key('Enter');
        await frame.locator('aside.rounded-xl').waitFor();

        // Keep the transient build state on screen while checking the longest header.
        const header = page.locator('header.inspector-heading');
        await header.evaluate((el) => {
            el.querySelector('.canvas-title span')!.textContent =
                'A very long canvas title for a responsive project';
            const status = document.createElement('span');
            status.className = 'muted';
            status.textContent = 'Building…';
            el.lastElementChild!.prepend(status);
        });

        for (const width of [1280, 1440, 1728, 1920]) {
            await page.setViewportSize({ width, height: 900 });
            const bounds = await boxOf(header);
            assert.ok((await boxOf(title)).width >= 40);

            for (const button of await header.getByRole('button').all()) {
                const box = await boxOf(button);
                assert.ok(box.x + box.width <= bounds.x + bounds.width);
            }
        }
    });

    await t.test('export uses the selected appearance', async (t) => {
        const { page, button } = await open(t);
        await page.getByText('Start with a frame').click();

        for (const mode of ['dark', 'light']) {
            if (mode === 'light') {
                await button('Use light appearance').click();
            }

            await button('Export').click();
            const dialog = page.locator('[role=dialog].review, dialog.review').first();
            await dialog.waitFor();
            const surface = await dialog.evaluate((el) => getComputedStyle(el).backgroundColor);
            const panel = await page
                .locator('aside.right header')
                .first()
                .evaluate((el) => getComputedStyle(el).backgroundColor);
            assert.equal(surface, panel);
            const code = await dialog.locator('.vue-source').evaluate((el) => {
                const style = getComputedStyle(el);

                return [style.color, style.backgroundColor].map((color) =>
                    Number(color.match(/\d+/)![0]),
                );
            });
            assert.ok(
                Math.abs(code[0] - code[1]) > 120,
                'exported code should contrast with its surface',
            );

            if (process.env.SHOTS) {
                await page.screenshot({ path: join(process.env.SHOTS, mode + '-export.png') });
            }

            await button('Close').click();
        }
    });

    await t.test('layer actions have stable names and distinct icons', async (t) => {
        const { page, button } = await open(t);
        await page.getByText('Start with a frame').click();
        assert.equal(await button('Duplicate layer').count(), 1);
        assert.equal(await button('Independent corners').locator('svg.lucide-maximize').count(), 1);
        assert.equal(await page.locator('.lucide-maximize-2').count(), 1);
    });

    await t.test('every tool shows its name and its key next to the pointer', async (t) => {
        const { page, button } = await open(t);
        const tools = page.getByRole('group', { name: 'Drawing tools' }).getByRole('button');
        const tip = page.getByRole('tooltip');
        const shown = [];

        for (const tool of await tools.all()) {
            await tool.hover();
            await tip.waitFor({ timeout: 1500 });
            const [place, box] = [await boxOf(tip), await boxOf(tool)];
            assert.ok(place.x >= box.x + box.width, 'the text is next to the button');
            // The browser does not show a second one.
            assert.equal(await tool.getAttribute('title'), null);
            shown.push(await tip.innerText());
        }

        assert.deepEqual(shown, [
            'Select (V)',
            'Pan (H or Space)',
            'Frame (F)',
            'Rectangle (R)',
            'Ellipse (O)',
            'Text (T)',
            'Image (I)',
            shown[7],
            'Components',
            'Theme',
            'Connect an agent',
            'Use light appearance',
        ]);
        assert.match(shown[7], /^Search commands \(.+K\)$/);

        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, 'tooltip.png') });
        }

        // It goes away with a click and when the pointer leaves, and the keyboard gets the same text.
        await tools.nth(1).hover();
        await tip.getByText('Pan').waitFor();
        await page.mouse.down();
        await tip.waitFor({ state: 'detached' });
        await page.mouse.up();
        await page.waitForTimeout(700);
        assert.equal(await tip.count(), 0);
        await button('Zoom in').hover();
        await tip.getByText('Zoom in').waitFor();
        await page.mouse.move(700, 300);
        await tip.waitFor({ state: 'detached' });
        await page.keyboard.press('Tab');
        await tools.nth(1).focus();
        await page.keyboard.press('Tab');
        await tip.getByText('Frame (F)').waitFor();
    });

    await t.test('the inspector and the sidebar show the same tooltips as the tools', async (t) => {
        const { page } = await open(t, true);
        const tip = page.getByRole('tooltip');

        async function away(): Promise<void> {
            await page.mouse.move(700, 880);
            await tip.waitFor({ state: 'detached' });
        }

        for (const side of ['.left', '.right']) {
            // The browser must not show a second one.
            assert.deepEqual(
                await page
                    .locator(`aside${side} [title]:not(iframe)`)
                    .evaluateAll((list) => list.map((element) => element.outerHTML.slice(0, 120))),
                [],
            );
            const icon = page
                .locator(`aside${side} button.icon[data-tooltip]:enabled:visible`)
                .first();
            await icon.hover();
            await tip.waitFor({ timeout: 1500 });
            assert.equal(await tip.innerText(), await icon.getAttribute('aria-label'));
            await away();
        }

        // A field with only an icon or a letter shows its full name.
        await page
            .locator('aside.right .metric')
            .filter({ has: page.getByLabel('Width', { exact: true }) })
            .hover();
        await tip.getByText('Width').waitFor({ timeout: 2500 });
        await away();

        // A row that already shows the full text does not repeat it.
        const canvas = page.locator('aside.left button[data-tooltip="Canvas 1"]');
        await canvas.hover();
        await page.waitForTimeout(1200);
        assert.equal(await tip.count(), 0);
        await canvas.locator('.truncate').evaluate((element) => (element.style.width = '20px'));
        await away();
        await canvas.hover();
        await tip.getByText('Canvas 1').waitFor({ timeout: 2500 });
        await away();

        // The path of a layer is next to the sidebar, so the buttons in the row stay visible.
        await page
            .locator('aside.left .item')
            .filter({ hasText: /^\s*Notice\s*$/ })
            .hover();
        await tip.getByText('Notice.vue').waitFor({ timeout: 2500 });
        const [place, panel] = [await boxOf(tip), await boxOf(page.locator('aside.left'))];
        assert.ok(place.x >= panel.x + panel.width);
    });

    await t.test('decimal fields use a dot and accept a comma and arrow keys', async (t) => {
        const { page, field } = await open(t, true);
        const size = field('Radius');
        await page.locator('.layer-tree').getByText('aside', { exact: true }).click();
        assert.equal(await size.getAttribute('inputmode'), 'decimal');
        await size.fill('12,5');
        assert.equal(await size.inputValue(), '12.5');
        await size.press('ArrowUp');
        assert.equal(await size.inputValue(), '13.5');
    });

    await t.test('layer names and click targets survive narrow screens', async (t) => {
        const { page, row } = await open(t, true);
        assert.equal(await row('uppercase').count(), 0);
        assert.equal(await row('div').count(), 1);
        assert.equal(await row('10:00 Type in motion').count(), 1);
        const targets = [
            '.layer-tree button.disclosure',
            'aside .tabs button',
            'aside.right .paint button',
            'aside.right button.reset',
            'aside.right button.icon',
        ];

        for (const mode of ['dark', 'light']) {
            if (mode === 'light') {
                await page.setViewportSize({ width: 1440, height: 900 });
                await page.getByRole('button', { name: 'Use light appearance' }).click();
                await page.getByRole('button', { name: 'Open inspector', exact: true }).click();
            }

            const small = await page.locator(targets.join(',')).evaluateAll((buttons) =>
                buttons.flatMap((button) => {
                    const { width, height } = button.getBoundingClientRect();

                    if (! width || (width >= 24 && height >= 24)) {
                        return [];
                    }

                    return [[button.className, width, height]];
                }),
            );
            assert.deepEqual(small, []);

            if (process.env.SHOTS) {
                await page.screenshot({ path: join(process.env.SHOTS, mode + '-controls.png') });
            }

            for (const width of [820, 390]) {
                await page.setViewportSize({ width, height: 800 });
                await page.locator('aside.right').waitFor({ state: 'hidden', timeout: 1500 });
                const left = await boxOf(page.locator('aside.left'));

                for (const item of await page.locator('.trail, .viewport-bar').all()) {
                    const box = await item.boundingBox();
                    assert.ok(! box || box.x >= left.x + left.width);
                }

                if (process.env.SHOTS) {
                    await page.screenshot({
                        path: join(process.env.SHOTS, mode + '-small-' + width + '.png'),
                    });
                }
            }
        }
    });

    await t.test('undo and redo of a duplicate preserve editing context', async (t) => {
        const { page, key, field } = await open(t);
        await page.getByText('Start with a frame').click();
        await field('Radius').waitFor();
        await key('Control+d');
        await key('Control+z');
        assert.ok(await field('Radius').isVisible());
        await key('Control+Shift+z');
        await field('Radius').fill('12');
        await key('Enter');
        await key('Delete');
        await key('Control+z');
        assert.equal(await field('Radius').inputValue(), '12');
    });

    await t.test('two of three frames edit and export together', async (t) => {
        const { page, key, row, field, button } = await open(t);
        await page.getByText('Start with a frame').click();
        await key('Control+d');
        await key('Control+d');
        await row('Frame copy').click();
        await row('Frame').click({ modifiers: ['Shift'] });
        await page.getByText('2 layers selected').waitFor();
        await button('Export').click();

        async function template(): Promise<string> {
            return (await page.locator('.vue-source').innerText()).split('</template>')[0];
        }

        assert.equal((await template()).match(/class="layer/g)?.length, 2);
        const download = page.waitForEvent('download');
        await button('Download .vue').click();
        const file = await download;
        assert.equal(file.suggestedFilename(), 'Selection.vue');
        const code = await fs.readFile(await file.path(), 'utf8');
        assert.equal(code.trim(), (await page.locator('.vue-source').innerText()).trim());
        await button('Whole page').click();
        assert.equal((await template()).match(/class="layer/g)?.length, 3);
        await key('Escape');
        await field('W').fill('510');
        await key('Enter');
        await field('Radius').fill('14');
        await key('Enter');
        await row('Frame copy').click();
        assert.equal(await field('W').inputValue(), '510');
        assert.equal(await field('Radius').inputValue(), '14');
        await row('Frame').click();
        assert.equal(await field('Radius').inputValue(), '14');
        await key('Control+z');
        assert.equal(await field('Radius').inputValue(), '0');
        await field('Radius').fill('18');
        await key('Enter');
        await row('Frame copy').click({ modifiers: ['Shift'] });
        assert.equal(await field('Radius').getAttribute('placeholder'), 'Mixed');
        assert.equal(await field('W').inputValue(), '510');
        await key('Delete');
        await page.getByText('2 layers selected').waitFor({ state: 'hidden' });
        await key('Control+z');
        await page.getByText('2 layers selected').waitFor();
        assert.equal(await field('Radius').getAttribute('placeholder'), 'Mixed');
    });

    await t.test('previewing a preset leaves editing history alone', async (t) => {
        const { page, key, field, button } = await open(t, true);
        await button('Mobile').click();
        await field('Gap').fill('20');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('nav.gap-5').waitFor();
        await button('Desktop').click();
        await key('Control+z');
        assert.equal(await page.locator('.viewport-bar input').inputValue(), '1440');
        await page.frameLocator('iframe').first().locator('.gap-4').waitFor();
        await key('Control+Shift+z');
        await page.frameLocator('iframe').first().locator('.gap-5').waitFor();
        await button('Mobile').click();
        await button('All sizes').click();
        await page.locator('.world iframe').nth(2).waitFor();
        await key('Control+z');
        assert.equal(await page.locator('.viewport-bar input').inputValue(), '390');
    });

    await t.test('spacing previews, keyboard nudges, reset and exact input', async (t) => {
        const { page, nav, key, field, button } = await open(t, true);
        await page.setViewportSize({ width: 1440, height: 430 });
        const gap = field('Gap');
        const handle = gap.locator('..').locator('span').first();
        await handle.hover({ position: { x: 4, y: 6 } });
        const box = await boxOf(handle);
        await page.mouse.down();
        await page.mouse.move(box.x + 7, box.y + 6);
        await page.waitForFunction(
            () =>
                document.querySelector<HTMLInputElement>('input[aria-label="Gap"]')?.value === '20',
        );
        await page.frameLocator('iframe').first().locator('.gap-5').waitFor();
        await page.mouse.up();
        await gap.fill('');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('.gap-4').waitFor();
        await page.waitForFunction(
            () =>
                document.querySelector<HTMLInputElement>('input[aria-label="Gap"]')?.value === '16',
        );
        await gap.press('ArrowUp');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('.gap-5').waitFor();
        await gap.fill('17');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('.gap-5[style*="17px"]').waitFor();
        assert.ok(Math.abs((await boxOf(gap)).y - box.y) < 10);
        await key('Control+z');
        await page.frameLocator('iframe').first().locator('.gap-5:not([style*="17px"])').waitFor();
        assert.equal(await nav.evaluate((element) => getComputedStyle(element).gap), '20px');
        assert.equal(await field('Padding').inputValue(), '16');
        await field('Padding').fill('24');
        await key('Enter');
        await button('Independent padding').click();
        await page.frameLocator('iframe').first().locator('nav.p-6').waitFor();
        assert.equal(await field('Padding left').inputValue(), '24');
        await field('Padding left').fill('8');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('nav.p-6.pl-2').waitFor();
        await button('Reset padding').click();
        await page.frameLocator('iframe').first().locator('nav.p-4:not(.pl-2)').waitFor();
    });

    await t.test('standalone transparent components have a preview-only backdrop', async (t) => {
        const { page, nav } = await open(t, true);
        const frame = page.locator('.world iframe').first();

        function backdrop(): Promise<string> {
            return frame.evaluate((el) => getComputedStyle(el).backgroundColor);
        }

        assert.notEqual(await backdrop(), 'rgba(0, 0, 0, 0)');
        assert.equal(
            await nav.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgba(0, 0, 0, 0)',
        );
        await page.mouse.click(510, 210, { button: 'right' });
        await page.getByRole('option', { name: 'Use transparent preview backdrop' }).click();
        assert.equal(await backdrop(), 'rgba(0, 0, 0, 0)');
    });

    await t.test('canvas colors stay in place while hovering previews one', async (t) => {
        const { page, button, field, key } = await open(t);
        await page.getByText('Start with a frame').click();
        await field('Custom fill').fill('#cc0000');
        await key('Enter');
        await key('ControlOrMeta+d');
        await field('Custom fill').fill('#0000cc');
        await key('Enter');
        await page.locator('.layer-tree button.item').first().click();
        assert.equal((await field('Custom fill').inputValue()).toLowerCase(), '#cc0000');
        await button('Edit fill').click();
        const other = page.locator('.palette').getByRole('button').nth(1);
        const place = await boxOf(other);
        await other.hover();
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.palette').getByRole('button').count(), 2);
        assert.deepEqual(await boxOf(other), place);
    });

    await t.test('empty canvas keeps a single insert guide', async (t) => {
        const { page } = await open(t);
        assert.equal(await page.locator('.tool-guide').count(), 0);
    });
});
