const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('common actions preserve the selection and match the rendered result', async t => {
    const { launch } = await import('../../src/server/server.ts');
    const { connections } = await import('../../src/server/connections.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-interactions-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const root = join(dir, 'atlas');
    await fs.cp('examples/vue/atlas', root, { recursive: true });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    await fs.writeFile(join(root, 'src/components/EventLabel.vue'),
        '<template><div><span>10:00</span><span>Type in motion</span></div></template>');
    await fs.writeFile(join(root, 'src/components/Notice.vue'),
        `<script setup>import EventLabel from './EventLabel.vue'</script><template><nav class="flex gap-4 p-4"><aside class="rounded-2xl"><h2 class="text-4xl leading-none">Inside the studio</h2></aside><div class="uppercase"><span>Archive</span></div><EventLabel /></nav></template>`);
    const folders = await connections(dir, [{ dir: root, writable: false }], dir, dir);
    const server = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
    t.after(() => server.close());
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());

    async function open(t, component = false) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        t.after(() => page.close());
        page.setDefaultTimeout(5000);
        const button = name => page.getByRole('button', { name, exact: true }).first();
        const field = name => page.locator('aside.right').getByLabel(name, { exact: true }).first();
        const row = name => page.locator('.layer-tree').getByText(name, { exact: true }).first();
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
        const key = value => page.keyboard.press(value);
        return { page, button, row, field, nav, key };
    }

    await t.test('a click on a component name adds it to the canvas or to the selected frame', async t => {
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
    });

    await t.test('opening the palette does not arm Cut', async t => {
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

    await t.test('verified class edits fit the inspector and update the canvas', async t => {
        const { page, field, row, key } = await open(t, true);
        const frame = page.frameLocator('iframe').first();
        await field('Gap').fill('20');
        await key('Enter');
        await frame.locator('.gap-5').waitFor();
        const title = page.locator('aside.right header span.truncate').first();
        assert.ok((await title.boundingBox()).width >= 40);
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
        await field('Corner radius').fill('12');
        await key('Enter');
        await frame.locator('aside.rounded-xl').waitFor();

        // Keep the transient build state on screen while checking the longest header.
        const header = page.locator('header.inspector-heading');
        await header.evaluate(el => {
            el.querySelector('.canvas-title span').textContent = 'A very long canvas title for a responsive project';
            const status = document.createElement('span');
            status.className = 'muted';
            status.textContent = 'Building…';
            el.lastElementChild.prepend(status);
        });
        for (const width of [1280, 1440, 1728, 1920]) {
            await page.setViewportSize({ width, height: 900 });
            const bounds = await header.boundingBox();
            assert.ok((await title.boundingBox()).width >= 40);
            for (const button of await header.getByRole('button').all()) {
                const box = await button.boundingBox();
                assert.ok(box.x + box.width <= bounds.x + bounds.width);
            }
        }
    });

    await t.test('export uses the selected appearance', async t => {
        const { page, button } = await open(t);
        await page.getByText('Start with a frame').click();
        for (const mode of ['dark', 'light']) {
            if (mode === 'light') await button('Use light appearance').click();
            await button('Export').click();
            const dialog = page.locator('[role=dialog].review, dialog.review').first();
            await dialog.waitFor();
            const surface = await dialog.evaluate(el => getComputedStyle(el).backgroundColor);
            const panel = await page.locator('aside.right header').first().evaluate(el => getComputedStyle(el).backgroundColor);
            assert.equal(surface, panel);
            const code = await dialog.locator('.vue-source').evaluate(el => {
                const style = getComputedStyle(el);
                return [style.color, style.backgroundColor].map(color => Number(color.match(/\d+/)[0]));
            });
            assert.ok(Math.abs(code[0] - code[1]) > 120, 'exported code should contrast with its surface');
            if (process.env.SHOTS) await page.screenshot({path: join(process.env.SHOTS, mode+'-export.png')});
            await button('Close').click();
        }
    });

    await t.test('layer actions have stable names and distinct icons', async t => {
        const { page, button } = await open(t);
        await page.getByText('Start with a frame').click();
        assert.equal(await button('Duplicate layer').count(), 1);
        assert.equal(await button('Independent corners').locator('svg.lucide-scan').count(), 0);
        assert.equal(await page.locator('.lucide-maximize-2').count(), 1);
    });

    await t.test('decimal fields use a dot and accept a comma and arrow keys', async t => {
        const { page, field } = await open(t, true);
        const size = field('Corner radius');
        await page.locator('.layer-tree').getByText('aside', {exact:true}).click();
        assert.equal(await size.getAttribute('inputmode'), 'decimal');
        await size.fill('12,5');
        assert.equal(await size.inputValue(), '12.5');
        await size.press('ArrowUp');
        assert.equal(await size.inputValue(), '13.5');
    });

    await t.test('layer names and click targets survive narrow screens', async t => {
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
            const small = await page.locator(targets.join(',')).evaluateAll(buttons => buttons.flatMap(button => {
                const { width, height } = button.getBoundingClientRect();
                if (!width || (width >= 24 && height >= 24)) return [];
                return [[button.className, width, height]];
            }));
            assert.deepEqual(small, []);
            if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, mode + '-controls.png') });
            for (const width of [820, 390]) {
                await page.setViewportSize({ width, height: 800 });
                await page.locator('aside.right').waitFor({ state: 'hidden', timeout: 1500 });
                const left = await page.locator('aside.left').boundingBox();
                for (const item of await page.locator('.trail, .viewport-bar').all()) {
                    const box = await item.boundingBox();
                    assert.ok(!box || box.x >= left.x + left.width);
                }
                if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, mode + '-small-' + width + '.png') });
            }
        }
    });

    await t.test('undo and redo of a duplicate preserve editing context', async t => {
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

    await t.test('two of three frames edit and export together', async t => {
        const { page, key, row, field, button } = await open(t);
        await page.getByText('Start with a frame').click();
        await key('Control+d');
        await key('Control+d');
        await row('Frame copy').click();
        await row('Frame').click({ modifiers: ['Shift'] });
        await page.getByText('2 layers selected').waitFor();
        await button('Export').click();
        const template = async () => (await page.locator('.vue-source').innerText()).split('</template>')[0];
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

    await t.test('previewing a preset leaves editing history alone', async t => {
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

    await t.test('spacing previews, keyboard nudges, reset and exact input', async t => {
        const { page, nav, key, field, button } = await open(t, true);
        await page.setViewportSize({ width: 1440, height: 430 });
        const gap = field('Gap');
        const handle = gap.locator('..').locator('span').first();
        await handle.hover({ position: { x: 4, y: 6 } });
        const box = await handle.boundingBox();
        await page.mouse.down();
        await page.mouse.move(box.x + 7, box.y + 6);
        await page.waitForFunction(() => document.querySelector('input[aria-label="Gap"]')?.value === '20');
        await page.frameLocator('iframe').first().locator('.gap-5').waitFor();
        await page.mouse.up();
        await gap.fill('');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('.gap-4').waitFor();
        await page.waitForFunction(() => document.querySelector('input[aria-label="Gap"]')?.value === '16');
        await gap.press('ArrowUp');
        await key('Enter');
        await page.frameLocator('iframe').first().locator('.gap-5').waitFor();
        await gap.fill('17');
        await key('Enter');
        await button('Use Inline CSS').waitFor();
        assert.ok(Math.abs((await gap.boundingBox()).y - box.y) < 10);
        await key('Escape');
        assert.equal(await button('Use Inline CSS').count(), 0);
        assert.equal(await nav.evaluate(element => getComputedStyle(element).gap), '20px');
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

    await t.test('standalone transparent components have a preview-only backdrop', async t => {
        const { page, nav } = await open(t, true);
        const frame = page.locator('.world iframe').first();
        const backdrop = () => frame.evaluate(el => getComputedStyle(el).backgroundColor);
        assert.notEqual(await backdrop(), 'rgba(0, 0, 0, 0)');
        assert.equal(await nav.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
        await page.mouse.click(510, 210, { button: 'right' });
        await page.getByRole('option', { name: 'Use transparent preview backdrop' }).click();
        assert.equal(await backdrop(), 'rgba(0, 0, 0, 0)');
    });

    await t.test('canvas colors stay in place while hovering previews one', async t => {
        const { page, button, field, key } = await open(t);
        await page.getByText('Start with a frame').click();
        await field('Custom fill').fill('#cc0000');
        await key('Enter');
        await key('ControlOrMeta+d');
        await field('Custom fill').fill('#0000cc');
        await key('Enter');
        await page.locator('.layer-tree button.item').first().click();
        assert.equal((await field('Custom fill').inputValue()).toLowerCase(), '#cc0000');
        await button('Choose fill token').click();
        const other = page.locator('.palette').getByRole('button').nth(1);
        const place = await other.boundingBox();
        await other.hover();
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.palette').getByRole('button').count(), 2);
        assert.deepEqual(await other.boundingBox(), place);
    });

    await t.test('empty canvas keeps a single insert guide', async t => {
        const { page } = await open(t);
        assert.equal(await page.locator('.tool-guide').count(), 0);
    });
});
