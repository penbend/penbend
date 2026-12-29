import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);

test('the installed CLI opens the example project', { timeout: 60000 }, async (t) => {
    const cli = spawn('node_modules/.bin/penbend', ['--files', 'designs', '--port', '0'], {
        stdio: ['ignore', 'pipe', 'inherit'],
        timeout: 60000,
    });

    t.after(() => cli.kill());

    for await (const line of createInterface({ input: cli.stdout })) {
        const [, address] = /^Penbend \S+ · (\S+)$/.exec(line) ?? [];

        if (address) {
            const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
            t.after(() => browser.close());
            const page = await browser.newPage();
            await page.goto(address);
            await page
                .getByRole('button', { name: /^(?:Try the example project|Explore Atlas)$/ })
                .click();
            // The example is in a folder with packages here.
            await page.frameLocator('iframe').first().getByText('Studio day').waitFor();

            return;
        }
    }

    assert.fail('Penbend exited before announcing a URL.');
});

test('the embedded editor renders packaged examples without a project server', async (t) => {
    const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
    t.after(() => server.close());

    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());

    async function openFolder(folder, source) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        page.setDefaultTimeout(15000);
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByRole('button', { name: 'Canvas 1' }).click();
        await page.getByRole('button', { name: 'Project menu' }).click();
        await page.getByText('Project library', { exact: true }).first().click();
        const project = resolve('node_modules/penbend/examples', folder);
        await page.locator('input[webkitdirectory]').setInputFiles(project);
        const run = page.getByRole('button', { name: 'Run & insert' });
        await page
            .locator('.row')
            .filter({ has: page.getByText(source, { exact: true }) })
            .filter({ has: run })
            .locator(run)
            .click();

        return page.frameLocator('iframe').first();
    }

    await t.test('Vue page with nested components', async () => {
        const frame = await openFolder('vue/weekend', 'weekend/components/Itinerary.vue');

        await frame.getByText('A weekend away').waitFor();
        await frame.getByText('Lisbon').waitFor();
    });

    await t.test('browser-only React folder with TSX children', async () => {
        const frame = await openFolder('react/studio', 'studio/src/components/Overview.jsx');

        await frame.getByText('Type in motion').waitFor();
        await frame.getByText('Reserve a seat ↗').waitFor();
    });
});
