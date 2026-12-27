import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';
import { fakeFolderWindow } from '../support/folderWindow.ts';

import type { BrowserContextOptions, Locator, Page } from 'playwright-core';

const examples = {
    vue: {
        file: 'src/Note.vue',
        code: '<template><p>Read this</p></template>',
        plugin: '@vitejs/plugin-vue',
    },
    react: {
        file: 'src/Note.jsx',
        code: 'export default function Note() { return <p>Read this</p> }',
        plugin: '@vitejs/plugin-react',
    },
};

interface Start {
    page: Page;
    shop: string;
    button: (name: string) => Locator;
}

// Open Penbend as a person who has no project and no design.
async function firstStart(
    t: TestContext,
    framework: 'vue' | 'react' = 'vue',
    options: BrowserContextOptions = {},
): Promise<Start> {
    const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'penbend-first-')));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const { file, code, plugin } = examples[framework];
    const shop = join(dir, 'shop');
    const designs = join(dir, 'designs');
    await fs.mkdir(join(shop, 'src'), { recursive: true });
    await fs.mkdir(designs);
    await fs.writeFile(join(shop, 'package.json'), `{ "dependencies": { "${framework}": "*" } }`);
    await fs.writeFile(
        join(shop, 'vite.config.js'),
        `import plugin from '${plugin}'; export default { plugins: [plugin()] };`,
    );
    await fs.writeFile(join(shop, file), code);
    await fs.symlink(resolve('node_modules'), join(shop, 'node_modules'), 'dir');
    const folders = await connections(designs, [], dir, dir);
    t.after(() => folders.cleanup());
    const server = await launch({
        builder,
        dir: designs,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
        home: dir,
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, ...options });
    await page.goto(server.url);

    return {
        page,
        shop,
        button: (name) => page.getByRole('button', { name, exact: true }),
    };
}

for (const framework of ['vue', 'react'] as const) {
    test(`the first start connects a ${framework} project, and a change goes into its code`, async (t) => {
        const { page, shop, button } = await firstStart(t, framework);
        const { file, code } = examples[framework];
        // The button opens the folder window, because the field is empty.
        const systemPath = process.env.PATH;
        t.after(() => {
            process.env.PATH = systemPath;
        });
        process.env.PATH = await fakeFolderWindow(dirname(shop), shop);
        await button('Connect your project').click();
        await button('Add Note to canvas').waitFor();
        process.env.PATH = systemPath;

        await button('Add Note to canvas').click();
        const text = page.frameLocator('.world iframe').first().getByText('Read this');
        await text.waitFor();
        await page.locator('.layer-tree').getByText('p', { exact: true }).click();
        const size = page.getByLabel('Font size', { exact: true });
        await size.fill('31');
        await size.press('Enter');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: /^Apply 1 change/ }).click();
        await button('Confirm update').click();
        await review.waitFor({ state: 'hidden' });
        const saved = await fs.readFile(join(shop, file), 'utf8');
        assert.notEqual(saved, code);
        assert.match(saved, /31/);

        // The person has a project now, so the next start does not ask again.
        await page.goto(new URL(page.url()).origin);
        await page.reload();
        await button('Browse components').waitFor();
        assert.equal(await button('Connect your project').count(), 0);
    });
}

test('the first start can open the example, an empty design or a typed path', async (t) => {
    const { page, shop, button } = await firstStart(t);

    async function restart(): Promise<void> {
        await page.goto(new URL(page.url()).origin);
        await page.reload();
    }

    await button('Try the example project').click();
    await page.frameLocator('.world iframe').first().getByText('Studio day').waitFor();

    await restart();
    await button('Start with an empty design').click();
    await page.getByText('Start with a frame').waitFor();

    await restart();
    await button('Type a folder path instead').click();
    const path = page.getByRole('textbox', { name: 'Vue or React project' });
    await path.fill(join(shop, 'missing'));
    await button('Connect your project').click();
    await page.getByText('This folder does not exist.').waitFor();
    await path.fill(shop);
    await button('Connect your project').click();
    await button('Add Note to canvas').waitFor();
});

test('a person who closes the folder window stays on the first screen', async (t) => {
    const { page, shop, button } = await firstStart(t);
    const systemPath = process.env.PATH;
    t.after(() => {
        process.env.PATH = systemPath;
    });
    process.env.PATH = await fakeFolderWindow(dirname(shop));
    await button('Connect your project').click();
    await page.locator('[aria-busy]').waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('alert').count(), 0);

    // A folder that is not a project gives the reason, and the same button tries again.
    process.env.PATH = await fakeFolderWindow(dirname(shop), dirname(shop));
    await button('Connect your project').click();
    await page.getByRole('alert').getByText('Vite', { exact: false }).waitFor();
    await button('Connect your project').waitFor();
});

test('the card on the first screen shows what a change does to the code', async (t) => {
    const { page } = await firstStart(t);
    const stage = page.getByRole('region', { name: 'Try it: change a component' });
    const code = stage.locator('.new');
    const radius = stage.getByRole('slider', { name: 'Radius' });

    // The card first shows how it works.
    await code.getByText('bg-moss').waitFor();
    assert.equal(await code.innerText(), '+ <article class="rounded-4xl bg-moss p-6">');
    const hint = stage.getByText('Now you: drag this corner');
    await hint.waitFor();

    const corner = await boxOf(stage.locator('.corner'));
    await page.mouse.move(corner.x + 7, corner.y + 7);
    await page.mouse.down();
    await page.mouse.move(corner.x + 7 + 24, corner.y + 7, { steps: 4 });
    await page.mouse.up();
    assert.equal(await radius.inputValue(), '8');
    assert.equal(await hint.count(), 0);
    await stage.getByRole('slider', { name: 'Padding' }).press('ArrowRight');
    await stage.getByRole('radio', { name: 'peach' }).click();
    assert.equal(await code.innerText(), '+ <article class="rounded-lg bg-peach p-7">');
    assert.deepEqual(await code.locator('.changed').allInnerTexts(), ['bg-peach', 'p-7']);
});

test('the first screen does not move for a person who wants less motion', async (t) => {
    const { page } = await firstStart(t, 'vue', { reducedMotion: 'reduce' });
    await page.locator('.stage .new').getByText('bg-moss').waitFor();
    assert.equal(await page.locator('.stage .pointer').count(), 0);
    const moving = await page.evaluate(
        () => document.querySelector('.trace')!.getAnimations({ subtree: true }).length,
    );
    assert.equal(moving, 0);
});

test('the card stops its own demonstration when a person takes over', async (t) => {
    const { page } = await firstStart(t, 'vue', { reducedMotion: 'no-preference' });
    const pointer = page.locator('.stage .pointer');
    await pointer.waitFor();
    await page.locator('.stage').getByRole('radio', { name: 'peach' }).click();
    await pointer.waitFor({ state: 'detached' });
    const code = page.locator('.stage .new');
    const chosen = await code.innerText();
    assert.match(chosen, /bg-peach/);
    // The demonstration would change the radius and the color in this time.
    await page.waitForTimeout(400);
    assert.equal(await code.innerText(), chosen);
});
