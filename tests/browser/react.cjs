const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('connect a React project, edit an instance, save and reopen the preview', async t => {
    const { launch } = await import('../../src/server/server.ts');
    const { connections } = await import('../../src/server/connections.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-onboarding-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const project = join(dir, 'Studio');
    await fs.cp('examples/react/studio', project, {
        recursive: true, filter: path => ! ['node_modules', 'dist'].includes(path.split('/').pop()),
    });
    await fs.symlink(resolve('node_modules'), join(project, 'node_modules'), 'dir');
    const component = join(project, 'src/Notice.tsx');
    const code = await fs.readFile(component, 'utf8');
    const folders = await connections(dir, [], dir, dir);
    const server = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
    t.after(() => server.close());
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button', { name, exact: true });
    const shot = async name => {
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    };
    try {
        await page.goto(server.url);
        await button('Connect folder').click();
        await page.getByPlaceholder('~/Code/my-app').fill(project);
        await button('Trust and connect').click();
        await button('Browse components').waitFor();
        await shot('connected');
        await button('Browse components').click();
        await button('Add Notice to canvas').click();
        const card = page.frameLocator('iframe').first().locator('article');
        await card.getByText('Upcoming events').waitFor();
        assert.equal(await card.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(228, 223, 255)');
        const title = page.getByLabel('title', { exact: true });
        await title.fill('Design workshop');
        await title.blur();
        await card.getByText('Design workshop').waitFor();
        await shot('react-editor');
        await page.keyboard.press('Control+s');
        await page.getByLabel('File name').fill('Example');
        await button('Save').click();
        await page.waitForURL(/#file=Example.penbend/);
        await page.reload();
        await card.getByText('Design workshop').waitFor();
        await button('Components').first().click();
        await button('Add Overview to canvas').click();
        await page.frameLocator('iframe').last().getByText('On the page').waitFor();
        assert.equal(await fs.readFile(component, 'utf8'), code);
        await page.goto(server.url);
        await page.reload();
        await button('Explore Atlas').click();
        await page.frameLocator('iframe').first().getByText('Studio day').waitFor();
    } catch (e) {
        console.log((await page.locator('body').innerText()).slice(0, 1300));
        await shot('react-failure');
        throw e;
    }
});
