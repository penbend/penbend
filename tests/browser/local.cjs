const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('offline start, recovery, save, autosave, reload and reopen', async t => {
    const { launch } = await import('../../engine/local/server.ts');
    const { viteProject } = await import('../../engine/vite.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-browser-'));
    const config = join(dir, '.project.json');
    const { root, id, name, css } = await viteProject('samples/atlas');
    await fs.writeFile(config, JSON.stringify({ root, css, write: false }));
    const server = await launch({ dir, dist: 'dist', port: 0, projects: [{ id, name, config, writable: false }] });
    t.after(() => server.close());
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(7500);
    page.on('pageerror', err => console.log(err.message));
    page.on('console', m => { if (m.type() === 'error') console.log(m.text().slice(0, 200)); });
    page.on('response', r => { if (! r.ok()) console.log(r.status(), r.url()); });
    const button = name => page.getByRole('button', { name, exact: true });
    const screenshot = async name => {
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    };
    try {
        await page.goto(server.url);
        await button('New file').waitFor();
        await screenshot('home');
        await button('New file').click();
        await page.getByText('Start with a frame').click();
        await page.waitForFunction(() => Object.keys(localStorage).some(k => k.includes('.recovery.')));
        await page.reload();
        await button('Untitled').click();
        await page.getByText('Frame', { exact: true }).first().waitFor();
        await page.keyboard.press('Control+s');
        await page.getByLabel('File name').fill('Sketch');
        await button('Save').click();
        await page.waitForURL(/#file=Sketch.penbend/);
        const snapshot = async () => JSON.parse(await fs.readFile(join(dir, 'Sketch.penbend'), 'utf8'));
        assert.equal((await snapshot()).canvases[0].page.nodes.length, 1);
        await page.keyboard.press('r');
        await page.mouse.move(550, 325);
        await page.mouse.down();
        await page.mouse.move(650, 400, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(() => ! Object.keys(localStorage).some(k => k.includes('.recovery.')));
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
    const { add, empty } = await import('../../resources/ts/playground/model.ts');
    const { render } = await import('../../engine/mcp/render.ts');
    const page = empty();
    const layer = add(page, 'frame', 24, 40);
    const result = await render(page, { ids: [layer.id] });
    assert.equal(result.styles.length, 1);
    const shot = await render(page, {});
    assert.ok(shot.png.startsWith('iVBOR'));
});
