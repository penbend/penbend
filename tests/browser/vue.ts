// Run the compiled editor with the real engine on a copy of Atlas. Requests stay
// in this process, so no test binds a socket or opens a connected project.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { type Box, boxOf, createGate, openBrowser } from '../support/browser.ts';

import type { EntrySource } from '../../src/frameworks/shared/nested.ts';
import type { FrameLocator, Locator, Page } from 'playwright-core';

const out = process.env.SHOTS;

if (out) {
    fs.mkdirSync(out, { recursive: true });
}

const entry = JSON.parse(fs.readFileSync('output/editor/manifest.json', 'utf8'))[
    'tests/fixtures/editor.ts'
];
const html = fs
    .readFileSync('index.html', 'utf8')
    .replace('__TOKEN__', 'offline-test')
    .replace(
        '<script type="module" src="/src/editor/local/main.ts"></script>',
        '<link rel="stylesheet" href="/build/' +
            entry.css[0] +
            '"><script type="module" src="/build/' +
            entry.file +
            '"></script>',
    );

const frame = {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Content-Security-Policy': 'sandbox allow-scripts; frame-ancestors \'self\'' },
    body: fs.readFileSync('src/server/frame.html', 'utf8'),
};

// The parts of the answers that these tests read.
interface Answer {
    id: string;
    version: string;
    fingerprint: string;
    entry: EntrySource;
    entries: { path: string }[];
    files: { path: string; code: string }[];
    layers: { id: string; name: string }[];
    pending?: unknown;
    interrupted?: unknown;
}

interface Studio {
    page: Page;
    btn: (name: string) => Locator;
    shot: (name: string, clip?: Box) => Promise<void>;
    snap: (name: string) => Promise<void>;
    dialog: Locator;
    label: (name: string) => Locator;
    initial: string;
    board: string;
    root: string;
    request: (input: object) => Answer;
}

interface ScenarioOptions {
    write?: boolean;
    width?: number;
}

interface Failure {
    status: number;
    stdout: Buffer;
    stderr: Buffer;
}

// The process of an interrupted write ends with this code on purpose.
function stopped(error: unknown): boolean {
    const { status, stderr } = error as Failure;

    if (status !== 79) {
        console.log(stderr.toString().slice(-440));
    }

    return status === 79;
}

async function pickFont(page: Page, family: string): Promise<void> {
    await page.getByRole('button', { name: 'Font', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search fonts' }).fill(family);
    await page.getByRole('option', { name: family, exact: true }).click();
}

function scenario(
    name: string,
    verify: (studio: Studio) => Promise<void>,
    { write = true, width = 1580 }: ScenarioOptions = {},
): void {
    test(name, async (t) => {
        const temp = fs.mkdtempSync(path.join(tmpdir(), 'vue-browser-'));
        t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
        const root = path.join(temp, 'atlas');
        fs.cpSync('examples/vue/atlas', root, { recursive: true });
        fs.symlinkSync(path.resolve('node_modules'), root + '/node_modules', 'dir');
        const css = root + '/src/style.css';
        const board = root + '/src/pages/Board.vue';
        const initial = fs.readFileSync(board, 'utf8');
        fs.writeFileSync(
            css,
            fs
                .readFileSync(css, 'utf8')
                .replace(/--color-lagoon: #[a-f0-9]+;/, '--color-lagoon: #16534d;'),
        );
        fs.writeFileSync(
            root + '/connection.json',
            JSON.stringify({ root: fs.realpathSync(root), write }),
        );

        function request(input: object): Answer {
            const output = execFileSync(
                process.execPath,
                ['src/server/vite-command.ts', root + '/connection.json'],
                { input: JSON.stringify(input), maxBuffer: 20e6 },
            ).toString();

            return JSON.parse(output.split('CANVAS_RESULT ').at(-1)!);
        }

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
        page.setDefaultTimeout(12000);
        await page.route('**/*', async (r) => {
            const u = new URL(r.request().url());
            const p = u.pathname;

            if (u.hostname !== 'localhost') {
                return r.abort();
            }

            if (u.searchParams.has('penbend-frame')) {
                return r.fulfill(frame);
            }

            if (p === '/') {
                return r.fulfill({ contentType: 'text/html', body: html });
            }

            if (p === '/favicon.svg') {
                return r.fulfill({ path: 'public/favicon.svg' });
            }

            if (/^\/photos\/\d+\.svg$/.test(p)) {
                return r.fulfill({ path: 'public' + p });
            }

            if (/^\/build\/assets\/[\w.-]+\.(js|css)$/.test(p)) {
                return r.fulfill({ path: 'output/editor' + p.slice(6) });
            }

            if (p === '/vite-project') {
                return r.fulfill({ json: request({ action: 'index' }) });
            }

            if (
                [
                    '/vite-preview',
                    '/vite-status',
                    '/vite-review',
                    '/vite-apply',
                    '/vite-theme',
                    '/vite-plan',
                    '/vite-changes',
                    '/vite-recover',
                    '/vite-batch',
                    '/vite-restore',
                    '/vite-targets',
                    '/vite-inputs',
                    '/vite-create',
                    '/vite-impact',
                    '/vite-answer',
                ].includes(p)
            ) {
                try {
                    return r.fulfill({
                        json: request({
                            ...r.request().postDataJSON(),
                            action: p.split('-').at(-1),
                        }),
                    });
                } catch (e) {
                    const { stdout } = e as Failure;
                    const response = JSON.parse(stdout.toString().split('CANVAS_RESULT ').at(-1)!);

                    return r.fulfill({ status: response.conflict ? 409 : 422, json: response });
                }
            }

            errors.push('Unexpected route ' + p);

            return r.abort();
        });

        function btn(name: string): Locator {
            return page.getByRole('button', { name, exact: true }).first();
        }

        async function shot(name: string, clip?: Box): Promise<void> {
            if (out) {
                await page.screenshot({ path: path.join(out, name + '.png'), clip, caret: 'hide' });
            }
        }

        await page.goto('http://localhost/');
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

        await verify({ page, btn, shot, snap, dialog, label, initial, board, root, request });
        assert.deepEqual(errors, []);
    });
}

async function openProjectMenu(page: Page): Promise<Locator> {
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('menu', { name: 'Project menu' });
    await menu.waitFor();

    return menu;
}

async function componentAction(page: Page, name: string): Promise<void> {
    await page.getByRole('button', { name: 'Component actions', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
}

async function projectAction(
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

scenario(
    'project menu and inspector controls stay with their respective panels',
    async ({ page, btn }) => {
        const trigger = btn('Project menu');
        const menu = page.getByRole('menu', { name: 'Project menu' });
        await trigger.focus();
        await page.keyboard.press('ArrowDown');
        await menu.waitFor();
        assert.equal(await page.locator(':focus').innerText(), 'Back to files');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.locator(':focus').innerText(), 'Project library');
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
        assert.equal(await page.locator('aside.left .project-actions').count(), 0);
        await openProjectMenu(page);
        await page.mouse.click(700, 500);
        await menu.waitFor({ state: 'hidden' });
        const hide = page
            .locator('aside.right header')
            .getByRole('button', { name: 'Collapse inspector' });
        await hide.click();
        const reopen = btn('Open inspector');
        const box = await boxOf(reopen);
        assert.ok(box.x > page.viewportSize()!.width - 65 && box.y < 25);
        await reopen.click();
        await hide.waitFor();
        await page.setViewportSize({ width: 720, height: 790 });
        await reopen.waitFor();
        assert.ok(await page.locator('aside.left').isVisible());
        await reopen.click();
        assert.equal(await page.locator('aside.left').count(), 0);
        await hide.click();
        await btn('Open Design panel').click();
        await openProjectMenu(page);
        await page.keyboard.press('Escape');
        await reopen.click();
        await hide.waitFor();
        assert.equal(await page.locator('aside.left').count(), 0);
    },
);

interface PairReview {
    reviewPage: FrameLocator;
    dest: string;
    child: string;
}

async function reviewPair({ page, btn, snap, dialog, label, root }: Studio): Promise<PairReview> {
    await projectAction(page, 'New Vue files');
    await label('Page name').fill('Board');
    await dialog.getByText('already exists', { exact: false }).waitFor();
    assert.equal(await btn('Build & review').isDisabled(), true);
    await label('Page name').fill('EveningGuide');
    await label('Component name').fill('StudioNote');
    await label('Page heading').fill('After hours');
    await label('Title').fill('Open studio');
    await label('Description').fill(
        'Prints, small editions and work in progress. Drop in from 18:30.',
    );
    await label('Fill').fill('#854633');
    await label('Existing component').selectOption('src/components/SessionCard.vue');
    await snap('setup');
    await btn('Close new files').click();
    await page.reload();
    await projectAction(page, 'New Vue files');
    assert.equal(await label('Title').inputValue(), 'Open studio');
    assert.equal(await label('Page name').inputValue(), 'EveningGuide');
    await btn('Build & review').click();
    const reviewPage = dialog.frameLocator('iframe[title="Page preview"]');
    await reviewPage.getByText('After hours', { exact: true }).waitFor();
    await reviewPage.getByText('Open studio', { exact: true }).waitFor();
    await reviewPage.getByText('Type in motion', { exact: true }).waitFor();
    const dest = root + '/src/pages/EveningGuide.vue';
    const child = root + '/src/components/StudioNote.vue';
    assert.ok(! fs.existsSync(dest) && ! fs.existsSync(child));

    return { reviewPage, dest, child };
}

interface SharedDraft {
    dialog: Locator;
    frame: FrameLocator;
    pg: FrameLocator;
    rad: () => Promise<string>;
    away: () => Promise<void>;
}

async function sharedDraft({ page, btn }: Studio): Promise<SharedDraft> {
    await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
    await page.locator('.text-hit').first().waitFor();
    const frame = page.frameLocator('iframe').first();
    const panels = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

    async function choose(): Promise<void> {
        return panels.first().click();
    }

    const copy = page.locator('button.duplicate');

    function away(): Promise<void> {
        return page.mouse.move(302, 32);
    }

    await choose();
    await btn('Structure').click();
    await copy.click();
    await panels.nth(2).waitFor();
    const titleEdit = page
        .locator('.right label.prop')
        .filter({ hasText: 'title' })
        .locator('input')
        .first();
    await titleEdit.fill('Shape lab');
    await titleEdit.blur();
    await frame.getByText('Shape lab').waitFor();
    await choose();
    await componentAction(page, 'Open SessionCard.vue');
    await page.locator('.left .item').filter({ hasText: 'article' }).first().click();
    await componentAction(page, 'Edit inline CSS');
    const radius = page.getByLabel('Radius', { exact: true });
    await radius.fill('58');
    await radius.press('Enter');

    await projectAction(page, 'Project changes');
    const dialog = page.locator('dialog.project-changes');
    const pg = dialog.frameLocator('iframe[title="src/pages/Board.vue"]');
    await pg.getByText('Shape lab', { exact: true }).waitFor();

    async function rad(): Promise<string> {
        return pg
            .locator('article')
            .filter({ hasText: 'Shape lab' })
            .evaluate((n) => getComputedStyle(n).borderTopLeftRadius);
    }

    assert.equal(await rad(), '58px');
    await away();
    await page.waitForTimeout(300);

    return { dialog, frame, pg, rad, away };
}

scenario('create a pair, edit a prop in its usage and apply', async (context) => {
    const { page, btn, shot, snap, dialog, initial, board } = context;
    const { reviewPage, dest, child } = await reviewPair(context);
    await page.waitForFunction(
        () => ! document.querySelector<HTMLButtonElement>('.new-files footer .primary')?.disabled,
        undefined,
        { timeout: 2500 },
    );
    await snap('page');
    await btn('390').click();
    await reviewPage.getByText('Open studio', { exact: true }).waitFor();
    await snap('phone');
    await btn('StudioNote.vue').click();
    await snap('note');
    await btn('Create 2 files').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    assert.match(fs.readFileSync(dest, 'utf8'), /StudioNote.vue/);
    assert.match(fs.readFileSync(child, 'utf8'), /Open studio/);
    const pg = page.frameLocator('.world iframe').first();
    await pg.getByText('After hours', { exact: true }).waitFor();
    await pg.getByText('Open studio', { exact: true }).waitFor();
    await page
        .frameLocator('.world iframe')
        .last()
        .getByText('Open studio', { exact: true })
        .waitFor();
    await shot('canvas');
    await page.locator('.left .item').filter({ hasText: 'StudioNote' }).first().click();
    const field = page
        .locator('.right label.prop')
        .filter({ hasText: 'title' })
        .locator('input')
        .first();
    await field.fill('Studio sale');
    await field.blur();
    await pg.getByText('Studio sale', { exact: true }).waitFor();
    await page
        .locator('aside.right header')
        .getByRole('button', { name: /^Review(?: \d+)?$/ })
        .click();
    await page
        .locator('dialog.project-changes')
        .frameLocator('iframe')
        .getByText('Studio sale', { exact: true })
        .waitFor();
    await btn('Apply 1 change to EveningGuide.vue').click();
    await btn('Confirm update').click();
    await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
    assert.match(fs.readFileSync(dest, 'utf8'), /Studio sale/);
    await projectAction(page, 'Project library');
    await page
        .locator('.library-rows')
        .getByText('atlas/src/pages/EveningGuide.vue', { exact: true })
        .waitFor();
});
scenario(
    'download exactly the reviewed code in read-only mode',
    async (context) => {
        const { page, btn, dialog } = context;
        const { dest, child } = await reviewPair(context);

        await dialog.getByText('Read-only project.', { exact: false }).waitFor();
        assert.equal(await btn('Create 2 files').count(), 0);
        const dl = page.waitForEvent('download');
        await btn('Download file').click();
        const file = await dl;
        assert.equal(file.suggestedFilename(), 'EveningGuide.vue');
        assert.equal(
            fs.readFileSync(await file.path(), 'utf8'),
            await dialog.locator('pre').textContent(),
        );
        assert.ok(! fs.existsSync(dest) && ! fs.existsSync(child));
    },
    { write: false },
);
scenario('extract a frame, keep the drawing and override a named prop', async (context) => {
    const { page, btn, shot, snap, dialog, label, root } = context;
    const left = page.locator('.left');

    async function draw(key: string, x: number, y: number, w: number, h: number): Promise<void> {
        await page.keyboard.press(key);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + w, y + h, { steps: 10 });
        await page.mouse.up();
    }

    async function rename(str: string): Promise<void> {
        const n = page.getByLabel('Layer name');
        await n.fill(str);
        await n.blur();
    }

    async function fill(str: string): Promise<void> {
        const n = page.getByLabel('Custom fill');
        await n.fill(str);
        await n.blur();
    }

    async function text(
        x: number,
        y: number,
        w: number,
        h: number,
        value: string,
        color: string,
        name: string,
    ): Promise<void> {
        await draw('t', x, y, w, h);
        const n = page.locator('.direct-text');
        await n.fill(value);
        await n.blur();
        await rename(name);
        await fill(color);
    }

    await draw('f', 589, 285, 426, 258);
    await rename('Entry badge');
    await fill('#183d39');
    await draw('o', 906, 307, 70, 70);
    await fill('#e2ef8b');
    await text(615, 312, 236, 48, 'STUDIO   /   01', '#e2ef8b', 'Label');
    await text(615, 397, 359, 78, 'Artist pass', '#f9f8ee', 'Pass name');
    await pickFont(page, 'serif');
    const fontSize = page.locator('.right input[inputmode=decimal]').filter({ visible: true });
    const n = await fontSize.evaluateAll((nodes: HTMLOptionElement[]) =>
        nodes.findIndex((n) => n.value === '24'),
    );

    if (n !== -1) {
        await fontSize.nth(n).fill('51');
        await fontSize.nth(n).blur();
    }

    await text(615, 482, 320, 36, '14 June    ·    All sessions', '#f9f8ee', 'Date');
    await left.locator('.item').filter({ hasText: 'Entry badge' }).first().click();
    await page.mouse.move(120, 58);
    await shot('frame');
    await projectAction(page, 'New Vue files');
    assert.equal(await label('Component name').inputValue(), 'EntryBadge');
    await snap('frame-setup');
    await btn('Build & review').click();
    const view = dialog.frameLocator('iframe[title="Component preview"]');
    await view.getByText('Artist pass').waitFor();
    await snap('frame-review');
    await btn('Create 1 file').click();
    await dialog.waitFor({ state: 'hidden' });
    const created = fs.readFileSync(root + '/src/components/EntryBadge.vue', 'utf8');
    assert.match(created, /passName\?: string/);
    const live = page.frameLocator('.world iframe').first();
    await live.getByText('Artist pass').waitFor();
    const prop = page
        .locator('.right label.prop')
        .filter({ hasText: 'passName' })
        .locator('input')
        .first();
    await prop.fill('Speaker pass');
    await prop.blur();
    await live.getByText('Speaker pass').waitFor();
    await page.mouse.move(120, 58);
    await shot('extracted');
    await shot('drawing', { x: 329, y: 311, width: 463, height: 309 });
    await shot('instance', { x: 806, y: 322, width: 466, height: 322 });
    await shot('properties', { x: 1298, y: 305, width: 281, height: 388 });
});
scenario('compare versions after reload and reuse a rejected option', async (context) => {
    const { page, btn, snap, dialog, label, root } = context;
    const { reviewPage, child } = await reviewPair(context);
    await page.waitForFunction(
        () => ! document.querySelector<HTMLButtonElement>('.new-files footer .primary')?.disabled,
        undefined,
        { timeout: 2500 },
    );

    async function save(name: string): Promise<void> {
        await label('Version name').fill(name);
        await btn('Save version').click();
        await dialog.getByText(name + ' saved', { exact: true }).waitFor();
    }

    await save('Terracotta');
    await btn('Edit details').click();
    await label('Page heading').fill('Night programme');
    await label('Title').fill('Gallery walk');
    await label('Description').fill(
        'Follow the lanterns to the print room. Tours leave every half hour.',
    );
    await label('Fill').fill('#3a3975');
    await btn('Build & review').click();
    await reviewPage.getByText('Gallery walk', { exact: true }).waitFor();
    await save('Indigo');
    await btn('Close new files').click();
    await page.reload();
    await projectAction(page, 'New Vue files');
    await btn('Build & review').click();
    await reviewPage.getByText('Gallery walk', { exact: true }).waitFor();
    await label('Compare with').selectOption({ label: 'Terracotta' });
    await btn('Compare').click();
    const pane = dialog.locator('.pair');
    await pane.frameLocator('iframe').last().getByText('Open studio', { exact: true }).waitFor();
    await btn('390').click();
    await pane.frameLocator('iframe').first().getByText('Gallery walk', { exact: true }).waitFor();
    await pane.frameLocator('iframe').last().getByText('Open studio', { exact: true }).waitFor();
    await snap('compare');
    await btn('Review Terracotta').click();
    await reviewPage.getByText('Open studio', { exact: true }).waitFor();
    await btn('Create 2 files').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.match(fs.readFileSync(child, 'utf8'), /Open studio/);
    assert.doesNotMatch(fs.readFileSync(child, 'utf8'), /Gallery walk/);
    await projectAction(page, 'New Vue files');
    await label('Saved versions').selectOption({ label: 'Indigo' });
    await btn('Load copy').click();
    assert.equal(await label('Title').inputValue(), 'Gallery walk');
    assert.equal(await label('Page name').inputValue(), 'EveningGuide2');
    assert.equal(await label('Component name').inputValue(), 'StudioNote2');
    await btn('Build & review').click();
    await reviewPage.getByText('Gallery walk', { exact: true }).waitFor();
    assert.match((await dialog.locator('pre').textContent()) ?? '', /StudioNote2.vue/);
    assert.ok(! fs.existsSync(root + '/src/pages/EveningGuide2.vue'));
});
scenario('supply a required prop and named slot, then type-check the page', async (context) => {
    const { page, btn, snap, dialog, label, root } = context;
    await projectAction(page, 'New Vue files');

    await btn('Page').click();
    await label('Page name').fill('SummerWalk');
    await label('Page heading').fill('Summer sessions');
    await label('Existing component').selectOption('src/components/Track.vue');
    await label('Set showSession').waitFor();
    assert.equal(await btn('Build & review').isDisabled(), true);
    await label('Set showSession').check();
    await label('Prop showSession').selectOption({ label: 'True' });
    await label('Slot heading').fill('June 14  /  The design stage');
    await snap('props');
    await btn('Close new files').click();
    await page.reload();
    await projectAction(page, 'New Vue files');
    await btn('Build & review').click();
    const view = dialog.frameLocator('iframe[title="Page preview"]');
    await view.getByText('Making waves', { exact: true }).waitFor();
    await view.getByText(/The design stage/).waitFor();
    await btn('390').click();
    await view.getByText('Making waves', { exact: true }).waitFor();
    await snap('inputs');
    await btn('Create 1 file').click();
    await dialog.waitFor({ state: 'hidden' });
    const code = fs.readFileSync(root + '/src/pages/SummerWalk.vue', 'utf8');
    assert.match(code, /:showSession="true"/);
    assert.match(code, /<template #heading>/);
    fs.writeFileSync(
        root + '/tsconfig.json',
        JSON.stringify({
            compilerOptions: {
                target: 'ES2023',
                module: 'ESNext',
                moduleResolution: 'Bundler',
                strict: true,
                baseUrl: '.',
                paths: { '@/*': ['src/*'] },
                skipLibCheck: true,
            },
            include: ['src/pages/SummerWalk.vue'],
        }),
    );
    execFileSync(path.resolve('node_modules/.bin/vue-tsc'), ['--noEmit'], {
        cwd: root,
        stdio: 'pipe',
    });
});
scenario('project review refreshes automatically and drops stale previews', async (context) => {
    const { page, btn, board, initial } = context;
    const { dialog, pg, rad } = await sharedDraft(context);
    assert.equal(await btn('Preview together').count(), 0);
    const source = dialog.getByLabel('atlas/src/pages/Board.vue');
    const answer = createGate();
    await page.route(
        '**/vite-changes',
        async (route) => {
            await answer.opened;
            await route.fulfill({ status: 422, json: { error: 'Stale preview' } });
        },
        { times: 1 },
    );
    const started = page.waitForRequest('**/vite-changes');
    await dialog.getByLabel('atlas/src/components/SessionCard.vue').uncheck();
    await started;
    await source.uncheck();
    await dialog.getByText('Select a source file to preview its changes.').waitFor();
    answer.open();
    assert.ok(await btn('Download patch').isDisabled());
    await page.route(
        '**/vite-changes',
        (route) => route.fulfill({ status: 422, json: { error: 'Preview unavailable' } }),
        { times: 1 },
    );
    await source.check();
    await dialog.getByText(/Preview unavailable/).waitFor();
    await btn('Retry').click();
    await pg.getByText('Shape lab', { exact: true }).waitFor();
    assert.notEqual(await rad(), '58px');
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});
scenario('review a subset and validate a downloaded Git patch', async (context) => {
    const { page, btn, shot, initial, board, root } = context;
    const { dialog, pg, rad } = await sharedDraft(context);
    const box = await boxOf(dialog);
    await shot('set', box);
    await shot('joint', { x: box.x + 326, y: box.y + 198, width: 768, height: 430 });
    await btn('Show patch').click();
    await dialog.locator('pre').getByText('Shape lab', { exact: false }).first().waitFor();
    const download = page.waitForEvent('download');
    await btn('Download patch').click();
    const file = await download;
    const text = fs.readFileSync(await file.path(), 'utf8');
    assert.match(text, /58px/);
    assert.match(text, /Shape lab/);
    execFileSync('git', ['apply', '--check', '-'], { cwd: root, input: text });
    await shot('patch', await boxOf(dialog));
    await dialog.getByLabel('atlas/src/components/SessionCard.vue').uncheck();
    assert.ok(await btn('Download patch').isDisabled());
    await btn('Show preview').click();
    await pg.getByText('Shape lab', { exact: true }).waitFor();
    assert.notEqual(await rad(), '58px');
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    assert.equal(await btn('Review this file alone').count(), 0);
    await dialog.locator('label.change').first().waitFor();
});
scenario('cancel a combined update, confirm it and refresh both sources', async (context) => {
    const { page, btn, shot, initial, board, root, request } = context;
    const { dialog, frame, away } = await sharedDraft(context);
    await shot('set', await boxOf(dialog));

    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
        .click();
    const component = root + '/src/components/SessionCard.vue';
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    await shot('confirm', await boxOf(dialog));
    await btn('Cancel').click();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
        .click();
    await btn('Confirm update').click();
    await dialog.waitFor({ state: 'hidden', timeout: 12000 });
    assert.match(fs.readFileSync(board, 'utf8'), /Shape lab/);
    assert.match(fs.readFileSync(component, 'utf8'), /58px/);
    assert.equal(request({ action: 'index' }).interrupted, undefined);
    await frame.getByText('Shape lab', { exact: true }).waitFor();
    assert.equal(
        await frame
            .locator('article')
            .filter({ hasText: 'Shape lab' })
            .evaluate((n) => getComputedStyle(n).borderTopLeftRadius),
        '58px',
    );
    const menu = await openProjectMenu(page);
    assert.equal(await menu.getByRole('menuitem', { name: /Project changes/ }).count(), 0);
    await page.keyboard.press('Escape');
    await away();
    await shot('applied');
});
scenario('recover an interrupted creation', async (context) => {
    const { page, btn, snap, dialog, root, request } = context;

    const design = {
        page: 'src/pages/Closing.vue',
        component: 'src/components/EventNote.vue',
        heading: 'Closing guide',
        title: 'Closing night',
        description: 'Welcome',
        accent: '#194e4e',
    };
    const catalog = request({ action: 'index' });
    const review = request({ id: catalog.id, action: 'plan', design });
    const job = `import {createFiles} from 'penbend/server/newFiles.ts';import {viteProject} from 'penbend/frameworks/shared/vite.ts';const project=await viteProject(${JSON.stringify(root)});process.chdir(project.root);await createFiles(project,${JSON.stringify(design)},'${review.fingerprint}',()=>true,async()=>process.exit(79),project.root)`;
    assert.throws(
        () => execFileSync(process.execPath, ['--input-type=module', '-e', job], { stdio: 'pipe' }),
        stopped,
    );
    await projectAction(page, 'New Vue files');
    await dialog.getByText('Ready to create').waitFor();
    await snap('recover');
    await btn('Finish creation').click();
    await dialog.waitFor({ state: 'hidden' });

    for (const file of review.files) {
        assert.equal(fs.readFileSync(root + '/' + file.path, 'utf8'), file.code);
    }

    assert.equal(request({ action: 'index' }).pending, undefined);
});
scenario('download the original and restore an interrupted update', async (context) => {
    const { page, btn, shot, initial, board, root, request } = context;

    const { id } = request({ action: 'index' });
    const first = 'src/pages/Board.vue';
    const second = 'src/components/SessionCard.vue';
    const files = [first, second].map((path) => {
        const preview = request({ action: 'preview', id, path });

        return {
            path,
            version: preview.version,
            edits: { [preview.entry.elements[0].id]: { 'border-radius': '52px' } },
        };
    });
    const review = request({ action: 'changes', id, files });
    const job = `import {applyChanges} from 'penbend/server/changeRecovery.ts';import {viteProject} from 'penbend/frameworks/shared/vite.ts';const project=await viteProject(${JSON.stringify(root)});process.chdir(project.root);await applyChanges(project,${JSON.stringify(files)},'${review.fingerprint}',()=>true,project.root,async()=>process.exit(79))`;
    assert.throws(
        () => execFileSync(process.execPath, ['--input-type=module', '-e', job], { stdio: 'pipe' }),
        stopped,
    );
    assert.match(fs.readFileSync(board, 'utf8'), /52px/);
    await projectAction(page, 'Project library');
    await btn('Local Vite').click();
    await page.getByRole('button', { name: 'Recover file updates', exact: true }).last().click();
    const dialog = page.locator('dialog.update-recovery');
    await dialog.getByText('Updated', { exact: true }).waitFor();
    await shot('restore', await boxOf(dialog));
    const dl = page.waitForEvent('download');
    await btn('Original').click();
    assert.equal(fs.readFileSync(await (await dl).path(), 'utf8'), initial);
    await btn('Restore originals').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(request({ action: 'index' }).interrupted, undefined);
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});
scenario(
    'save a conflict across reload and remove its browser copy',
    async (context) => {
        const { page, btn, shot, initial, board } = context;
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        const title = 'Type in motion';
        const panels = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

        function away(): Promise<void> {
            return page.mouse.move(302, 32);
        }

        await btn('Theme').click();
        await btn('--color-lagoon').click();
        const color = page.getByLabel('--color-lagoon hex', { exact: true });
        await color.fill('#16534d');
        await color.press('Enter');
        await btn('Design').click();
        await btn('All sizes').click();

        function get(i: number, text: string): Locator {
            return page.frameLocator('.world iframe').nth(i).getByText(text, { exact: true });
        }

        async function all(text: string): Promise<void> {
            for (let i = 0; i < 3; i++) {
                await get(i, text).first().waitFor();
            }
        }

        await all(title);

        for (let i = 0; i < 3; i++) {
            assert.equal(
                await page
                    .frameLocator('.world iframe')
                    .nth(i)
                    .locator('html')
                    .evaluate((n) => n.clientWidth),
                [1440, 768, 390][i],
            );
        }

        await away();
        await shot('links');
        await btn('390').click();
        await panels.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();

        async function edit(value: string): Promise<void> {
            await field.fill(value);
            await field.blur();
        }

        await edit('Shape lab');
        await all('Shape lab');
        assert.equal(await page.locator('.linked-outline').count(), 2);
        await away();
        await shot('linked-edit');
        const host = page
            .locator('.right label.prop')
            .filter({ hasText: 'host' })
            .locator('input')
            .first();
        await host.fill('Sam Chen');
        await host.blur();
        await all('Sam Chen');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        const result = review.frameLocator('iframe');
        await result.getByText('Sam Chen').waitFor();
        await result.getByText('Shape lab').waitFor();
        await review.locator('label').filter({ hasText: 'host' }).getByRole('checkbox').uncheck();
        await result.getByText('Lou Martin').waitFor();
        await result.getByText('Shape lab').waitFor();
        const submit = btn('Apply 1 change to Board.vue');
        await submit.click();
        await btn('Confirm update').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await away();
        const teamEdit = initial.replace(
            '<SessionCard :afternoon="false" />',
            '<SessionCard :afternoon="false" title="Team edit" />',
        );
        fs.writeFileSync(board, teamEdit);
        await btn('Confirm update').click();
        const conflict = page.locator('dialog.review');
        const compare = conflict.locator('.versions pre');
        await compare.nth(2).waitFor();
        assert.match(await compare.nth(1).innerText(), /Team edit/);
        assert.match(await compare.nth(2).innerText(), /Shape lab/);
        assert.doesNotMatch(await compare.nth(2).innerText(), /Sam Chen/);
        assert.equal(fs.readFileSync(board, 'utf8'), teamEdit);
        assert.equal(await submit.count(), 0);
        const r = await boxOf(conflict);
        await shot('recovery', r);
        await shot('recovery-detail', {
            x: r.x + 6,
            y: r.y + 68,
            width: r.width - 12,
            height: r.height - 76,
        });

        for (const name of ['Download proposal', 'Download full draft']) {
            const download = page.waitForEvent('download');
            await btn(name).click();
            const item = await download;
            const text = fs.readFileSync(await item.path(), 'utf8');
            assert.equal(text.includes('Sam Chen'), name === 'Download full draft');
            assert.ok(text.includes('Shape lab'));
            assert.ok(! text.includes('Team edit'));
        }

        await btn('Save conflict in browser').click();
        await conflict.getByText('Saved in this browser', { exact: false }).first().waitFor();
        await btn('Close').click();
        await all('Sam Chen');
        await all('Shape lab');
        await page.reload();
        await projectAction(page, 'Saved conflicts');
        const archive = page.locator('dialog.archive');
        await archive.locator('pre').nth(2).waitFor();
        await shot('archive', await boxOf(archive));

        for (const [name, source] of [
            ['Download base', initial],
            ['Download disk copy', teamEdit],
        ]) {
            const dl = page.waitForEvent('download');
            await btn(name).click();
            const file = await dl;
            assert.equal(fs.readFileSync(await file.path(), 'utf8'), source);
        }

        assert.match(await archive.locator('.versions pre').nth(2).innerText(), /Shape lab/);
        await btn('Remove saved copy').click();
        await btn('Keep copy').click();
        await btn('Remove saved copy').click();
        await btn('Confirm removal').click();
        await archive.waitFor({ state: 'hidden' });
        await page.reload();
        const menu = await openProjectMenu(page);
        await menu.getByRole('menuitem', { name: 'New Vue files' }).waitFor();
        assert.equal(await menu.getByRole('menuitem', { name: /Saved conflicts/ }).count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), teamEdit);
    },
    { width: 1980 },
);

scenario(
    'create a new component and insert it once into the open Board page',
    async ({ page, btn, dialog, label, snap, shot, board, root, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        const baseline = await page
            .frameLocator('.world iframe')
            .first()
            .locator('article')
            .count();
        assert.ok(baseline >= 2);
        const dest = root + '/src/components/PrintLab.vue';
        await projectAction(page, 'New Vue files');
        await btn('Component').click();
        await label('Component name').fill('PrintLab');
        await label('Title').fill('Print lab');
        await label('Fill').fill('#69416b');
        await label('Description').fill('Drop in from 12:30 to make your own letterpress poster.');
        await label('Add to page').selectOption('src/pages/Board.vue');
        const firstSession = initial.slice(0, initial.indexOf('<SessionCard')).split('\n').length;
        await label('Page layer').selectOption({ label: 'SessionCard · Line ' + firstSession });
        await label('Position').selectOption('before');
        await snap('insert-setup');
        await btn('Close new files').click();
        await projectAction(page, 'New Vue files');
        await label('Page layer').waitFor();
        assert.equal(await label('Position').inputValue(), 'before');
        await btn('Build & review').click();
        const preview = dialog.frameLocator('iframe[title="Page preview"]');
        await preview.getByText('Print lab', { exact: true }).waitFor();
        const diff = (await dialog.locator('pre').textContent()) ?? '';
        assert.match(diff, /\+import PrintLab/);
        assert.match(diff, /\+ +<PrintLab/);
        assert.equal(await preview.locator('article').count(), baseline + 1);
        await btn('Full source').click();
        const code = (await dialog.locator('pre').textContent()) ?? '';
        assert.ok(code.indexOf('<PrintLab') < code.indexOf('<SessionCard'));
        await btn('Show changes').click();
        await snap('insert-review');
        const dl = page.waitForEvent('download');
        await btn('Download patch').click();
        const patch = fs.readFileSync(await (await dl).path(), 'utf8');
        assert.match(patch, /new file mode 100644/);
        assert.match(patch, /b\/src\/pages\/Board.vue/);
        execFileSync('git', ['apply', '--check', '-'], { cwd: root, input: patch });
        const box = await boxOf(dialog);
        await shot('insert-diff', { x: box.x + 2, y: box.y + 162, width: 511, height: 539 });
        await shot('insert-design', { x: box.x + 539, y: box.y + 254, width: 640, height: 361 });
        await btn('390').click();
        await preview.getByText('Print lab', { exact: true }).waitFor();
        await shot('insert-phone', { x: box.x + 664, y: box.y + 254, width: 390, height: 457 });
        await btn('Compare saved page').click();
        const saved = dialog.frameLocator('iframe[title="Saved page"]');
        const proposed = dialog.frameLocator('iframe[title="With PrintLab"]');

        for (const width of [390, 1440, 768]) {
            if (width !== 390) {
                await btn(String(width)).click();
            }

            await saved.getByText('Type in motion', { exact: true }).waitFor();
            await proposed.getByText('Print lab', { exact: true }).waitFor();
            assert.equal(await saved.locator('article').count(), baseline);
            assert.equal(await proposed.locator('article').count(), baseline + 1);
            assert.equal(
                await dialog
                    .locator('.pair iframe')
                    .first()
                    .evaluate((f) => f.clientWidth),
                width,
            );
            assert.equal(await btn('Create and insert').count(), 0);
            await dialog.locator('.size-label').nth(1).waitFor();

            if (width !== 1440) {
                await snap('insert-compare-' + width);
            }
        }

        await btn('Back to source').click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        assert.ok(! fs.existsSync(dest));
        await btn('768').click();
        await preview.getByText('Print lab', { exact: true }).waitFor();
        await btn('Create and insert').click();
        await btn('Cancel').click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        assert.ok(! fs.existsSync(dest));
        await btn('Create and insert').click();
        await snap('insert-confirm');
        await btn('Confirm insertion').click();
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(fs.readFileSync(board, 'utf8'), code);
        assert.match(fs.readFileSync(dest, 'utf8'), /Print lab/);
        const frames = page.locator('.world iframe:not(.incoming)');
        assert.equal(await frames.count(), 2);
        const pg = page.frameLocator('.world iframe').first();
        await pg.getByText('Print lab', { exact: true }).waitFor();
        assert.equal(await pg.locator('article').count(), baseline + 1);
        await page.mouse.move(280, 40);
        const height = page.getByLabel('H', { exact: true });
        await height.fill('420');
        await height.blur();
        await btn('Fit height').click();
        await page.mouse.move(280, 40);
        await shot('insert-canvas');
        await page.locator('.left .item').filter({ hasText: 'PrintLab' }).first().click();
        const title = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();
        await title.fill('Poster lab');
        await title.blur();
        await pg.getByText('Poster lab', { exact: true }).waitFor();
        await projectAction(page, 'New Vue files');
        await btn('Component').click();
        await label('Add to page').selectOption('src/pages/Board.vue');
        await dialog.getByText('This page has source edits', { exact: false }).waitFor();
        assert.ok(await btn('Build & review').isDisabled());
        assert.equal(fs.readFileSync(board, 'utf8'), code);
    },
);

scenario(
    'start at a selected page layer and keep the general creation draft independent',
    async ({ page, btn, dialog, label, shot, board, root, initial }) => {
        await projectAction(page, 'New Vue files');
        await label('Component name').fill('MyOtherVersion');
        await btn('Close new files').click();
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        const section = page.locator('aside.left .item').filter({ hasText: 'section' }).first();
        await section.click();
        await btn('Component actions').waitFor();
        await page.mouse.move(301, 50);
        await shot('insert-shortcut');
        await shot('insert-toolbar', { x: 1300, y: 38, width: 279, height: 285 });
        await componentAction(page, 'New component here');
        await label('Page layer').waitFor();
        assert.match(await label('Page layer').locator('option:checked').innerText(), /section/);
        assert.equal(await label('Position').inputValue(), 'inside');
        assert.equal(await label('Add to page').inputValue(), 'src/pages/Board.vue');
        assert.notEqual(await label('Component name').inputValue(), 'MyOtherVersion');
        await label('Component name').fill('Keynote');
        await label('Title').fill('Opening keynote');
        await btn('Close new files').click();
        await projectAction(page, 'New Vue files');
        assert.equal(await label('Component name').inputValue(), 'MyOtherVersion');
        await btn('Close new files').click();
        await componentAction(page, 'New component here');
        await label('Page layer').waitFor();
        assert.equal(await label('Component name').inputValue(), 'Keynote');
        await btn('Build & review').click();
        await dialog
            .frameLocator('iframe[title="Page preview"]')
            .getByText('Opening keynote', { exact: true })
            .waitFor();
        await btn('Full source').click();
        assert.match(
            (await dialog.locator('pre').textContent()) ?? '',
            /<Keynote \/>\s*<\/section>/,
        );
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        assert.ok(! fs.existsSync(root + '/src/components/Keynote.vue'));
    },
);
scenario(
    'recover an interrupted insertion with a new component and an unchanged page',
    async ({ page, btn, shot, initial, board, root, request }) => {
        const { id } = request({ action: 'index' });
        const path = 'src/pages/Board.vue';
        const targets = request({ id, action: 'targets', path });
        const design = {
            insert: {
                path,
                version: targets.version,
                id: targets.layers.find((l) => l.name === 'section')!.id,
                placement: 'inside',
            },
            component: 'src/components/PrintLab.vue',
            heading: '',
            title: 'Print lab',
            description: 'Welcome',
            accent: '#69416b',
        };
        const review = request({ action: 'plan', id, design });
        const job = `import {createFiles} from 'penbend/server/newFiles.ts';import {viteProject} from 'penbend/frameworks/shared/vite.ts';const project=await viteProject(${JSON.stringify(root)});process.chdir(project.root);await createFiles(project,${JSON.stringify(design)},'${review.fingerprint}',()=>true,async()=>process.exit(79),project.root)`;
        assert.throws(
            () =>
                execFileSync(process.execPath, ['--input-type=module', '-e', job], {
                    stdio: 'pipe',
                }),
            stopped,
        );
        const dest = root + '/' + design.component;
        assert.ok(fs.existsSync(dest));
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .getByRole('button', { name: 'Recover file updates', exact: true })
            .last()
            .click();
        const dialog = page.locator('dialog.update-recovery');
        await dialog.getByText('New component', { exact: true }).waitFor();
        assert.equal(
            await dialog.getByRole('button', { name: 'Original', exact: true }).count(),
            1,
        );
        await shot('insert-recover', await boxOf(dialog));
        await btn('Restore originals').click();
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(request({ action: 'index' }).interrupted, undefined);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        assert.ok(! fs.existsSync(dest));
    },
);

scenario(
    'switch the responsive toolbar between one viewport and all sizes without losing edits',
    async ({ page, btn, shot, board, initial }) => {
        const bar = page.getByRole('group', { name: 'Responsive preview' });
        assert.equal(await bar.count(), 0);
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        const views = page.locator('.world iframe');
        const rows = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

        function device(name: string): Locator {
            return bar.getByRole('button', { name, exact: true });
        }

        const width = bar.getByLabel('Viewport width');

        async function check(name: string, sizes: number[]): Promise<void> {
            await page.mouse.move(301, 60);
            await page.waitForTimeout(260);
            assert.equal(await device(name).getAttribute('aria-pressed'), 'true');
            assert.deepEqual(
                await views.evaluateAll((frames) => frames.map((f) => f.clientWidth)),
                sizes,
            );
            assert.equal(await rows.count(), 2);
            const canvas = await boxOf(page.locator('main.free-canvas'));
            const toolbar = await boxOf(bar);

            for (const view of await views.all()) {
                const grid = view.contentFrame().locator('main section.grid');
                await grid.waitFor();
                const dimensions = await grid.evaluate((el) => [el.clientWidth, el.scrollWidth]);
                assert.equal(
                    dimensions[0],
                    dimensions[1],
                    name + ' keeps the Atlas cards inside their grid',
                );
                const box = await boxOf(view);
                assert.ok(
                    box.x >= canvas.x && box.x + box.width <= canvas.x + canvas.width,
                    name + ' fits horizontally',
                );
                assert.ok(box.y >= toolbar.y + toolbar.height, name + ' clears the toolbar');
            }
        }

        await check('Desktop', [1440]);
        await shot('responsive-desktop');
        await device('Tablet').click();
        await check('Tablet', [768]);
        await shot('responsive-tablet');
        await device('Mobile').click();
        await check('Mobile', [390]);
        await shot('responsive-mobile');
        await shot('responsive-switch', await boxOf(bar));
        await width.fill('540');
        await width.press('Enter');
        assert.equal(await views.first().evaluate((f) => f.clientWidth), 540);
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        await shot('responsive-all');
        await btn('390').click();
        await rows.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();
        await field.fill('Paper in motion');
        await field.blur();

        function preview(i: number): Locator {
            return page
                .frameLocator('.world iframe')
                .nth(i)
                .getByText('Paper in motion', { exact: true });
        }

        for (let i = 0; i < 3; i++) {
            await preview(i).waitFor();
        }

        assert.equal(await page.locator('.linked-outline').count(), 2);
        await page.mouse.move(301, 60);
        await shot('responsive-selection');
        await device('Mobile').click();
        await check('Mobile', [390]);
        await preview(0).waitFor();
        assert.equal(await field.inputValue(), 'Paper in motion');
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        assert.equal(await btn('390').getAttribute('aria-pressed'), 'true');
        assert.equal(await field.inputValue(), 'Paper in motion');
        await device('Desktop').click();
        await check('Desktop', [1440]);
        await preview(0).waitFor();
        await device('All sizes').click();
        await check('All sizes', [1440, 768, 390]);
        await page.reload();

        for (let i = 0; i < 3; i++) {
            await preview(i).waitFor();
        }

        await page.locator('aside.left .item').filter({ hasText: 'Board' }).first().click();
        await check('All sizes', [1440, 768, 390]);
        await shot('restored-linked');
        await device('Tablet').click();
        await check('Tablet', [768]);
        await btn('Undo').click();
        await check('All sizes', [1440, 768, 390]);
        await btn('Redo').click();
        await check('Tablet', [768]);
        await page.setViewportSize({ width: 930, height: 740 });
        await device('Mobile').click();
        await check('Mobile', [390]);
        await page.keyboard.press('Escape');
        assert.equal(await bar.count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'start a new canvas, switch back to a Vue draft, rename, clear and undo after reload',
    async ({ page, btn, shot, label, board, initial }) => {
        const menu = page.locator('dialog.canvas-dialog');
        const name = menu.getByLabel('Canvas name');

        function original(): Promise<string | null> {
            return page.evaluate(() => localStorage.getItem('penbend.playground.v1'));
        }

        function active(): Promise<string> {
            return page.locator('.canvases [aria-current=page]').innerText();
        }

        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        await btn('Mobile').click();
        const rows = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });
        await rows.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();
        await field.fill('Studio open house');
        await field.blur();
        const preview = page
            .frameLocator('.world iframe')
            .first()
            .getByText('Studio open house', { exact: true });
        await preview.waitFor();
        await projectAction(page, 'New Vue files');
        await label('Component name').fill('SpecialEdition');
        await btn('Close new files').click();
        const before = await original();
        assert.ok(before?.includes('Studio open house'));
        await btn('New canvas').click();
        await name.fill('Canvas 1');
        await btn('Create canvas').click();
        await menu.getByRole('alert').waitFor();
        await name.fill('Summer collection');
        await page.mouse.move(350, 55);
        await shot('canvas-new', await boxOf(menu));
        await name.press('Enter');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await active(), 'Summer collection');
        assert.equal(await original(), before);
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        assert.equal(await page.locator('.world iframe').count(), 0);
        assert.ok(await btn('Undo').isDisabled());
        await shot('canvas-blank');
        await shot('canvas-sidebar', { x: 0, y: 0, width: 265, height: 274 });
        await projectAction(page, 'New Vue files');
        assert.notEqual(await label('Component name').inputValue(), 'SpecialEdition');
        await btn('Close new files').click();
        await page.getByRole('button', { name: /Start with a frame/ }).click();
        const title = page.getByLabel('Layer name');
        await title.fill('Clean design');
        await title.blur();
        await btn('Canvas options').click();
        await name.fill('New season');
        await btn('Rename').click();
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await active(), 'New season');
        await btn('Export').click();
        await btn('Whole page').click();
        const download = page.waitForEvent('download');
        await btn('Download .vue').click();
        assert.equal((await download).suggestedFilename(), 'NewSeason.vue');
        await btn('Close').click();
        await btn('Canvas 1').click();
        await preview.waitFor();
        assert.equal(
            await page
                .locator('.world iframe')
                .first()
                .evaluate((f) => f.clientWidth),
            390,
        );
        assert.equal(await original(), before);
        await projectAction(page, 'New Vue files');
        assert.equal(await label('Component name').inputValue(), 'SpecialEdition');
        await btn('Close new files').click();
        await btn('New season').click();
        await btn('Clean design').waitFor();
        await btn('Canvas options').click();
        await btn('Clear canvas…').click();
        await page.mouse.move(350, 55);
        await shot('canvas-clear', await boxOf(menu));
        await btn('Cancel').click();
        await btn('Clean design').waitFor();
        await btn('Canvas options').click();
        await btn('Clear canvas…').click();
        await btn('Clear canvas').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await page.reload();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        assert.equal(await active(), 'New season');
        await btn('Undo').click();
        await btn('Clean design').waitFor();
        await btn('Redo').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await btn('Canvas options').click();
        assert.ok(await btn('Clear canvas…').isDisabled());
        await btn('Cancel').click();
        assert.equal(await original(), before);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'drag a drawn frame into Board as an undoable draft and apply later from Vue',
    async ({ page, btn, shot, dialog, root, board, initial }) => {
        async function draw(
            key: string,
            x: number,
            y: number,
            w: number,
            h: number,
        ): Promise<void> {
            await page.keyboard.press(key);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + w, y + h, { steps: 10 });
            await page.mouse.up();
        }

        async function set(name: string, value: string): Promise<void> {
            const input = page.getByLabel(name, { exact: true });
            await input.fill(value);
            await input.blur();
        }

        await draw('f', 445, 321, 320, 178);
        await set('Layer name', 'Poster club');
        await set('Custom fill', '#67395c');
        await draw('t', 472, 347, 258, 58);
        const input = page.locator('.direct-text');
        await input.fill('Poster club');
        await input.blur();
        await set('Layer name', 'Event title');
        await set('Custom fill', '#fff6db');
        await draw('o', 673, 424, 50, 50);
        await set('Custom fill', '#f9ca8d');
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        const frame = page.locator('.world .board-name').filter({ hasText: 'Poster club' });
        const original = await boxOf(frame);
        const live = page.frameLocator('.world iframe').first();
        const card = live.locator('article').filter({ hasText: 'Type in motion' }).first();

        async function start(): Promise<void> {
            // Chrome can return unscaled child bounds for an out-of-process
            // iframe. Map the point through the visible, zoomed preview.
            const viewport = await boxOf(live.owner());
            const point = await card.evaluate((element) => {
                const rect = element.getBoundingClientRect();

                return {
                    x: (rect.left + rect.width * 0.18) / innerWidth,
                    y: (rect.top + rect.height * 0.42) / innerHeight,
                };
            });
            const origin = await boxOf(frame);
            await page.mouse.move(origin.x + 10, origin.y + 7);
            await page.mouse.down();
            await page.mouse.move(
                viewport.x + viewport.width * point.x,
                viewport.y + viewport.height * point.y,
                {
                    steps: 16,
                },
            );
        }

        const dest = root + '/src/components/PosterClub.vue';

        async function clean(): Promise<void> {
            assert.equal(fs.readFileSync(board, 'utf8'), initial);
            assert.ok(! fs.existsSync(dest));
            assert.deepEqual(await boxOf(frame), original);
        }

        await start();
        await page.locator('.template-marker').waitFor({ timeout: 2000 });
        assert.match(await page.locator('.template-hint').innerText(), /before SessionCard/i);
        const hint = await boxOf(page.locator('.frame-hint'));
        assert.ok(hint.height < 56 && hint.width > 120);
        await shot('frame-drop');
        await shot('frame-drop-detail', {
            x: hint.x - 155,
            y: hint.y - 112,
            width: 480,
            height: 240,
        });
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await clean();
        assert.equal(await dialog.count(), 0);
        await page.keyboard.down('Shift');
        await start();
        await page.mouse.up();
        await page.keyboard.up('Shift');
        assert.equal(await dialog.count(), 0);
        assert.notDeepEqual(await boxOf(frame), original);
        await btn('Undo').click();
        await clean();
        // A drop should compose with earlier edits to this page.
        await page.locator('aside.left .item').filter({ hasText: 'SessionCard' }).first().click();
        const host = page
            .locator('.right label.prop')
            .filter({ hasText: 'host' })
            .locator('input')
            .first();
        await host.fill('Robin Lee');
        await host.blur();
        await live.getByText('Robin Lee').waitFor();
        await start();
        await page.mouse.up();

        function checkFiles(): void {
            assert.equal(fs.readFileSync(board, 'utf8'), initial);
            assert.ok(! fs.existsSync(dest));
        }

        await page
            .locator('.world .board-name')
            .filter({ hasText: 'Poster club' })
            .waitFor({ state: 'hidden', timeout: 6000 });
        const visible = live.getByText('Poster club', { exact: true });
        await visible.waitFor();
        assert.equal(await page.locator('dialog[open]').count(), 0);
        checkFiles();
        await btn('Undo').click();
        await card.waitFor();
        await clean();
        await btn('Redo').click();
        await visible.waitFor();
        assert.equal(await frame.count(), 0);
        await page.locator('aside.left .item').filter({ hasText: 'PosterClub' }).first().click();
        const prop = page
            .locator('.right label.prop')
            .filter({ hasText: 'eventTitle' })
            .locator('input')
            .first();
        await prop.fill('Print night');
        await prop.blur();
        await live.getByText('Print night').waitFor();
        await page.mouse.move(301, 60);
        await live.getByText('Robin Lee').waitFor();
        await shot('draft-on-page');
        await shot('draft-inspector', { x: 1297, y: 0, width: 283, height: 660 });
        checkFiles();
        await page.reload();
        await live.getByText('Print night').waitFor();
        assert.equal(await frame.count(), 0);
        const review = page.locator('dialog.project-changes');
        const proposed = review.frameLocator('iframe[title="src/pages/Board.vue"]');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await proposed.getByText('Print night').waitFor();
        await btn('PosterClub.vue').waitFor();
        await review.getByText('Applying creates the new components', { exact: false }).waitFor();
        checkFiles();
        await shot('draft-review', await boxOf(review));
        await btn('Show patch').click();
        const patch = (await review.locator('pre').textContent()) ?? '';
        assert.match(patch, /\+import PosterClub/);
        assert.match(patch, /Print night/);
        assert.match(patch, /Robin Lee/);
        await btn('Close project changes').click();
        await live.getByText('Print night').waitFor();
        checkFiles();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await proposed.getByText('Print night').waitFor();
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        checkFiles();
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden' });
        await live.getByText('Print night').waitFor();
        assert.match(fs.readFileSync(dest, 'utf8'), /eventTitle\?: string/);
        const final = fs.readFileSync(board, 'utf8');
        assert.equal(final.match(/<PosterClub\b/g)?.length, 1);
        assert.ok(final.indexOf('<PosterClub') < final.indexOf('<SessionCard'));
        assert.match(final, /Print night/);
        assert.match(final, /Robin Lee/);
        assert.equal(await frame.count(), 0);
        assert.equal(await page.locator('.world iframe:not(.incoming)').count(), 1);
        await shot('draft-applied');
    },
);

scenario(
    'edit a component in place and review live shared changes with tokens',
    async ({ page, btn, shot, board, initial, root }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const live = page.frameLocator('.world iframe').first();
        await live.getByText('Type in motion').waitFor();
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await hit.dblclick({ position: { x: 10, y: 10 } });
        await page.getByRole('navigation', { name: 'Component path' }).waitFor({ timeout: 3000 });
        await page.locator('aside.left .item').filter({ hasText: 'article' }).first().click();
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind breakpoint').selectOption('md');
        await page.getByLabel('Tailwind md · Padding', { exact: true }).selectOption('md:p-8');
        await shot('tailwind-breakpoint');
        await componentAction(page, 'Edit inline CSS');
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('43');
        await radius.press('Enter');
        await btn('Independent corners').click();
        await editSetting(page, 'Bottom right radius', 20);
        await editSetting(page, 'Opacity', 85);
        await shot('in-place');
        const breadcrumb = await boxOf(page.locator('.component-path'));
        await shot('breadcrumb', {
            x: breadcrumb.x - 45,
            y: 0,
            width: breadcrumb.width + 90,
            height: 74,
        });
        await btn('Theme').click();
        await btn('--color-shell').click();
        const shell = page.getByLabel('--color-shell hex', { exact: true });
        await shell.fill('#fff6de');
        await shell.press('Enter');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => ! document.querySelector('.component-path'));
        const card = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        await card.locator('h2').waitFor();

        async function checkRadius(): Promise<void> {
            for (let i = 0; i < 60; i++) {
                if (
                    (await card.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)) ===
                    '43px'
                ) {
                    return;
                }

                await page.waitForTimeout(150);
            }

            assert.fail('Shared definition did not update the page');
        }

        await checkRadius();
        await page.reload();
        await checkRadius();
        assert.equal(await card.evaluate((el) => getComputedStyle(el).paddingTop), '32px');
        await btn('Theme').click();
        await btn('--color-shell').click();
        assert.equal(await shell.inputValue(), '#fff6de');
        await btn('--color-lagoon').click();
        const color = page.getByLabel('--color-lagoon hex', { exact: true });
        await color.fill('#623047');
        await color.press('Enter');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: 'SessionCard.vue', exact: true }).waitFor();
        await review.getByRole('checkbox', { name: '--color-shell' }).uncheck();
        await review.getByRole('button', { name: 'style.css', exact: true }).click();
        await review.getByText('#623047', { exact: false }).first().waitFor();
        const panel = await boxOf(review);
        await shot('unified-review', panel);
        await shot('token-diff', { x: panel.x + 278, y: panel.y + 57, width: 490, height: 314 });
        const file = root + '/src/components/SessionCard.vue';
        assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /43px|opacity: 0\.85/);
        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#623047/);
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(file, 'utf8'), /border-radius: 43px 43px 20px 43px/);
        assert.match(fs.readFileSync(file, 'utf8'), /opacity: 0\.85/);
        assert.match(fs.readFileSync(file, 'utf8'), /md:p-8/);
        assert.match(fs.readFileSync(root + '/src/style.css', 'utf8'), /#623047/);
        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#fff6de/);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await btn('Apply 1 change to style.css').click();
        await page.locator('dialog.review').waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(root + '/src/style.css', 'utf8'), /#fff6de/);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'reuse a drawing on two pages, edit its definition, and publish one responsive component',
    async ({ page, btn, shot, root }) => {
        async function draw(
            key: string,
            x: number,
            y: number,
            w: number,
            h: number,
        ): Promise<void> {
            await page.keyboard.press(key);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + w, y + h, { steps: 10 });
            await page.mouse.up();
        }

        async function set(name: string, value: string): Promise<void> {
            const field = page.getByLabel(name, { exact: true });
            await field.fill(value);
            await field.blur();
        }

        await draw('f', 445, 321, 320, 178);
        await set('Layer name', 'Club banner');
        await set('Custom fill', '#67395c');
        await draw('t', 472, 347, 240, 58);
        const input = page.locator('.direct-text');
        await input.fill('Open club');
        await input.blur();
        await set('Custom fill', '#fff6db');
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const live = page.frameLocator('.world iframe').first();
        const target = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        await target.waitFor();
        const box = await boxOf(target);
        const origin = await boxOf(page.locator('.world .board-name').first());
        await page.mouse.move(origin.x + 10, origin.y + 7);
        await page.mouse.down();
        await page.mouse.move(box.x + 15, box.y + 13, { steps: 14 });
        await page.mouse.up();
        await live.getByText('Open club').waitFor();
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('details')
            .filter({ hasText: 'Lineup.vue' })
            .locator('..')
            .getByRole('button', { name: 'Run & insert' })
            .click();
        const other = page.frameLocator('.world iframe').nth(1);
        await other.getByText('Closing session').waitFor();
        await btn('Components').click();
        await btn('Insert ClubBanner draft').click();
        await other.getByText('Open club').waitFor();
        const hit = page.locator('.world .site[data-site-name="ClubBanner"]').first();
        // Hit the blank lower part of the component. Its top-left label starts an inline edit.
        const bounds = await boxOf(hit);
        const position = { x: bounds.width / 2, y: bounds.height * 0.8 };
        await hit.click({ position, modifiers: ['Meta'] });
        await hit.dblclick({ position });
        const nav = page.getByRole('navigation', { name: 'Component path' });
        await nav.waitFor();
        await btn('Row').click();
        await set('Gap', '22');
        await page.getByLabel('Align items', { exact: true }).selectOption('center');
        await page.getByLabel('Justify', { exact: true }).selectOption('center');
        await page.getByLabel('Width mode').selectOption('fill');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await btn('Column').click();
        await set('Gap', '8');
        await page.evaluate(async () => {
            await Promise.all(
                document
                    .querySelector('.world')!
                    .getAnimations()
                    .map((a) => a.finished),
            );
        });
        const [selection, drawing] = await Promise.all(
            ['.selection.blue', 'div[data-layer]:not(.board-name)'].map((sel) =>
                boxOf(page.locator('.world > ' + sel).first()),
            ),
        );

        for (const key of ['x', 'y', 'width', 'height'] as const) {
            assert.ok(Math.abs(selection[key] - drawing[key]) < 1, 'Misaligned selection ' + key);
        }

        await shot('responsive-drawing');
        const inspector = await boxOf(page.getByLabel('Edit breakpoint'));
        await shot('layout-controls', {
            x: inspector.x - 14,
            y: inspector.y - 57,
            width: 282,
            height: 502,
        });
        await page.getByLabel('Edit breakpoint').selectOption('base');
        await page.locator('aside.left .item').filter({ hasText: 'Open club' }).first().click();
        const text = page
            .locator('.world [data-layer]')
            .getByText('Open club', { exact: true })
            .first();
        await text.dblclick();
        await input.fill('Friday club');
        await input.blur();
        await btn('Done').click();
        await live.getByText('Friday club').waitFor();
        await other.getByText('Friday club').waitFor();
        await shot('shared-draft');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 3 files$/ })
            .waitFor();
        const proposed = review.frameLocator('iframe[title="src/pages/Board.vue"]');
        const item = proposed.getByText('Friday club', { exact: true });
        await item.waitFor();

        for (const [width, dir, gap] of [
            [390, 'column', '8px'],
            [1440, 'row', '22px'],
        ]) {
            await review.getByRole('button', { name: String(width), exact: true }).click();
            await item.waitFor();
            assert.deepEqual(
                await item.evaluate((n) => {
                    const s = getComputedStyle(n.parentElement!);

                    return [s.flexDirection, s.gap];
                }),
                [dir, gap],
            );
        }

        await shot('shared-review', await boxOf(review));
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 3 files$/ })
            .click();
        await btn('Confirm update').click();
        await review.waitFor({ state: 'hidden', timeout: 20000 });
        const source = fs.readFileSync(root + '/src/components/ClubBanner.vue', 'utf8');
        assert.match(source, /@media/);
        assert.match(source, /Friday club/);

        for (const name of ['Board', 'Lineup']) {
            assert.equal(
                (
                    fs
                        .readFileSync(root + '/src/pages/' + name + '.vue', 'utf8')
                        .match(/<ClubBanner\b/g) ?? []
                ).length,
                1,
            );
        }
    },
);

scenario(
    'inspect a color-only draft in a read-only project and after disconnect',
    async ({ page, btn, root }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert', 'Theme');
        await btn('--color-lagoon').click();
        const input = page.getByLabel('--color-lagoon hex', { exact: true });
        await input.fill('#905744');
        await input.press('Enter');

        for (const message of ['Read-only connection', 'Reconnect']) {
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review(?: \d+)?$/ })
                .click();
            const review = page.locator('dialog.review');
            await review.getByText(message, { exact: false }).first().waitFor({ timeout: 3000 });
            await review.getByText('#905744', { exact: true }).waitFor();
            assert.equal(await review.getByRole('button', { name: /Apply/ }).count(), 0);
            await btn('Close review').click();

            if (message === 'Read-only connection') {
                await btn('Design').click();
                await projectAction(page, 'Project library', 'Clear');
                await page.reload();
            }
        }

        assert.doesNotMatch(fs.readFileSync(root + '/src/style.css', 'utf8'), /#905744/);
    },
    { write: false },
);

scenario(
    'shallow select moves Board through a card, drills one level and deep selects with Command',
    async ({ page, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const world = page.locator('.world');
        const hit = world.locator('.site[data-site-name="SessionCard"]').first();
        await hit.waitFor();
        const row = page.locator('aside.left .item.selected');
        const card = await boxOf(hit);
        const x = card.x + 12;
        const y = card.y + 12;
        const root = world.locator('iframe').first();
        const before = await boxOf(root);
        await page.keyboard.press('v');
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 55, y - 32, { steps: 10 });
        await page.mouse.up();
        const after = await boxOf(root);
        assert.ok(
            Math.abs(after.x - before.x - 55) < 1 && Math.abs(after.y - before.y + 32) < 1,
            'Board should follow drag over SessionCard',
        );
        assert.equal(await row.count(), 0);
        await page.keyboard.press('Control+z');
        assert.ok(Math.abs((await boxOf(root)).x - before.x) < 1);
        await page.keyboard.press('Escape');
        await page.mouse.move(x, y);
        assert.equal(
            await hit.evaluate((el) => getComputedStyle(el).outlineStyle),
            'none',
            'ordinary hover should target Board',
        );
        assert.match(
            await page.locator('aside.left .item.pointed').innerText({ timeout: 1000 }),
            /Board/,
        );
        await page.mouse.click(x, y);
        assert.match(await page.locator('aside.left .item.chosen').innerText(), /Board/);
        await shot('board');
        await page.keyboard.press('Enter');
        assert.match(await row.innerText({ timeout: 1000 }), /main/);
        await page.keyboard.press('Escape');

        for (const target of ['main', 'section', 'SessionCard']) {
            await page.mouse.dblclick(x, y);
            assert.ok(
                (await row.innerText({ timeout: 1500 })).includes(target),
                'expected ' + target,
            );
        }

        await shot('drill');
        await page.keyboard.press('Escape');
        assert.match(await row.innerText(), /section/);
        await page.keyboard.press('Escape');
        assert.match(await row.innerText(), /main/);
        await page.keyboard.press('Escape');
        assert.equal(await row.count(), 0);
        await page.keyboard.down('Meta');
        assert.equal(await hit.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
        assert.match(
            await page.locator('aside.left .item.pointed').innerText({ timeout: 1000 }),
            /SessionCard/,
        );
        await shot('deep-hover');
        await page.mouse.click(x, y);
        await page.keyboard.up('Meta');
        assert.match(await row.innerText(), /SessionCard/);
        assert.equal(await page.locator('.component-path').count(), 0);
        await page.mouse.dblclick(x, y);
        await page.locator('.component-path').waitFor({ timeout: 3000 });
        await page.keyboard.press('Escape');
        await page.locator('.component-path').waitFor({ state: 'hidden' });
        const title = world.locator('.site[data-site-name="h1"] .text-hit').first();
        await title.click({ modifiers: ['Meta'] });
        assert.match(await row.innerText(), /h1/);
        assert.equal(await world.locator('iframe.editing-text').count(), 0);
        await title.dblclick();
        await page
            .frameLocator('.world iframe')
            .first()
            .locator('h1 [contenteditable]')
            .waitFor({ timeout: 1500 });
        await page.keyboard.press('Escape');
        const handle = world.locator('.board-name').filter({ hasText: 'Board' });
        const origin = await boxOf(handle);
        await page.mouse.move(origin.x + 8, origin.y + 5);
        await page.mouse.down();
        await page.mouse.move(origin.x + 38, origin.y + 5, { steps: 5 });
        await page.mouse.up();
        assert.ok(Math.abs((await boxOf(root)).x - before.x - 30) < 1);
        assert.equal(await row.count(), 0);
        await page.keyboard.press('h');
        await page.mouse.move(x + 30, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.press('v');
        await page.keyboard.press('Control+z');
        assert.ok(
            Math.abs((await boxOf(root)).x - before.x - 30) < 1,
            'Panning leaves the move undoable',
        );
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'shallow select moves a nested drawing as a unit and lets you descend into a rectangle',
    async ({ page }) => {
        async function draw(k: string, x: number, y: number, w: number, h: number): Promise<void> {
            await page.keyboard.press(k);
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + w, y + h, { steps: 8 });
            await page.mouse.up();
        }

        await draw('f', 500, 270, 420, 345);
        await draw('f', 550, 310, 300, 230);
        await draw('r', 615, 350, 120, 112);
        const chosen = page.locator('aside.left .item.chosen');
        const layers = page.locator('aside.left .item').filter({ hasText: 'Frame' });
        await layers.first().click();
        const frame = page.locator('.world > [data-layer]:not(.board-name)').first();
        const b = await boxOf(frame);
        await page.mouse.move(655, 397);
        await page.mouse.down();
        await page.mouse.move(695, 427, { steps: 10 });
        await checkLiveOutline(page, frame);
        await page.mouse.up();
        assert.equal((await boxOf(frame)).x, b.x + 40);
        await page.mouse.dblclick(695, 427);
        assert.equal(await layers.nth(1).evaluate((el) => el.classList.contains('chosen')), true);
        await page.mouse.dblclick(695, 427);
        assert.match(await chosen.innerText(), /Rectangle/);
        await page.keyboard.press('Escape');
        assert.equal(await layers.nth(1).evaluate((el) => el.classList.contains('chosen')), true);
        await page.keyboard.press('Escape');
        await page.mouse.click(695, 427);
        assert.equal(await layers.first().evaluate((el) => el.classList.contains('chosen')), true);
        await page.keyboard.down('Control');
        await page.mouse.click(695, 427);
        // Keep Control down to bypass parent-center snapping during this precise move.
        assert.match(await chosen.innerText(), /Rectangle/);
        const rect = frame.locator('[data-layer] [data-layer]').last();
        const initial = await checkLiveOutline(page, rect);
        await page.mouse.down();
        await page.mouse.move(715, 443, { steps: 4 });
        const dragged = await checkLiveOutline(page, rect);
        assert.equal(dragged.x, initial.x + 20);
        assert.equal(dragged.y, initial.y + 16);
        await page.mouse.up();
        await page.keyboard.up('Control');
    },
);

async function checkLiveOutline(page: Page, layer: Locator): Promise<Box> {
    const [bounds, outline] = await Promise.all([
        boxOf(layer),
        boxOf(page.locator('.world .selection')),
    ]);

    for (const key of ['x', 'y', 'width', 'height'] as const) {
        assert.ok(
            Math.abs(bounds[key] - outline[key]) < 1,
            `Live selection ${key} is ${outline[key]}, expected ${bounds[key]}`,
        );
    }

    return bounds;
}

scenario(
    'live outline follows Board during a drag and resize at 49% zoom',
    async ({ page, shot }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const board = page.locator('.world iframe').first();
        await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();
        const stage = page.locator('main.free-canvas');
        const scale = (await boxOf(board)).width / 1440;
        await stage.dispatchEvent('wheel', {
            deltaY: Math.log(scale / 0.49) / 0.0016,
            clientX: 800,
            clientY: 460,
        });
        await page
            .locator('button[data-tooltip="Fit"]')
            .filter({ hasText: '49%' })
            .waitFor({ timeout: 2000 });
        const before = await checkLiveOutline(page, board);
        const x = before.x + 175;
        const y = before.y + before.height - 85;
        await page.mouse.move(x, y);
        await page.mouse.down();

        for (const [dx, dy] of [
            [-25, -18],
            [-51, -50],
            [48, 30],
        ]) {
            await page.mouse.move(x + dx, y + dy, { steps: 5 });
            const bounds = await checkLiveOutline(page, board);
            assert.ok(
                Math.abs(bounds.x - before.x - dx) < 1 && Math.abs(bounds.y - before.y - dy) < 1,
            );

            if (dx === -51) {
                await shot('board-mid-drag');
            }
        }

        await page.mouse.up();
        const moved = await checkLiveOutline(page, board);
        const corner = await boxOf(page.locator('.selection [data-corner="se"]'));
        await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
        await page.mouse.down();
        await page.mouse.move(corner.x - 60, corner.y - 42, { steps: 6 });
        const resized = await checkLiveOutline(page, board);
        assert.ok(resized.width < moved.width - 50 && resized.height < moved.height - 35);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.deepEqual(await checkLiveOutline(page, board), moved);
    },
);

scenario(
    'restore previews for pages, components and linked views once without inserting copies',
    async ({ page, btn, shot, board, initial, request }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const live = page.locator('.world iframe');
        await page.frameLocator('.world iframe').first().getByText('Type in motion').waitFor();
        const heading = page
            .locator('.right label.prop')
            .filter({ hasText: 'heading' })
            .locator('input')
            .first();
        await heading.fill('Restored session');
        await heading.blur();
        await btn('All sizes').click();

        for (const [category, name] of [
            ['Pages', 'Lineup.vue'],
            ['Components', 'SessionCard.vue'],
        ]) {
            await projectAction(page, 'Project library');
            await page.locator('.library .tabs button').filter({ hasText: category }).click();
            await page
                .locator('details')
                .filter({ hasText: name })
                .locator('..')
                .getByRole('button', { name: 'Run & insert' })
                .click();
        }

        await live.nth(4).waitFor();

        function raw(): Promise<string | null> {
            return page.evaluate(() => localStorage.getItem('penbend.playground.v1'));
        }

        const saved = await raw();
        const calls: string[] = [];
        page.on('request', (req) => {
            if (req.url().endsWith('/vite-preview')) {
                calls.push(req.postDataJSON().path);
            }
        });
        await page.reload();
        await live.nth(4).waitFor({ timeout: 6000 });

        for (let i = 0; i < 3; i++) {
            await page
                .frameLocator('.world iframe[title$="/Board.vue"]')
                .nth(i)
                .getByText('Restored session')
                .waitFor();
        }

        await page
            .frameLocator('.world iframe[title$="/Lineup.vue"]')
            .getByText('Closing session')
            .waitFor();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]')
            .getByText('Type in motion')
            .waitFor();
        assert.deepEqual(calls.sort(), [
            'src/components/SessionCard.vue',
            'src/pages/Board.vue',
            'src/pages/Lineup.vue',
        ]);
        assert.equal(await live.count(), 5);
        assert.equal(await raw(), saved);
        await shot('auto-reconnect');
        await projectAction(page, 'Project library');
        await btn('Refresh previews').waitFor();
        assert.equal(await btn('Run & reconnect').count(), 0);

        // One missing entry must not block other files or force them to rebuild on retry.
        const index = request({ action: 'index' });
        index.entries = index.entries.filter((e) => ! e.path.endsWith('/Lineup.vue'));
        await page.route('**/vite-project', (route) => route.fulfill({ json: index }), {
            times: 1,
        });
        calls.length = 0;
        await page.reload();
        await page.getByText('File missing from the project library.', { exact: false }).waitFor();
        await live.nth(3).waitFor();
        assert.deepEqual(calls.sort(), ['src/components/SessionCard.vue', 'src/pages/Board.vue']);
        calls.length = 0;
        await projectAction(page, 'Retry previews');
        await live.nth(4).waitFor();
        assert.deepEqual(calls, ['src/pages/Lineup.vue']);
        assert.equal(await raw(), saved);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'restore previews only for the matching project, retry failures and respect Clear',
    async ({ page, btn, request }) => {
        await btn('New canvas').click();
        await page.locator('dialog.canvas-dialog').getByLabel('Canvas name').fill('Studio');
        await btn('Create canvas').click();
        await page.locator('dialog.canvas-dialog').waitFor({ state: 'hidden' });
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');

        function ready(): Promise<void> {
            return page.frameLocator('.world iframe').first().getByText('Type in motion').waitFor();
        }

        await ready();
        let builds = 0;
        page.on('request', (req) => {
            if (req.url().endsWith('/vite-preview')) {
                builds++;
            }
        });
        const other = { ...request({ action: 'index' }), id: '0'.repeat(24) };
        await page.route('**/vite-project', (route) => route.fulfill({ json: other }));
        await page.reload();
        const menu = await openProjectMenu(page);
        await menu.getByRole('menuitem', { name: 'Retry previews' }).waitFor({ timeout: 3000 });
        await page.keyboard.press('Escape');
        assert.equal(builds, 0);
        assert.equal(await page.locator('.world iframe').count(), 0);
        await page.unroute('**/vite-project');
        await page.route(
            '**/vite-preview',
            (route) => route.fulfill({ status: 422, json: { error: 'Build unavailable' } }),
            { times: 1 },
        );
        await projectAction(page, 'Retry previews');
        await page.getByText('Build unavailable', { exact: false }).first().waitFor();
        await projectAction(page, 'Retry previews');
        await ready();
        assert.equal(builds, 2);
        await projectAction(page, 'Project library');
        await btn('Clear').click();
        await page.reload();
        await page.getByText('Reconnect in Project library', { exact: true }).waitFor();
        assert.equal(builds, 2);
        await projectAction(page, 'Project library', 'Local Vite', 'Run & reconnect');
        await ready();
        await page.reload();
        await ready();
        assert.equal(builds, 4);
        assert.equal(await page.locator('.canvases [aria-current=page]').innerText(), 'Studio');

        // A successful build arriving after Clear must not silently reconnect.
        const build = createGate();
        await page.route(
            '**/vite-preview',
            async (route) => {
                await build.opened;
                await route.fallback();
            },
            { times: 1 },
        );
        const started = page.waitForRequest('**/vite-preview');
        await page.reload();
        await started;
        const skeleton = page.locator('.world [aria-busy="true"] [data-ui="skeleton"]').first();
        await skeleton.waitFor();
        assert.equal(await page.locator('.world .view-status').count(), 0);
        assert.equal(await page.getByText('Restoring preview…', { exact: true }).count(), 0);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(
            await skeleton.evaluate((el) => getComputedStyle(el).animationIterationCount),
            '1',
        );
        await projectAction(page, 'Project library');
        await btn('Clear').click();
        await page.locator('[data-tooltip="Close library"]').click();
        const finished = page.waitForResponse('**/vite-preview');
        build.open();
        await (await finished).finished();
        await page.getByText('Reconnect in Project library', { exact: true }).waitFor();
        assert.equal(await skeleton.count(), 0);
        assert.equal(await page.locator('.world iframe').count(), 0);
    },
);

scenario(
    'restore previews for the built-in Weekend example without a Vite connection',
    async ({ page }) => {
        await projectAction(page, 'Project library', 'Try example', 'Run & insert');
        const heading = page.frameLocator('.world iframe').first().getByText('A weekend away');
        await heading.waitFor();
        const calls: string[] = [];
        page.on('request', (req) => {
            if (req.url().includes('/vite-')) {
                calls.push(req.url());
            }
        });
        await page.reload();
        await heading.waitFor({ timeout: 4000 });
        assert.deepEqual(calls, []);
        await projectAction(page, 'Project library');
        await page.getByText('Weekend · Vue 3', { exact: true }).waitFor();
    },
);

scenario(
    'studio shell reveals a nested selection, keeps context across tabs and remembers appearance',
    async ({ page, btn, shot }) => {
        await btn('Use light appearance').waitFor({ timeout: 2000 });
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.waitFor();
        const row = page.locator('aside.left .item').filter({ hasText: 'SessionCard' }).first();
        await row.hover();
        assert.equal(await hit.evaluate((el) => getComputedStyle(el).outlineStyle), 'solid');
        await btn('Collapse Board').click();
        assert.equal(await row.count(), 0);
        await shot('studio-board');
        await hit.click({ position: { x: 10, y: 12 }, modifiers: ['Meta'] });
        await page.locator('.layer-tree .selected').filter({ hasText: 'SessionCard' }).waitFor();
        await page.locator('.right .instance').getByText('Instance', { exact: true }).waitFor();
        await shot('studio-selection');
        await shot(
            'studio-inspector',
            await boxOf(page.locator('aside.right')).then((b) => ({ ...b, height: 380 })),
        );
        await shot(
            'studio-layers',
            await boxOf(page.locator('aside.left')).then((b) => ({ ...b, height: 590 })),
        );
        await projectAction(page, 'Project library');
        await btn('Refresh previews').waitFor();
        await shot('studio-library');
        await page.locator('[data-tooltip="Close library"]').click();
        await btn('Components').click();
        await shot('studio-components');
        await shot(
            'studio-browser',
            await boxOf(page.locator('aside.left')).then((b) => ({ ...b, height: 500 })),
        );
        await btn('Theme').click();
        await btn('Search tokens').click();
        await page.getByLabel('Filter tokens').fill('lagoon');
        await btn('--color-lagoon').waitFor();
        assert.equal(await btn('--color-shell').count(), 0);
        await shot('studio-theme');
        await page.getByLabel('Filter tokens').fill('');
        await shot('studio-colors');
        await btn('Design').click();
        await page.locator('.layer-tree .selected').filter({ hasText: 'SessionCard' }).waitFor();
        await page.setViewportSize({ width: 1100, height: 740 });
        const toolbar = page.getByRole('group', { name: 'Responsive preview' });
        const tops = await toolbar
            .locator('button')
            .evaluateAll((nodes: HTMLElement[]) => nodes.map((el) => el.offsetTop));
        assert.equal(new Set(tops).size, 1, 'viewport buttons should stay on one row');
        await page.setViewportSize({ width: 1580, height: 970 });
        await btn('Use light appearance').click();
        await page.reload();
        await btn('Use dark appearance').waitFor();
        await hit.waitFor();
        await shot('studio-light');
        await btn('Components').click();
        await page.getByLabel('Find a component or page').fill('Lineup');
        await btn('Add Lineup to canvas').click();
        await page
            .frameLocator('.world iframe[title$="/Lineup.vue"]')
            .getByText('Closing session')
            .waitFor();
        await btn('Components').click();
        await page.getByLabel('Find a component or page').fill('SessionCard');
        await btn('Add SessionCard to canvas').click();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]')
            .getByText('Type in motion')
            .waitFor();
    },
);
scenario(
    'studio frame alignment follows flex direction and stroke edits undo',
    async ({ page, btn, shot }) => {
        await btn('Start with a frame F').click({ timeout: 2000 });
        await btn('Remove fill').click({ timeout: 2000 });
        const frame = page.locator('.world [data-layer]:not(.board-name)').first();
        assert.equal(
            await frame.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgba(0, 0, 0, 0)',
        );
        await btn('Add fill').click();
        assert.equal(
            await frame.evaluate((el) => getComputedStyle(el).backgroundColor),
            'rgb(255, 255, 255)',
        );
        await btn('Row').click();
        await btn('Align bottom left').click({ timeout: 2000 });
        const items = page.getByLabel('Align items', { exact: true });
        const justify = page.getByLabel('Justify', { exact: true });
        assert.equal(await items.inputValue(), 'flex-end');
        assert.equal(await justify.inputValue(), 'flex-start');
        await btn('Column').click();
        await btn('Align bottom left').click();
        assert.equal(await items.inputValue(), 'flex-start');
        assert.equal(await justify.inputValue(), 'flex-end');
        await btn('Add border').click();
        const stroke = page.getByLabel('Border width');
        assert.equal(await stroke.inputValue(), '1');
        await shot('studio-frame');
        await shot(
            'studio-layout',
            await boxOf(page.locator('aside.right')).then((b) => ({ ...b, height: 750 })),
        );
        await page.setViewportSize({ width: 1024, height: 740 });

        for (const panel of ['aside.left', 'aside.right']) {
            assert.ok(
                await page.locator(panel).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
                panel + ' overflows',
            );
        }

        await btn('Remove border').click();
        assert.equal(await stroke.count(), 0);
        await btn('Undo').click();
        assert.equal(await stroke.inputValue(), '1');
    },
);

async function drawAt(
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

scenario(
    'canvas gestures align nested siblings, measure insets and resize one edge',
    async ({ page, shot, btn }) => {
        await drawAt(page, 'f', 435, 205, 690, 460);
        await drawAt(page, 'r', 495, 275, 250, 180);
        await drawAt(page, 'o', 840, 485, 140, 140);
        const circle = page.locator('.world [data-layer] > [data-layer]').last();
        const { mouse, keyboard } = page;
        await mouse.move(910, 555);
        await mouse.down();
        await mouse.move(910, 349, { steps: 6 });
        assert.equal((await boxOf(circle)).y, 275);
        const clip = { x: 390, y: 155, width: 780, height: 560 };
        await shot('snap', clip);
        assert.ok(await page.locator('.canvas-guides .guide').count());
        await keyboard.down('Control');
        assert.equal((await boxOf(circle)).y, 279);
        await mouse.move(910, 348);
        assert.equal((await boxOf(circle)).y, 278);
        assert.equal(await page.locator('.canvas-guides .guide').count(), 0);
        await keyboard.up('Control');
        await mouse.move(910, 348);
        await mouse.up();
        await mouse.move(620, 354);
        await keyboard.down('Alt');
        const measures = page.locator('.distance span');
        assert.deepEqual(await measures.allTextContents(), ['95']);
        await shot('distance', clip);
        await mouse.move(1070, 590);
        assert.deepEqual(await measures.allTextContents(), ['405', '145', '70', '250']);
        await shot('insets', clip);
        await keyboard.up('Alt');
        assert.equal(await measures.count(), 0);
        await mouse.move(910, 415);
        await mouse.down();
        await mouse.move(925, 452, { steps: 4 });
        assert.deepEqual(await boxOf(circle), { x: 840, y: 275, width: 140, height: 180 });
        await mouse.up();
        await btn('Undo').click();
        assert.equal((await boxOf(circle)).height, 140);
        await mouse.move(980, 415);
        await keyboard.down('Shift');
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(1000, 425, { steps: 3 });
        assert.deepEqual(await boxOf(circle), { x: 820, y: 255, width: 180, height: 180 });
        await keyboard.press('Escape');
        await mouse.up();
        await keyboard.up('Alt');
        await keyboard.up('Shift');
        assert.equal((await boxOf(circle)).width, 140);
        await page
            .locator('.tree-line .item')
            .filter({ hasText: 'Rectangle' })
            .click({ modifiers: ['Shift'] });
        await btn('Align bottom').click();
        assert.equal((await boxOf(circle)).y, 315);
        await shot('align');
        await keyboard.press('Control+z');
        assert.equal((await boxOf(circle)).y, 275);
    },
);
scenario(
    'canvas gestures marquee, toggle, move and undo a group as one edit',
    async ({ page, shot, btn }) => {
        await drawAt(page, 'r', 460, 270, 160, 110);
        await drawAt(page, 'o', 790, 420, 120, 120);
        await drawAt(page, 'r', 980, 580, 120, 80);
        const { mouse, keyboard } = page;
        const layers = page.locator('.world > [data-layer]:not(.board-name)');
        const selected = page.locator('.tree-line .item.chosen');

        function coords(): Promise<number[][]> {
            return layers.evaluateAll((els) =>
                els.map((el) => {
                    const b = el.getBoundingClientRect();

                    return [b.x, b.y];
                }),
            );
        }

        const start = await coords();
        await mouse.move(940, 558);
        await mouse.down();
        await mouse.move(425, 232, { steps: 6 });
        assert.equal(await selected.count(), 2);
        assert.equal(await page.locator('.marquee').count(), 1);
        await shot('marquee');
        await mouse.up();
        await keyboard.down('Shift');
        await mouse.click(1030, 620);
        assert.equal(await selected.count(), 3);
        await mouse.click(1030, 620);
        await keyboard.up('Shift');
        assert.equal(await selected.count(), 2);
        await mouse.move(505, 315);
        await mouse.down();
        await mouse.move(535, 332, { steps: 4 });
        assert.deepEqual(await coords(), [[490, 287], [820, 437], start[2]]);
        await mouse.up();
        await btn('Undo').click();
        assert.deepEqual(await coords(), start);
        await keyboard.press('Shift+ArrowRight');
        assert.deepEqual(await coords(), [[470, 270], [800, 420], start[2]]);
        await keyboard.press('Control+d');
        assert.equal(await layers.count(), 5);
        await keyboard.press('Delete');
        assert.deepEqual(await coords(), [[470, 270], [800, 420], start[2]]);
        await keyboard.press('Control+z');
        assert.equal(await layers.count(), 5);
        await keyboard.press('Control+z');
        await keyboard.press('Control+z');
        assert.deepEqual(await coords(), start);
        await mouse.click(500, 310);
        await keyboard.down('Shift');
        await mouse.click(850, 480);
        await keyboard.up('Shift');
        assert.equal(await selected.count(), 2);
        await mouse.move(500, 310);
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(530, 328, { steps: 4 });
        assert.equal(await layers.count(), 5);
        await keyboard.press('Escape');
        await mouse.up();
        await keyboard.up('Alt');
        assert.deepEqual(await coords(), start);
        assert.equal(await selected.count(), 2);
    },
);

scenario(
    'canvas gestures show the CSS gap between live Vue cards at different zoom levels',
    async ({ page, btn, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const cards = page.locator('.world .site[data-site-name="SessionCard"]');
        await cards.last().waitFor();
        const first = await boxOf(cards.first());
        await page.keyboard.down('Meta');
        await page.mouse.click(first.x + 22, first.y + 28);
        await page.keyboard.up('Meta');
        const second = await boxOf(cards.last());
        await page.keyboard.down('Alt');
        await page.mouse.move(second.x + 30, second.y + 40);
        const gap = page.locator('.distance span');
        assert.deepEqual(await gap.allTextContents(), ['16']);
        await shot('vue-gap', {
            x: first.x - 28,
            y: first.y - 90,
            width: second.x + second.width - first.x + 56,
            height: first.height + 168,
        });
        const zoom = first.width;
        await btn('Zoom in').click();
        const after = await boxOf(cards.last());
        assert.ok(after.width > zoom);
        await page.mouse.move(after.x + 35, after.y + 44);
        assert.deepEqual(await gap.allTextContents(), ['16']);
        await page.keyboard.up('Alt');
        assert.equal(await gap.count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
scenario(
    'canvas gestures move all three linked previews together without editing their source',
    async ({ page, btn, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();
        await btn('All sizes').click();
        const views = page.locator('.world iframe');
        await page
            .frameLocator('.world iframe')
            .nth(2)
            .getByText('Type in motion', { exact: true })
            .waitFor();
        await page
            .locator('.world')
            .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

        function boxes(): Promise<DOMRect[]> {
            return views.evaluateAll((items) =>
                items.map((el) => el.getBoundingClientRect().toJSON()),
            );
        }

        const start = await boxes();
        const { mouse } = page;
        await mouse.move(start[0].x - 18, start[0].y + 80);
        await mouse.down();
        await mouse.move(start[2].right + 18, start[0].y + 180, { steps: 10 });
        await mouse.up();
        assert.equal(await page.locator('.canvas-guides .member').count(), 3);
        await mouse.move(start[1].x + 50, start[1].y + 105);
        await mouse.down();
        await mouse.move(start[1].x + 63, start[1].y + 155, { steps: 5 });
        await mouse.up();
        const moved = await boxes();

        for (const [i, b] of moved.entries()) {
            assert.ok(Math.abs(b.x - start[i].x - 13) < 1);
            assert.ok(Math.abs(b.y - start[i].y - 50) < 1);
            assert.ok(Math.abs(b.width - start[i].width) < 0.001);
            assert.equal(await views.nth(i).evaluate((el) => el.clientWidth), [1440, 768, 390][i]);
        }

        await shot('linked-selection');
        await btn('Undo').click();
        assert.deepEqual(await boxes(), start);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

const layoutClip = { x: 398, y: 190, width: 780, height: 420 };

async function gallery(page: Page): Promise<Locator> {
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

async function pullHandle(
    page: Page,
    handle: string,
    dx: number,
    dy: number,
    index = 0,
): Promise<void> {
    const grip = page.locator('[data-handle="' + handle + '"]').nth(index);
    await grip.waitFor({ timeout: 2000 });
    const b = await boxOf(grip);
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
}

scenario(
    'direct layout edits padding, gap and radius in one undo step each and respects responsive scope',
    async ({ page, btn, shot }) => {
        const images = await gallery(page);
        await btn('Row').click();
        await pullHandle(page, 'left', 28, 0);
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        assert.equal((await boxOf(images.first())).x, 484);
        await shot('padding', layoutClip);
        await page.mouse.up();
        await pullHandle(page, 'gap-x', 20, 0);
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '32');
        assert.equal((await boxOf(images.last())).x, 908);
        await shot('gap', layoutClip);
        await page.mouse.up();
        await btn('Undo').click();
        assert.equal((await boxOf(images.last())).x, 868);
        await btn('Redo').click();
        assert.equal((await boxOf(images.last())).x, 908);
        await pullHandle(page, 'bottom', 0, -14);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        await pullHandle(page, 'radius', 32, 32);
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '32');
        await shot('radius', layoutClip);
        await page.mouse.up();
        await shot('gallery');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await pullHandle(page, 'right', 16, 0);
        await page.mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '28');
        await page.getByLabel('Edit breakpoint').selectOption('base');
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '44');
        await page.reload();
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '32');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '28');
        await btn('Export').click();
        const source = await page.locator('pre.vue-source').innerText({ timeout: 2000 });
        assert.match(source, /padding:\s*44px[^]*@media \(max-width: 639px\)[^]*padding:\s*28px/);

        for (const rule of [/gap:\s*32px/, /border-radius:\s*32px/]) {
            assert.match(source, rule);
        }
    },
);
scenario(
    'direct layout shows a stable insertion marker in rows and columns, undo restores sibling order',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);

        function ids(): Promise<(string | undefined)[]> {
            return items.evaluateAll((els) => els.map((el) => el.dataset.layer));
        }

        const [a, b, c] = await ids();
        await btn('Row').click();
        await page.getByLabel('Padding', { exact: true }).fill('44');
        await page.getByLabel('Padding', { exact: true }).press('Enter');
        await page.getByLabel('Gap', { exact: true }).fill('32');
        await page.getByLabel('Gap', { exact: true }).press('Enter');
        const { mouse, keyboard } = page;
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).first().click();

        async function move(): Promise<void> {
            await mouse.move(535, 390);
            await mouse.down();
            await mouse.move(886, 403, { steps: 10 });
        }

        const beforeDrag = await boxOf(items.nth(1));
        await move();
        const marker = page.locator('.flow-marker');
        await marker.waitFor({ timeout: 2000 });
        const m = await boxOf(marker);
        assert.ok(Math.abs(m.x + m.width / 2 - 892) < 1);
        assert.deepEqual(await ids(), [a, b, c]);
        assert.ok((await boxOf(items.nth(1))).x < beforeDrag.x - 100);
        const outline = await boxOf(page.locator('.world .selection'));
        assert.ok(Math.abs(outline.x - (await boxOf(items.first())).x) < 2);
        await shot('reorder', layoutClip);
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal(await marker.count(), 0);
        assert.deepEqual(await boxOf(items.nth(1)), beforeDrag);
        assert.deepEqual(await ids(), [a, b, c]);
        await move();
        await mouse.up();
        assert.deepEqual(await ids(), [b, a, c]);
        await btn('Undo').click();
        assert.deepEqual(await ids(), [a, b, c]);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Column').click();
        await page.getByLabel('Height mode').selectOption('hug');
        await pullHandle(page, 'gap-y', 0, -20);
        await mouse.up();
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '12');
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).first().click();
        await mouse.move(540, 370);
        await mouse.down();
        await mouse.move(532, 695, { steps: 6 });
        assert.ok((await boxOf(marker)).width > 170);
        await mouse.up();
        assert.deepEqual(await ids(), [b, a, c]);
    },
);
scenario(
    'direct layout balances real free-frame photo gaps and toggles snapping mid-drag',
    async ({ page, shot }) => {
        const items = await gallery(page);
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).nth(1).click();
        const { mouse, keyboard } = page;
        await mouse.move(742, 383);
        await mouse.down();
        await mouse.move(762, 383, { steps: 4 });
        assert.equal(await page.locator('.distance').count(), 0);
        await mouse.move(746, 383, { steps: 4 });
        assert.equal((await boxOf(items.nth(1))).x, 696);
        assert.deepEqual(await page.locator('.distance span').allTextContents(), ['32', '32']);
        await shot('equal', layoutClip);
        await keyboard.down('Meta');
        assert.equal(await page.locator('.distance').count(), 0);
        assert.equal((await boxOf(items.nth(1))).x, 700);
        await keyboard.up('Meta');
        await mouse.up();
        assert.equal((await boxOf(items.nth(1))).x, 696);
        assert.equal(await page.locator('.distance').count(), 0);
    },
);
scenario(
    'direct layout maps zoomed drags to canvas units and inserts an outside layer between siblings',
    async ({ page, btn }) => {
        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 450, 260, 560, 270);
        await drawAt(page, 'r', 480, 300, 120, 100);
        await drawAt(page, 'r', 670, 300, 120, 100);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Row').click();
        const stage = page.locator('main.free-canvas');

        async function zoom(from: number, to: number): Promise<void> {
            await stage.dispatchEvent('wheel', {
                deltaY: Math.log(from / to) / 0.0016,
                clientX: 740,
                clientY: 395,
            });
            await page
                .locator('button[data-tooltip="Fit"]')
                .filter({ hasText: Math.round(100 * to) + '%' })
                .waitFor({ timeout: 2000 });
        }

        await zoom(1, 0.5);
        await pullHandle(page, 'top', 0, 8);
        await mouse.up();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '32');
        await zoom(0.5, 1.5);
        await pullHandle(page, 'gap-x', 30, 0);
        await mouse.up();
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '32');
        await keyboard.down('Meta');
        assert.equal(await page.locator('.layout-grip').count(), 0);
        await keyboard.up('Meta');
        await zoom(1.5, 1);
        await drawAt(page, 'o', 1060, 380, 100, 100);
        const items = page.locator('.world > [data-layer]:not(.board-name) > [data-layer]');
        const circle = page.locator('.world > [data-layer]:not(.board-name)').last();
        const id = await circle.getAttribute('data-layer');
        await mouse.move(1110, 430);
        await mouse.down();
        await mouse.move(620, 330, { steps: 10 });
        await page.locator('.flow-marker').waitFor({ timeout: 2000 });
        await mouse.up();
        assert.equal(await items.count(), 3);
        assert.equal(await items.nth(1).getAttribute('data-layer'), id);
        assert.equal((await boxOf(items.nth(1))).x, 634);
        await btn('Undo').click();
        assert.equal(await items.count(), 2);
        assert.equal((await boxOf(circle)).x, 1060);
    },
);

scenario(
    'direct layout generates a new Vue file with base CSS and a separate mobile override',
    async ({ page, btn, dialog, label, root }) => {
        await drawAt(page, 'f', 480, 220, 590, 300);
        await drawAt(page, 'r', 530, 280, 140, 130);
        await drawAt(page, 'o', 730, 270, 120, 120);
        await page.locator('.tree-line .item').filter({ hasText: 'Frame' }).first().click();
        await btn('Row').click();
        await pullHandle(page, 'top', 0, 20);
        await page.mouse.up();
        await pullHandle(page, 'gap-x', 10, 0);
        await page.mouse.up();
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await pullHandle(page, 'left', -16, 0);
        await page.mouse.up();
        await pullHandle(page, 'radius', 14, 14);
        await page.mouse.up();
        await projectAction(page, 'New Vue files');
        await label('Component name').fill('DirectLayoutSample');
        const file = root + '/src/components/DirectLayoutSample.vue';
        await btn('Build & review').click();
        const create = btn('Create 1 file');
        await create.waitFor();
        assert.equal(fs.existsSync(file), false);
        await create.click();
        await dialog.waitFor({ state: 'hidden' });
        const source = fs.readFileSync(file, 'utf8');
        const [base, mobile] = source.split('@media (max-width: 639px)');
        assert.match(base, /padding:\s*36px/);
        assert.match(base, /gap:\s*22px/);
        assert.match(mobile, /padding:\s*20px/);
        assert.match(mobile, /border-radius:\s*14px/);
    },
);

async function editSetting(page: Page, name: string, value: string | number): Promise<void> {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(String(value));
    await input.blur();
}

scenario(
    'appearance tools edit text metrics, scrub a preview, reuse canvas colors and export responsive CSS',
    async ({ page, btn, shot }) => {
        function edit(name: string, value: string | number): Promise<void> {
            return editSetting(page, name, value);
        }

        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 386, 208, 826, 546);
        await edit('Layer name', 'Field Notes');
        await edit('Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 803, 226, 391, 510);
        await btn('Lake Braies').click();
        await edit('Radius', 10);

        async function textAt(
            y: number,
            h: number,
            name: string,
            text: string,
            size: number,
        ): Promise<void> {
            await drawAt(page, 't', 427, y, 349, h);
            const area = page.locator('.direct-text');
            await area.fill(text);
            await area.blur();
            await edit('Layer name', name);
            await edit('Font size', size);
        }

        await textAt(252, 32, 'Edition', 'FIELD NOTES    /    04', 12);
        await edit('Letter spacing', 2);
        await edit('Custom fill', 'a34923');
        await textAt(671, 53, 'Location', 'Lago di Braies   ↗\nSouth Tyrol, Italy', 15);
        await edit('Line height', 22);
        await textAt(380, 171, 'Headline', 'Quiet\nhorizons.', 76);
        await pickFont(page, 'serif');
        await edit('Line height', 73);
        await edit('Letter spacing', -2.5);
        await btn('Italic').click();
        await edit('Custom fill', '#164b40');
        const hero = page
            .locator('.world [data-layer]')
            .getByText('Quiet horizons.', { exact: true })
            .first();

        function style(): Promise<string[]> {
            return hero.evaluate((el) => {
                const s = getComputedStyle(el);

                return [s.fontStyle, s.fontSize, s.lineHeight, s.letterSpacing, s.color];
            });
        }

        assert.deepEqual(await style(), ['italic', '76px', '73px', '-2.5px', 'rgb(22, 75, 64)']);
        await mouse.move(220, 500);
        await shot('typography');
        await shot('type-panel', { x: 1295, y: 0, width: 285, height: 670 });
        const start = await boxOf(page.locator('.type-drag').first());

        async function scrub(): Promise<void> {
            await mouse.move(start.x + 9, start.y + 9);
            await mouse.down();
            await mouse.move(start.x - 15, start.y + 9, { steps: 5 });
        }

        await scrub();
        assert.equal((await style())[1], '64px');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await style())[1], '76px');
        await scrub();
        await mouse.up();
        await btn('Undo').click();
        assert.equal((await style())[1], '76px');
        const picker = page.locator('.paint-picker:popover-open');
        await btn('Edit text color').click();
        await picker.waitFor({ timeout: 2000 });
        const square = await boxOf(picker.locator('.spectrum'));
        await mouse.move(square.x + 25, square.y + 20);
        await mouse.down();
        await mouse.move(square.x + 160, square.y + 45, { steps: 6 });
        assert.notEqual((await style())[4], 'rgb(22, 75, 64)');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await style())[4], 'rgb(22, 75, 64)');
        await mouse.click(square.x + 94, square.y + 76);
        assert.notEqual((await style())[4], 'rgb(22, 75, 64)');
        await btn('Close text color picker').click();
        await btn('Undo').click();
        assert.equal((await style())[4], 'rgb(22, 75, 64)');
        await btn('Choose text color token').click();
        await btn('Save as canvas token').click();
        await edit('New token name', 'pine');
        await btn('Create and link token').click();
        const link = page.locator('.paint-field .linked');
        assert.equal(await link.innerText(), 'pine');
        await shot('color-editor');
        await shot('color-panel', await boxOf(picker));
        await keyboard.press('Escape');
        await picker.waitFor({ state: 'hidden', timeout: 1500 });
        await btn('Detach color token').click();
        assert.equal(await link.count(), 0);
        await btn('Undo').click();
        assert.equal(await link.innerText(), 'pine');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await edit('Letter spacing', -0.8);
        await btn('Align text center').click();
        await btn('Underline').click();
        await btn('Export').click();
        const code = await page.locator('.vue-source').innerText();
        assert.match(code, /--pine: #164b40/);
        assert.match(code, /color: var\(--pine\)/);
        assert.match(code, /font-style: italic/);
        assert.match(code, /@media [^]*letter-spacing: -0.8px/);
        assert.match(code, /@media [^]*text-decoration-line: underline/);
        await page.reload();
        await page.locator('.tree-line .item').filter({ hasText: 'Headline' }).click();
        assert.equal(await link.innerText(), 'pine');
        await page.locator('.tree-line .item').filter({ hasText: 'Field Notes' }).first().click();
        await btn('Add border').click();
        await btn('Choose border color token').click();
        await picker.locator('[data-tooltip="--pine"]').click();
        assert.match(
            await page
                .locator('.world > [data-layer]:not(.board-name)')
                .first()

                .evaluate((el) => el.getAttribute('style') ?? ''),
            /border[^;]*var\(--pine\)/,
        );
        await btn('Undo').click();
        assert.equal(
            await page.getByLabel('Border color', { exact: true }).inputValue(),
            '#000000',
        );
    },
);
scenario(
    'appearance tools style a live Board heading, link project tokens and only apply on review',
    async ({ page, btn, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page
            .locator('.world .site[data-site-name="h1"] .text-hit')
            .first()
            .click({ modifiers: ['Meta'] });
        await componentAction(page, 'Edit inline CSS');
        const heading = page.frameLocator('.world iframe').first().locator('h1');
        // The live preview reports measured values asynchronously after each edit.
        const preview = await (await page
            .locator('.world iframe')
            .first()
            .elementHandle())!.contentFrame();

        async function rendered(property: string, value: string): Promise<void> {
            await preview!.waitForFunction(
                ([key, expected]) => {
                    const h1 = document.querySelector('h1');

                    return (
                        h1 && getComputedStyle(h1)[key as keyof CSSStyleDeclaration] === expected
                    );
                },
                [property, value],
                { timeout: 3000 },
            );
        }

        await pickFont(page, 'monospace');
        await rendered('fontFamily', 'monospace');
        await editSetting(page, 'Line height', 62);
        const tracking = page.getByLabel('Letter spacing', { exact: true });
        await tracking.fill('-1.6');
        await rendered('lineHeight', '62px');
        await page.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                ),
        );
        assert.equal(await tracking.inputValue(), '-1.6');
        await tracking.blur();
        await rendered('letterSpacing', '-1.6px');
        await btn('Italic').click();
        await page.waitForFunction(
            () =>
                document
                    .querySelector('.type-controls button[data-tooltip="Italic"]')
                    ?.getAttribute('aria-pressed') === 'true',
            null,
            { timeout: 2000 },
        );
        await btn('Edit text color').click();
        const picker = page.locator('.paint-picker:popover-open');
        await picker.waitFor({ timeout: 2000 });
        await shot('vue-picker');
        await picker.getByRole('button', { name: 'Tokens', exact: true }).click();
        await picker.locator('[data-tooltip="--color-lagoon"]').click({ timeout: 2000 });
        await rendered('color', 'rgb(22, 83, 77)');

        function css(): Promise<string[]> {
            return heading.evaluate((el) => {
                const s = getComputedStyle(el);

                return [s.fontStyle, s.lineHeight, s.letterSpacing, s.fontFamily, s.color];
            });
        }

        assert.deepEqual(await css(), ['italic', '62px', '-1.6px', 'monospace', 'rgb(22, 83, 77)']);
        await page.mouse.move(260, 620);
        await shot('vue-typography');
        await shot('vue-type-panel', { x: 1295, y: 0, width: 285, height: 747 });
        await btn('Reset typography').click();
        assert.equal(await btn('Reset typography').count(), 0);
        await btn('Undo').click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('h1')
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        const source = fs.readFileSync(board, 'utf8');

        for (const value of [
            'font-family: monospace',
            'letter-spacing: -1.6px',
            'line-height: 62px',
            'font-style: italic',
            'color: var(--color-lagoon)',
        ]) {
            assert.ok(source.includes(value), value);
        }
    },
);

scenario(
    'appearance tools grow click-created labels and keep token previews isolated from editor chrome',
    async ({ page, btn, shot }) => {
        await page.keyboard.press('t');
        await page.mouse.click(590, 345);
        const area = page.locator('.direct-text');
        assert.ok(
            await area.evaluate(
                (el: HTMLElement) =>
                    el.isContentEditable && el.parentElement?.hasAttribute('data-layer'),
            ),
        );
        await area.fill('Type\nstudy');
        await area.blur();
        const label = page.locator('.world > [data-layer]:not(.board-name)').first();
        await label.dblclick({ position: { x: 30, y: 12 } });
        await area.fill('Cancel this', { timeout: 1500 });
        await area.press('Escape');
        await area.waitFor({ state: 'hidden' });
        assert.equal(await label.innerText(), 'Type\nstudy');
        await editSetting(page, 'Font size', 64);
        await editSetting(page, 'Line height', 72);
        assert.equal((await boxOf(label)).height, 144);
        assert.equal(await page.getByLabel('H', { exact: true }).inputValue(), '144');
        await page.getByLabel('Height mode').selectOption('fixed');
        assert.equal((await boxOf(label)).height, 144);
        await btn('Undo').click();
        assert.equal(await page.getByLabel('Height mode').inputValue(), 'hug');
        await btn('Use light appearance').click();
        await editSetting(page, 'Custom fill', '05a');
        await btn('Choose text color token').click();
        await btn('Save as canvas token').click();
        await editSetting(page, 'New token name', 'z');
        await btn('Create and link token').click();
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.paint-field .linked').innerText(), 'z');
        assert.equal(await label.evaluate((el) => getComputedStyle(el).color), 'rgb(0, 85, 170)');
        assert.equal(
            await page
                .locator('.world')
                .evaluate((el) => getComputedStyle(el).getPropertyValue('--z').trim()),
            '1',
        );
        await btn('Edit text color').click();
        await shot('light-type');
        await page.keyboard.press('Escape');
        await btn('Undo').click();
        assert.equal(await page.locator('.paint-field .linked').count(), 0);
        await btn('Choose text color token').click();
        await page.locator('.token-list button').first().waitFor();
        assert.equal(await page.locator('.token-list [data-tooltip="--z"]').count(), 0);
    },
);

scenario(
    'layers panel renames, nests, reorders, hides and locks drawings',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(2800);
        const { mouse, keyboard } = page;

        function edit(name: string, value: string | number): Promise<void> {
            return editSetting(page, name, value);
        }

        const rows = page.locator('.tree-line .item');

        function row(name: string): Locator {
            return rows.filter({ hasText: name }).first();
        }

        const field = page.getByLabel('Rename layer', { exact: true });

        async function action(name: string, verb: string): Promise<void> {
            await row(name).hover();
            await btn(verb + ' ' + name).click();
        }

        async function drag(name: string, target: string, fraction = 0.5): Promise<void> {
            const start = await boxOf(row(name));
            const end = await boxOf(row(target));
            await mouse.move(start.x + 34, start.y + 12);
            await mouse.down();
            await mouse.move(end.x + 38, end.y + end.height * fraction, { steps: 5 });
        }

        await drawAt(page, 'f', 392, 219, 814, 522);
        await row('Frame').dblclick();
        await field.fill('Alpine journal');
        await keyboard.press('Enter');
        await edit('Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 802, 235, 388, 490);
        await btn('Dolomites').click();
        await edit('Radius', 12);
        await keyboard.press('F2');
        await field.fill('Cover photo');
        await keyboard.press('Enter');
        await action('Cover photo', 'Lock');
        await keyboard.down('Meta');
        await mouse.click(951, 514);
        await keyboard.up('Meta');
        assert.equal(await page.locator('.tree-line .chosen').innerText(), 'Alpine journal');
        await drawAt(page, 'f', 418, 252, 360, 437);
        await edit('Layer name', 'Story');
        await btn('Remove fill').click();

        async function label(
            y: number,
            h: number,
            name: string,
            text: string,
            size: number,
        ): Promise<void> {
            await drawAt(page, 't', 438, y, 330, h);
            const area = page.locator('.direct-text');
            await area.fill(text);
            await area.blur();
            await edit('Layer name', name);
            await edit('Font size', size);
        }

        await label(265, 43, 'Issue', 'ON FOOT     /     08', 13);
        await edit('Letter spacing', 2);
        await edit('Custom fill', '9d4619');
        await label(386, 184, 'Title', 'Into the\nDolomites', 68);
        await pickFont(page, 'serif');
        await edit('Letter spacing', -2.8);
        await edit('Line height', 65);
        await edit('Custom fill', '253d36');
        await label(633, 43, 'Location', 'Alta Via 1    ↗', 18);
        await drawAt(page, 'o', 475, 80, 54, 54);
        await edit('Layer name', 'Marker');
        await edit('Custom fill', 'd78958');
        await drag('Marker', 'Story');
        assert.equal(await page.locator('.drop-inside').count(), 1);
        await shot('nest');
        await shot('nest-panel', { x: 0, y: 181, width: 265, height: 277 });
        await mouse.up();

        function childIds(): Promise<number> {
            return page
                .locator(
                    '.world > div[data-layer]:not(.board-name) > div[data-layer] > div[data-layer]',
                )
                .count();
        }

        assert.equal(await childIds(), 4);
        await btn('Undo').click();
        assert.equal(await childIds(), 3);
        await drag('Marker', 'Story');
        await mouse.up();
        await drag('Marker', 'Issue', 0.15);
        assert.equal(await page.locator('.drop-before').count(), 1);
        await shot('reorder', { x: 0, y: 181, width: 265, height: 277 });
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal((await rows.allInnerTexts()).at(-1), 'Marker');
        await drag('Marker', 'Issue', 0.15);
        await mouse.up();
        assert.equal((await rows.allInnerTexts())[3], 'Marker');
        await action('Marker', 'Hide');
        assert.equal(await childIds(), 3);
        await row('Title').click();
        await row('Title').hover();
        await shot('workspace');
        await shot('panel', { x: 0, y: 0, width: 265, height: 550 });
        await btn('Use light appearance').click();
        await row('Title').hover();
        await shot('light');
        await shot('light-panel', { x: 0, y: 181, width: 265, height: 250 });
        await btn('Use dark appearance').click();
        await row('Title').dblclick();
        await field.fill('Chapter title');
        await shot('rename', { x: 0, y: 0, width: 265, height: 550 });
        await keyboard.press('Escape');
        assert.equal(await row('Title').count(), 1);
        await action('Story', 'Lock');
        assert.equal(await row('Title').isDisabled(), true);
        await keyboard.press('Backspace');
        await page.reload();
        await btn('Unlock Story').click();
        await btn('Show Marker').click();
        assert.equal(await childIds(), 4);
        await drag('Marker', 'Alpine journal');
        const root = await boxOf(page.locator('.drop-root'));
        await mouse.move(root.x + 44, root.y + 10);
        await mouse.up();
        assert.equal(await childIds(), 3);
        assert.equal((await rows.allInnerTexts()).at(-1), 'Marker');
        await btn('Unlock Cover photo').click();
        await row('Issue').click();
        await row('Location').click({ modifiers: ['Shift'] });
        await drag('Location', 'Alpine journal');
        await mouse.up();
        assert.equal(await childIds(), 1);
        await btn('Undo').click();
        assert.equal(await childIds(), 3);
        await action('Alpine journal', 'Lock');
        await mouse.move(345, 160);
        await mouse.down();
        await mouse.move(1245, 790, { steps: 5 });
        await mouse.up();
        assert.equal(await row('Alpine journal').isDisabled(), true);
        assert.equal(await page.locator('.tree-line .chosen').count(), 1);
        assert.equal(await page.locator('.tree-line .chosen').innerText(), 'Marker');
    },
);
scenario(
    'layers panel keeps linked Vue views together and source untouched',
    async ({ page, btn, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        await page.locator('.text-hit').first().waitFor();
        await btn('All sizes').click();
        const views = page.locator('.world iframe');
        await views.nth(2).waitFor();
        page.setDefaultTimeout(4000);
        const row = page.locator('.tree-line .item').first();
        await row.dblclick();
        await page.getByLabel('Rename layer').fill('Programme');
        await page.keyboard.press('Enter');
        await row.hover();
        await btn('Lock Programme').click();
        assert.equal(await page.locator('.world [inert] iframe').count(), 3);
        await shot('linked');
        await btn('Unlock Programme').click();
        await row.hover();
        await btn('Hide Programme').click();
        assert.equal(await views.count(), 0);
        await btn('Show Programme').click();
        await views.nth(2).waitFor();
        await page.locator('.text-hit').first().waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

scenario(
    'layers panel scrolls to distant frame and reveals its new child',
    async ({ page, btn }) => {
        await btn('Use light appearance').click();
        await drawAt(page, 'f', 450, 260, 650, 420);
        await editSetting(page, 'Layer name', 'Destinations');
        await drawAt(page, 'r', 400, 115, 130, 45);

        for (let i = 0; i < 32; i++) {
            await page.keyboard.press('Control+d');
        }

        await editSetting(page, 'Layer name', 'Featured');
        const rows = page.locator('.tree-line .item');
        const scroll = page.locator('.tree-scroll');
        const box = await boxOf(scroll);
        await rows.last().hover();
        assert.ok(await scroll.evaluate((el) => el.scrollTop > 0));
        await page.mouse.down();
        await page.mouse.move(90, box.y + 6, { steps: 10 });
        await page.waitForFunction(
            () => document.querySelector('.tree-scroll')?.scrollTop === 0,
            null,
            {
                timeout: 4200,
            },
        );
        const first = await boxOf(rows.first());
        await page.mouse.move(first.x + 45, first.y + first.height / 2);
        await page.mouse.up();
        assert.equal(await rows.nth(1).innerText(), 'Featured');
        await btn('Collapse Destinations').click();
        await page.keyboard.press('F2');
        await page.getByLabel('Rename layer').waitFor({ timeout: 1700 });
        await page.keyboard.press('Escape');
        assert.equal(await rows.nth(1).innerText(), 'Featured');
    },
);
scenario(
    'inspector groups Tailwind properties and insets dropdown arrows in both themes',
    async ({ page, btn, shot }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const hit = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await hit.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await hit.dblclick({ position: { x: 10, y: 10 } });
        await page.getByRole('navigation', { name: 'Component path' }).waitFor();
        await page.locator('aside.left .item').filter({ hasText: 'article' }).first().click();
        const panel = page.locator('aside.right');

        async function image(name: string): Promise<void> {
            await page.mouse.move(360, 139);
            const issues = await panel.evaluate((el) => {
                const bad = [];

                if (el.scrollWidth > el.clientWidth) {
                    bad.push('horizontal overflow');
                }

                for (const select of el.querySelectorAll('select')) {
                    const s = getComputedStyle(select);

                    // These lie on top of another field.
                    if (! select.offsetWidth || select.closest('.sized, .with-icon')) {
                        continue;
                    }

                    if (
                        ! ['none', 'base-select'].includes(s.appearance) ||
                        s.backgroundImage === 'none' ||
                        ! ['right ' + s.paddingLeft, 'calc(100% - ' + s.paddingLeft + ')'].includes(
                            s.backgroundPositionX,
                        )
                    ) {
                        bad.push([
                            select.getAttribute('aria-label'),
                            s.paddingLeft,
                            s.backgroundPositionX,
                        ]);
                    }
                }

                for (const value of el.querySelectorAll('.reading')) {
                    if (value.scrollWidth > value.clientWidth) {
                        bad.push(value.textContent);
                    }
                }

                return bad;
            });
            assert.deepEqual(issues, [], name + ' ' + JSON.stringify(issues));
            await shot(name, await boxOf(panel));
        }

        await componentAction(page, 'Edit Tailwind classes');

        function field(name: string): Locator {
            return panel.getByLabel('Tailwind ' + name, { exact: true });
        }

        await panel.getByRole('button', { name: 'Flex', exact: true }).click();
        await field('Wrap').waitFor();
        await field('Radius').selectOption('rounded-4xl');
        await panel.getByText('32px', { exact: true }).first().waitFor();
        assert.deepEqual(await panel.locator('.utility-group h4').allTextContents(), [
            'Size',
            'Spacing',
            'Typography',
            'Appearance',
        ]);
        assert.equal(await panel.locator('.utility button').count(), 1);
        await image('article');
        const clip = await boxOf(panel.locator('.instance'));
        await shot('tailwind', clip);
        await shot(
            'spacing',
            await boxOf(panel.getByRole('group', { name: 'Spacing', exact: true })),
        );
        await shot('workspace');
        const radiusMenu = field('Radius');
        await radiusMenu.click();
        await page.locator('select:open').waitFor();
        await page.mouse.move(400, 200);
        const trigger = await boxOf(radiusMenu);
        const last = await boxOf(radiusMenu.locator('option').last());
        assert.ok(last.y + last.height < trigger.y && last.x + last.width <= 1580);
        await shot('radius-menu', await boxOf(panel));
        await page.keyboard.press('Escape');
        assert.equal(await radiusMenu.inputValue(), 'rounded-4xl');
        await field('Padding').click();
        await page.locator('select:open').waitFor();
        await page.keyboard.press('End');
        const bottom = await boxOf(field('Padding').locator('option').last());
        assert.ok(bottom.y > 0 && bottom.y + bottom.height <= 970);
        await page.keyboard.press('Escape');
        assert.equal(await field('Padding').inputValue(), 'p-6');
        await btn('Use light appearance').click();
        await image('light');
        await shot('tailwind-light', clip);
        await page.setViewportSize({ width: 1250, height: 1030 });
        await image('narrow');
        await page.setViewportSize({ width: 1580, height: 970 });
        await btn('Use dark appearance').click();
        await panel.locator('[data-tooltip="Reset rounded-2xl"]').click();
        assert.equal(await field('Radius').inputValue(), 'rounded-2xl');
        await field('breakpoint').selectOption('md');
        await image('responsive');
        await field('md · Padding').selectOption('md:p-8');
        await field('breakpoint').selectOption('');
        assert.equal(await field('Padding').inputValue(), 'p-6');
        await field('Align items').selectOption('items-center');
        await panel.locator('[data-tooltip="Reset Align items"]').click();
        assert.equal(await field('Align items').inputValue(), '');
        await componentAction(page, 'Edit inline CSS');
        await image('inline');
    },
);
scenario(
    'searchable dropdown keeps readable hover and keyboard states in both themes',
    async ({ page, btn, shot }) => {
        await drawAt(page, 't', 440, 260, 490, 142);
        const area = page.locator('.direct-text');
        await area.fill('Field notes');
        await area.blur();

        for (const theme of ['dark', 'light']) {
            if (theme === 'light') {
                await btn('Use light appearance').click();
            }

            await page.mouse.move(400, 200);
            await btn('Font').click();
            const list = page.getByRole('listbox', { name: 'Font', exact: true });
            const search = page.getByRole('combobox', { name: 'Search fonts' });
            const row = list.getByRole('option', { name: 'sans-serif', exact: true });

            function color(): Promise<string> {
                return row.evaluate((el) => getComputedStyle(el).color);
            }

            function background(): Promise<string> {
                return row.evaluate((el) => getComputedStyle(el).backgroundColor);
            }

            const ink = await list.evaluate((el) => getComputedStyle(el).color);
            const selected = list.getByRole('option', { selected: true });
            const original = await selected.innerText();
            await row.hover();
            assert.equal(await selected.innerText(), original);
            assert.equal(
                await selected.evaluate((el) => getComputedStyle(el, '::before').width),
                '10px',
            );
            await shot(
                'font-' + theme,
                await boxOf(page.getByRole('dialog', { name: 'Font', exact: true })),
            );
            assert.equal(await color(), ink);
            const hover = await background();
            assert.notEqual(hover, 'rgba(0, 0, 0, 0)');
            await search.hover();
            await search.fill('sans-serif');
            await search.press('ArrowDown');
            assert.equal(await color(), ink);
            assert.equal(await background(), hover);
            assert.equal(
                await search.getAttribute('aria-activedescendant'),
                await row.getAttribute('id'),
            );
            await search.press('Escape');
            await list.waitFor({ state: 'hidden' });
        }
    },
);

scenario(
    'dropdown menus show the current option, support keyboard and pointer, and follow the theme',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(2800);
        await drawAt(page, 't', 440, 260, 490, 142);
        const area = page.locator('.direct-text');
        await area.fill('Field notes');
        await area.blur();
        const weight = page.getByLabel('Font weight', { exact: true });

        async function open(select: Locator, name: string): Promise<void> {
            await select.click();
            await page.locator('select:open').waitFor();
            await page.mouse.move(400, 200);
            const box = await boxOf(select);
            const clip = { x: box.x - 17, y: box.y - 15, width: box.width + 36, height: 313 };
            const style = await select.evaluate((el: HTMLSelectElement) => {
                const picker = getComputedStyle(el, '::picker(select)');

                return [
                    getComputedStyle(el).appearance,
                    picker.borderRadius,
                    picker.backgroundColor,
                    getComputedStyle(el.selectedOptions[0], '::before').width,
                ];
            });
            assert.deepEqual(style, [
                'base-select',
                '12px',
                name === 'light-menu' ? 'rgb(255, 255, 255)' : 'rgb(41, 41, 41)',
                '10px',
            ]);
            await shot(name, clip);
        }

        await open(weight, 'weight');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Escape');
        assert.equal(await weight.inputValue(), '400');
        await weight.click();
        await weight.getByRole('option', { name: 'Medium', exact: true }).click();
        assert.equal(await weight.inputValue(), '500');
        await weight.press('Space');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        assert.equal(await weight.inputValue(), '600');
        await btn('Use light appearance').click();
        await open(weight, 'light-menu');
        await page.keyboard.press('Escape');
        await projectAction(page, 'New Vue files');
        const files = page.locator('dialog.new-files');
        const existing = files.getByLabel('Existing component', { exact: true });
        await existing.click();
        await files.locator('select:open').waitFor();
        await page.keyboard.press('Escape');
        assert.ok(await files.isVisible());
        await existing.click();
        await existing.locator('option[value="src/components/SessionCard.vue"]').click();
        assert.equal(await existing.inputValue(), 'src/components/SessionCard.vue');
    },
);

scenario(
    'editing pass groups, frames, copies nested layers across canvases and pastes styles',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(3300);
        const { mouse, keyboard } = page;
        const rows = page.locator('.tree-line .item');
        const menu = page.locator('dialog.commands');
        const roots = page.locator('.world > [data-layer]:not(.board-name)');
        await drawAt(page, 'i', 474, 288, 312, 371);
        await btn('Kyoto').click();
        await editSetting(page, 'Radius', 23);
        await keyboard.press('Control+Alt+c');
        await drawAt(page, 'i', 806, 288, 312, 371);
        await btn('Lake Braies').click();
        await keyboard.press('Control+Alt+v');
        assert.equal(await page.getByLabel('Radius', { exact: true }).inputValue(), '23');
        await keyboard.down('Shift');
        await mouse.click(630, 427);
        await keyboard.up('Shift');
        assert.equal(await page.locator('.tree-line .chosen').count(), 2);
        await mouse.click(930, 350, { button: 'right' });
        await menu.waitFor();
        await menu.getByRole('option', { name: /Group selection/ }).hover();
        await shot('context');
        await shot('menu', await boxOf(menu));
        await menu.getByRole('option', { name: /Group selection/ }).click();
        assert.equal(await roots.count(), 1);
        assert.equal(await rows.first().innerText(), 'Group');
        assert.equal(await roots.locator('[data-layer]').count(), 2);
        await keyboard.press('Control+Shift+g');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Control+Alt+g');
        assert.equal(await rows.first().innerText(), 'Frame');
        await rows.first().click({ button: 'right' });
        await menu
            .getByRole('option', { name: /Copy Ctrl|Copy ⌘/ })
            .first()
            .click();
        await keyboard.press('Control+v');
        await keyboard.press('Control+v');
        assert.equal(await roots.count(), 3);
        assert.ok((await boxOf(roots.nth(1))).x < (await boxOf(roots.last())).x);
        await keyboard.press('Control+z');
        await keyboard.press('Control+z');
        await keyboard.press('Control+Shift+v');
        assert.equal(await roots.count(), 2);
        assert.deepEqual(await boxOf(roots.first()), await boxOf(roots.last()));
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 1);
        await btn('New canvas').click();
        await page.getByLabel('Canvas name').fill('Postcards');
        await btn('Create canvas').click();
        await page.getByRole('button', { name: /Start with a frame/ }).waitFor();
        await keyboard.press('Control+v');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.locator('[data-layer]').count(), 2);
        await keyboard.press('Control+x');
        assert.equal(await roots.count(), 0);
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 1);
    },
);
scenario(
    'editing pass handles per-edge styles, scrub cancellation, linked dimensions and opacity',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(3300);

        function edit(label: string, n: string | number): Promise<void> {
            return editSetting(page, label, n);
        }

        function value(name: string): Promise<string> {
            return page.getByLabel(name, { exact: true }).inputValue();
        }

        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 441, 283, 700, 400);
        await edit('Layer name', 'Gallery');
        await btn('Link dimensions').click();
        await edit('W', 630);
        assert.equal(await value('H'), '360');
        await btn('Undo').click();
        const width = page.locator('.metric span').getByText('W', { exact: true });

        async function drag(dx: number): Promise<void> {
            const box = await boxOf(width);
            await mouse.move(box.x + 4, box.y + 6);
            await mouse.down();
            await mouse.move(box.x + 4 + dx, box.y + 6, { steps: 5 });
        }

        await drag(70);
        assert.equal(await value('H'), '440');
        await keyboard.press('Escape');
        await mouse.up();
        assert.equal(await value('W'), '700');
        await btn('Row').click();
        await btn('Independent padding').click();
        await edit('Left padding', 42);
        await edit('Top padding', 32);
        const track = await boxOf(page.getByLabel('Radius slider'));
        await mouse.click(track.x + track.width * 0.5, track.y + 6);
        assert.equal(await value('Radius'), '50');
        await btn('Undo').click();
        assert.equal(await value('Radius'), '0');
        await btn('Independent corners').click();
        await edit('Top left radius', 48);
        await edit('Bottom right radius', 48);
        const root = page.locator('.world > [data-layer]:not(.board-name)').first();

        function css(): Promise<string[]> {
            return root.evaluate((el) => [
                getComputedStyle(el).padding,
                getComputedStyle(el).borderRadius,
            ]);
        }

        assert.deepEqual(await css(), ['32px 16px 16px 42px', '48px 0px']);
        await pullHandle(page, 'right', -8, 0);
        await mouse.up();
        assert.equal(await value('Right padding'), '24');
        await mouse.move(350, 120);
        await shot('inspector', await boxOf(page.locator('aside.right')));
        await btn('Export').click();
        const source = await page.locator('.vue-source').innerText();
        assert.match(source, /padding: 32px 24px 16px 42px/);
        assert.match(source, /border-radius: 48px 0px 48px 0px/);
    },
);
scenario(
    'editing pass searches commands, project files and tokens and identifies shared scope',
    async ({ page, btn, shot, board, initial }) => {
        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.waitFor();
        page.setDefaultTimeout(4300);
        const { keyboard } = page;

        async function search(term: string): Promise<void> {
            await keyboard.press('Meta+k');
            const input = page.getByLabel('Search commands', { exact: true });
            await input.fill(term);
        }

        const panel = page.locator('aside.right');
        await search('vue');
        await shot('palette');
        await shot('search', await boxOf(page.locator('dialog.commands')));
        await keyboard.press('Escape');
        await search('lagoon');
        await keyboard.press('Enter');
        assert.equal(await page.getByLabel('Filter tokens').inputValue(), '--color-lagoon');
        await btn('Design').click();
        await card.click({ position: { x: 10, y: 10 }, modifiers: ['Meta'] });
        await componentAction(page, 'View source');
        await panel
            .locator('.source-view')
            .getByText('SessionCard', { exact: false })
            .first()
            .waitFor();
        await shot('instance', { ...(await boxOf(panel)), height: 400 });
        await card.click({ position: { x: 10, y: 10 }, button: 'right' });
        await page.getByRole('option', { name: 'Edit component', exact: true }).click();
        await page.getByRole('navigation', { name: 'Component path' }).waitFor();
        await page.locator('.tree-line .item').filter({ hasText: 'article' }).first().click();
        await panel.locator('.instance').getByText('Shared', { exact: true }).waitFor();
        await shot('shared', { ...(await boxOf(panel)), height: 400 });
        await componentAction(page, 'Edit inline CSS');
        await btn('Independent corners').click();
        await editSetting(page, 'Top left radius', 32);
        await editSetting(page, 'Opacity', 74);
        await btn('Independent padding').click();
        await editSetting(page, 'Padding left', 36);
        await btn('Link dimensions').click();
        await editSetting(page, 'Width', 420);
        await shot('inline-metrics', await boxOf(panel));
        await btn('Done').click();
        const live = page.frameLocator('.world iframe').first();
        await live.locator('article[style*="420px"]').first().waitFor();
        const article = live.locator('article').filter({ hasText: 'Type in motion' }).first();
        assert.deepEqual(
            await article.evaluate((el) => [
                el.style.borderTopLeftRadius,
                el.style.opacity,
                el.style.paddingLeft,
                el.style.width,
                !! el.style.height,
            ]),
            ['32px', '0.74', '36px', '420px', true],
        );
        await search('SessionCard.vue');
        await keyboard.press('Enter');
        await page.locator('.world iframe').nth(1).waitFor();
        await search('Lineup.vue');
        await keyboard.press('Enter');
        await page.locator('.world iframe[title$="/Lineup.vue"]').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
scenario(
    'editing pass converts a group into a frame and navigates the light menu with the keyboard',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(3300);
        const { mouse, keyboard } = page;
        await btn('Use light appearance').click();
        await drawAt(page, 'i', 474, 288, 312, 371);
        await btn('Kyoto').click();
        await drawAt(page, 'i', 806, 288, 312, 371);
        await btn('Lake Braies').click();
        await keyboard.down('Shift');
        await mouse.click(630, 427);
        await keyboard.up('Shift');
        await keyboard.press('Meta+g');
        const rows = page.locator('.tree-line .item');
        assert.equal(await rows.first().innerText(), 'Group');
        await mouse.click(1050, 620, { button: 'right' });
        const menu = page.locator('dialog.commands');
        await menu.waitFor();
        const box = await boxOf(menu);
        assert.ok(box.y + box.height <= page.viewportSize()!.height);
        await menu.getByRole('option', { name: 'Convert to frame' }).hover();
        await shot('group-light');
        await shot('group-menu', box);
        await keyboard.press('ArrowDown');
        assert.match(await menu.locator('[aria-selected=true]').innerText(), /Ungroup/);
        await keyboard.press('ArrowUp');
        await keyboard.press('Enter');
        assert.equal(await rows.first().innerText(), 'Frame');
        await keyboard.press('Meta+Shift+g');
        assert.equal(await rows.count(), 2);
        await keyboard.press('Meta+z');
        assert.equal(await rows.first().innerText(), 'Frame');
    },
);
scenario(
    'canvas polish hugs content, formats text, previews fonts and follows breadcrumbs',
    async ({ page, btn, shot }) => {
        page.setDefaultTimeout(3200);
        await drawAt(page, 'f', 431, 233, 738, 487);
        await editSetting(page, 'Layer name', 'Postcard');
        await editSetting(page, 'Custom fill', 'F6F3E9');
        await drawAt(page, 'i', 827, 248, 327, 456);
        await btn('Kyoto').click();
        await editSetting(page, 'Radius', 12);
        await drawAt(page, 't', 488, 376, 320, 123);
        const area = page.locator('.direct-text');
        await area.fill('Kyoto');
        await area.blur();
        await editSetting(page, 'Layer name', 'Destination');
        assert.equal(await page.getByRole('toolbar', { name: 'Format text layer' }).count(), 0);
        await pickFont(page, 'serif');
        await editSetting(page, 'Font size', 72);
        const weight = page.getByLabel('Font weight', { exact: true });
        await weight.selectOption('700');
        const text = page.locator('.world [data-layer] > [data-layer]').last();

        function style(): Promise<string[]> {
            return text.evaluate((el) => [
                getComputedStyle(el).fontWeight,
                getComputedStyle(el).fontFamily,
            ]);
        }

        assert.deepEqual(await style(), ['700', 'serif']);
        await weight.click();
        await weight.locator('option[value="300"]').hover();
        assert.deepEqual(await style(), ['300', 'serif']);
        await page.keyboard.press('Escape');
        await page.waitForFunction(
            () =>
                getComputedStyle(
                    [...document.querySelectorAll('.world [data-layer] > [data-layer]')].at(-1)!,
                ).fontWeight === '700',
        );
        await page.locator('[data-corner="se"]').dblclick();
        assert.ok((await boxOf(text)).width < 300);
        assert.ok((await boxOf(text)).height < 120);
        await page.mouse.move(368, 121);
        await shot('drawn-text');
        const path = page.getByRole('navigation', { name: 'Selection path' });
        await path.getByRole('button', { name: 'Postcard' }).click();
        await page.locator('[data-corner="se"]').dblclick();
        assert.ok(
            (await boxOf(page.locator('.world > [data-layer]:not(.board-name)').first())).width <
                732,
        );
        await btn('Undo').click();
        assert.equal(
            (await boxOf(page.locator('.world > [data-layer]:not(.board-name)').first())).width,
            738,
        );
    },
);

async function atlasCanvas({ page }: Studio): Promise<FrameLocator> {
    await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');
    await page.locator('.world .site[data-site-name="SessionCard"]').first().waitFor();
    page.setDefaultTimeout(4900);

    return page.frameLocator('.world iframe').first();
}

scenario(
    'canvas polish drags a Tailwind gap, cancels it and changes padding only in the inspector',
    async (ctx) => {
        const { page, btn, shot, initial, board } = ctx;
        const live = await atlasCanvas(ctx);

        function row(name: string): Locator {
            return page.locator('.tree-line .item').filter({ hasText: name }).first();
        }

        await row('section').click();

        async function grip(side: string, dx: number, dy: number): Promise<void> {
            const g = page.locator('[data-vue-spacing="' + side + '"]').first();
            await g.waitFor();
            const b = await boxOf(g);
            const z = await page
                .locator('.world')
                .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
            await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
            await page.mouse.down();
            await page.mouse.move(b.x + b.width / 2 + z * dx, b.y + b.height / 2 + z * dy, {
                steps: 5,
            });
        }

        await grip('gap-x', 16, 0);
        await live.locator('section.gap-8').waitFor();
        await shot('gap');
        const gapButton = await boxOf(page.locator('[data-vue-spacing="gap-x"]').first());
        await shot('gap-detail', {
            x: gapButton.x - 220,
            y: gapButton.y - 156,
            width: 480,
            height: 355,
        });
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await live.locator('section.gap-4').waitFor();
        await page.locator('[data-vue-spacing="gap-y"][data-value="16"]').first().waitFor();
        await grip('gap-y', 0, 8);
        await page.mouse.up();
        await live.locator('section.gap-6').waitFor();
        const review = page.getByRole('button', { name: /^Review/ });
        await review.first().waitFor();
        await page.locator('[data-vue-spacing="gap-y"][data-value="24"]').first().waitFor();
        await grip('gap-y', 0, -8);
        await page.mouse.up();
        await live.locator('section.gap-4').waitFor();
        await review.first().waitFor({ state: 'detached' });
        await btn('Undo').click();
        await live.locator('section.gap-6').waitFor();
        await btn('Undo').click();
        await live.locator('section.gap-4').waitFor();
        await row('main').click();
        await componentAction(page, 'Edit Tailwind classes');
        const padding = page.getByLabel('Tailwind Padding', { exact: true });
        await padding.selectOption('p-12');
        await live.locator('main.p-12').waitFor();
        const bars = await page
            .locator('[data-vue-spacing]')
            .evaluateAll((list) => list.map((bar) => bar.getAttribute('data-vue-spacing')));
        assert.deepEqual(
            bars.filter((side) => ! side?.startsWith('gap')),
            [],
        );
        await padding.click();
        await page.locator('select:open option[value="p-3"]').hover();
        await live.locator('main.p-3').waitFor();
        await shot('preview');
        await page.keyboard.press('Escape');
        await live.locator('main.p-12').waitFor();
        await page
            .locator('.world .site[data-site-name="h1"] .text-hit')
            .first()
            .click({ modifiers: ['Meta'] });
        await componentAction(page, 'Edit inline CSS');
        await page.getByLabel('CSS width', { exact: true }).selectOption('fit-content');
        await live.locator('h1[style*="fit-content"],h1.w-fit').waitFor();
        await btn('Undo').click();
        await live.locator('h1:not([style*="fit-content"]):not(.w-fit)').waitFor();
        await btn('Italic').click();
        await live.locator('h1[style*="italic"]').waitFor();
        await shot('vue-type');
        const path = page.locator('.trail');
        const b = await boxOf(path);
        await shot('path', {
            x: b.x - 12,
            y: b.y - 12,
            width: b.width + 24,
            height: b.height + 24,
        });
        await path.getByRole('button', { name: 'main' }).click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('main.p-12')
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        assert.match(fs.readFileSync(board, 'utf8'), /bg-shell p-12/);
    },
);
scenario(
    'canvas polish swaps a Vue usage, preserves compatible overrides and applies only after review',
    async (ctx) => {
        const { page, btn, shot, initial, board } = ctx;
        const live = await atlasCanvas(ctx);
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await editSetting(page, 'title', 'Summer studio');
        await componentAction(page, 'Swap component');
        const dialog = page.locator('dialog.swap');
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog
            .frameLocator('iframe')
            .locator('h2')
            .filter({ hasText: 'Summer studio' })
            .waitFor();
        await dialog.getByText(/Drops incompatible props/).waitFor();
        await dialog.locator('button.primary:enabled').waitFor();
        await shot('swap', await boxOf(dialog));
        await btn('Swap').click();
        await live.locator('article.note h2').filter({ hasText: 'Summer studio' }).waitFor();
        await btn('Undo').click();
        await live.locator('article.bg-lagoon h2').filter({ hasText: 'Summer studio' }).waitFor();
        await btn('Redo').click();
        await live.locator('article.note h2').filter({ hasText: 'Summer studio' }).waitFor();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('dialog.project-changes')
            .frameLocator('iframe')
            .first()
            .locator('article.note h2')
            .filter({ hasText: 'Summer studio' })
            .waitFor();
        await page.getByRole('button', { name: /Apply .* to Board.vue/ }).click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden' });
        const result = fs.readFileSync(board, 'utf8');
        assert.match(result, /<WelcomeCard title="Summer studio"/);
        assert.doesNotMatch(result, /:afternoon="false"/);
        assert.match(result, /Colour studies/);
    },
);
scenario('canvas polish moves Vue siblings from Layers with undo and cancellation', async (ctx) => {
    const { page, shot, btn, board, initial } = ctx;
    const live = await atlasCanvas(ctx);

    function row(name: string): Locator {
        return page.locator('.tree-line .item').filter({ hasText: name }).first();
    }

    async function drag(): Promise<void> {
        const a = await boxOf(row('SessionCard'));
        const b = await boxOf(row('WelcomeCard'));
        await page.mouse.move(a.x + 14, a.y + 12);
        await page.mouse.down();
        await page.mouse.move(b.x + 15, b.y + 6, { steps: 5 });
        await page.locator('.tree-line.drop-before').waitFor();
    }

    await drag();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await live.locator('section > article.note:first-child').waitFor();
    await drag();
    assert.equal(await page.locator('.drop-root').count(), 0);
    await shot('layers', { x: 0, y: 186, width: 264, height: 464 });
    await page.mouse.up();
    await live.locator('section > article.bg-lagoon:first-child').waitFor();
    await btn('Undo').click();
    await live.locator('section > article.note:first-child').waitFor();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});
scenario(
    'canvas polish checks conditional swaps and standalone previews without writing',
    async (ctx) => {
        const { page, btn, board, initial, shot } = ctx;
        const live = await atlasCanvas(ctx);
        await page
            .locator('.world .site[data-site-name="SessionCard"]')
            .last()
            .click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await componentAction(page, 'Swap component');
        const dialog = page.locator('dialog.swap');
        await dialog.getByRole('button', { name: 'Track', exact: true }).click();
        await dialog.getByText(/Missing required props/).waitFor();
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog.locator('button.primary:enabled').waitFor();
        await dialog
            .frameLocator('iframe')
            .locator('article.note h2')
            .filter({ hasText: 'Colour studies' })
            .waitFor();
        await shot('conditional', await boxOf(dialog));
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await live.locator('article.bg-lagoon h2').filter({ hasText: 'Colour studies' }).waitFor();
        await page.keyboard.press('Meta+k');
        await page.getByLabel('Search commands', { exact: true }).fill('SessionCard.vue');
        await page.keyboard.press('Enter');
        await page.locator('.world iframe[title$="/SessionCard.vue"]').waitFor();
        await editSetting(page, 'title', 'Late summer');
        await componentAction(page, 'Swap component');
        await dialog.getByRole('button', { name: 'WelcomeCard' }).click();
        await dialog
            .frameLocator('iframe')
            .locator('article.note h2')
            .filter({ hasText: 'Late summer' })
            .waitFor();
        await btn('Swap').click();
        await page
            .frameLocator('.world iframe[title$="/WelcomeCard.vue"]:not(.incoming)')
            .locator('article.note h2')
            .filter({ hasText: 'Late summer' })
            .waitFor();
        await btn('Undo').click();
        await page
            .frameLocator('.world iframe[title$="/SessionCard.vue"]:not(.incoming)')
            .getByText('Late summer')
            .waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
scenario(
    'canvas polish previews tokens and radius on a shared component and cancels cleanly',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        await btn('Edit component').click();
        const item = page.locator('.tree-line .item').filter({ hasText: 'article' }).first();
        await item.click();

        function article(selector: string): Locator {
            return live.locator('article' + selector).filter({ hasText: 'Type in motion' });
        }

        await componentAction(page, 'Edit Tailwind classes');
        const radius = page.getByLabel('Tailwind Radius', { exact: true });
        await radius.click();
        await radius.locator('option[value="rounded-4xl"]').hover();
        await article('.rounded-4xl').waitFor();
        await shot('radius');
        await page.keyboard.press('Escape');
        await article('.rounded-2xl').waitFor();
        await componentAction(page, 'Edit inline CSS');
        await btn('Choose fill token').click();
        const token = page.locator('.paint-picker:popover-open [data-tooltip="--color-peach"]');
        await token.hover();
        await article('[style*="--color-peach"]').waitFor();
        await shot('color');
        await page.keyboard.press('Escape');
        await article(':not([style*="--color-peach"])').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
scenario(
    'canvas polish shows a drop line and moves a Vue component into another container on the canvas',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);

        function el(name: string): Locator {
            return page.locator('.world .site[data-site-name="' + name + '"]').first();
        }

        await el('SessionCard').click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        const { mouse } = page;
        const start = await boxOf(el('SessionCard'));
        const first = await boxOf(el('WelcomeCard'));
        await mouse.move(start.x + 24, start.y + 25);
        await mouse.down();
        await mouse.move(first.x + 22, first.y + 28, { steps: 7 });
        await page.locator('.template-marker:not(.inside)').waitFor();
        await shot('drop', { x: first.x - 48, y: first.y - 64, width: 545, height: 418 });
        const header = await boxOf(el('header'));
        await mouse.move(header.x + header.width / 2, header.y + header.height / 2, { steps: 8 });
        await page.locator('.template-marker.inside').waitFor();
        await shot('inside');
        await mouse.up();
        await live.locator('header article.bg-lagoon').waitFor();
        await btn('Undo').click();
        await live.locator('section article.bg-lagoon').first().waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);

function labRow(page: Page, name: string): Locator {
    return page.locator('.tree-line .item').filter({ hasText: name }).first();
}

scenario(
    'studio pass extracts an edited heading and keeps the prop live until grouped Apply',
    async (ctx) => {
        const { page, btn, shot, board, root, initial } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'h1').click();
        await componentAction(page, 'Edit inline CSS');
        await btn('Italic').click();
        await page.keyboard.press('Control+Alt+k');
        const lab = page.locator('dialog.lab');
        await lab.getByLabel('Component name').fill('StudioTitle');
        await shot('extract', await boxOf(lab));
        await btn('Create in draft').click();
        await labRow(page, 'StudioTitle').waitFor();
        await live.locator('h1[style*="italic"]').waitFor();
        const dest = root + '/src/components/StudioTitle.vue';
        assert.equal(fs.existsSync(dest), false);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await btn('StudioTitle.vue').waitFor();
        await shot('extracted-review', await boxOf(page.locator('dialog.project-changes')));
        await page
            .locator('dialog.project-changes')
            .getByRole('button', { name: /^Apply \d+ changes? to 2 files$/ })
            .click();
        await btn('Confirm update').click();
        await page.locator('dialog.project-changes').waitFor({ state: 'hidden', timeout: 12000 });
        assert.match(fs.readFileSync(dest, 'utf8'), /heading\?: string/);
        assert.match(fs.readFileSync(board, 'utf8'), /<StudioTitle :heading="heading"/);
    },
);
scenario('a font size that goes back over a class and a style leaves no change', async (ctx) => {
    const { page } = ctx;
    const live = await atlasCanvas(ctx);
    const title = live.locator('h2').filter({ hasText: 'Inside the studio' });

    // Vue leaves an empty attribute after the last style.
    async function markup(): Promise<string> {
        return (await title.evaluate((el) => el.outerHTML)).replace(' style=""', '');
    }

    const before = await markup();
    await page.locator('.tree-line .item').filter({ hasText: 'Inside the studio' }).last().click();
    const field = page.locator('aside.right').getByLabel('Font size', { exact: true });
    const review = page.getByRole('button', { name: /^Review \d+$/ });
    assert.equal(await field.inputValue(), '36');

    async function size(value: string): Promise<void> {
        await field.fill(value);
        await field.press('Enter');
    }

    // A new class needs a build of the project.
    async function expectSize(value: string): Promise<void> {
        for (let i = 0; i < 200; i++) {
            if ((await title.evaluate((el) => getComputedStyle(el).fontSize)) === value) {
                return;
            }

            await page.waitForTimeout(50);
        }

        assert.fail('The title is not ' + value + ': ' + (await markup()));
    }

    // The page shows a new class after a short time. The field does not go back in that time.
    await field.evaluate((input: HTMLInputElement) => {
        const seen = new Set<string>();
        Object.assign(window, { seen });
        requestAnimationFrame(function look() {
            seen.add(input.value);
            requestAnimationFrame(look);
        });
    });
    await size('48');
    await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.clear());
    await expectSize('48px');
    await page.waitForTimeout(200);
    assert.deepEqual(
        await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]),
        ['48'],
    );
    await size('36');
    await expectSize('36px');
    await review.first().waitFor({ state: 'detached' });

    // Tailwind has a class for 48 pixels, and not for 37.
    for (const steps of [['48'], ['37'], ['48', '37'], ['37', '48']]) {
        for (const step of steps) {
            await size(step);
            await expectSize(step + 'px');
            await review.first().waitFor();
        }

        await size('36');
        await expectSize('36px');
        await review.first().waitFor({ state: 'detached' });
        assert.equal(await markup(), before, steps.join(' → '));
    }
});
scenario('studio pass compares, saves, applies and promotes a component variant', async (ctx) => {
    const { page, btn, shot, root } = ctx;
    const live = await atlasCanvas(ctx);
    await labRow(page, 'SessionCard').click();
    await componentAction(page, 'View source');
    await page.locator('.source-view').waitFor();
    const panel = await boxOf(page.locator('.studio .right'));
    await shot('instance-controls', { ...panel, height: 435 });
    await componentAction(page, 'Explore variants');
    const lab = page.locator('dialog.lab');
    await lab.getByLabel('Variant name').fill('Evening');
    await lab.getByLabel('title', { exact: true }).fill('Evening workshop');
    await lab.frameLocator('iframe').last().getByText('Evening workshop').waitFor();
    await lab.frameLocator('iframe').first().getByText('Type in motion').waitFor();
    await page.getByLabel('Variant name').focus();
    await shot('variants', await boxOf(lab));
    await btn('Save variants').click();
    await componentAction(page, 'Explore variants');
    await btn('Use on instance').click();
    await live.getByText('Evening workshop').waitFor();
    await btn('Undo').click();
    await live.getByText('Type in motion').waitFor();
    await labRow(page, 'SessionCard').click();
    await componentAction(page, 'Explore variants');
    await btn('Set shared defaults').click();
    await page.locator('.component-path').getByText('Shared', { exact: true }).waitFor();
    await live.getByText('Evening workshop').waitFor();
    await btn('Done').click();
    await live.getByText('Evening workshop').waitFor();
    await live.getByText('Colour studies').waitFor();
    assert.doesNotMatch(
        fs.readFileSync(root + '/src/components/SessionCard.vue', 'utf8'),
        /Evening workshop/,
    );
    await page
        .locator('aside.right header')
        .getByRole('button', { name: /^Review(?: \d+)?$/ })
        .click();
    await page
        .locator('dialog.project-changes')
        .getByRole('button', { name: /^Apply \d+ changes? to [^/]+\.(?:vue|tsx|jsx)$/ })
        .click();
    await btn('Confirm update').click();
    await page.locator('dialog.project-changes').waitFor({ state: 'hidden', timeout: 12000 });
    assert.match(
        fs.readFileSync(root + '/src/components/SessionCard.vue', 'utf8'),
        /Evening workshop/,
    );
    assert.equal(fs.readFileSync(ctx.board, 'utf8'), ctx.initial);
});
scenario(
    'studio pass targets the viewport and resets a single responsive override',
    async (ctx) => {
        const { page, btn, shot } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'main').click();
        await componentAction(page, 'Edit Tailwind classes');
        const bp = page.getByLabel('Tailwind breakpoint');
        assert.equal(await bp.inputValue(), '');
        await btn('Tablet').click();
        const padding = page.getByLabel('Tailwind md · Padding', { exact: true });
        await padding.waitFor();
        assert.equal(await bp.inputValue(), 'md');
        await padding.selectOption('md:p-12');
        await live.locator('main[class*="md:p-12"]').waitFor();
        await padding.scrollIntoViewIfNeeded();
        const box = await boxOf(page.locator('.right'));
        await shot('scope', box);
        await btn('All sizes').click();
        await page.locator('.world iframe').nth(2).waitFor();
        await page.frameLocator('.world iframe').nth(2).locator('main[class*="md:p-12"]').waitFor();
        const widths = [];

        for (let i = 0; i < 3; i++) {
            widths.push(
                await page
                    .frameLocator('.world iframe')
                    .nth(i)
                    .locator('main')
                    .evaluate((el) => getComputedStyle(el).paddingTop),
            );
        }

        assert.deepEqual(widths, ['48px', '48px', '32px']);
        await page.waitForTimeout(260);
        await shot('responsive');
        await btn('Tablet').click();
        await labRow(page, 'main').click();
        await componentAction(page, 'Edit Tailwind classes');
        await btn('Reset md · Padding').click();
        await live.locator('main:not([class*="md:p-12"])').waitFor();
        await btn('Mobile').click();
        await page.getByLabel('Tailwind Padding', { exact: true }).waitFor();
        assert.equal(await bp.inputValue(), '');
    },
);
scenario(
    'studio pass inspects token usage and applies a reviewed font without writing preview tokens',
    async (ctx) => {
        const { page, btn, shot, root } = ctx;
        const css = root + '/src/style.css';
        fs.appendFileSync(
            css,
            '\n:root { --radius-tile: 12px; --shadow-tile: 0 2px 6px #000; --space-panel: 10px; }\n',
        );
        const before = fs.readFileSync(css, 'utf8');
        const live = await atlasCanvas(ctx);
        await btn('Theme').click();
        const left = page.locator('.studio .left');

        for (const name of ['Spacing', 'Font family', 'Radius', 'Shadows', 'Colors']) {
            await left.locator('summary').filter({ hasText: name }).first().waitFor();
        }

        await btn('--font-display').click();
        await left
            .locator('.refs')
            .getByText(/Board.vue.*font-display/)
            .first()
            .waitFor();
        await editSetting(page, 'Value of --font-display', 'Arial, sans-serif');
        await live.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
        await page.waitForTimeout(100);
        assert.match(
            await live.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily),
            /Arial/,
        );
        await shot('tokens', { ...(await boxOf(left)), height: 555 });
        assert.equal(fs.readFileSync(css, 'utf8'), before);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        await btn('Apply 1 change to style.css').click();
        await page.locator('dialog.review').waitFor({ state: 'hidden', timeout: 12000 });
        assert.equal(
            fs.readFileSync(css, 'utf8'),
            before.replace('Georgia, serif', 'Arial, sans-serif'),
        );
    },
);
scenario(
    'studio pass copies Vue style and Option-drags one component within the page grid',
    async (ctx) => {
        const { page, btn, shot, board, initial } = ctx;
        const live = await atlasCanvas(ctx);
        await labRow(page, 'h1').click();
        await componentAction(page, 'Edit inline CSS');
        await btn('Italic').click();
        await page.keyboard.press('Control+Alt+c');
        await labRow(page, 'Design sessions').click();
        await page.keyboard.press('Control+Alt+v');
        await live.locator('header span[style*="italic"]').waitFor();
        const heading = page.locator('.world .site[data-site-name="h1"]').first();
        await heading.click({ button: 'right', modifiers: ['Meta'] });
        await page.getByText('Copy style', { exact: true }).first().waitFor();
        await shot('context');
        await shot(
            'commands',
            await page
                .getByRole('option', { name: /Copy style/ })
                .first()
                .evaluate((el) => el.closest('dialog')!.getBoundingClientRect().toJSON()),
        );
        await page.keyboard.press('Escape');
        const card = page.locator('.world .site[data-site-name="SessionCard"]').first();
        await card.click({ modifiers: ['Meta'], position: { x: 12, y: 12 } });
        const origin = await boxOf(card);
        const target = await boxOf(
            page.locator('.world .site[data-site-name="WelcomeCard"]').first(),
        );
        const { mouse } = page;
        await mouse.move(origin.x + 24, origin.y + 23);
        await page.keyboard.down('Alt');
        await mouse.down();
        await mouse.move(target.x + 22, target.y + 28, { steps: 7 });
        await page.locator('.template-hint').filter({ hasText: 'Copy' }).waitFor();
        await shot('copy', { x: target.x - 48, y: target.y - 64, width: 545, height: 418 });
        await mouse.up();
        await page.keyboard.up('Alt');
        await live.locator('section > article.bg-lagoon:first-child').waitFor();
        assert.equal(await live.getByText('Type in motion').count(), 2);
        assert.equal(await page.locator('.world > [data-layer]:not(.board-name)').count(), 1);
        await btn('Undo').click();
        await live
            .locator('section > article.bg-lagoon:first-child')
            .waitFor({ state: 'detached' });
        await live.getByText('Type in motion', { exact: true }).first().waitFor();
        assert.equal(await live.getByText('Type in motion').count(), 1);
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
    },
);
scenario(
    'studio pass resets one mobile drawing property and keeps the others',
    async ({ page, btn, shot }) => {
        await gallery(page);
        await btn('Row').click();
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await editSetting(page, 'Gap', 27);
        await editSetting(page, 'Padding', 24);
        const pad = page.locator('[data-tooltip="Reset Padding to Base"]');
        await pad.waitFor();
        await shot('drawing', {
            ...(await boxOf(page.locator('.studio .right'))),
            height: 555,
        });
        await pad.click();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '16');
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '27');
        await btn('Undo').click();
        assert.equal(await page.getByLabel('Padding', { exact: true }).inputValue(), '24');
    },
);

scenario(
    'project components drop into a zoomed nested row and click into a selected frame',
    async ({ page, btn, root, shot }) => {
        fs.writeFileSync(
            root + '/src/components/Action.vue',
            '<template><button style="width: 86px; height: 34px;">Action</button></template>',
        );
        await drawAt(page, 'f', 450, 180, 620, 450);
        await drawAt(page, 'f', 500, 240, 470, 260);
        await drawAt(page, 'r', 550, 300, 150, 80);
        const outer = page.locator('.world > [data-layer]:not(.board-name)').first();
        const inner = outer.locator(':scope > [data-layer]').first();
        const rows = page.locator('.tree-line .item').filter({ hasText: 'Frame' });
        await rows.nth(1).click();
        await btn('Row').click();
        await page
            .locator('main.free-canvas')
            .dispatchEvent('wheel', { deltaY: Math.log(2) / 0.0016, clientX: 740, clientY: 395 });
        await page.locator('button[data-tooltip="Fit"]').filter({ hasText: '50%' }).waitFor();
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        const grip = await boxOf(
            page.locator('.library .component-grip[data-tooltip*="Action.vue"]'),
        );
        const target = await boxOf(inner);
        await page.mouse.move(grip.x + 12, grip.y + 10);
        await page.mouse.down();
        await page.mouse.move(target.x + 14, target.y + 16, { steps: 10 });
        await shot('nested-hover');
        await page.locator('.template-marker[data-direction=vertical]').waitFor({ timeout: 2000 });
        await page.mouse.up();
        const kids = inner.locator(':scope > [data-layer]');
        await kids.first().frameLocator('iframe').getByText('Action').waitFor();
        assert.equal(await kids.count(), 2);
        assert.equal((await boxOf(kids.first())).width, 43);
        await rows.nth(1).click();
        await btn('Components').click();
        await page.locator('.component-grip[data-tooltip$="/Action.vue"]').click();
        await kids.nth(2).frameLocator('iframe').getByText('Action').waitFor();
        assert.equal(await kids.count(), 3);
    },
    { write: false },
);

scenario(
    'wrap shortcuts preserve frames and infer flex order, direction and gap',
    async ({ page, btn, shot }) => {
        const { keyboard, mouse } = page;
        const roots = page.locator('.world > [data-layer]:not(.board-name)');
        await keyboard.press('Shift+f');
        await mouse.click(470, 208);
        assert.equal(await roots.count(), 0);
        await drawAt(page, 'i', 810, 292, 246, 308);
        await btn('Kyoto').click();
        await drawAt(page, 'i', 538, 292, 246, 308);
        await btn('Lake Braies').click();
        await keyboard.down('Shift');
        await mouse.click(952, 467);
        await keyboard.up('Shift');
        const left = await boxOf(roots.nth(1));
        const right = await boxOf(roots.first());
        await keyboard.press('Shift+f');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.evaluate((el) => el.style.display), '');
        const children = roots.locator(':scope > [data-layer]');
        assert.deepEqual(await boxOf(children.first()), right);
        assert.deepEqual(await boxOf(children.last()), left);
        await keyboard.press('Control+Shift+g');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Shift+a');
        assert.equal(await roots.count(), 1);
        assert.equal(await roots.evaluate((el) => getComputedStyle(el).flexDirection), 'row');
        assert.equal(await page.getByLabel('Gap', { exact: true }).inputValue(), '26');
        assert.deepEqual(await boxOf(children.first()), left);
        assert.deepEqual(await boxOf(children.last()), right);
        await mouse.move(460, 178);
        await shot('flex-row');
        await page.getByLabel('Gap', { exact: true }).focus();
        await keyboard.press('Shift+f');
        await keyboard.press('Shift+a');
        assert.equal(await children.count(), 2);
        await keyboard.press('Tab');
        await mouse.click(410, 110);
        await keyboard.press('Control+z');
        assert.equal(await roots.count(), 2);
        await keyboard.press('Control+Shift+z');
        await page.reload();
        assert.equal(await roots.count(), 1);
        assert.equal(await children.count(), 2);
        await page.locator('.tree-line .item').first().click({ button: 'right' });
        const menu = page.locator('dialog.commands');
        await menu.getByRole('option', { name: /Wrap in flex/ }).hover();
        await shot('wrap-shortcuts', await boxOf(menu));
    },
);

scenario('wrap shortcuts edit a Vue layer in the draft only', async (ctx) => {
    const { page, board, initial } = ctx;
    const live = await atlasCanvas(ctx);
    page.setDefaultTimeout(12000);
    await labRow(page, 'h1').click();
    await page.keyboard.press('Shift+a');
    await live.locator('div[class="flex"] > h1').waitFor();
    await labRow(page, 'h1').click();
    await page.keyboard.press('Shift+f');
    await live.locator('div[class="flex"] > div > h1').waitFor();
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});

async function frameNumber(page: Page, label: string, n: string | number): Promise<void> {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(String(n));
    await field.press('Enter');
}

function frameRoots(page: Page): Locator {
    return page.locator('.world > [data-layer]:not(.board-name)');
}

scenario(
    'frame tools offer device and custom sizes without nesting or overlap',
    async ({ page, btn, shot }) => {
        const roots = frameRoots(page);
        await page.keyboard.press('f');
        await shot('presets');

        for (const [name, w, h] of [
            ['Desktop', 1440, 960],
            ['Tablet', 768, 1024],
            ['Mobile', 390, 844],
        ]) {
            if (name !== 'Desktop') {
                await page.keyboard.press('f');
            }

            await btn('Create ' + name + ' frame').click();
            assert.deepEqual(
                await roots.last().evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight]),
                [w, h],
            );
        }

        await page.keyboard.press('f');
        await btn('Custom').click();
        await page.getByLabel('Frame width').fill('880');
        await page.getByLabel('Frame height').fill('558');
        await btn('Create frame').click();
        const boxes = await roots.evaluateAll((els: HTMLElement[]) =>
            els.map((el) => [el.offsetLeft, el.offsetWidth, el.offsetHeight]),
        );
        assert.equal(boxes.length, 4);
        assert.deepEqual(boxes.at(-1)?.slice(1), [880, 558]);
        boxes.slice(1).forEach(([x], i) => assert.ok(x >= boxes[i][0] + boxes[i][1]));
        await page.keyboard.press('1');
        await page.mouse.move(411, 128);
        await shot('sizes');
    },
);
scenario(
    'frame tools wrap, constrain, span and restore a gallery grid',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        const frame = frameRoots(page).first();
        await page.getByLabel('HTML tag').selectOption('section');
        await btn('Row').click();
        await page.getByLabel('Wrap', { exact: true }).check();
        await page.getByLabel('Height mode').selectOption('hug');
        await page.locator('.size-limits summary').click();
        await frameNumber(page, 'Max width', 404);
        assert.equal((await boxOf(frame)).width, 404);
        assert.equal((await boxOf(items.last())).y - (await boxOf(items.first())).y, 212);
        assert.equal((await boxOf(page.locator('.world .selection'))).width, 404);
        await shot('wrap');
        await frameNumber(page, 'Max width', '');
        await page.locator('.size-limits summary').click();
        await btn('Grid').click();
        await frameNumber(page, 'Rows', 2);
        await frameNumber(page, 'Row gap', 16);
        await frameNumber(page, 'Column gap', 16);
        // All three fill children still contribute their natural sizes while the parent hugs.

        const rows = page.locator('.tree-line .item').filter({ hasText: 'Image' });

        for (let i = 0; i < 3; i++) {
            await rows.nth(i).click();
            await page.getByLabel('Width mode').selectOption('fill');
            await page.getByLabel('Height mode').selectOption('fill');

            if (! i) {
                await frameNumber(page, 'Row span', 2);
            }
        }

        await labRow(page, 'Frame').click();
        assert.equal((await boxOf(frame)).height, 448);
        await page.getByLabel('Height mode').selectOption('fixed');
        await page.mouse.move(480, 119);
        await shot('grid');
        await page.getByLabel('Edit breakpoint').selectOption('mobile');
        await frameNumber(page, 'Columns', 1);
        await page.locator('.size-limits summary').click();
        await frameNumber(page, 'Max width', 390);
        assert.equal((await boxOf(frame)).width, 390);
        await btn('Export').click();
        const source = await page.locator('.vue-source').innerText();
        assert.ok(source.includes('<section class='));
        assert.ok(source.includes('grid-row: span 2'));
        assert.ok(source.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'));
        assert.ok(source.split('@media (max-width: 639px)')[1].includes('max-width: 390px'));
        await page.reload();
        assert.equal(await frame.getAttribute('data-tag'), 'section');
        assert.deepEqual(
            await items.evaluateAll((els: HTMLElement[]) =>
                els.map((el) => [el.offsetWidth, el.offsetHeight]),
            ),
            [
                [322, 416],
                [322, 200],
                [322, 200],
            ],
        );
    },
);

scenario(
    'frame tools reorder across grid rows before release, with cancel and undo',
    async ({ page, btn }) => {
        const images = await gallery(page);
        await btn('Grid').click();
        await frameNumber(page, 'H', 480);
        await frameNumber(page, 'Rows', 2);

        function ids(): Promise<(string | undefined)[]> {
            return images.evaluateAll((els) => els.map((el) => el.dataset.layer));
        }

        const [a, b, c] = await ids();
        await page.locator('.tree-line .item').filter({ hasText: 'Image' }).last().click();
        const first = await boxOf(images.first());
        const last = await boxOf(images.last());

        async function drag(): Promise<void> {
            await page.mouse.move(last.x + 45, last.y + 60);
            await page.mouse.down();
            await page.mouse.move(first.x + 16, first.y + 64, { steps: 9 });
            assert.deepEqual(await boxOf(images.last()), first);
            assert.deepEqual(await ids(), [a, b, c]);
        }

        await drag();
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.deepEqual(await boxOf(images.last()), last);
        await drag();
        await page.mouse.up();
        assert.deepEqual(await ids(), [c, a, b]);
        await btn('Undo').click();
        assert.deepEqual(await ids(), [a, b, c]);
    },
);

scenario(
    'review uses the selected canvas props and slot text without patching them',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original = `<script setup lang="ts">defineProps<{ error?: string }>()</script>
<template><div class="grid"><div style="height:32px"><slot>Fallback</slot></div>
<div v-if="error" style="height:22px">{{ error }}</div></div></template>`;
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library', 'Local Vite');
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const slot = page.getByLabel('Default slot', { exact: true });
        await slot.fill('First label');
        await slot.blur();
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind Height', { exact: true }).selectOption('h-auto');
        await btn('Close details').click();
        await page
            .locator('aside.right')
            .getByRole('button', { name: 'Duplicate layer', exact: true })
            .click();
        await slot.fill('Second label');
        await slot.blur();
        const error = page
            .locator('.right label.prop')
            .filter({ hasText: /^error/ })
            .locator('input');
        await error.fill('Missing name');
        await error.blur();
        const canvas = page.locator('.world iframe[title$="Action.vue"]').last();
        await canvas.contentFrame().getByText('Missing name').waitFor();
        const width = await canvas.evaluate((el) => el.clientWidth);
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const dialog = page.locator('dialog.project-changes');
        const result = dialog.locator('iframe[title$="Action.vue"]');
        await result.contentFrame().getByText('Second label').waitFor();
        await result.contentFrame().getByText('Missing name').waitFor();
        await dialog.locator('.size-label').waitFor();
        assert.deepEqual(await result.evaluate((el) => [el.clientWidth, el.clientHeight]), [
            width,
            54,
        ]);
        await btn('Show patch').click();
        const patch = await dialog.locator('pre').innerText();
        assert.match(patch, /h-auto/);
        assert.doesNotMatch(patch, /First label|Second label|Missing name/);
        await dialog.getByLabel(/Choose draft for/).selectOption({ index: 1 });
        await btn('Show preview').click();
        await result.contentFrame().getByText('First label').waitFor();
        assert.equal(await result.contentFrame().getByText('Missing name').count(), 0);
        await btn('Close project changes').click();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const single = page.locator('dialog.project-changes').frameLocator('iframe');
        await single.getByText('Second label').waitFor();
        await single.getByText('Missing name').waitFor();
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
);

scenario(
    'component height follows CSS and content until explicitly fixed',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original = `<script setup lang="ts">defineProps<{ error?: string }>()</script>
<template><div class="grid"><div style="height:32px">Name</div>
<div v-if="error" style="height:22px">{{ error }}</div></div></template>`;
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const frame = page.locator('.world iframe[title$="Action.vue"]');

        async function expectHeight(h: number): Promise<void> {
            await page.waitForFunction(
                (height) =>
                    document.querySelector('.world iframe[title$="Action.vue"]')?.clientHeight ===
                    height,
                h,
                { timeout: 3500 },
            );
            assert.equal(await btn('Fit height').count(), 0);
        }

        await expectHeight(32);
        await componentAction(page, 'Edit Tailwind classes');
        await page.getByLabel('Tailwind Height', { exact: true }).selectOption('h-auto');
        await btn('Close details').click();
        const message = page
            .locator('.right label.prop')
            .filter({ hasText: /^error/ })
            .locator('input');
        await message.fill('Required');
        await message.blur();
        await expectHeight(54);
        const mode = page.getByLabel('Height mode', { exact: true });
        assert.equal(await mode.inputValue(), 'hug');
        await mode.selectOption('fixed');
        await message.fill('');
        await message.blur();
        await frame.contentFrame().getByText('Required').waitFor({ state: 'hidden' });
        assert.equal(await frame.evaluate((el) => el.clientHeight), 54);
        await mode.selectOption('hug');
        await expectHeight(32);
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
);

scenario(
    'instance slots support named text, fallback, cancellation and reset in local Vue',
    async ({ page, btn, root }) => {
        const file = root + '/src/components/Action.vue';
        const original =
            '<template><button><slot name="icon" /> <slot>Try it</slot></button></template>';
        fs.writeFileSync(file, original);
        await drawAt(page, 'f', 450, 185, 640, 390);
        await projectAction(page, 'Project library');
        await btn('Local Vite').click();
        await page
            .locator('.library button')
            .filter({ hasText: /^Components \d+/ })
            .first()
            .click();
        await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
        const slot = page.getByLabel('Default slot', { exact: true });
        const icon = page.getByLabel('icon slot', { exact: true });
        assert.equal(await slot.inputValue(), 'Try it');
        await icon.fill('★');
        await icon.press('Enter');
        const button = page.frameLocator('.world iframe').getByRole('button');
        await button.filter({ hasText: '★' }).waitFor();
        await slot.fill('Cancel me');
        await slot.press('Escape');
        assert.equal(await slot.inputValue(), 'Try it');
        await slot.fill('Save & close');
        await slot.press('Enter');
        await button.filter({ hasText: 'Save & close' }).waitFor();
        assert.ok((await button.innerText()).includes('★'));
        await btn('Reset icon slot').click();
        await button.filter({ hasNotText: '★' }).waitFor();
        await btn('Reset default slot').click();
        await button.filter({ hasText: 'Try it' }).waitFor();
        assert.equal(fs.readFileSync(file, 'utf8'), original);
    },
    { write: false },
);
scenario(
    'slot layers accept a frame in an empty named outlet from Layers',
    async ({ page, btn, root, shot }) => {
        const file = root + '/src/components/Action.vue';
        const original =
            '<template><div style="width: 260px;height:120px;display:flex;align-items:center;gap:12px;background:#d3d8fb;padding:8px"><slot name="icon"/><slot>Fallback</slot></div></template>';
        fs.writeFileSync(file, original);

        try {
            await drawAt(page, 'f', 450, 185, 640, 390);
            await projectAction(page, 'Project library');
            await btn('Local Vite').click();
            await page
                .locator('.library button')
                .filter({ hasText: /^Components \d+/ })
                .first()
                .click();
            await page.locator('.library .component-grip[data-tooltip*="Action.vue"]').click();
            const outlet = page.locator('.tree-line[data-outlet=icon]');
            await outlet.waitFor();
            assert.match(await outlet.innerText(), /Empty/);
            await drawAt(page, 'f', 810, 630, 56, 56);
            await drawAt(page, 'o', 822, 642, 32, 32);
            await frameNumber(page, 'Custom fill', '#3540dd');
            const handle = page.locator('.tree-line .item').filter({ hasText: 'Frame' }).last();
            await handle.dragTo(outlet);
            const content = page
                .locator('.world iframe')
                .first()
                .locator('..')
                .locator(':scope > [data-layer]');
            await content.locator('[data-layer]').waitFor({ timeout: 2600 });
            assert.doesNotMatch(await outlet.innerText(), /Empty/);
            await shot('named');
            await outlet.locator('.item').click({ button: 'right' });
            await page.getByRole('option', { name: /Reset icon slot/ }).click({ timeout: 2000 });
            assert.equal(await content.count(), 0);
            await btn('Undo').click();
            await content.locator('[data-layer]').waitFor();
            await handle.click();
            const box = await boxOf(content);
            await page.mouse.move(box.x + 28, box.y + 42);
            await page.mouse.down();
            await page.mouse.move(900, 680, { steps: 10 });
            await page.mouse.up();
            assert.equal(await content.count(), 0);
            assert.equal(await frameRoots(page).count(), 2);
            assert.match(await outlet.innerText(), /Empty/);
            await btn('Undo').click();
            await content.waitFor();
            await drawAt(page, 'o', 560, 646, 20, 20);
            await drawAt(page, 'r', 624, 646, 20, 20);
            await page.keyboard.down('Shift');
            await page.mouse.click(570, 656);
            await page.keyboard.up('Shift');
            assert.equal(await page.locator('.tree-line .item.chosen').count(), 2);
            const target = await boxOf(page.locator('.world iframe').first());

            async function drop(): Promise<void> {
                await page.mouse.move(570, 656);
                await page.mouse.down();
                await page.mouse.move(target.x + target.width - 18, target.y + 50, { steps: 12 });
                await page.locator('.slot-hint').waitFor({ timeout: 1500 });
            }

            await drop();
            await page.keyboard.press('Escape');
            await page.mouse.up();
            assert.equal(await content.count(), 1);
            await drop();
            await page.mouse.up();
            await content.nth(2).waitFor({ timeout: 3000 });
            assert.equal(await frameRoots(page).count(), 1);
            await btn('Undo').click();
            assert.equal(await frameRoots(page).count(), 3);
            assert.equal(fs.readFileSync(file, 'utf8'), original);
        } catch (e) {
            await shot('failed-named');
            throw e;
        }
    },
    { write: false },
);
scenario(
    'canvas six adjusts grid tracks and splits padding on demand',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        await btn('Grid').click();
        await frameNumber(page, 'Rows', 2);
        await frameNumber(page, 'Row gap', 16);
        await frameNumber(page, 'Column gap', 16);
        const rows = page.locator('.tree-line .item').filter({ hasText: 'Image' });

        for (let i = 0; i < 3; i++) {
            await rows.nth(i).click();
            await page.getByLabel('Width mode').selectOption('fill');
            await page.getByLabel('Height mode').selectOption('fill');

            if (! i) {
                await frameNumber(page, 'Row span', 2);
            }
        }

        await labRow(page, 'Frame').click();
        await pullHandle(page, 'gap-y', 0, 16);
        await shot('grid-spacing', layoutClip);
        await page.mouse.up();
        assert.equal(await page.getByLabel('Row gap', { exact: true }).inputValue(), '32');
        assert.equal(await page.getByLabel('Column gap', { exact: true }).inputValue(), '16');
        await pullHandle(page, 'left', 24, 0);
        await page.keyboard.down('Alt');
        await page.mouse.up();
        await page.keyboard.up('Alt');
        const last = await boxOf(items.last());
        assert.equal((await boxOf(items.first())).x, 480);
        assert.equal(last.x + last.width, 1116);
    },
    { write: false },
);
scenario(
    'canvas six changes sizing in place and navigates siblings',
    async ({ page, btn, shot }) => {
        const items = await gallery(page);
        await btn('Row').click();
        await frameNumber(page, 'Padding', 36);
        await frameNumber(page, 'Gap', 24);
        await labRow(page, 'Image').click();
        const chip = page.getByRole('button', { name: 'Cycle width sizing' });
        await chip.click({ timeout: 2400 });
        assert.equal(await page.getByLabel('Width mode').inputValue(), 'fill');
        await chip.hover();
        await shot('sizing', layoutClip);
        const width = (await boxOf(items.first())).width;
        assert.ok(width > 180);
        await chip.click();
        assert.equal(await page.getByLabel('Width mode').inputValue(), 'fixed');
        assert.equal((await boxOf(items.first())).width, width);
        await items.first().click();
        await page.keyboard.press('Tab');
        await page.mouse.move(988, 400);

        async function x(): Promise<number> {
            return (await boxOf(page.locator('.world .selection'))).x;
        }

        assert.equal(await x(), (await boxOf(items.nth(1))).x);
        await shot('siblings', layoutClip);
        await page.keyboard.press('Shift+Tab');
        assert.equal(await x(), (await boxOf(items.first())).x);
        await page.mouse.move(528, 383);
        await page.mouse.down();
        await page.mouse.move(856, 397, { steps: 10 });
        assert.match(await page.locator('.destination').innerText({ timeout: 1800 }), /2 of 3/);
        await shot('destination', layoutClip);
        await page.mouse.up();
        await page.keyboard.press('Control+d');
        assert.equal(await items.count(), 4);
        assert.equal((await boxOf(items.nth(2))).width, width);
    },
    { write: false },
);
scenario(
    'canvas six repeats snapped copies and moves a selection into a frame',
    async ({ page, btn, shot }) => {
        const { mouse, keyboard } = page;
        await drawAt(page, 'f', 440, 250, 692, 288);
        await drawAt(page, 'o', 500, 338, 112, 112);
        await mouse.move(560, 396);
        await keyboard.down('Alt');
        await mouse.down();
        await mouse.move(712, 396, { steps: 9 });
        await mouse.up();
        await keyboard.up('Alt');
        await keyboard.press('Control+d');
        await keyboard.press('Control+d');
        const items = page.locator('.world > [data-layer]:not(.board-name) > [data-layer]');

        function xs(): Promise<number[]> {
            return items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
        }

        assert.deepEqual(await xs(), [500, 652, 804, 956]);
        await mouse.move(389, 115);
        await shot('copies', layoutClip);
        await drawAt(page, 'f', 440, 614, 692, 238);
        await btn('Row').click();
        await items.first().click({ modifiers: ['Control'] });
        await items.nth(1).click({ modifiers: ['Shift'] });
        await mouse.move(709, 393);
        await mouse.down();
        await mouse.move(665, 721, { steps: 12 });
        await mouse.up();

        function count(): Promise<number> {
            return frameRoots(page).last().locator(':scope > [data-layer]').count();
        }

        assert.equal(await count(), 2);
        await btn('Undo').click();
        assert.equal(await count(), 0);
    },
    { write: false },
);
scenario(
    'compact controls support keyboard navigation and toolbar hints',
    async ({ page, shot }) => {
        const segments = page.locator('.browser-head [data-ui="segments"]');
        const design = segments.getByRole('button', { name: 'Design' });
        const components = segments.getByRole('button', { name: 'Components' });
        await design.focus();
        await page.keyboard.press('ArrowRight');
        assert.ok(await components.evaluate((el) => el === document.activeElement));
        assert.equal(await design.getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('Space');
        assert.equal(await components.getAttribute('aria-pressed'), 'true');
        await page.keyboard.press('Home');
        await page.keyboard.press('Enter');
        assert.equal(await design.getAttribute('aria-pressed'), 'true');

        const tools = page.getByRole('group', { name: 'Drawing tools' });
        const select = tools.getByRole('button', { name: 'Select (V)' });
        await select.focus();
        await page.keyboard.press('Tab');
        const hint = page.getByRole('tooltip');
        await hint.waitFor();
        assert.equal(await hint.innerText(), 'Pan (H or Space)');
        await shot('keyboard-tools', { x: 199, y: 0, width: 270, height: 384 });
        await page.keyboard.press('Escape');
        await hint.waitFor({ state: 'hidden' });
        assert.equal(await select.getAttribute('aria-pressed'), 'true');
    },
);

scenario(
    'impact camera zooms about the pointer, pans both previews and resets on a width change',
    async (ctx) => {
        const { page } = ctx;
        await atlasCanvas(ctx);
        await page.locator('aside.left .item').filter({ hasText: 'SessionCard' }).first().click();
        await componentAction(page, 'Open SessionCard.vue');
        await page.locator('.left .item').filter({ hasText: 'article' }).first().click();
        await componentAction(page, 'Edit inline CSS');
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('58');
        await radius.press('Enter');
        await componentAction(page, 'Check impact');
        const dialog = page.locator('dialog.impact');

        function tool(name: string): Locator {
            return dialog.getByRole('button', { name, exact: true });
        }

        const frames = dialog.locator('iframe');
        const panes = dialog.locator('.paper');
        await frames.nth(1).waitFor({ timeout: 20000 });
        await tool('1440').click();
        await dialog.locator('.confirmed').nth(1).waitFor({ timeout: 15000 });

        async function transform(): Promise<{ scale: number; x: number; y: number }> {
            const values = await frames.evaluateAll((els) =>
                els.map((el) => {
                    const m = new DOMMatrix(getComputedStyle(el).transform);

                    return { scale: m.a, x: m.e, y: m.f };
                }),
            );
            assert.equal(values.length, 2);
            assert.deepEqual(values[0], values[1]);

            return values[0];
        }

        const fit = await transform();
        const left = await boxOf(panes.first());
        assert.ok(Math.abs(fit.scale - left.width / 1440) < 0.001);
        await page.mouse.move(left.x + left.width / 2 - 40, left.y + left.height / 2);
        await page.mouse.wheel(0, -1450);
        await page.waitForFunction(
            (initial) =>
                new DOMMatrix(
                    getComputedStyle(document.querySelector('dialog.impact iframe')!).transform,
                ).a >
                initial + 0.01,
            fit.scale,
        );
        const zoom = await transform();
        assert.ok(Math.abs((-40 - fit.x) / fit.scale - (-40 - zoom.x) / zoom.scale) < 3);
        const right = await boxOf(panes.last());
        const x = right.x + right.width / 2;
        const y = right.y + right.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 65, y - 45, { steps: 4 });
        await page.mouse.up();
        const moved = await transform();
        assert.equal(moved.scale, zoom.scale);
        assert.ok(Math.abs(moved.x - zoom.x - 65) < 1);
        assert.ok(Math.abs(moved.y - zoom.y + 45) < 1);
        await panes.first().press('ArrowRight');
        assert.ok(Math.abs((await transform()).x - moved.x + 40) < 1);
        await panes.first().press('0');
        assert.deepEqual(await transform(), fit);
        await panes.last().press('=');
        assert.ok((await transform()).scale > fit.scale);
        await tool('Fit').click();
        assert.deepEqual(await transform(), fit);
        await tool('Interact with preview').click();
        assert.equal(await frames.first().evaluate((el: HTMLElement) => el.inert), false);
        await tool('Pan previews together').click();
        assert.equal(await frames.first().evaluate((el: HTMLElement) => el.inert), true);
        await dialog.locator('[data-tooltip="Actual size (100%)"]').click();
        assert.equal((await transform()).scale, 1);
        await tool('Zoom in').click();
        assert.ok((await transform()).scale > 1);
        await tool('390').click();
        await dialog.locator('.confirmed').nth(1).waitFor();
        const mobile = await transform();
        assert.ok(mobile.scale <= 1 && mobile.scale > 0);
        assert.equal(await tool('Zoom out').isDisabled(), true);
        await tool('Close impact').click();
    },
);

scenario('bundled travel artwork loads locally without remote requests', async ({ page }) => {
    const scenes = fs
        .readdirSync('public/photos')
        .filter((name) => name.endsWith('.svg'))
        .sort();
    assert.deepEqual(scenes, ['0.svg', '4.svg', '6.svg', '7.svg', '9.svg']);

    for (const scene of scenes) {
        const size = await page.evaluate(async (file) => {
            const image = new Image();
            image.src = '/photos/' + file;
            await image.decode();

            return [image.naturalWidth, image.naturalHeight];
        }, scene);
        assert.deepEqual(size, [1200, 768]);
    }
});

scenario(
    'drill into linked Vue layers, return to the parent, and restore the draft after reload',
    async ({ page, root, board, btn }) => {
        const widgets = path.join(path.dirname(root), 'widgets');
        fs.mkdirSync(widgets);
        fs.symlinkSync(path.resolve('node_modules'), path.join(widgets, 'node_modules'), 'dir');
        fs.writeFileSync(
            root + '/connection.json',
            JSON.stringify({
                root: fs.realpathSync(root),
                write: true,
                links: [{ name: 'widgets', root: fs.realpathSync(widgets) }],
            }),
        );
        fs.writeFileSync(
            board,
            `<script setup>
        import { Panel } from '../../../widgets/ui'
    </script><template><Panel /></template>`,
        );
        fs.writeFileSync(widgets + '/ui.ts', 'export { default as Panel } from \'./Panel.vue\'');
        fs.writeFileSync(
            widgets + '/Panel.vue',
            `<script setup>
        import PanelTitle from './PanelTitle.vue'
    </script><template><main ref="stage"><PanelTitle /></main></template>`,
        );
        const original = '<template><header><span>Demo title</span></header></template>';
        fs.writeFileSync(widgets + '/PanelTitle.vue', original);

        await projectAction(page, 'Project library', 'Local Vite', 'Run & insert');

        function row(name: string): Locator {
            return page.locator('.layer-tree').getByText(name, { exact: true }).first();
        }

        await row('Panel').dblclick();
        await row('main').waitFor();
        await row('PanelTitle').dblclick();
        await row('header').click();
        await componentAction(page, 'Edit inline CSS');
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('37');
        await radius.press('Tab');
        await page.keyboard.press('Escape');
        await row('main').waitFor();

        const title = page.frameLocator('.world iframe').last().locator('header[style*="37px"]');
        await title.waitFor();
        await btn('Done').click();
        await title.waitFor();
        await page.reload();
        await title.waitFor();
        assert.equal(
            await title.evaluate((element) => getComputedStyle(element).borderRadius),
            '37px',
        );
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: 'Download patch' }).waitFor();
        assert.equal(await review.getByRole('button', { name: /Apply/ }).count(), 0);
        assert.equal(fs.readFileSync(widgets + '/PanelTitle.vue', 'utf8'), original);
    },
);

scenario(
    'project menu keeps the wordmark at its natural aspect ratio in both appearances',
    async ({ page }) => {
        const logo = page.locator('aside.left header [aria-label="Penbend"] svg');

        for (const [appearance, color] of [
            ['dark', 'rgb(198, 188, 255)'],
            ['light', 'rgb(81, 53, 246)'],
        ]) {
            await page.evaluate(
                (value) => localStorage.setItem('penbend.appearance', value),
                appearance,
            );
            await page.reload();
            const box = await boxOf(logo);
            assert.ok(box.width >= 112 && Math.abs(box.width / box.height - 664 / 120) < 0.1);
            assert.equal(await logo.evaluate((svg) => getComputedStyle(svg).fill), color);
        }
    },
);

scenario(
    'a storage prefix from the host opens its own canvases and appearance',
    async ({ page }) => {
        await page.route('http://localhost/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: html.replace(
                    '<head>',
                    '<head><meta name="browser-storage-prefix" content="previous">',
                ),
            }),
        );
        await page.evaluate(() => {
            localStorage.setItem(
                'previous.canvases.v1',
                JSON.stringify({
                    active: 'playground',
                    items: [{ id: 'playground', name: 'Existing drafts' }],
                }),
            );
            localStorage.setItem('previous.appearance', 'light');
            localStorage.setItem('penbend.appearance', 'dark');
        });
        await page.reload();
        await page
            .locator('aside.left')
            .getByText('Existing drafts', { exact: true })
            .first()
            .waitFor();
        const logo = page.locator('aside.left header [aria-label="Penbend"] svg');
        assert.equal(await logo.evaluate((svg) => getComputedStyle(svg).fill), 'rgb(81, 53, 246)');
        assert.equal(await page.evaluate(() => localStorage.getItem('penbend.appearance')), 'dark');
    },
);
