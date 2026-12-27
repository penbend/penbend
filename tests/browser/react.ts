import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';

import type { Locator } from 'playwright-core';

test('connect a React project, edit an instance, save and reopen the preview', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-onboarding-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const project = join(dir, 'Studio');
    await fs.cp('examples/react/studio', project, {
        recursive: true,
        filter: (path) => ! ['node_modules', 'dist'].includes(basename(path)),
    });
    await fs.symlink(resolve('node_modules'), join(project, 'node_modules'), 'dir');
    const component = join(project, 'src/Notice.tsx');
    const code = await fs.readFile(component, 'utf8');
    const folders = await connections(dir, [], dir, dir);
    const server = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.setDefaultTimeout(15000);

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    async function shot(name: string): Promise<void> {
        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
        }
    }

    try {
        await page.goto(server.url);
        await button('Connect folder').click();
        await page.getByPlaceholder('~/Code/my-app').fill(project);
        await button('Trust and connect').click();
        await button('Add Notice to canvas').waitFor();
        await shot('connected');
        await button('Add Notice to canvas').click();
        const card = page
            .frameLocator('iframe')
            .first()
            .locator('#preview')
            .locator('article')
            .first();
        await card.getByText('Upcoming events').waitFor();
        assert.equal(
            await card.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgb(228, 223, 255)',
        );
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
        await page
            .frameLocator('iframe')
            .last()
            .locator('#preview')
            .getByText('Type in motion')
            .waitFor();
        assert.equal(await fs.readFile(component, 'utf8'), code);
        await page.goto(server.url);
        await page.reload();
        await button('Explore Atlas').click();
        await page
            .frameLocator('iframe')
            .first()
            .locator('#preview')
            .getByText('Studio day')
            .waitFor();
    } catch (e) {
        console.log((await page.locator('body').innerText()).slice(0, 1300));
        await shot('react-failure');
        throw e;
    }
});

test('React canvas edits reach the JSX page only after review and confirmation', (t) =>
    editNestedTitle(t, { compiler: false }));

test('React Compiler keeps the canvas, undo, redo, review and patch in sync without writes', (t) =>
    editNestedTitle(t, { compiler: true }));

async function editNestedTitle(t: TestContext, { compiler }: { compiler: boolean }): Promise<void> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-jsx-editor-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const project = join(dir, 'Studio');
    await fs.cp('examples/react/studio', project, {
        recursive: true,
        filter: (path) => ! ['node_modules', 'dist'].includes(basename(path)),
    });
    await fs.symlink(resolve('node_modules'), join(project, 'node_modules'), 'dir');
    const file = join(project, 'src/components/Overview.jsx');
    const original = await fs.readFile(file, 'utf8');
    const config = join(project, 'vite.config.ts');

    if (compiler) {
        await fs.writeFile(
            config,
            `
            import babel from '@rolldown/plugin-babel';
            import react, { reactCompilerPreset } from '@vitejs/plugin-react';
            export default {
                plugins: [
                    react(),
                    babel({ presets: [reactCompilerPreset()] }),
                    {
                        name: 'verify-compiled-page',
                        enforce: 'post',
                        transform(code, id) {
                            if (id.endsWith('/Overview.jsx') && !code.includes('react/compiler-runtime')) {
                                throw new Error('Expected the React Compiler to process Overview');
                            }
                        },
                    },
                ],
            };
        `,
        );
    }

    const originalConfig = await fs.readFile(config, 'utf8');
    const folders = await connections(dir, [{ dir: project, writable: ! compiler }], dir, dir);
    const server = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    async function shot(name: string): Promise<void> {
        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
        }
    }

    try {
        await page.goto(server.url);
        await button('Browse components').click();
        await button('Add Overview to canvas').click();
        const card = page
            .frameLocator('iframe')
            .first()
            .locator('#preview')
            .locator('article')
            .first();
        const text = card.getByText('Type in motion');
        await text.waitFor();
        const originalCard = await card.elementHandle();
        const box = await boxOf(text);
        await page.keyboard.down('Control');
        await page.mouse.click(box.x + 8, box.y + 5);
        await page.keyboard.up('Control');
        const title = page.getByLabel('title', { exact: true });
        await title.fill('Design workshop');
        await title.blur();
        await card.getByText('Design workshop').waitFor();
        await page.keyboard.press('Control+z');
        await card.getByText('Type in motion').waitFor();
        await page.keyboard.press('Control+Shift+z');
        await card.getByText('Design workshop').waitFor();
        assert.ok(await originalCard.evaluate((el) => el.isConnected));
        await page
            .frameLocator('iframe')
            .first()
            .locator('#preview')
            .getByText('Colour studies')
            .waitFor();
        await shot('react-page');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('.project-changes');
        await review
            .frameLocator('iframe')
            .first()
            .locator('#preview')
            .getByText('Design workshop')
            .waitFor();
        await shot('react-review');
        await button('Show patch').click();
        const patch = await review.locator('pre').innerText();
        assert.match(patch, /^-.*title="Type in motion"/m);
        assert.match(patch, /^\+.*title="Design workshop"/m);
        assert.equal(await fs.readFile(file, 'utf8'), original);
        assert.equal(await fs.readFile(config, 'utf8'), originalConfig);

        if (compiler) {
            assert.equal(
                await page
                    .locator('dialog.project-changes')
                    .getByRole('button', { name: /^Apply \d+ changes? to [^/]+\.(?:vue|tsx|jsx)$/ })
                    .count(),
                0,
            );

            return;
        }

        await button('Show preview').click();
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to [^/]+\.(?:vue|tsx|jsx)$/ })
            .click();
        assert.equal(await fs.readFile(file, 'utf8'), original);
        await button('Confirm update').click();
        await button('Confirm update').waitFor({ state: 'detached' });
        await page.locator('.project-changes').waitFor({ state: 'detached' });
        assert.equal(
            await fs.readFile(file, 'utf8'),
            original.replace('Type in motion', 'Design workshop'),
        );
    } catch (e) {
        console.log((await page.locator('body').innerText()).slice(-1200));
        await shot('react-apply-failure');
        throw e;
    }
}

test('browser-only React folder import renders TSX children in a sandbox without running Vite', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-react-folder-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const project = join(dir, 'Studio');
    await fs.cp('examples/react/studio/src', join(project, 'src'), { recursive: true });
    await fs.writeFile(join(project, 'vite.config.ts'), 'throw Error("do not run")');
    const server = await launch({ builder, dir, dist: 'dist', port: 0, projects: [] });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(7500);
    page.on('pageerror', (err) => console.log(err.message));

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    try {
        await page.goto(server.url);
        await button('New file').click();
        await button('Project menu').click();
        await page.getByText('Project library', { exact: true }).first().click();
        await page.locator('input[webkitdirectory]').setInputFiles(project);
        await page.getByText('Studio/src/components/Overview.jsx', { exact: true }).waitFor();
        const row = page.locator('.library-rows > .row').filter({ hasText: 'Overview.jsx' });
        await row.getByRole('button', { name: 'Run & insert' }).click();
        const frame = page.frameLocator('iframe').first().locator('#preview');
        await frame.getByText('Type in motion').waitFor();
        await frame.getByText('Reserve a seat ↗').waitFor();
    } catch (e) {
        console.log((await page.locator('body').innerText()).slice(-1100));
        throw e;
    }
});
