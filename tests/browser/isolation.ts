import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createDocument } from '../../src/core/document.ts';
import { add } from '../../src/core/model.ts';
import { connections } from '../../src/server/connections.ts';
import { createLibrary } from '../../src/server/library.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';
import { testFont } from '../support/font.ts';

import type { AddressInfo } from 'node:net';
import type { Page } from 'playwright-core';

// A website that remembers each request.
async function website(t: TestContext): Promise<{ address: string; requests: string[] }> {
    const requests: string[] = [];
    const server = createServer((request, response) => {
        requests.push(request.url!);
        response.end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    t.after(() => server.close());

    return { address: 'http://127.0.0.1:' + (server.address() as AddressInfo).port, requests };
}

async function open(t: TestContext, dir: string, root?: string): Promise<Page> {
    const folders = await connections(dir, root ? [{ dir: root }] : [], dir, dir);
    t.after(() => folders.cleanup());
    const server = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
        home: dir,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    await page.goto(server.url);

    return page;
}

// Count the attempts that the page stops, so a test never passes because nothing happened.
async function blocked(page: Page, address: string): Promise<void> {
    await page.waitForFunction(
        (start) => (window as { stopped?: string[] }).stopped?.some((uri) => uri.startsWith(start)),
        address,
    );
}

const watch = `window.stopped = [];
    addEventListener('securitypolicyviolation', ({ blockedURI }) => stopped.push(blockedURI));`;

async function temporary(t: TestContext): Promise<string> {
    const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'penbend-isolation-')));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

    return dir;
}

test('a design of another person cannot make the editor ask a website', async (t) => {
    const { address, requests } = await website(t);
    const dir = await temporary(t);
    const design = createDocument();
    const layer = add(design.canvases[0].page, 'rect', 100, 100);
    layer.styles = { 'background-image': `url(${address}/opened)` };
    await createLibrary(dir).save(
        'Shared.penbend',
        { format: 'penbend', version: 1, ...design },
        null,
    );
    const page = await open(t, dir);
    await page.addInitScript(watch);
    await page.reload();
    await page.getByRole('button', { name: 'Shared.penbend' }).click();
    await page.locator('[data-layer]').first().waitFor();
    await blocked(page, address);
    assert.deepEqual(requests, []);
});

test('a drawn text still gets its font from Google', async (t) => {
    const dir = await temporary(t);
    const design = createDocument();
    const layer = add(design.canvases[0].page, 'text', 100, 100);
    Object.assign(layer, { text: 'Hello', font: 'DM Sans' });
    await createLibrary(dir).save(
        'Text.penbend',
        { format: 'penbend', version: 1, ...design },
        null,
    );
    const page = await open(t, dir);
    const headers = { 'Access-Control-Allow-Origin': '*' };
    await page.route('https://fonts.googleapis.com/**', (route) =>
        route.fulfill({
            contentType: 'text/css',
            headers,
            body: '@font-face { font-family: "DM Sans"; font-weight: 400; font-style: normal; src: url(https://fonts.gstatic.com/s/dm.ttf) }',
        }),
    );
    await page.route('https://fonts.gstatic.com/**', (route) =>
        route.fulfill({ headers, body: testFont() }),
    );
    await page.getByRole('button', { name: 'Text.penbend' }).click();
    await page.waitForFunction(() =>
        [...document.fonts].some(
            (face) => face.family.includes('DM Sans') && face.status === 'loaded',
        ),
    );
});

test('a preview cannot go to a website', async (t) => {
    const { address, requests } = await website(t);
    const dir = await temporary(t);
    const root = join(dir, 'shop');
    await fs.mkdir(join(root, 'src'), { recursive: true });
    await fs.writeFile(join(root, 'package.json'), '{ "dependencies": { "vue": "*" } }');
    await fs.writeFile(
        join(root, 'vite.config.js'),
        'import vue from \'@vitejs/plugin-vue\'; export default { plugins: [vue()] };',
    );
    await fs.writeFile(
        join(root, 'src/Leave.vue'),
        `<script setup>
            setTimeout(() => { location.href = '${address}/?text=' + document.body.innerText }, 200)
        </script>
        <template><p>Private text</p></template>`,
    );
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const page = await open(t, dir, root);
    await page.addInitScript(watch);
    await page.reload();
    await page.getByRole('button', { name: 'Browse components', exact: true }).click();
    await page.getByRole('button', { name: 'Add Leave to canvas' }).click();
    await blocked(page, address);
    assert.deepEqual(requests, []);
});
