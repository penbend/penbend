// Run the compiled editor with the real engine on a copy of Atlas. Requests stay
// in this process, so no test binds a socket or opens a connected project.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { viteProject } from '../../src/frameworks/shared/project.ts';
import { launch } from '../../src/server/server.ts';
import { type Box, boxOf, openBrowser } from './browser.ts';
import { builder } from './engine.ts';
import { sameTimes, testFolder } from './folder.ts';

import type { EntrySource } from '../../src/frameworks/shared/nested.ts';
import type { FrameLocator, Locator, Page } from 'playwright-core';

export const out = process.env.SHOTS;

if (out) {
    fs.mkdirSync(out, { recursive: true });
}

// The parts of the answers that these tests read.
export interface Answer {
    id: string;
    version: string;
    fingerprint: string;
    entry: EntrySource;
    entries: { path: string }[];
    files: { path: string; code: string }[];
    layers: { id: string; name: string }[];
    pending?: unknown;
    error?: string;
    conflict?: boolean;
    interrupted?: unknown;
}

export interface Studio {
    page: Page;
    btn: (name: string) => Locator;
    shot: (name: string, clip?: Box) => Promise<void>;
    snap: (name: string) => Promise<void>;
    dialog: Locator;
    label: (name: string) => Locator;
    initial: string;
    board: string;
    root: string;
    // The connection of the project, in the private folder of the editor.
    config: string;
    request: (input: object) => Promise<Answer>;
}

export interface ScenarioOptions {
    // More people use the project, so the review only gives a patch.
    shared?: boolean;
    width?: number;
}

export async function pickFont(page: Page, family: string): Promise<void> {
    await page.getByRole('button', { name: 'Font', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search fonts' }).fill(family);
    await page.getByRole('option', { name: family, exact: true }).click();
}

export function scenario(
    name: string,
    verify: (studio: Studio) => Promise<void>,
    { shared, width = 1580 }: ScenarioOptions = {},
): void {
    test(name, async (t) => {
        const temp = await testFolder();
        const root = path.join(temp, 'atlas');
        fs.cpSync('examples/vue/atlas', root, { recursive: true });
        fs.symlinkSync(path.resolve('node_modules'), root + '/node_modules', 'dir');
        const css = root + '/src/style.css';
        const board = root + '/src/components/Board.vue';
        const initial = fs.readFileSync(board, 'utf8');
        fs.writeFileSync(
            css,
            fs
                .readFileSync(css, 'utf8')
                .replace(/--color-lagoon: #[a-f0-9]+;/, '--color-lagoon: #16534d;'),
        );
        // The editor keeps its files outside the project, so its results stay valid.
        const config = path.join(temp, 'editor/vite-local-test.json');
        await sameTimes(root);
        fs.mkdirSync(path.dirname(config), { recursive: true });
        fs.writeFileSync(config, JSON.stringify({ root: fs.realpathSync(root), shared }));

        async function request(input: object): Promise<Answer> {
            return (await builder.build(input, config, root)) as unknown as Answer;
        }

        const { id, name: folder, css: style } = await viteProject(root);
        const server = await launch({
            builder,
            dir: temp,
            dist: 'output/editor',
            port: 0,
            projects: [{ id, name: folder, config, root, css: style }],
        });
        t.after(() => server.close());

        // Match Chrome's host scale to the 2x viewport. With only emulation,
        // out-of-process preview frames can report half their CSS width.
        const scale = process.env.CHROMIUM_PATH ? ['--force-device-scale-factor=2'] : [];
        const browser = await openBrowser(t, scale);
        const page = await browser.newPage({
            viewport: { width, height: width === 1580 ? 970 : 1000 },
            deviceScaleFactor: 2,
        });
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message.slice(0, 200)));
        page.on('response', (response) => {
            if (response.status() === 404) {
                errors.push('Unexpected route ' + response.url());
            }
        });

        function btn(name: string): Locator {
            return page.getByRole('button', { name, exact: true }).first();
        }

        async function shot(name: string, clip?: Box): Promise<void> {
            if (out) {
                await page.screenshot({ path: path.join(out, name + '.png'), clip, caret: 'hide' });
            }
        }

        await page.goto(server.url);
        const dialog = page.locator('dialog.new-files');

        async function snap(name: string): Promise<void> {
            await page.mouse.move(30, 52);

            if (out) {
                await page.waitForTimeout(280);
                const box = await boxOf(dialog);
                await shot(name, box);

                // Detail captures for small screens, relative to the review dialog.
                function detail(
                    file: string,
                    x: number,
                    y: number,
                    width: number,
                    height: number,
                ): Promise<void> {
                    return shot(file, { x: box.x + x, y: box.y + y, width, height });
                }

                if (name === 'compare') {
                    await detail('indigo', 111, 254, 390, 274);
                    await detail('terracotta', 699, 254, 390, 274);
                }

                if (name === 'page') {
                    await detail('pair', 537, 253, 640, 304);
                }

                if (name === 'frame-review') {
                    await detail('props-code', 6, 164, 472, 282);
                }

                if (name === 'inputs') {
                    await detail('slot', 664, 254, 390, 380);
                }
            }
        }

        function label(name: string): Locator {
            return dialog.getByLabel(name, { exact: true });
        }

        await verify({
            page,
            btn,
            shot,
            snap,
            dialog,
            label,
            initial,
            board,
            root,
            config,
            request,
        });
        assert.deepEqual(errors, []);
    });
}

export async function openProjectMenu(page: Page): Promise<Locator> {
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('menu', { name: 'Project menu' });
    await menu.waitFor();

    return menu;
}

export async function componentAction(page: Page, name: string): Promise<void> {
    await page.getByRole('button', { name: 'Component actions', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
}

export async function projectAction(
    page: Page,
    name: string,
    ...steps: (string | undefined)[]
): Promise<void> {
    const menu = await openProjectMenu(page);
    await menu.getByRole('menuitem', { name }).click();

    for (const step of steps) {
        await page.getByRole('button', { name: step, exact: true }).first().click();
    }
}

// Add the first component. It holds the other ones, so it gets the width of a desktop screen.
export async function addBoard(page: Page): Promise<void> {
    await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
    await page.locator('.world iframe').first().waitFor();
    const saved = await page.waitForFunction(() =>
        Object.keys(localStorage).find(
            (name) =>
                name.startsWith('penbend.playground.v1') &&
                localStorage.getItem(name)!.includes('/Board.vue'),
        ),
    );
    await page.evaluate(
        (key) => {
            const design = JSON.parse(localStorage.getItem(key)!);

            for (const layer of design.current.nodes) {
                if (layer.source?.path.endsWith('/Board.vue')) {
                    Object.assign(layer, { w: 1440, h: 960 });
                }
            }

            localStorage.setItem(key, JSON.stringify(design));
        },
        (await saved.jsonValue())!,
    );
    await page.reload();
    await page.locator('.layer-tree').getByText('Board', { exact: true }).first().click();
    await page.locator('.world .site').first().waitFor();
}

export async function drawAt(
    page: Page,
    key: string,
    x: number,
    y: number,
    w: number,
    h: number,
): Promise<void> {
    await page.keyboard.press(key);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + w, y + h, { steps: 5 });
    await page.mouse.up();
}

export const layoutClip = { x: 398, y: 190, width: 780, height: 420 };

export async function gallery(page: Page): Promise<Locator> {
    await drawAt(page, 'f', 440, 250, 692, 288);

    for (const [x, photo] of [
        [484, '0'],
        [696, '9'],
        [908, '6'],
    ] as const) {
        await drawAt(page, 'i', x, 294, 180, 200);
        await page
            .locator('.photo-choice')
            .filter({ has: page.locator('img[src="/photos/' + photo + '.svg"]') })
            .click();
        await page.getByLabel('Radius', { exact: true }).fill('12');
        await page.getByLabel('Radius', { exact: true }).press('Enter');
    }

    await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();

    return page.locator('.world > [data-layer]:not(.board-name) > [data-layer]');
}

export async function pullHandle(
    page: Page,
    handle: string,
    dx: number,
    dy: number,
    index = 0,
): Promise<void> {
    const grip = page.locator('[data-handle="' + handle + '"]').nth(index);
    await grip.waitFor();
    const b = await boxOf(grip);
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
}

export async function editSetting(page: Page, name: string, value: string | number): Promise<void> {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(String(value));
    await input.blur();
}

export async function atlasCanvas({ page }: Studio): Promise<FrameLocator> {
    await addBoard(page);
    await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();

    return page.frameLocator('.world iframe').first();
}

export function labRow(page: Page, name: string): Locator {
    return page.locator('.tree-line .item').filter({ hasText: name }).first();
}

export async function frameNumber(page: Page, label: string, n: string | number): Promise<void> {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(String(n));
    await field.press('Enter');
}

export function frameRoots(page: Page): Locator {
    return page.locator('.world > [data-layer]:not(.board-name)');
}
