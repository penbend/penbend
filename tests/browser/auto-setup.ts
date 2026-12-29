import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { sandboxDocument } from '../../src/editor/preview/document.ts';
import { readChildren } from '../../src/editor/preview/session.ts';
import { patchEntry } from '../../src/frameworks/shared/nested.ts';
import { buildPreview, viteProject } from '../../src/frameworks/shared/vite.ts';
import { connections } from '../../src/server/connections.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';

import type { FrameLocator, Locator, Page } from 'playwright-core';

async function project(
    t: TestContext,
    framework: string,
    files: Record<string, string>,
): Promise<string> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-setup-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await fs.symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    await fs.mkdir(join(dir, 'src'));
    await fs.writeFile(join(dir, 'package.json'), '{}');
    await fs.writeFile(
        join(dir, 'vite.config.ts'),
        `
        import plugin from '@vitejs/plugin-${framework}';
        export default { plugins: [plugin()], resolve: { alias: { '@': ${JSON.stringify(join(dir, 'src'))} } } };
    `,
    );

    for (const [file, contents] of Object.entries(files)) {
        const path = join(dir, 'src', file);
        await fs.mkdir(dirname(path), { recursive: true });
        await fs.writeFile(path, contents);
    }

    return dir;
}

async function render(t: TestContext, dir: string, file: string): Promise<Page> {
    const { js } = await buildPreview(await viteProject(dir), 'src/' + file);

    const browser = await openBrowser(t);
    const page = await browser.newPage();
    await page.evaluate(
        (doc) => {
            const frame = document.createElement('iframe');
            frame.sandbox = 'allow-scripts';
            window.addEventListener('message', ({ data }) => {
                if (data.error) {
                    window.failure = data.error;
                }

                if (data.problem) {
                    window.problem = data.problem;
                }

                if (data.fields) {
                    frame.contentWindow!.postMessage({ action: 'props', values: {} }, '*');
                }

                if (data.sites) {
                    window.mounted = data.sites;
                }
            });
            frame.srcdoc = doc;
            document.body.append(frame);
        },
        sandboxDocument({ module: js }),
    );
    await page.waitForFunction(() => window.failure || window.mounted);

    return page;
}

test('React uses the root wrappers with aliases and isolated preferences before module evaluation', async (t) => {
    const dir = await project(t, 'react', {
        'main.tsx': `
            import { createRoot } from 'react-dom/client';
            import { PreferenceProvider } from '@/shell';
            createRoot(document.getElementById('root')).render(<PreferenceProvider><p>App</p></PreferenceProvider>);
        `,
        'shell.tsx': `
            import { createContext } from 'react';
            export const Layout = createContext('missing');
            const mode = sessionStorage.getItem('layout') || 'compact';
            export function PreferenceProvider({ children }) {
                return <Layout.Provider value={mode}>{children}</Layout.Provider>
            }
        `,
        'Page.tsx': `
            import { useContext } from 'react';
            import { Layout } from './shell';
            export default function Page() {
                return <main><a href="/next">{useContext(Layout)}</a></main>
            }
        `,
    });
    const page = await render(t, dir, 'Page.tsx');
    assert.equal(await page.evaluate(() => window.failure), undefined);
    await page.frameLocator('iframe').getByRole('link', { name: 'compact' }).waitFor();
    const frame = page.frames()[1];
    assert.deepEqual(
        await frame.evaluate(() => {
            localStorage.setItem('test', 'one');
            document.cookie = 'theme=dark';

            return [
                window.origin,
                document.cookie,
                localStorage.getItem('test'),
                sessionStorage.getItem('test'),
            ];
        }),
        ['null', '', 'one', null],
    );
});

test('an application starts as in a browser without the parts that need an origin', async (t) => {
    const dir = await project(t, 'react', {
        'main.tsx': `
            import { createRoot } from 'react-dom/client';
            const parts = [
                'serviceWorker' in navigator && navigator.serviceWorker.getRegistrations(),
                'locks' in navigator && navigator.locks.request('one', () => {}),
                'caches' in window && caches.open('one'),
                'indexedDB' in window && indexedDB.open('one'),
                'SharedWorker' in window && new SharedWorker('one.js'),
            ];
            createRoot(document.getElementById('root')).render(<main><p>App {parts.filter(Boolean).length}</p></main>);
        `,
        'Page.tsx': 'export default function Page() { return <p>Page</p> }',
    });
    const page = await render(t, dir, 'Page.tsx');
    await page.frameLocator('iframe').getByText('Page').waitFor();
    assert.equal(await page.evaluate(() => window.problem), undefined);
});

test('a start file that cannot run gives its reason, and explicit setup replaces it', async (t) => {
    const dir = await project(t, 'react', {
        'main.tsx': `
            import { ThemeProvider } from './missing';
            createRoot(root).render(<ThemeProvider><App /></ThemeProvider>);
        `,
        'Page.tsx':
            'export default function Page() { throw Error(\'Missing account\'); return <div/> }',
        'Card.tsx': 'export default function Card() { return <div>OK</div> }',
    });
    const card = await render(t, dir, 'Card.tsx');
    await card.frameLocator('iframe').getByText('OK').waitFor();
    const page = await render(t, dir, 'Page.tsx');
    // Nothing of this component shows, so its error does.
    await page.waitForFunction(() => window.failure);
    assert.match((await page.evaluate(() => window.failure)) ?? '', /Missing account/);
    assert.match((await page.evaluate(() => window.problem)) ?? '', /missing/);
    await fs.writeFile(
        join(dir, 'penbend.preview.js'),
        `
        export default function setup(React, context) {
            context.wrap = render => React.createElement("section", null, "Custom", render())
        }
    `,
    );
    const custom = await render(t, dir, 'Card.tsx');
    await custom.frameLocator('iframe').getByText('Custom').waitFor();
});

for (const framework of ['vue', 'react']) {
    test(framework + ' renders a nested public logo on the canvas, and after reopen', async (t) => {
        const vue = framework === 'vue';
        const logo = vue ? 'Brand.vue' : 'Brand.tsx';
        const markup = '<article><img alt="Logo" src="/brand.svg" /></article>';
        const original = vue
            ? '<template>' + markup + '</template>'
            : 'export default function Brand() { return ' + markup + ' }';
        const root = await project(t, framework, { [logo]: original });
        await fs.mkdir(join(root, 'public'));
        await fs.mkdir(join(root, 'src/components'));
        await fs.writeFile(
            join(root, 'public/brand.svg'),
            '<svg width="44" height="24" xmlns="http://www.w3.org/2000/svg"/>',
        );
        await fs.writeFile(
            join(root, 'src/components', vue ? 'Home.vue' : 'Home.tsx'),
            vue
                ? '<script setup>import Brand from "../Brand.vue"</script><template><main><Brand /></main></template>'
                : 'import Brand from "../Brand"; export default function Home() { return <main><Brand /></main> }',
        );

        const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-designs-'));
        t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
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

        function button(name: string): Locator {
            return page.getByRole('button', { name, exact: true });
        }

        async function checkLogo(frame: FrameLocator): Promise<(string | number)[]> {
            const image = frame.getByAltText('Logo');
            await image.waitFor();

            return image.evaluate(async (el: HTMLImageElement) => {
                await el.decode();

                return [el.naturalWidth, getComputedStyle(el.parentElement!).borderRadius];
            });
        }

        await page.goto(server.url);
        await button('Type a folder path instead').click();
        await page.getByPlaceholder('~/Code/my-app').fill(root);
        await button('Connect your project').click();
        await button('Add Brand to canvas').click();
        const canvas = page.frameLocator('iframe').first();
        assert.deepEqual(await checkLogo(canvas), [44, '0px']);
        await page.getByText('Root styles', { exact: true }).waitFor();
        const radius = page.getByLabel('Radius', { exact: true });
        await radius.fill('16');
        await radius.blur();
        await button('Reset radius').waitFor();
        assert.deepEqual(await checkLogo(canvas), [44, '16px']);
        await page.keyboard.press('Control+s');
        await page.getByLabel('File name').fill('Review');
        await button('Save').click();
        await page.waitForURL(/#file=Review.penbend/);
        await page.reload();
        assert.deepEqual(await checkLogo(canvas), [44, '16px']);
        assert.equal(await fs.readFile(join(root, 'src', logo), 'utf8'), original);
    });
}

test('linked Vue layers keep native refs and measure both roots of a named component', async (t) => {
    const dir = await project(t, 'vue', {
        'ui.ts': 'export { default as Panel } from \'./Panel.vue\'',
        'Panel.vue':
            '<template><div style="height:25px">One</div><div style="height:45px">Two</div></template>',
        'Page.vue': `<script setup>
            import { onMounted, ref } from 'vue'
            import { Panel } from './ui'
            const main = ref()
            const child = ref()
            onMounted(() => {
                if (!main.value || !child.value) throw Error('Lost a template ref')
            })
        </script>
        <template><main ref="main"><Panel ref="child" /></main></template>`,
    });
    const page = await render(t, dir, 'Page.vue');
    assert.equal(await page.evaluate(() => window.failure), undefined);
    const layers = await page.evaluate(() => window.mounted);
    assert.deepEqual(
        layers?.map((site) => site.h),
        [70, 70],
    );
});

test('stylesheet-driven navigation applies size and spacing edits over project CSS', async (t) => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-inspector-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const root = join(dir, 'atlas');
    await fs.cp('examples/vue/atlas', root, { recursive: true });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const source =
        '<template><nav><div class="p-4 gap-6 flex md:w-20" style="height:25px">Recent</div></nav></template>';
    const file = join(root, 'src/components/Sidebar.vue');
    await fs.writeFile(file, source);
    await fs.appendFile(
        join(root, 'src/style.css'),
        '\nbody nav {display:flex; flex-direction:column; gap:3px; padding:0 12px; width:50%; height:180px;} body nav > div {gap:8px; width:120px; height:36px;}',
    );
    const folders = await connections(dir, [{ dir: root }], dir, dir);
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true });
    }

    await page.addInitScript(() => {
        window.addEventListener(
            'message',
            (event) => {
                if (window.pauseMeasurements && event.data?.preview && event.data.sites) {
                    event.stopImmediatePropagation();
                }
            },
            true,
        );
    });
    await page.goto(server.url);
    await button('Browse components').click();
    await button('Add Sidebar to canvas').click();
    const nav = page.frameLocator('iframe').first().locator('nav');
    await nav.waitFor();
    await page.locator('aside.left').getByRole('button', { name: 'Theme', exact: true }).click();
    await button('Add canvas token').click();
    await page.getByRole('menuitem', { name: 'Spacing', exact: true }).click();
    await page.getByLabel('Token name', { exact: true }).fill('panel');
    await page.getByLabel('Token value', { exact: true }).fill('17');
    await button('Create token').click();
    const token = page.getByRole('button', { name: 'space-panel', exact: true });
    await token.click();
    assert.equal(await page.getByLabel('Token space-panel').inputValue(), '17');
    await page.keyboard.press('Escape');
    await button('Design').click();

    await page.locator('.layer-tree').getByText('nav', { exact: true }).click();
    const inspector = page.locator('.instance');

    function label(name: string): Locator {
        return inspector.getByLabel(name, { exact: true });
    }

    function selected(name: string): Promise<string> {
        return label(name).evaluate((el: HTMLSelectElement) => el.selectedOptions[0].text.trim());
    }

    assert.equal(await button('Inline CSS').count(), 0);
    assert.equal(await inspector.locator('.box-model').count(), 0);
    assert.equal(await label('Gap').inputValue(), '3');
    assert.equal(await label('Padding left').inputValue(), '12');

    const widthMode = label('CSS width');
    const percentage = widthMode.locator('option:checked').filter({ hasText: '50%' });
    await percentage.waitFor({ state: 'attached' });
    const originalWidth = await nav.evaluate((el) => parseFloat(getComputedStyle(el).width));
    assert.equal(Number(await label('Width').inputValue()), originalWidth);
    await label('Width').focus();
    await label('Width').blur();
    assert.equal(await button('Reset size').count(), 0);
    await label('Width').fill('240');
    await label('Width').press('Enter');
    await widthMode
        .locator('option:checked')
        .filter({ hasText: 'Fixed' })
        .waitFor({ state: 'attached' });
    await button('Reset size').click();
    await percentage.waitFor({ state: 'attached' });
    assert.equal(await nav.evaluate((el) => parseFloat(getComputedStyle(el).width)), originalWidth);

    await button('Independent margin').click();
    const marginInput = label('Margin left');
    const marginLabel = marginInput.locator('..').locator('span').first();

    async function dragMargin(distance: number): Promise<void> {
        await marginLabel.hover({ position: { x: 5, y: 6 } });
        const marginBox = await boxOf(marginLabel);
        await page.mouse.down();
        await page.mouse.move(marginBox.x + 5 + distance, marginBox.y + 6, { steps: 4 });
    }

    // Some values have a class.
    function marginPreview(value: string, name = 'none'): Promise<void> {
        return page
            .frameLocator('iframe')
            .first()
            .locator(`nav[style*="margin-left: ${value}"], nav.${name}`)
            .waitFor();
    }

    await dragMargin(-12);
    await marginPreview('-12px', '-ml-3');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('input[aria-label="Margin left"]')?.value ===
            '0px',
    );

    // Drag before the iframe reports the typed margin back to the inspector.
    await page.evaluate(() => (window.pauseMeasurements = true));
    await marginInput.fill('-2.5px');
    await marginInput.press('Enter');
    await marginPreview('-2.5px');
    assert.equal(await marginInput.inputValue(), '-2.5px');
    await dragMargin(10);
    await page.mouse.up();
    await page.evaluate(() => (window.pauseMeasurements = false));
    await marginPreview('7.5px');
    await page.keyboard.press('ControlOrMeta+z');
    await marginPreview('-2.5px');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await marginPreview('7.5px');
    await marginInput.fill('auto');
    await marginInput.press('Enter');
    await marginPreview('auto', 'ml-auto');
    await marginInput.fill('');
    await marginInput.press('Enter');
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('input[aria-label="Margin left"]')?.value ===
            '0px',
    );

    // A click focuses the number. A drag from that same label must leave
    // the next keyboard shortcut free to undo the entire gesture.
    const gapHandle = inspector.locator('.metric span').getByText('Gap', { exact: true });
    const gapInput = label('Gap');
    await gapHandle.click();
    assert.ok(await gapInput.evaluate((el) => el.matches(':focus')));
    const handle = await boxOf(gapHandle);
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 41, y, { steps: 5 });
    await page.mouse.up();
    assert.equal(await gapInput.inputValue(), '44');
    assert.ok(await gapInput.evaluate((el) => ! el.matches(':focus')));
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('.instance input[aria-label="Gap"]')?.value ===
            '3',
    );
    assert.equal(await nav.evaluate((el) => getComputedStyle(el).gap), '3px');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.frameLocator('iframe').first().locator('nav[style*="44px"]').waitFor();
    assert.equal(await gapInput.inputValue(), '44');
    await button('Reset gap').click();

    await gapHandle.click();
    await gapInput.selectText();
    await page.keyboard.type('12');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await gapInput.inputValue(), '3');
    await label('Gap').fill('17');
    await label('Gap').press('Enter');
    await page.frameLocator('iframe').first().locator('nav[style*="17px"]').waitFor();
    assert.equal(await nav.evaluate((el) => getComputedStyle(el).gap), '17px');
    await button('Reset gap').click();

    async function tool(name: string): Promise<void> {
        await button('Component actions').click();
        await page.getByRole('menuitem', { name, exact: true }).click();
    }

    const actions = button('Component actions');
    await actions.press('ArrowDown');
    await page.locator('[role="menuitem"]:focus').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'hidden' });
    assert.ok(await actions.evaluate((el) => el === document.activeElement));
    await tool('Inspect box model');
    await page.locator('.box-model .metrics').getByText('3px').waitFor();
    await tool('Edit Tailwind classes');
    assert.equal(await selected('Tailwind Gap'), '3px');
    assert.equal(await selected('Tailwind Padding'), '0px 12px');
    assert.equal(await selected('Tailwind Wrap'), 'No wrap');
    // Hovering zero used to remove the Gap row, moving the open picker
    // under a stationary pointer and repeatedly previewing the next option.
    const gap = label('Tailwind Gap');
    await gap.click();
    const zero = gap.locator('option[value="gap-0!"]');
    const initial = await boxOf(zero);
    assert.ok(initial);
    await page.mouse.move(initial.x + 30, initial.y + initial.height / 2);
    const preview = page.frameLocator('iframe').first().locator('nav[class~="gap-0!"]');
    await preview.waitFor();
    assert.equal(await preview.evaluate((el) => getComputedStyle(el).gap), '0px');
    assert.equal(await selected('Tailwind Gap'), '3px');
    assert.deepEqual(await boxOf(zero), initial);
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'detached' });
    assert.equal(await nav.evaluate((el) => getComputedStyle(el).gap), '3px');
    assert.equal(await button('Reset Gap').count(), 0);
    await gap.click();
    await zero.click();
    await preview.waitFor();
    assert.equal(await preview.evaluate((el) => getComputedStyle(el).gap), '0px');
    assert.equal(await selected('Tailwind Gap'), 'gap-0!');
    await button('Reset Gap').click();
    await preview.waitFor({ state: 'detached' });
    assert.equal(await nav.evaluate((el) => getComputedStyle(el).gap), '3px');

    for (const [field, token] of [
        ['Gap', 'gap-6!'],
        ['Padding', 'p-4!'],
        ['Width', 'w-48!'],
        ['Height', 'h-24!'],
    ]) {
        await label('Tailwind ' + field).selectOption(token);
        await page
            .frameLocator('iframe')
            .first()
            .locator('nav[class~="' + token + '"]')
            .waitFor();
    }

    const measurements = await nav.evaluate((el) => {
        const style = getComputedStyle(el);

        return [style.gap, style.padding, style.width, style.height];
    });
    assert.deepEqual(measurements, ['24px', '16px', '192px', '96px']);
    await button('Reset Gap').click();
    await tool('Inspect box model');
    await page.locator('.box-model .metrics').getByText('3px').waitFor();
    await page.locator('.layer-tree').getByText('div', { exact: true }).first().click();
    await label('CSS width').waitFor();
    assert.equal(await inspector.locator('.box-model').count(), 0);
    await tool('Edit Tailwind classes');
    await inspector.getByText(/overrides gap-6/).waitFor();

    // A base override would suppress the responsive width or inline height.
    for (const axis of ['Width', 'Height']) {
        assert.equal(
            await label('Tailwind ' + axis)
                .locator('option[value$="!"]')
                .count(),
            0,
        );
    }

    await button('Apply overrides').click();
    const overridden = nav.locator('div[class~="gap-6!"]');
    await overridden.waitFor();
    assert.equal(await overridden.evaluate((el) => getComputedStyle(el).gap), '24px');
    assert.equal(await selected('Tailwind Gap'), 'gap-6!');
    await page.keyboard.press('Control+z');
    await inspector.getByText(/overrides gap-6/).waitFor();
    await button('Close details').click();
    await button('Independent padding').click();
    await label('Padding left').fill('8');
    await label('Padding left').press('Enter');
    await nav.locator('div.p-4.pl-2').waitFor();
    assert.deepEqual(
        await nav.locator('div').evaluate((el) => {
            const style = getComputedStyle(el);

            return [style.paddingLeft, style.paddingRight, el.style.paddingLeft];
        }),
        ['8px', '16px', ''],
    );
    await button('Reset padding-left').click();
    await nav.locator('div.p-4:not(.pl-2)').waitFor();
    await label('Gap').fill('13');
    await label('Gap').press('Enter');
    await nav.locator('div[style*="13px"]').waitFor();
    await button('Reset gap').click();
    await tool('Edit Tailwind classes');
    await label('Tailwind Padding').selectOption('p-2');
    await nav.locator('.p-2').waitFor();
    assert.equal(await nav.locator('div').evaluate((el) => getComputedStyle(el).padding), '8px');
    assert.equal(await fs.readFile(file, 'utf8'), source);
});

test('Vue exposes imported controls, and only a root that receives styles has style fields', async (t) => {
    const source = `<script setup>
        import { ref } from 'vue'
        import { Icon as Lens, Field, Hidden } from './controls'
        const term = ref('coffee')
    </script><template>
        <div class="lookup">
            <Lens /><Field v-model="term" placeholder="Find" /><Hidden />
        </div><footer>End</footer>
    </template>`;
    const dir = await project(t, 'vue', {
        'Page.vue': source,
        'controls.ts': `
            import { h } from 'vue'
            export const Icon = props => h('svg', { ...props, width: 18, height: 18, style: [props.style, { position: 'absolute' }] })
            export const Field = props => h('input', { ...props, value: props.modelValue })
            export const Hidden = () => h('input')
            Hidden.inheritAttrs = false
        `,
    });
    const page = await render(t, dir, 'Page.vue');
    const { entry } = await buildPreview(await viteProject(dir), 'src/Page.vue');
    const hits = await page.evaluate(() => window.mounted);
    const views = readChildren(entry!, hits!);
    assert.deepEqual(
        views.map((view) => view.name),
        ['div', 'Lens', 'Field', 'Hidden', 'footer'],
    );
    const [container, icon, field, hidden, footer] = views;
    assert.equal(hidden.element, undefined);
    assert.equal(hidden.origin, './controls');
    assert.equal(field.origin, undefined);
    assert.equal(icon.parentId, container.id);
    assert.equal(field.parentId, container.id);
    assert.equal(icon.w, 18);
    assert.equal(icon.element?.floating, true);
    assert.equal(icon.element?.tag, 'svg');
    assert.equal(field.element?.tag, 'input');
    assert.equal(field.element?.label, 'Find');
    assert.match(footer.id, /^e1_/);
    const edits: Record<string, Record<string, string>> = {
        [field.id]: { 'padding-left': '32px' },
        [icon.id]: { color: '#123456' },
    };
    const patched = patchEntry(entry!, edits).code;
    assert.equal(
        patched,
        source
            .replace('<Lens ', '<Lens style="color: #123456;" ')
            .replace('placeholder="Find"', 'placeholder="Find" style="padding-left: 32px;"'),
    );
    await page.evaluate((nested) => {
        document
            .querySelector('iframe')!
            .contentWindow!.postMessage({ action: 'props', values: {}, nested }, '*');
    }, edits);
    const frame = page.frames()[1];
    await frame.waitForFunction(
        () => getComputedStyle(document.querySelector('svg')!).color === 'rgb(18, 52, 86)',
    );
    assert.equal(
        await frame
            .locator('input')
            .first()
            .evaluate((el) => getComputedStyle(el).paddingLeft),
        '32px',
    );
    assert.equal(await frame.locator('input').first().inputValue(), 'coffee');
});
