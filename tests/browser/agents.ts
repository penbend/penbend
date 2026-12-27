import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { session } from '../../src/mcp/local.ts';
import { createLibrary } from '../../src/server/library.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, eventually, openBrowser } from '../support/browser.ts';

import type { Locator, Page } from 'playwright-core';

const empty = {
    format: 'penbend',
    version: 1,
    active: 'playground',
    canvases: [
        {
            id: 'playground',
            name: 'Main',
            page: { nodes: [], tokens: { ink: '#111111' }, serial: 0 },
        },
        { id: 'a'.repeat(32), name: 'Second', page: { nodes: [], tokens: {}, serial: 0 } },
    ],
};

interface Studio {
    page: Page;
    dir: string;
    url: string;
    agent: ReturnType<typeof session>;
    button: (name: string) => Locator;
    shot: (name: string) => Promise<void>;
}

async function studio(t: TestContext, options: object = {}): Promise<Studio> {
    const home = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'penbend-agents-')));
    const dir = join(home, 'Designs');
    await fs.mkdir(dir);
    const library = createLibrary(dir);
    await library.save('Login.penbend', empty, null);
    await library.save('Test.penbend', empty, null);
    const host = await launch({ dir, dist: 'dist', port: 0, projects: [], home });
    const browser = await openBrowser(t);
    t.after(async () => {
        host.close();
        await fs.rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...options });
    page.setDefaultTimeout(9000);

    return {
        page,
        dir,
        url: host.url,
        agent: session(dir, true, undefined, home),
        button: (name) => page.getByRole('button', { name, exact: true }),
        async shot(name) {
            if (process.env.SHOTS) {
                await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
            }
        },
    };
}

test('a person sees an agent work, and nothing of it stays', async (t) => {
    const { page, url, agent, button, shot } = await studio(t);
    await page.goto(url + '/#file=Login.penbend');
    await button('Main').waitFor();
    const badge = page.getByRole('status').filter({ hasText: 'Agent is working' });
    await page.waitForTimeout(1200);
    assert.equal(await badge.count(), 0);

    // The agent only reads.
    const { file, version } = await agent.call('get_basic_info', {});
    assert.equal(file, 'Login.penbend');
    await badge.waitFor();
    assert.equal(await page.locator('[data-agent-layer]').count(), 0);

    const written = await agent.call('write_html', {
        file,
        version,
        canvas: 'playground',
        html: '<div style="width:300px;padding:20px;background:#eef"><p>One</p><button style="padding:8px;background:#ccc">Two</button></div>',
        x: 40,
        y: 40,
    });
    const light = page.locator('[data-agent-layer]');
    await light.first().waitFor();
    // The canvas was empty, so the first layers come into view.
    const card = await boxOf(page.locator('.world [data-layer="layer1"]:not(.board-name)'));
    const stage = await boxOf(page.locator('main'));
    assert.ok(card.x > stage.x && card.x + card.width < stage.x + stage.width);
    // One light over the card, not one for each layer inside it.
    assert.equal(await light.count(), 1);
    const [marked, layer] = [
        await boxOf(light.first()),
        await boxOf(page.locator('.world [data-layer="layer1"]:not(.board-name)')),
    ];
    assert.ok(Math.abs(marked.width - layer.width) < 1 && Math.abs(marked.y - layer.y) < 1);
    await shot('agent-works');
    await light.first().waitFor({ state: 'detached' });

    // The effect is no change of the person.
    assert.equal(await page.locator('.selection').count(), 0);
    assert.ok(await button('Undo').isDisabled());
    const next = await agent.call('get_basic_info', { file });
    assert.equal(next.version, written.version);
    await agent.call('finish_working', { file });
    await badge.waitFor({ state: 'detached' });
});

test('the badge also works while the person types, and the change shows after that', async (t) => {
    const { page, url, agent, button } = await studio(t);
    await page.goto(url + '/#file=Login.penbend');
    await button('Canvas options').click();
    await page.getByLabel('Canvas name').fill('Mai');
    await page.waitForTimeout(1200);
    const { file, version } = await agent.call('get_basic_info', {});
    await agent.call('add_layer', { file, version, canvas: 'playground', kind: 'frame' });
    await page.getByText('Agent is working', { exact: true }).waitFor();
    assert.equal(await page.locator('.world [data-layer]').count(), 0);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('[data-agent-layer]').waitFor();
    assert.ok(await page.locator('.world [data-layer]').count());
});

test('work in another place has a mark and a button, and the view stays', async (t) => {
    const { page, url, agent, button, shot } = await studio(t);
    await page.goto(url + '/#file=Login.penbend');
    await button('Main').waitFor();
    const second = 'a'.repeat(32);
    const login = await agent.call('get_basic_info', { file: 'Login.penbend' });
    await agent.call('add_layer', {
        file: login.file,
        version: login.version,
        canvas: second,
        kind: 'rect',
    });
    await page.getByText('Agent is working on Second', { exact: true }).waitFor();
    await page.locator('.canvas-row', { hasText: 'Second' }).getByRole('img').waitFor();
    assert.equal(await button('Main').getAttribute('aria-current'), 'page');
    await shot('agent-other-canvas');
    await button('Open').click();
    await page.locator('.world [data-layer]').first().waitFor();

    const other = await agent.call('get_basic_info', { file: 'Test.penbend' });
    await agent.call('add_layer', {
        file: other.file,
        version: other.version,
        canvas: 'playground',
        kind: 'text',
        text: 'From the agent',
    });
    await page.getByText('Agent is working in Test', { exact: true }).waitFor();
    await shot('agent-other-design');
    await button('Open').click();
    await page.locator('.world').getByText('From the agent').waitFor();
    assert.match(page.url(), /#file=Test\.penbend$/);
    await eventually(async () =>
        assert.equal((await agent.call('get_basic_info', {})).file, 'Test.penbend'),
    );
});

test('without motion, a changed layer has only an outline', async (t) => {
    const { page, url, agent, button } = await studio(t, { reducedMotion: 'reduce' });
    await page.goto(url + '/#file=Login.penbend');
    await button('Main').waitFor();
    const { file, version } = await agent.call('get_basic_info', { file: 'Login.penbend' });
    await agent.call('add_layer', { file, version, canvas: 'playground', kind: 'frame' });
    const light = page.locator('[data-agent-layer]');
    await light.waitFor();
    const [outline, band] = await light.evaluate((element) => [
        getComputedStyle(element).outlineStyle,
        getComputedStyle(element.firstElementChild!, '::after').content,
    ]);
    assert.deepEqual([outline, band], ['solid', 'none']);
});

test('the home page shows each design in the folder, with the last changed one on top', async (t) => {
    const { page, dir, url, agent, shot } = await studio(t);
    await page.goto(url);
    const names = page.getByRole('button', { name: /\.penbend/ });
    await names.first().waitFor();
    assert.equal(await names.count(), 2);
    const { file, version } = await agent.call('get_basic_info', { file: 'Login.penbend' });
    await agent.call('add_layer', { file, version, canvas: 'playground', kind: 'frame' });
    await fs.copyFile(join(dir, 'Login.penbend'), join(dir, 'From a colleague.penbend'));
    // The person comes back to the tab.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await names.nth(2).waitFor();
    const texts = await names.allInnerTexts();
    assert.match(texts[0], /From a colleague/);
    assert.match(texts[1], /Login/);
    assert.match(texts[2], /Test/);
    await shot('home-designs');
});

test('a person connects an agent to the folder, or to one design', async (t) => {
    const { page, dir, url, button, shot } = await studio(t);
    await page.goto(url + '/#file=Login.penbend');
    await button('Connect an agent').click();
    const config = page.locator('pre');

    async function args(): Promise<string[]> {
        return JSON.parse(await config.innerText()).mcpServers.penbend.args.slice(1);
    }

    assert.deepEqual(await args(), [dir]);
    await page.getByLabel('Let the agent change designs').check();
    assert.deepEqual(await args(), [dir, '--edit']);
    await shot('agent-panel');
    await page.getByLabel('Only this design').check();
    assert.deepEqual(await args(), [join(dir, 'Login.penbend'), '--edit']);
});
