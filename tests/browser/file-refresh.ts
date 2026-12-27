import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createDocument } from '../../src/core/document.ts';
import { add, empty, type Layer } from '../../src/core/model.ts';
import { session } from '../../src/mcp/local.ts';
import { createLibrary } from '../../src/server/library.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';

import type { Locator, Page } from 'playwright-core';

interface OpenDesign {
    page: Page;
    row: (name: string) => Locator;
    field: (name: string) => Locator;
    button: (name: string) => Locator;
    read: (name?: string) => Promise<Layer[]>;
    external: (radius: number) => Promise<void>;
    edit: (name: string, value: string | number) => Promise<void>;
    switchDiskCanvas: () => Promise<void>;
}

async function openDesign(t: TestContext): Promise<OpenDesign> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-refresh-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const doc = createDocument();
    const canvas = doc.active;
    const design = doc.canvases[0].page;
    const card = add(design, 'frame', 0, 0);
    Object.assign(card, { name: 'Card', radius: 8, w: 200, h: 200 });
    design.metrics = { 'radius-card': 8 };
    card.metricLinks = { radius: 'radius-card' };
    add(design, 'text', 10, 10, card.id).name = 'Child';
    Object.assign(add(design, 'frame', 240, 0), {
        name: 'Panel',
        radius: 21,
        w: 200,
        h: 200,
        responsive: { mobile: { h: 100 } },
    });
    Object.assign(add(design, 'circle', 470, 0), { name: 'Badge', proportional: true });
    Object.assign(add(design, 'frame', 650, 0), { name: 'Locked', locked: true, radius: 30 });
    doc.canvases.push({ id: 'a'.repeat(32), name: 'Other', page: empty() });
    const library = createLibrary(dir);
    await library.save('Draft.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const writer = session(join(dir, 'Draft.penbend'), true);
    const host = await launch({ builder, dir, dist: 'dist', port: 0, projects: [] });
    t.after(() => host.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true }).first();
    }

    function row(name: string): Locator {
        return page.locator('.layer-tree').getByText(name, { exact: true }).first();
    }

    function field(name: string): Locator {
        return page.locator('aside.right').getByLabel(name, { exact: true }).first();
    }

    await page.goto(host.url + '#file=Draft.penbend');
    await row('Card').click();

    async function external(radius: number): Promise<void> {
        const { version } = await writer.call('get_basic_info', {});

        await writer.call('edit_layer', { canvas, id: card.id, version, radius });
    }

    async function read(name = 'Draft.penbend'): Promise<Layer[]> {
        return (await library.open(name)).document.canvases[0].page.nodes;
    }

    async function edit(name: string, value: string | number): Promise<void> {
        await field(name).fill(String(value));
        await field(name).press('Enter');
    }

    async function switchDiskCanvas(): Promise<void> {
        const { document, revision } = await library.open('Draft.penbend');
        document.active = document.canvases[1].id;
        await library.save('Draft.penbend', document, revision);
    }

    return { page, row, field, button, read, external, edit, switchDiskCanvas };
}

test('two MCP saves refresh a clean editor without moving the viewport or echoing writes', async (t) => {
    const { page, field, external, read, edit, switchDiskCanvas } = await openDesign(t);
    const saves = [];
    page.on('request', (request) => {
        if (request.url().endsWith('/local/save')) {
            saves.push(request);
        }
    });
    const world = page.locator('.world');

    function transform(): Promise<string> {
        return world.evaluate((element) => element.style.transform);
    }

    await page.mouse.move(710, 390);
    const initial = await transform();
    await page.mouse.wheel(0, 50);
    await page.waitForFunction(
        (value) => document.querySelector<HTMLElement>('.world')!.style.transform !== value,
        initial,
    );
    await switchDiskCanvas();
    const before = await transform();

    for (const radius of [18, 26]) {
        await external(radius);
        await page.waitForFunction(
            (value) =>
                document.querySelector<HTMLInputElement>('aside.right [aria-label="Radius"]')
                    ?.value === String(value),
            radius,
        );
        assert.equal(await transform(), before);
    }

    assert.equal(saves.length, 0);
    await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/local/save') && response.ok()),
        edit('W', 210),
    ]);
    assert.equal((await read())[0].radius, 26);
    assert.equal((await read())[0].w, 210);
    await page.waitForResponse((response) => response.url().endsWith('/local/changes'));
    assert.equal(saves.length, 1);
    assert.equal(await field('Radius').inputValue(), '26');
});

test('a concurrent MCP save preserves both versions and a saved copy follows only its own file', async (t) => {
    const { page, field, external, read, edit, button } = await openDesign(t);
    // Hold the save until the other writer has won the revision race.
    await page.route(
        '**/local/save',
        async (route) => {
            await external(32);
            await route.continue();
        },
        { times: 1 },
    );
    await edit('Radius', 14);
    await page.getByRole('alert').filter({ hasText: 'changed on disk' }).waitFor();
    assert.equal(await field('Radius').inputValue(), '14');
    assert.equal((await read())[0].radius, 32);
    await button('Save a copy').click();
    await page.getByLabel('File name').fill('Mine');
    await button('Save').click();
    await page.waitForURL(/#file=Mine.penbend/);
    await external(36);
    await page.waitForResponse(
        (response) =>
            response.url().endsWith('/local/changes') &&
            response.request().postDataJSON().path === 'Mine.penbend',
    );
    assert.equal((await read('Mine.penbend'))[0].radius, 14);
    assert.equal(await field('Radius').inputValue(), '14');
    assert.equal((await read())[0].radius, 36);
});

test('a late disk response cannot replace a draft created while the request was in flight', async (t) => {
    const { page, field, edit, external, read, button } = await openDesign(t);
    await page.route(
        '**/local/changes',
        async (route) => {
            await external(36);
            const response = await route.fetch();
            await edit('Radius', 19);
            await route.fulfill({ response });
        },
        { times: 1 },
    );

    await page.getByRole('alert').filter({ hasText: 'changed on disk' }).waitFor();
    assert.equal(await button('Retry').count(), 0);
    assert.equal(await field('Radius').inputValue(), '19');
    assert.equal((await read())[0].radius, 36);
    await page.keyboard.press('Control+s');
    await page.getByLabel('File name').waitFor();
});

test('mixed selection explains constraints and preserves token links through undo and reopen', async (t) => {
    const { page, row, field, read, edit } = await openDesign(t);
    await row('Badge').click({ modifiers: ['Shift'] });
    const explanation = page.getByText('Unavailable properties', { exact: true });
    await explanation.click();
    await page.getByText(/Badge.*proportions/).waitFor();
    await page.getByText(/Badge.*ellipse/).waitFor();
    assert.equal(await field('Radius').count(), 0);
    assert.equal(await field('W').count(), 0);
    await edit('Opacity', 72);
    await row('Card').click();
    await row('Panel').click({ modifiers: ['Shift'] });
    assert.equal(await explanation.count(), 0);
    assert.equal(await field('Radius').getAttribute('placeholder'), 'Mixed');

    async function saved(): Promise<void> {
        await page.waitForResponse(
            (response) => response.url().endsWith('/local/save') && response.ok(),
        );
    }

    await Promise.all([saved(), edit('Radius', 13)]);
    await Promise.all([saved(), page.keyboard.press('Control+z')]);
    const original = await read();
    assert.equal(original[0].metricLinks?.radius, 'radius-card');
    assert.equal(original[0].radius, 8);
    assert.equal(original[2].radius, 21);
    await Promise.all([saved(), page.keyboard.press('Control+Shift+z')]);
    await page.reload();
    await row('Card').click();
    assert.equal(await field('Radius').inputValue(), '13');
    const nodes = await read();
    assert.equal(nodes[2].radius, 13);
    assert.equal(nodes[2].responsive?.mobile?.h, 100);
    assert.equal(nodes[1].parent, nodes[0].id);
    assert.equal(nodes[4].radius, 30);
    assert.equal(nodes[0].opacity, 72);
    assert.equal(nodes[3].opacity, 72);
});
