import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { add, empty } from '../../src/core/model.ts';
import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { render } from '../../src/mcp/render.ts';
import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';
import { fakeFolderWindow } from '../support/folderWindow.ts';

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
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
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
    await page.getByRole('searchbox', { name: 'Find a component' }).fill('SessionCard');
    await button('Add SessionCard to canvas').click();
    const card = page.frameLocator('.world iframe[title$="SessionCard.vue"]');
    await card.getByText('45 min').waitFor();
    await drag('minutes', 15);
    await card.getByText('60 min').waitFor();
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+z');
    await card.getByText('45 min').waitFor();
});

test('a picture of a canvas shows the complete layers, not their saved size', async () => {
    const page = empty();
    const card = add(page, 'frame', 24, 40);
    Object.assign(card, { layout: 'column', w: 200, h: 60, padding: 16, heightMode: 'hug' });
    const text = add(page, 'text', 0, 0, card.id);
    Object.assign(text, {
        text: 'A paragraph with more words than fit on one line of this small card',
        size: 16,
        lineHeight: 20,
        widthMode: 'fill',
        heightMode: 'hug',
    });
    const { styles } = await render(page, { ids: [card.id] });
    const { png } = await render(page, {});
    const picture = Buffer.from(png!, 'base64');
    // The header of a PNG file holds its width and height.
    const size = [picture.readUInt32BE(16), picture.readUInt32BE(20)];
    assert.deepEqual(size, [200, styles![0].h]);
    assert.ok(styles![0].h > 60);
    assert.deepEqual([styles![0].x, styles![0].y], [24, 40]);
});

test('a picture of a tall canvas has each layer at its own place and size', async () => {
    const page = empty();
    const cards = [240, 478, 716, 954].map((y) => {
        const card = add(page, 'frame', 300, y);
        Object.assign(card, { layout: 'column', w: 360, h: 196, padding: 24, heightMode: 'hug' });
        Object.assign(add(page, 'rect', 0, 0, card.id), { w: 312, h: 150 });

        return card;
    });
    // The last card is lower than its saved size, so the window for the picture becomes larger.
    const { styles } = await render(page, { ids: cards.map((card) => card.id) });
    assert.deepEqual(
        styles!.map(({ x, y, w, h }) => [x, y, w, h]),
        cards.map((card) => [300, card.y, 360, 198]),
    );
    const picture = Buffer.from((await render(page, {})).png!, 'base64');
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [360, 912]);
});

test('the rail shows how to connect an agent to the designs', async (t) => {
    const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'penbend-agent-')));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const server = await launch({ dir, dist: 'dist', port: 0, projects: [], home: dir });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(server.url);
    await page.getByRole('button', { name: 'New file', exact: true }).click();

    const trigger = page.locator('.rail').getByRole('button', { name: 'Connect an agent' });
    const panel = page.getByRole('dialog', { name: 'Connect an agent' });
    await trigger.click();
    // An agent can only open a design with a file.
    await panel.locator('code').first().waitFor();
    await panel.getByRole('button', { name: 'Save design' }).click();
    await page.getByLabel('File name').fill('Sketch');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/#file=Sketch.penbend/);

    await trigger.click();
    await panel.locator('code').first().waitFor();
    const bounds = await boxOf(panel);
    const rail = await boxOf(page.locator('.rail'));
    assert.ok(bounds.x >= rail.x + rail.width - 8, 'The panel covers the rail');
    assert.equal(await panel.getByRole('button', { name: 'Save design' }).count(), 0);
    await panel.getByRole('button', { name: 'Copy the command' }).click();
    await panel.getByRole('button', { name: 'Copied' }).waitFor();
    assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        'claude mcp add --scope user --transport http penbend ' + server.url + '/mcp',
    );

    // The button also closes the panel, and typing in it does not reach the canvas.
    await trigger.click();
    await panel.waitFor({ state: 'hidden' });
    await trigger.click();
    await panel.waitFor();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
});

test('Connect folder opens the folder window of the system', async (t) => {
    const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'penbend-pick-')));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const shop = join(dir, 'shop');
    await fs.mkdir(join(dir, 'designs'));
    await fs.cp('examples/vue/atlas', shop, { recursive: true });
    const systemPath = process.env.PATH;
    t.after(() => {
        process.env.PATH = systemPath;
    });
    const folders = await connections(join(dir, 'designs'), [], dir, dir);
    t.after(() => folders.cleanup());
    const server = await launch({
        dir: join(dir, 'designs'),
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(5000);
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Connect folder', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const field = dialog.getByRole('textbox', { name: 'Vue or React project' });
    const browse = dialog.getByRole('button', { name: 'Browse' });
    await field.fill(join(dir, 'missing'));
    await dialog.getByRole('button', { name: 'Trust and connect' }).click();
    await dialog.getByText('This folder does not exist.').waitFor();

    // A closed window keeps what a person typed.
    process.env.PATH = await fakeFolderWindow(dir);
    await browse.click();
    await dialog.locator('[aria-busy]').waitFor({ state: 'detached' });
    assert.equal(await field.inputValue(), join(dir, 'missing'));

    process.env.PATH = await fakeFolderWindow(dir, shop);
    await browse.click();
    await page.waitForFunction(
        (path) => [...document.querySelectorAll('input')].some((input) => input.value === path),
        shop,
    );
    assert.equal(await dialog.getByText('This folder does not exist.').count(), 0);
    process.env.PATH = systemPath;
    await dialog.getByRole('button', { name: 'Trust and connect' }).click();

    // The first design opens at once with the pages of the app.
    await page.getByRole('button', { name: 'Add Board to canvas', exact: true }).waitFor();
});
