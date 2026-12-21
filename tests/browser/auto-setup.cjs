const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function project(t, framework, dependencies, files) {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-setup-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    await fs.symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
    await fs.mkdir(join(dir, 'src'));
    await fs.writeFile(join(dir, 'package.json'), JSON.stringify({ dependencies }));
    await fs.writeFile(join(dir, 'vite.config.ts'), `
        import plugin from '@vitejs/plugin-${framework}';
        export default { plugins: [plugin()], resolve: { alias: { '@': ${JSON.stringify(join(dir, 'src'))} } } };
    `);

    for (const [file, contents] of Object.entries(files)) {
        await fs.writeFile(join(dir, 'src', file), contents);
    }

    return dir;
}

async function render(t, dir, file) {
    const { buildPreview, viteProject } = await import('../../src/frameworks/shared/vite.ts');
    const { sandboxDocument } = await import('../../src/editor/preview/document.ts');
    const { js } = await buildPreview(await viteProject(dir), 'src/' + file);
    assert.doesNotMatch(js, /production startup/);

    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.evaluate(doc => {
        const frame = document.createElement('iframe');
        frame.sandbox = 'allow-scripts';
        window.addEventListener('message', ({ data }) => {
            if (data.error) window.failure = data.error;
            if (data.fields) frame.contentWindow.postMessage({ action: 'props', values: {} }, '*');
            if (data.sites) window.mounted = data.sites;
        });
        frame.srcdoc = doc;
        document.body.append(frame);
    }, sandboxDocument(js));
    await page.waitForFunction(() => window.failure || window.mounted);

    return page;
}

test('Vue installs memory routing, store, translations, global components and shell providers', async t => {
    const dir = await project(t, 'vue', { 'vue-router': '4', pinia: '3', 'vue-i18n': '11' }, {
        'main.ts': `
            import { createApp } from 'vue'
            import { createPinia } from 'pinia'
            import { createI18n } from 'vue-i18n'
            import App from './App.vue'
            import Tag from '@/Tag.vue'
            import router from './router'
            other.component('ProjectTag', App)
            const app = createApp(App).use(router).use(createPinia())
            const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { hello: 'Hello' } } })
            app.use(i18n)
            app.component('ProjectTag', Tag)
            throw Error('production startup')
        `,
        'router.ts': `
            import { createRouter } from 'vue-router'
            export default createRouter({routes: [
                {path: '/design', component: () => import('./Page.vue')}
            ]})
            throw Error('production startup')
        `,
        'App.vue': `<script setup>import ThemeProvider from './ThemeProvider.vue'</script>
            <template><ThemeProvider><RouterView /></ThemeProvider></template>`,
        'ThemeProvider.vue': `<script setup>
            import { provide } from 'vue'
            provide('mode', localStorage.getItem('theme') || 'light')
        </script><template><slot /></template>`,
        'Tag.vue': '<template><b>Tag</b></template>',
        'Page.vue': `<script setup>
            import { inject } from 'vue'
            import { useRoute } from 'vue-router'
            import { defineStore } from 'pinia'
            const mode = inject('mode')
            const route = useRoute()
            const store = defineStore('sample', {state: () => ({count: 4})})()
        </script><template><div><ProjectTag /> {{ $t('hello') }} {{ mode }} {{ route.path }} {{ store.count }}</div></template>`,
    });
    const page = await render(t, dir, 'Page.vue');
    assert.equal(await page.evaluate(() => window.failure), undefined);
    await page.frameLocator('iframe').getByText('Tag Hello light /design 4').waitFor();
});

test('React reconstructs root wrappers with aliases and isolated preferences before module evaluation', async t => {
    const dir = await project(t, 'react', { 'react-router': '8', 'react-helmet-async': '3' }, {
        'main.tsx': `
            import { BrowserRouter as Router } from 'react-router';
            import { HelmetProvider } from 'react-helmet-async';
            import { LayoutProvider } from '@/shell';
            import App from './App';
            createRoot(root).render(<Router><HelmetProvider><LayoutProvider><App /></LayoutProvider></HelmetProvider></Router>);
            throw Error('production startup');
        `,
        'shell.tsx': `
            import { createContext } from 'react';
            export const Layout = createContext('missing');
            const mode = sessionStorage.getItem('layout') || 'compact';
            export function LayoutProvider({ children }) {
                return <Layout.Provider value={mode}>{children}</Layout.Provider>
            }
        `,
        'Page.tsx': `
            import { useContext } from 'react';
            import { Link } from 'react-router';
            import { Helmet } from 'react-helmet-async';
            import { Layout } from './shell';
            export default function Page() {
                return <main><Helmet><title>Title</title></Helmet><Link to="/next">{useContext(Layout)}</Link></main>
            }
        `,
    });
    const page = await render(t, dir, 'Page.tsx');
    assert.equal(await page.evaluate(() => window.failure), undefined);
    await page.frameLocator('iframe').getByRole('link', { name: 'compact' }).waitFor();
    const frame = page.frames()[1];
    assert.deepEqual(await frame.evaluate(() => {
        localStorage.setItem('test', 'one');
        document.cookie = 'theme=dark';
        return [window.origin, document.cookie, localStorage.getItem('test'), sessionStorage.getItem('test')];
    }), ['null', '', 'one', null]);
});

test('React restores the matching static route layout and public images only for that page', async t => {
    const dir = await project(t, 'react', { 'react-router': '8' }, {
        'main.tsx': `
            import { BrowserRouter } from 'react-router';
            import App from './App';
            createRoot(root).render(<BrowserRouter><App /></BrowserRouter>);
        `,
        'App.tsx': `
            import { Route, Routes } from 'react-router';
            import Layout from '@/Layout';
            import Page from '@/Page';
            import Other from './Other';
            export default function App() {
                throw Error('production startup');
                return <Routes><Route element={<Layout />}>
                    <Route path="/page" element={<Page />} />
                </Route><Route path="/other" element={<Other />} /></Routes>
            }
        `,
        'Layout.tsx': `
            import { Outlet, useLocation } from 'react-router';
            export default function Layout() {
                return <><nav>{useLocation().pathname}<img src="/brand.svg" /></nav><Outlet /></>
            }
        `,
        'Page.tsx': 'export default function Page() { return <article>Content</article> }',
        'Card.tsx': 'export default function Card() { return <article>Card</article> }',
    });
    await fs.mkdir(join(dir, 'public'));
    await fs.writeFile(join(dir, 'public/brand.svg'), '<svg width="20" height="10" xmlns="http://www.w3.org/2000/svg"/>');
    const page = await render(t, dir, 'Page.tsx');
    const frame = page.frameLocator('iframe');
    await frame.getByText('Content').waitFor();
    await frame.getByText('/page').waitFor();
    assert.equal(await frame.locator('img').evaluate(img => img.naturalWidth), 20);
    const card = await render(t, dir, 'Card.tsx');
    await card.frameLocator('iframe').getByText('Card').waitFor();
    assert.equal(await card.frameLocator('iframe').locator('nav').count(), 0);
});

test('unsupported providers only add a hint to failures, and explicit setup replaces inference', async t => {
    const dir = await project(t, 'react', {}, {
        'main.tsx': `
            import { AuthProvider } from './account';
            import { ThemeProvider } from './missing';
            createRoot(root).render(<ThemeProvider><AuthProvider client={live}><App /></AuthProvider></ThemeProvider>);
        `,
        'Page.tsx': "export default function Page() { throw Error('Missing account'); return <div/> }",
        'Card.tsx': "export default function Card() { return <div>OK</div> }",
    });
    const card = await render(t, dir, 'Card.tsx');
    await card.frameLocator('iframe').getByText('OK').waitFor();
    const page = await render(t, dir, 'Page.tsx');
    assert.match(await page.evaluate(() => window.failure), /Missing account.*AuthProvider.*penbend.preview.ts/);
    await fs.writeFile(join(dir, 'penbend.preview.js'), `
        export default function setup(React, context) {
            context.wrap = render => React.createElement("section", null, "Custom", render())
        }
    `);
    const custom = await render(t, dir, 'Card.tsx');
    await custom.frameLocator('iframe').getByText('Custom').waitFor();
});

for (const framework of ['vue', 'react']) {
    test(framework + ' renders a nested public logo on the canvas, in both impact panes and after reopen', async t => {
        const { launch } = await import('../../src/server/server.ts');
        const { connections } = await import('../../src/server/connections.ts');
        const vue = framework === 'vue';
        const logo = vue ? 'Brand.vue' : 'Brand.tsx';
        const markup = '<article><img alt="Logo" src="/brand.svg" /></article>';
        const original = vue ? '<template>' + markup + '</template>' : 'export default function Brand() { return ' + markup + ' }';
        const root = await project(t, framework, {}, { [logo]: original });
        await fs.mkdir(join(root, 'public'));
        await fs.mkdir(join(root, 'src/pages'));
        await fs.writeFile(join(root, 'public/brand.svg'), '<svg width="44" height="24" xmlns="http://www.w3.org/2000/svg"/>');
        await fs.writeFile(join(root, 'src/pages', vue ? 'Home.vue' : 'Home.tsx'), vue
            ? '<script setup>import Brand from "../Brand.vue"</script><template><main><Brand /></main></template>'
            : 'import Brand from "../Brand"; export default function Home() { return <main><Brand /></main> }');

        const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-designs-'));
        t.after(() => fs.rm(dir, { recursive: true, force: true }));
        const folders = await connections(dir, [], dir, dir);
        const server = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
        t.after(() => server.close());
        const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
        t.after(() => browser.close());
        const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
        page.setDefaultTimeout(15000);
        const button = name => page.getByRole('button', { name, exact: true });

        async function checkLogo(frame) {
            const image = frame.getByAltText('Logo');
            await image.waitFor();
            return image.evaluate(async el => {
                await el.decode();
                return [el.naturalWidth, getComputedStyle(el.parentElement).borderRadius];
            });
        }

        await page.goto(server.url);
        await button('Connect folder').click();
        await page.getByPlaceholder('~/Code/my-app').fill(root);
        await button('Trust and connect').click();
        await button('Browse components').click();
        await button('Add Brand to canvas').click();
        const canvas = page.frameLocator('iframe').first();
        assert.deepEqual(await checkLogo(canvas), [44, '0px']);
        await page.getByText('Root styles', { exact: true }).waitFor();
        const radius = page.getByLabel('Corner radius', { exact: true });
        await radius.fill('16');
        await radius.blur();
        await button('Reset border-radius').waitFor();
        await button('Component actions').click();
        await page.getByRole('menuitem', {name:'Check impact'}).click();
        const impact = page.locator('.impact');
        for (const width of [390, 1440]) {
            await impact.getByRole('button', { name: String(width), exact: true }).click();
            assert.deepEqual(await checkLogo(impact.frameLocator('iframe[title="Current"]')), [44, '0px']);
            assert.deepEqual(await checkLogo(impact.frameLocator('iframe[title="Draft"]')), [44, '16px']);
        }
        await button('Close impact').click();
        await page.keyboard.press('Control+s');
        await page.getByLabel('File name').fill('Review');
        await button('Save').click();
        await page.waitForURL(/#file=Review.penbend/);
        await page.reload();
        assert.deepEqual(await checkLogo(canvas), [44, '16px']);
        assert.equal(await fs.readFile(join(root, 'src', logo), 'utf8'), original);
    });
}

test('linked Vue layers keep native refs and measure both roots of a named component', async t => {
    const dir = await project(t, 'vue', {}, {
        'ui.ts': "export { default as Panel } from './Panel.vue'",
        'Panel.vue': '<template><div style="height:25px">One</div><div style="height:45px">Two</div></template>',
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
    assert.deepEqual(layers.map(site => site.h), [70, 70]);
});

test('stylesheet-driven navigation applies size and spacing edits over project CSS', async t => {
    const { launch } = await import('../../src/server/server.ts');
    const { connections } = await import('../../src/server/connections.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-inspector-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const root = join(dir, 'atlas');
    await fs.cp('examples/vue/atlas', root, { recursive: true });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const source = '<template><nav><div class="p-4 gap-6 flex md:w-20" style="height:25px">Recent</div></nav></template>';
    const file = join(root, 'src/components/Sidebar.vue');
    await fs.writeFile(file, source);
    await fs.appendFile(join(root, 'src/style.css'),
        '\nbody nav {display:flex; flex-direction:column; gap:3px; padding:0 12px; width:215px; height:180px;} body nav > div {gap:8px; width:120px; height:36px;}');
    const folders = await connections(dir, [{dir: root, writable: false}], dir, dir);
    const server = await launch({dir, dist: 'dist', port: 0, projects: folders.projects, folders});
    t.after(() => server.close());
    const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1440, height: 980}});
    page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button', {name, exact:true});
    await page.goto(server.url);
    await button('Browse components').click();
    await button('Add Sidebar to canvas').click();
    const nav = page.frameLocator('iframe').first().locator('nav');
    await nav.waitFor();
    await page.locator('aside.left').getByRole('button', {name:'Theme',exact:true}).click();
    await button('Add canvas token').click();
    await page.getByRole('menuitem', {name:'Spacing',exact:true}).click();
    await page.getByLabel('Token name', {exact:true}).fill('panel');
    await page.getByLabel('Token value', {exact:true}).fill('17');
    await button('Create token').click();
    const token = page.getByRole('button', {name:'space-panel', exact:true});
    await token.click();
    assert.equal(await page.getByLabel('Token space-panel').inputValue(), '17');
    await page.keyboard.press('Escape');
    await button('Design').click();

    await page.locator('.layer-tree').getByText('nav', {exact:true}).click();
    const inspector = page.locator('.instance');
    const label = name => inspector.getByLabel(name, {exact:true});
    const selected = name => label(name).evaluate(el => el.selectedOptions[0].textContent.trim());
    assert.equal(await button('Inline CSS').count(), 0);
    assert.equal(await inspector.locator('.box-model').count(), 0);
    assert.equal(await label('Gap').inputValue(), '3');
    assert.equal(await label('Padding left').inputValue(), '12');

    await button('Independent margin').click();
    const marginInput = label('Margin left');
    const marginLabel = marginInput.locator('..').locator('span');
    const marginBox = await marginLabel.boundingBox();
    const dragMargin = async distance => {
        await page.mouse.move(marginBox.x + 5, marginBox.y + 6);
        await page.mouse.down();
        await page.mouse.move(marginBox.x + 5 + distance, marginBox.y + 6, { steps: 4 });
    };
    const marginPreview = value => page.frameLocator('iframe').first()
        .locator('nav[style*="margin-left: ' + value + '"]').waitFor({ timeout: 3000 });

    await dragMargin(-12);
    await marginPreview('-12px');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('input[aria-label="Margin left"]')?.value === '0px');

    await marginInput.fill('-2.5px');
    await marginInput.press('Enter');
    await marginPreview('-2.5px');
    await dragMargin(10);
    await page.mouse.up();
    await marginPreview('7.5px');
    await page.keyboard.press('ControlOrMeta+z');
    await marginPreview('-2.5px');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await marginPreview('7.5px');
    await marginInput.fill('auto');
    await marginInput.press('Enter');
    await marginPreview('auto');
    await marginInput.fill('');
    await marginInput.press('Enter');
    await page.waitForFunction(() => document.querySelector('input[aria-label="Margin left"]')?.value === '0px');

    // A click focuses the number. A drag from that same label must leave
    // the next keyboard shortcut free to undo the entire gesture.
    const gapHandle = inspector.locator('.metric span').getByText('Gap', { exact: true });
    const gapInput = label('Gap');
    await gapHandle.click();
    assert.ok(await gapInput.evaluate(el => el.matches(':focus')));
    const handle = await gapHandle.boundingBox();
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 41, y, { steps: 5 });
    await page.mouse.up();
    assert.equal(await gapInput.inputValue(), '44');
    assert.ok(await gapInput.evaluate(el => !el.matches(':focus')));
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => document.querySelector('.instance input[aria-label="Gap"]')?.value === '3');
    assert.equal(await nav.evaluate(el => getComputedStyle(el).gap), '3px');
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
    assert.equal(await nav.evaluate(el => getComputedStyle(el).gap), '17px');
    await button('Reset gap').click();
    await button('Inspect').click();
    await page.locator('.box-model .metrics').getByText('3px').waitFor();
    assert.equal(await selected('Tailwind Gap'), '3px');
    assert.equal(await selected('Tailwind Padding'), '0px 12px');
    assert.equal(await selected('Tailwind Wrap'), 'No wrap');
    // Hovering zero used to remove the Gap row, moving the open picker
    // under a stationary pointer and repeatedly previewing the next option.
    const gap = label('Tailwind Gap');
    await gap.click();
    const zero = gap.locator('option[value="gap-0!"]');
    const initial = await zero.boundingBox();
    assert.ok(initial);
    await page.mouse.move(initial.x + 30, initial.y + initial.height / 2);
    const preview = page.frameLocator('iframe').first().locator('nav[class~="gap-0!"]');
    await preview.waitFor({timeout: 3000});
    assert.equal(await preview.evaluate(el => getComputedStyle(el).gap), '0px');
    assert.equal(await selected('Tailwind Gap'), '3px');
    assert.deepEqual(await zero.boundingBox(), initial);
    await page.keyboard.press('Escape');
    await preview.waitFor({state: 'detached'});
    assert.equal(await nav.evaluate(el => getComputedStyle(el).gap), '3px');
    assert.equal(await button('Reset Gap').count(), 0);
    await gap.click();
    await zero.click();
    await page.locator('.box-model .metrics').getByText('0px', {exact:true}).waitFor();
    assert.equal(await selected('Tailwind Gap'), 'gap-0!');
    await button('Reset Gap').click();
    await page.locator('.box-model .metrics').getByText('3px').waitFor();

    for (const [field, token] of [['Gap', 'gap-6!'], ['Padding', 'p-4!'], ['Width', 'w-48!'], ['Height', 'h-24!']]) {
        await label('Tailwind ' + field).selectOption(token, {timeout: 3000});
        await page.frameLocator('iframe').first().locator('nav[class~="' + token + '"]').waitFor();
    }
    const measurements = await nav.evaluate(el => {
        const style = getComputedStyle(el);
        return [style.gap, style.padding, style.width, style.height];
    });
    assert.deepEqual(measurements, ['24px', '16px', '192px', '96px']);
    await button('Reset Gap').click();
    await page.locator('.box-model .metrics').getByText('3px').waitFor();
    await page.locator('.layer-tree').getByText('div', {exact:true}).first().click();
    await inspector.getByText(/overrides gap-6/).waitFor();
    // A base override would suppress the responsive width or inline height.
    for (const axis of ['Width', 'Height']) {
        assert.equal(await label('Tailwind ' + axis).locator('option[value$="!"]').count(), 0);
    }
    await button('Apply overrides').click();
    await page.locator('.box-model .metrics').getByText('24px').waitFor();
    assert.equal(await selected('Tailwind Gap'), 'gap-6!');
    await page.keyboard.press('Control+z');
    await inspector.getByText(/overrides gap-6/).waitFor();
    await button('Design properties').click();
    await button('Layout and spacing').click();
    await button('Independent padding').click();
    await label('Padding left').fill('8');
    await label('Padding left').press('Enter');
    await nav.locator('div.p-4.pl-2').waitFor();
    assert.deepEqual(await nav.locator('div').evaluate(el => {
        const style = getComputedStyle(el);
        return [style.paddingLeft, style.paddingRight, el.style.paddingLeft];
    }), ['8px', '16px', '']);
    await button('Reset padding-left').click();
    await nav.locator('div.p-4:not(.pl-2)').waitFor();
    await label('Gap').fill('13');
    await label('Gap').press('Enter');
    await button('Use Inline CSS').waitFor();
    assert.equal(await nav.locator('div').evaluate(el => getComputedStyle(el).gap), '8px');
    await button('Use Inline CSS').click();
    await nav.locator('div[style*="13px"]').waitFor();
    await button('Reset gap').click();
    await button('Inspect').click();
    await label('Tailwind Padding').selectOption('p-2');
    await nav.locator('.p-2').waitFor();
    assert.equal(await nav.locator('div').evaluate(el => getComputedStyle(el).padding), '8px');
    assert.equal(await fs.readFile(file, 'utf8'), source);
});
