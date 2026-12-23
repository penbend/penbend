import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { add, empty } from '../../src/core/model.ts';
import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { render } from '../../src/mcp/render.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';

import type { DesignDoc } from '../../src/core/document.ts';
import type { Locator } from 'playwright-core';

test('offline start, recovery, save, autosave, reload and reopen', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-browser-'));
    const config = join(dir, '.project.json');
    const { root, id, name, css } = await viteProject('examples/vue/atlas');
    await fs.writeFile(config, JSON.stringify({ root, css, write: false }));
    const server = await launch({
        dir,
        dist: 'dist',
        port: 0,
        projects: [{ id, name, config, writable: false }],
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(7500);
    page.on('pageerror', (err) => console.log(err.message));
    page.on('console', (m) => {
        if (m.type() === 'error') {
            console.log(m.text().slice(0, 200));
        }
    });
    page.on('response', (r) => {
        if (! r.ok()) {
            console.log(r.status(), r.url());
        }
    });

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    async function screenshot(name: string): Promise<void> {
        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
        }
    }

    try {
        await page.goto(server.url);
        await button('New file').waitFor();
        await screenshot('home');
        await button('New file').click();
        await page.getByText('Start with a frame').click();
        await page.waitForFunction(() =>
            Object.keys(localStorage).some((k) => k.includes('.recovery.')),
        );
        await page.reload();
        await button('Untitled').click();
        await page.getByText('Frame', { exact: true }).first().waitFor();
        await page.keyboard.press('Control+s');
        await page.getByLabel('File name').fill('Sketch');
        await button('Save').click();
        await page.waitForURL(/#file=Sketch.penbend/);

        async function snapshot(): Promise<DesignDoc> {
            return JSON.parse(await fs.readFile(join(dir, 'Sketch.penbend'), 'utf8'));
        }

        assert.equal((await snapshot()).canvases[0].page.nodes.length, 1);
        await page.keyboard.press('r');
        await page.mouse.move(550, 325);
        await page.mouse.down();
        await page.mouse.move(650, 400, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(
            () => ! Object.keys(localStorage).some((k) => k.includes('.recovery.')),
        );
        assert.equal((await snapshot()).canvases[0].page.nodes.length, 2);
        await page.reload();
        await page.getByText('Rectangle', { exact: true }).first().waitFor();
        await screenshot('editor');
        await page.goto(server.url);
        await page.reload();
        await page.getByText('Sketch.penbend', { exact: true }).click();
        await page.getByText('Rectangle', { exact: true }).first().waitFor();
        await page.goto(server.url);
        await page.reload();
        await button('Open file').click();
        await button('Sketch.penbend').click();
        await page.getByText('Rectangle', { exact: true }).first().waitFor();
    } catch (e) {
        console.log((await page.locator('body').innerText()).slice(0, 460));
        await screenshot('failure');
        throw e;
    }
});

test('local MCP renders only the selected canvas and reads its geometry', async () => {
    const page = empty();
    const layer = add(page, 'frame', 24, 40);
    const result = await render(page, { ids: [layer.id] });
    assert.equal(result.styles?.length, 1);
    const shot = await render(page, {});
    assert.ok(shot.png?.startsWith('iVBOR'));
});

test('inspector drags preview size limits, grid gaps and numeric component props', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-fields-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const config = join(dir, '.project.json');
    const { root, id, name, css } = await viteProject('examples/vue/atlas');
    await fs.writeFile(config, JSON.stringify({ root, css, write: false }));
    const server = await launch({
        dir,
        dist: 'dist',
        port: 0,
        projects: [{ id, name, config, writable: false }],
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
    page.setDefaultTimeout(5000);

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    function field(name: string): Locator {
        return page.getByLabel(name, { exact: true });
    }

    async function drag(label: string, distance: number): Promise<void> {
        const handle = field(label).locator('..').locator('span').first();
        await handle.scrollIntoViewIfNeeded();
        const box = await boxOf(handle);
        await page.mouse.move(box.x + 5, box.y + 6);
        await page.mouse.down();
        await page.mouse.move(box.x + 5 + distance, box.y + 6, { steps: 4 });
    }

    await page.goto(server.url);
    await button('New file').click();
    await page.getByText('Start with a frame').click();
    await page.locator('.size-limits summary').click();
    const frame = page.locator('.world > [data-layer]:not(.board-name)').first();
    const width = await frame.evaluate((el: HTMLElement) => el.offsetWidth);
    await drag('Max width', -36);
    assert.equal(await frame.evaluate((el: HTMLElement) => el.offsetWidth), width - 36);
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await field('Max width').inputValue(), '');
    assert.equal(await frame.evaluate((el: HTMLElement) => el.offsetWidth), width);

    await button('Grid').click();

    function gaps(): Promise<string[]> {
        return frame.evaluate((el) => [
            getComputedStyle(el).columnGap,
            getComputedStyle(el).rowGap,
        ]);
    }

    const [column, row] = await gaps();
    await drag('Column gap', 20);
    assert.deepEqual(await gaps(), [parseFloat(column) + 20 + 'px', row]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual(await gaps(), [column, row]);

    await page.locator('aside.left').getByText('Components', { exact: true }).click();
    await field('Find a component or page').fill('SessionCard');
    await button('Add SessionCard to canvas').click();
    const card = page.frameLocator('.world iframe[title$="SessionCard.vue"]');
    await card.getByText('45 min').waitFor();
    await drag('minutes', 15);
    await card.getByText('60 min').waitFor();
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
    await card.getByText('45 min').waitFor();
});
