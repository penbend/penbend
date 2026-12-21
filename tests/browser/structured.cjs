const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function workspace(t, react, review) {
    const { launch, command } = await import('../../src/server/server.ts');
    const { connections } = await import('../../src/server/connections.ts');
    const { createLibrary } = await import('../../src/server/library.ts');
    const { createDocument } = await import('../../src/core/document.ts');
    const { add, setViewport } = await import('../../src/core/model.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-structured-'));
    const root = join(dir, 'Demo');
    const ext = react ? 'tsx' : 'vue';
    const project = react ? 'examples/react/studio' : 'examples/vue/atlas';
    await fs.cp(project, root, {
        recursive: true,
        filter: (path) => !['node_modules', 'dist'].includes(path.split('/').pop()),
    });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const sourcePath = 'src/pages/Message.' + ext;
    const source = join(root, sourcePath);
    const imports = "import type { Settings as Props } from '../props';";
    const text = react
        ? '<div ref={ref}>{mode} {options?.title} {links?.map(item=>item.label).join(", ")}</div>'
        : '<div>{{mode}} {{options?.title}} {{links?.map(item=>item.label).join(", ")}}</div>';
    const card = react
        ? imports +
          "import {memo,forwardRef} from 'react';export default memo(forwardRef<HTMLDivElement,Props>(({mode='short',options,links},ref)=>" +
          text +
          '))'
        : '<script setup lang="ts">' +
          imports +
          "const { mode='short',options,links }=defineProps<Props>()</script><template>" +
          text +
          '</template>';
    await fs.writeFile(
        join(root, 'src/types.ts'),
        "export interface Inputs {mode?: 'short'|'long'; options?: {title:string}; links?: {label:string}[]}",
    );
    await fs.writeFile(
        join(root, 'src/props.ts'),
        "export type { Inputs as Settings } from './types'",
    );
    const childPath = 'src/components/Info.' + ext;
    await fs.writeFile(join(root, childPath), card);
    const row = '<main><p>First</p><p>Second</p></main>';
    let base = react
        ? 'export default function Message(){return ' + row + '}'
        : '<template>' + row + '</template>';
    if (review === 'usage') {
        base = react
            ? `import Info from '../components/Info';export default function Message(){return <Info options={{ title: 'First' }} links={[{label:'Studio'}]} />}`
            : `<script setup>import Info from '../components/Info.vue';</script><template><Info :options="{ title: 'First' }" :links="[{label:'Studio'}]" /></template>`;
    }
    await fs.writeFile(source, base);
    const folders = await connections(dir, [{ dir: root, writable: true }], dir, dir);
    const [{ id, config }] = folders.projects;
    const doc = createDocument();
    const canvas = doc.canvases[0].page;
    const layer = add(canvas, 'vue', 0, 0);
    layer.name = review ? 'Message' : 'Info';
    layer.source = { vite: id, path: 'Demo/' + (review ? sourcePath : childPath), values: {} };
    const preview = await command(
        { action: 'preview', id, path: review ? sourcePath : childPath },
        config,
    );
    assert.ok(preview.entry, preview.error);
    if (review === true) {
        const [main, , second] = preview.entry.elements;
        layer.source.structure = {
            version: preview.version,
            steps: [
                { kind: 'up', id: second.id },
                { kind: 'component', id: main.id, path: childPath, placement: 'inside' },
            ],
        };
        setViewport(canvas, layer.id, 'all');
    } else if (!review) {
        assert.deepEqual(preview.entry.schema.mode.options, ['short', 'long']);
    }
    const library = createLibrary(dir);
    await library.save('Demo.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const host = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(16000);
    const frame = (index) => page.locator('.world iframe').nth(index).contentFrame();
    const button = (name) => page.getByRole('button', { name, exact: true }).first();
    const select = () =>
        page.locator('.layer-tree').getByText(layer.name, { exact: true }).first().click();
    const shot = async (name) => {
        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, ext + '-' + name + '.png') });
        }
    };
    t.after(async () => {
        if (t.passed === false) {
            console.log((await page.locator('body').innerText()).slice(-900));
            await shot('failure');
        }
        await browser.close();
        await host.close();
        await fs.rm(dir, { recursive: true, force: true });
    });
    await page.goto(host.url + '#file=Demo.penbend');
    await frame(0).getByText(/short/).first().waitFor();
    await select();
    return { page, frame, button, select, source, base, shot };
}

for (const framework of ['Vue', 'React']) {
    test(
        framework + ' edits structured instance props and keeps history through reload',
        async (t) => {
            const { page, frame, button, select, shot } = await workspace(
                t,
                framework === 'React',
                false,
            );
            const inspector = page.locator('aside.right');
            await inspector.locator('summary').filter({ hasText: 'options' }).click();
            const title = inspector.getByRole('textbox', { name: 'title', exact: true });
            await title.fill('Header');
            await title.press('Tab');
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Add item').click();
            const labels = inspector.getByRole('textbox', { name: 'label', exact: true });
            await labels.first().fill('Studio');
            await labels.first().press('Tab');
            await button('Add item').click();
            await labels.last().fill('Contact');
            await labels.last().press('Tab');
            await frame(0)
                .getByText(/Header Studio, Contact/)
                .waitFor();
            await inspector.getByRole('button', { name: 'Move item up' }).last().click();
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await shot('props');
            await inspector.getByRole('button', { name: 'Remove item' }).first().click();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.getByText('Saved', { exact: true }).first().waitFor();
            await page.reload();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await select();
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Reset links').click();
            await frame(0)
                .getByText(/short Header\s*$/)
                .waitFor();
        },
    );

    test(framework + ' previews and applies only a nested literal at its usage', async (t) => {
        const { page, frame, button, source, base, shot } = await workspace(t, framework === 'React', 'usage');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().click();
        const inspector = page.locator('aside.right');
        await inspector.locator('summary').filter({ hasText: 'options' }).click();
        const title = inspector.getByRole('textbox', { name: 'title', exact: true });
        assert.equal(await title.inputValue(), 'First');
        await title.fill('Header');
        await title.press('Tab');
        await frame(0).getByText(/Header Studio/).waitFor();
        await button('Review layer').click();
        const dialog = page.locator('dialog.review');
        await button('Preview selection').click();
        await dialog.frameLocator('iframe').getByText(/Header Studio/).waitFor();
        assert.equal(await fs.readFile(source, 'utf8'), base);
        await shot('caller');
        await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
        await dialog.waitFor({ state: 'detached' });
        const saved = await fs.readFile(source, 'utf8');
        assert.equal(saved, base.replace('First', 'Header'));
    });

    test(framework + ' invalidates partial review when its source changes', async (t) => {
        const { page, button, source, base } = await workspace(t, framework === 'React', true);
        const dialog = page.locator('dialog.review');
        await button('Review layer').click();
        await dialog.getByRole('checkbox').first().uncheck();
        await dialog.frameLocator('iframe').getByText(/short/).waitFor();
        const external = base.replace('First', 'New title');
        await fs.writeFile(source, external);
        await dialog.getByText(/Close this review and review the full draft/).waitFor();
        assert.equal(await dialog.getByRole('button', { name: /Apply 1 change/ }).count(), 0);
        await button('Close').click();
        assert.equal(await fs.readFile(source, 'utf8'), external);
    });

    test(
        framework + ' applies only a selected component insertion and retains the linked move',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                true,
            );
            const dialog = page.locator('dialog.review');
            async function chooseInsertion() {
                await button('Review layer').click();
                await dialog.getByRole('checkbox').first().uncheck();
                const preview = dialog.frameLocator('iframe');
                await preview.getByText(/short/).waitFor();
                assert.deepEqual(await preview.locator('main p').allTextContents(), [
                    'First',
                    'Second',
                ]);
                await dialog.locator('.diff .added').filter({ hasText: 'Info' }).first().waitFor();
            }
            await chooseInsertion();
            await shot('operations');
            await button('Cancel').click();
            assert.equal(await fs.readFile(source, 'utf8'), base);
            await chooseInsertion();
            await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
            await dialog.waitFor({ state: 'detached' });
            assert.match(await fs.readFile(source, 'utf8'), /First.*Second.*<Info/s);
            for (const index of [0, 1, 2]) {
                await frame(index).getByText(/short/).waitFor();
                assert.deepEqual(await frame(index).locator('main p').allTextContents(), [
                    'Second',
                    'First',
                ]);
            }
            await button('Review layer').click();
            await dialog.getByRole('checkbox').first().waitFor();
            assert.equal(await dialog.getByRole('checkbox').count(), 1);
        },
    );
}
