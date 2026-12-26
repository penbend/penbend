import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createDocument } from '../../src/core/document.ts';
import { add, setViewport } from '../../src/core/model.ts';
import { connections } from '../../src/server/connections.ts';
import { createLibrary } from '../../src/server/library.ts';
import { command } from '../../src/server/projectCommand.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from '../support/browser.ts';

import type { CompiledPreview } from '../../src/frameworks/shared/vite.ts';
import type { Locator, Page } from 'playwright-core';

interface Workspace {
    page: Page;
    frame: (index: number) => Locator;
    button: (name: string) => Locator;
    builds: string[];
    source: string;
    css: string;
    child: string;
    code: string;
    stamp: (text: string) => string;
    sourcePath: string;
}

async function workspace(
    t: TestContext,
    framework: string,
    draft?: 'button' | 'heading',
): Promise<Workspace> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-sources-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const root = join(dir, 'Demo');
    const react = framework === 'React';
    const ext = react ? 'jsx' : 'vue';
    const project = react ? 'examples/react/studio' : 'examples/vue/atlas';
    await fs.cp(project, root, {
        recursive: true,
        filter: (path) => ! ['node_modules', 'dist'].includes(basename(path)),
    });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const sourcePath = 'src/components/Message.' + ext;
    const source = join(root, sourcePath);
    const child = join(root, 'src/Stamp.' + ext);
    const css = join(root, 'src/message.css');

    function stamp(text: string): string {
        return react
            ? 'export default function Stamp(){return <small>' + text + '</small>}'
            : '<template><small>' + text + '</small></template>';
    }

    const imports = 'import Stamp from \'../Stamp.' + ext + '\'; import \'../message.css\';';
    const caption = react ? '{caption}' : '{{ caption }}';
    const action = draft === 'button' ? '<button id="save">Save</button>' : '';
    const body =
        '<main><h1>Welcome</h1>' +
        action +
        '<p>First</p><Stamp /><aside>' +
        caption +
        '</aside></main>';
    const code = react
        ? imports + 'export default function Message({caption = "Default"}){return ' + body + '}'
        : '<script setup>' +
          imports +
          'defineProps({caption: String})</script><template>' +
          body +
          '</template>';
    await fs.writeFile(source, code);
    await fs.writeFile(css, 'h1 {color: red}');
    await fs.writeFile(child, stamp('Early'));
    await fs.writeFile(
        join(root, 'src/Other.' + ext),
        react
            ? 'export default function Other(){return <footer>Independent</footer>}'
            : '<template><footer>Independent</footer></template>',
    );
    const folders = await connections(dir, [{ dir: root, writable: true }], dir, dir);
    const [{ id, config }] = folders.projects;
    const doc = createDocument();
    const canvas = doc.canvases[0].page;
    const message = add(canvas, 'vue', 0, 0);
    message.name = 'Message';
    message.source = {
        vite: id,
        path: 'Demo/' + sourcePath,
        values: { caption: 'Instance caption' },
    };

    if (draft) {
        const styleButton = draft === 'button';
        const preview = (await command(
            { action: 'preview', id, path: sourcePath },
            config,
        )) as Pick<CompiledPreview, 'entry'> & { error?: string };
        assert.ok(preview.entry, preview.error);
        const tag = styleButton ? 'button' : 'h1';
        const target = preview.entry.elements.find((site) => site.name === tag)!;
        message.source.nested = {
            [target.id]: styleButton ? { color: '#ff0000' } : { $text: 'Hello' },
        };
    } else {
        setViewport(canvas, message.id, 'all');
        const other = add(canvas, 'vue', 20, 1200);
        other.name = 'Other';
        other.source = { vite: id, path: 'Demo/src/Other.' + ext, values: {} };
        const instance = add(canvas, 'vue', 580, 1200);
        instance.name = 'Stamp';
        instance.source = { vite: id, path: 'Demo/src/Stamp.' + ext, values: {} };
    }

    const library = createLibrary(dir);
    await library.save('Demo.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const host = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
    t.after(() => host.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(18000);

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true }).first();
    }

    function frame(index: number): Locator {
        return page.locator('.world iframe').nth(index).contentFrame().locator('#preview');
    }

    const builds: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('/vite-preview')) {
            builds.push(request.postDataJSON().path);
        }
    });
    await page.goto(host.url + '#file=Demo.penbend');
    await frame(0)
        .getByText(draft === 'heading' ? 'Hello' : 'Welcome')
        .waitFor();
    await page.locator('.layer-tree').getByText('Message', { exact: true }).first().click();

    return { page, frame, button, builds, source, css, child, code, stamp, sourcePath };
}

for (const framework of ['Vue', 'React']) {
    test(framework + ' blocks a style draft when Save is replaced by Delete', async (t) => {
        const { page, frame, button, source, code } = await workspace(t, framework, 'button');
        const save = frame(0).locator('button#save');

        function color(): Promise<string> {
            return save.evaluate((node) => getComputedStyle(node).color);
        }

        assert.equal(await color(), 'rgb(255, 0, 0)');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const project = page.locator('dialog.project-changes');
        await project.locator('iframe').first().waitFor();
        const replacement = code.replace('id="save">Save', 'id="delete">Delete');
        await fs.writeFile(source, replacement);
        const latest = project.getByRole('button', { name: 'Review latest source' });
        await latest.click();
        const dialog = page.locator('dialog.review');
        await dialog.locator('p.error, .updated-preview iframe').first().waitFor();
        assert.equal(await dialog.getByRole('button', { name: /^Apply/ }).count(), 0);
        assert.match(await dialog.locator('p.error').innerText(), /Save.*changed on disk/);
        assert.equal(await dialog.locator('.updated-preview').count(), 0);
        await button('Download proposal').waitFor();
        await button('Close').click();
        assert.equal(await color(), 'rgb(255, 0, 0)');
        assert.equal(await fs.readFile(source, 'utf8'), replacement);

        // When Save returns at another position, follow it and leave Delete alone.
        const restored = replacement.replace('<p>First</p>', '<button id="save">Save</button>');
        await fs.writeFile(source, restored);
        await button('Review latest source').click();
        const visual = dialog.frameLocator('.updated-preview iframe');
        await visual.locator('#save[style]').waitFor();
        assert.equal(await visual.locator('#delete[style]').count(), 0);
        await dialog.getByRole('button', { name: /^Apply 1 change/ }).click();
        await dialog.waitFor({ state: 'detached' });
        const saved = await fs.readFile(source, 'utf8');
        assert.ok(saved.includes('<button id="delete">Delete</button>'));
        assert.match(saved, /<button id="save" [^>]*#ff0000[^>]*>Save/);
    });

    test(
        framework +
            ' follows shared source and CSS across linked widths and recovers from build errors',
        async (t) => {
            const { page, frame, builds, child, css, stamp } = await workspace(t, framework);
            const other = await frame(3).getByText('Independent').elementHandle();

            function layout(): Promise<string> {
                return page.locator('.world').evaluate((element) => element.style.transform);
            }

            const before = await layout();
            await frame(4).getByText('Early').waitFor();
            await fs.writeFile(child, stamp('Later'));
            await fs.writeFile(child, stamp('Latest'));

            for (const index of [0, 1, 2]) {
                await frame(index).getByText('Latest').waitFor();
            }

            await frame(4).getByText('Latest').waitFor();
            await fs.writeFile(css, 'h1 {color: rgb(1,2,3) !important}');
            await page.waitForResponse(
                (response) => response.url().endsWith('/vite-preview') && response.ok(),
            );

            function color(): Promise<string> {
                return frame(0)
                    .locator('h1')
                    .evaluate((heading) => getComputedStyle(heading).color)
                    .catch(() => 'The page changed.');
            }

            for (let tries = 0; tries < 100 && (await color()) !== 'rgb(1, 2, 3)'; tries++) {
                await page.waitForTimeout(100);
            }

            assert.equal(await color(), 'rgb(1, 2, 3)');
            await fs.writeFile(child, '<broken');
            await page.getByText(/Build failed. Showing/).waitFor();
            await frame(1).getByText('Latest').waitFor();
            await fs.writeFile(child, stamp('Repaired'));
            await frame(2).getByText('Repaired').waitFor();
            await frame(4).getByText('Repaired').waitFor();
            await frame(2).getByText('Instance caption').waitFor();
            assert.equal(await layout(), before);
            assert.equal(await other.evaluate((el) => el.isConnected), true);
            assert.equal(builds.filter((path) => path.includes('Other.')).length, 1);

            // Disconnect while visible. Subsequent scans must stop until a new connection is active.
            await page.getByRole('button', { name: 'Project menu' }).click();
            await page.getByRole('menuitem', { name: 'Project library' }).click();
            await page.getByRole('button', { name: 'Clear', exact: true }).click();
            await page.locator('.world iframe').first().waitFor({ state: 'detached' });
            let polls = 0;
            page.on('request', (request) => {
                if (request.url().endsWith('/vite-status')) {
                    polls++;
                }
            });
            await fs.writeFile(child, stamp('Reconnected'));
            await page.waitForTimeout(1700);
            assert.equal(polls, 0);
            await page.getByRole('button', { name: 'Local Vite', exact: true }).first().click();
            await page.getByRole('button', { name: 'Run & insert' }).first().click();
            await frame(0).getByText('Reconnected').waitFor();
            await fs.writeFile(child, stamp('Connected again'));
            await frame(0).getByText('Connected again').waitFor();
        },
    );

    test(
        framework +
            ' preserves a draft, cancels and regenerates a review against the latest source',
        async (t) => {
            const { page, frame, button, builds, source, sourcePath, code } = await workspace(
                t,
                framework,
                'heading',
            );
            const dialog = page.locator('dialog.review');
            const apply = button('Apply 1 change to ' + sourcePath.split('/').pop());
            const review = button('Review latest source');

            function edit(replacement: string): Promise<void> {
                return fs.writeFile(source, replacement);
            }

            function disk(): Promise<string> {
                return fs.readFile(source, 'utf8');
            }

            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review(?: \d+)?$/ })
                .click();
            const project = page.locator('dialog.project-changes');
            await project.locator('iframe').first().waitFor();
            await edit(code.replace('Welcome', 'Their title'));
            await project.getByRole('button', { name: 'Review latest source' }).click();
            await project.waitFor({ state: 'detached' });
            await dialog
                .locator('p.error')
                .filter({ hasText: /h1.*changed on disk/ })
                .waitFor();
            assert.equal(await apply.count(), 0);
            await button('Download proposal').waitFor();
            await button('Close').click();
            await frame(0).getByText('Hello').waitFor();
            assert.equal(await disk(), code.replace('Welcome', 'Their title'));
            await edit(code.replace('<h1>Welcome</h1>', ''));
            await review.click();
            await dialog
                .locator('p.error')
                .filter({ hasText: /h1.*removed/ })
                .waitFor();
            assert.equal(await apply.count(), 0);
            await button('Close').click();
            const latest = code.replace('First', 'Second');
            await edit(latest);
            await review.click();
            const visual = dialog.frameLocator('iframe');
            await visual.getByText('Second').waitFor();
            await visual.getByText('Hello').waitFor();
            await dialog.locator('.diff .added').filter({ hasText: /Hello/ }).waitFor();
            assert.equal(await disk(), latest);

            if (process.env.SHOTS) {
                await page.screenshot({
                    path: join(process.env.SHOTS, framework + '-reconciliation.png'),
                });
            }

            const final = code.replace('First', 'Third');
            await edit(final);
            await dialog.getByText(/Source changed again/).waitFor();
            assert.equal(await apply.count(), 0);
            await button('Preview on latest source').click();
            await visual.getByText('Third').waitFor();
            await apply.click();
            await dialog.waitFor({ state: 'detached' });
            assert.equal(await disk(), final.replace('Welcome', 'Hello'));
            const count = builds.length;

            for (let tick = 0; tick < 2; tick++) {
                await page.waitForResponse((response) => response.url().endsWith('/vite-status'));
            }

            assert.equal(builds.length, count);
            assert.equal(await review.count(), 0);
        },
    );
}
