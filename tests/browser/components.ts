import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createDocument } from '../../src/core/document.ts';
import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { projectTool } from '../../src/mcp/project.ts';
import { render } from '../../src/mcp/render.ts';
import { launch } from '../../src/server/server.ts';
import { createGate, openBrowser } from '../support/browser.ts';
import { testFont } from '../support/font.ts';

import type { FrameLocator, Locator, Page } from 'playwright-core';

// The components of an application use its words and its state. The page in the project has them.
function site(start: string): string {
    return `<!doctype html><html lang="nl"><head>
    <script>window.words = { welcome: 'Welkom', orders: 'Bestellingen', end: 'Einde', photo: 'https://pictures.test/photo.png?name=A+B' }</script>
    <script>throw new Error('A mistake in a script of somebody else')</script></head>
    <body><div id="app"></div><script type="application/json" id="state">{"user":null}</script>
    <script type="module" src="${start}"></script></body></html>`;
}

const projects = {
    vue: {
        'package.json': '{"type":"module","dependencies":{"vue":"*"}}',
        'vite.config.js': `import vue from '@vitejs/plugin-vue';
            export default { plugins: [vue()] };`,
        'index.html': site('/web/main.js'),
        'web/main.js': `import { createApp, h } from 'vue';
            import './site.css';
            const pages = import.meta.glob('./pages/**/*.vue', { eager: true });
            const { user } = JSON.parse(document.getElementById('state').textContent);
            const app = createApp({ render: () => h(pages['./pages/Welcome.vue'].default) });
            app.config.globalProperties.$say = (key) => window.words[key];
            app.provide('user', user);
            app.mount('#app');`,
        'web/site.css': '.title{color:rgb(1,2,3)}',
        'web/pages/Welcome.vue': '<template><p>{{ $say("welcome") }}</p></template>',
        'web/Orders.vue': `<script setup>import Person from './Person.vue'</script>
            <template><main><h1 class="title">{{ $say('orders') }}</h1><Person /><p>{{ $say('end') }}</p></main></template>`,
        'web/Broken.vue': '<template><p>{{ $say.words.today }}</p></template>',
        'web/Person.vue': `<script setup>import { inject } from 'vue'; const user = inject('user')</script>
            <template><b>{{ user.name }}</b></template>`,
        'web/Plain.vue': '<template><p>Plain text</p></template>',
        'web/Shop.vue': `<script setup>import Offer from './Offer.vue'</script>
            <template><main><h1>{{ $say('orders') }}</h1><Offer /></main></template>`,
        'web/Market.vue': `<script setup>import Frame from './Frame.vue'; import Stall from './Stall.vue'</script>
            <template><main><Frame><div><Stall /></div></Frame></main></template>`,
        'web/Frame.vue': '<template><section><slot /></section></template>',
        'web/Stall.vue': `<script setup>import Frame from './Frame.vue'; import Offer from './Offer.vue'</script>
            <template><div><Frame><div><Offer /></div></Frame></div></template>`,
        'web/Offer.vue': '<template><section><p>Fresh bread</p></section></template>',
    },
    react: {
        'package.json': '{"type":"module","dependencies":{"react":"*","react-dom":"*"}}',
        'vite.config.js': `import react from '@vitejs/plugin-react';
            export default { plugins: [react()] };`,
        'index.html': site('/web/main.jsx'),
        'web/main.jsx': `import { createRoot } from 'react-dom/client';
            import './site.css';
            import { Words } from './words.js';
            const pages = import.meta.glob('./pages/**/*.jsx', { eager: true });
            const Page = pages['./pages/Welcome.jsx'].default;
            createRoot(document.getElementById('app')).render(<Words.Provider value={window.words}><Page /></Words.Provider>);`,
        'web/words.js': `import { createContext, useContext } from 'react';
            export const Words = createContext(null);
            export const useSay = () => { const words = useContext(Words); return (key) => words[key]; };`,
        'web/site.css': '.title{color:rgb(1,2,3)}',
        'web/pages/Welcome.jsx': `import { useSay } from '../words.js';
            export default function Welcome() { const say = useSay(); return <p>{say('welcome')}</p> }`,
        'web/Orders.jsx': `import { useSay } from './words.js';
            export default function Orders() { const say = useSay(); return <main><h1 className="title">{say('orders')}</h1><p>{say('end')}</p></main> }`,
    },
};

interface Studio {
    page: Page;
    frame: FrameLocator;
    sidebar: Locator;
    inspector: Locator;
    root: string;
    add: (name: string) => Promise<void>;
}

async function studio(
    t: TestContext,
    framework: 'vue' | 'react',
    files: Record<string, string> = {},
    choosesPages = false,
): Promise<Studio> {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'penbend-server-app-')));
    t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const root = join(base, 'project');
    const dir = join(base, 'designs');
    await mkdir(dir);

    for (const [path, text] of Object.entries({ ...projects[framework], ...files })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    const config = join(base, 'vite-local-test.json');
    await writeFile(config, JSON.stringify({ root, write: false }));
    const { id, name } = await viteProject(root);
    const server = await launch({
        dir,
        dist: 'dist',
        port: 0,
        projects: [{ id, name, config, root, writable: false }],
    });
    t.after(() => server.close());
    const browser = await openBrowser(t);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(9000);
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Browse components', exact: true }).click();

    if (! choosesPages) {
        await page.getByRole('button', { name: 'Not now', exact: true }).click();
    }

    return {
        page,
        root,
        frame: page.locator('.world iframe').last().contentFrame(),
        sidebar: page.locator('aside.left'),
        inspector: page.locator('aside.right'),
        async add(name) {
            await page.getByRole('button', { name: 'Components', exact: true }).first().click();
            await page
                .getByRole('button', { name: 'Add ' + name + ' to canvas', exact: true })
                .click();
        },
    };
}

async function shot(page: Page, name: string): Promise<void> {
    if (process.env.SHOTS) {
        await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    }
}

for (const framework of ['vue', 'react'] as const) {
    test(`a ${framework} component shows with the words, state and styles of its app`, async (t) => {
        const { page, frame, sidebar, add } = await studio(t, framework);
        await add('Orders');
        await frame.locator('#preview').getByText('Bestellingen').waitFor();
        await frame.locator('#preview').getByText('Einde').waitFor();
        assert.equal(
            await frame.locator('#preview h1').evaluate((title) => getComputedStyle(title).color),
            'rgb(1, 2, 3)',
        );
        // The page of the app is not a component.
        await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
        await sidebar.getByRole('searchbox').fill('orders');
        assert.equal(await sidebar.locator('.component-grip').count(), 1);
        await sidebar.getByRole('searchbox').fill('welcome');
        await sidebar.getByText('No matching').waitFor();
        await shot(page, 'app-' + framework);
    });
}

test('an app without a user leaves that part of a component empty, and a mistake shows', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/Split.vue': `<script setup>import Broken from './Broken.vue'</script>
            <template><main><b>Before</b><Broken /><b>After</b></main></template>`,
        'web/Broken.vue': `<script setup>const words = null</script>
            <template><p>{{ words.today }}</p></template>`,
    });
    await add('Orders');
    await frame.locator('#preview').getByText('Einde').waitFor();
    await inspector.getByText(/so they do nothing: user$/).waitFor();
    assert.equal(await page.locator('.world').getByText('Cannot read properties').count(), 0);

    // One part with a mistake leaves the rest, and the inspector names what is missing.
    await add('Split');
    await frame.locator('#preview').getByText('After').waitFor();
    await inspector.getByText(/so they do nothing: words$/).waitFor();
    assert.equal(await page.locator('.world').getByText('Cannot read properties').count(), 0);

    // A component without any content shows its error.
    await add('Broken');
    await page.locator('.world').getByText('(reading \'today\')').waitFor();
});

// The application does not start here, because its server gives it words, a user and addresses.
const withoutApp = {
    vue: {
        'web/main.js': 'throw new Error(\'No server\');',
        'web/words.js': `import { defineComponent, h, inject } from 'vue';
            let words;
            export function useWords() { if (! words) throw new Error('Install the words first'); return words }
            export const useAccount = () => ({ page: undefined, plan: 'Free plan' });
            export const useErrors = () => ({});
            export const Tip = defineComponent({ setup(_, { slots }) {
                if (! inject('tips', null)) throw new Error('Use Tip in Tips');
                return () => h('span', slots.default());
            } });`,
        'web/Price.vue': `<script setup>
            import { inject } from 'vue';
            import { useAccount, useWords } from './words.js';
            defineProps({ rows: { type: Array, required: true }, label: { type: String, required: true }, note: String });
            const { say } = useWords();
            const { page, plan } = useAccount();
            const link = route('price.show', 1);
            const theme = inject('theme');
            </script>
            <template><section><h2>{{ $t('price.title') }}</h2><p>{{ say('price.text') }}</p>
            <a :href="$route('price')">{{ link }}</a><i v-for="row in rows" :key="row.id">{{ row.name.first }}</i>
            <u>{{ label.trim() }}{{ page.user.name }}{{ theme.color.name }}</u><b v-if="note">Note</b><em>{{ plan }}</em></section></template>`,
        'web/Fine.vue':
            '<template><main><p v-if="$beta">Beta</p><b>Works alone</b></main></template>',
        'web/Help.vue': `<script setup>import { Tip } from './words.js'</script>
            <template><div><Tip><b>Read this</b></Tip></div></template>`,
        'web/SiteLink.vue': '<template><SiteLink class="link"><slot /></SiteLink></template>',
        'web/Footer.vue': `<script setup>import Wrapped from './SiteLink.vue'</script>
            <template><footer><Wrapped><b>To the shop</b></Wrapped></footer></template>`,
        'web/Field.vue': `<script setup>import { useErrors, useWords } from './words.js'; const { say } = useWords(); const errors = useErrors();</script>
            <template><label>{{ say('field.name') }}<b v-if="errors.name">Wrong</b></label></template>`,
        'web/Menu.vue': `<script setup>import { h, useSlots } from 'vue';
            const props = defineProps({ items: { type: Array, required: true } });
            const slots = useSlots();
            const Items = () => [h('b', 'Menu'), ...props.items.map((item) => h('i', item.name))];
            const Contents = () => h('p', ['After', slots.default()]);</script>
            <template><nav><Items /><Contents /></nav></template>`,
        'web/Wrong.vue': `<script setup>const words = null</script>
            <template><p>{{ words.today }}</p></template>`,
    },
    react: {
        'web/main.jsx': 'throw new Error(\'No server\');',
        'web/words.jsx': `import { createContext, useContext } from 'react';
            let words;
            export const Theme = createContext(null);
            export function useWords() { if (! words) throw new Error('Install the words first'); return words }
            export const useAccount = () => ({ page: undefined, plan: 'Free plan' });
            export const useErrors = () => ({});
            export const Tips = createContext(null);
            export function Tip({ children }) { if (! useContext(Tips)) throw new Error('Use Tip in Tips'); return <span>{children}</span> }`,
        'web/Help.jsx': `import { Tip } from './words.jsx';
            export default function Help() { return <div><Tip><b>Read this</b></Tip></div> }`,
        'web/Price.tsx': `import { useContext } from 'react';
            import { Theme, useAccount, useWords } from './words.jsx';
            interface Row { id: number; name: { first: string } }
            export default function Price({ rows, label, note }: { rows: Row[]; label: string; note?: string }) {
                const { say } = useWords();
                const { page, plan } = useAccount();
                const theme = useContext(Theme);
                return <section><h2>{say('price.title')}</h2><p>{say('price.text')}</p><a href="/">{route('price.show', 1)}</a>
                    {rows.map((row) => <i key={row.id}>{row.name.first}</i>)}
                    <u>{label.trim()}{String(page.user.name)}{String(theme.color.name)}</u>{note && <b>Note</b>}<em>{plan}</em></section>
            }`,
        'web/Fine.jsx':
            'export default function Fine({ beta }) { return <main>{beta && <p>Beta</p>}<b>Works alone</b></main> }',
        'web/Field.jsx': `import { useErrors, useWords } from './words.jsx';
            export default function Field() { const { say } = useWords(); const errors = useErrors(); return <label>{say('field.name')}{errors.name && <b>Wrong</b>}</label> }`,
        'web/Menu.jsx':
            'export default function Menu({ items, more = [{ id: 1 }] }) { return <nav><b>Menu</b>{more.map(({ id }) => <u key={id}>More</u>)}{items.map((item) => <i key={item}>{item.name}</i>)}</nav> }',
        'web/Wrong.jsx':
            'export default function Wrong() { const words = null; return <p>{words.today}</p> }',
    },
};

for (const framework of ['vue', 'react'] as const) {
    test(
        framework +
            ' shows a component without its app, and does nothing where something is missing',
        async (t) => {
            const { page, frame, inspector, add } = await studio(
                t,
                framework,
                withoutApp[framework],
            );
            await add('Price');
            const preview = frame.locator('#preview');
            // A text function gives a readable text from the name.
            await preview.getByText('Title').waitFor();
            await preview.getByText('Text').waitFor();
            await preview.getByText('Show').waitFor();
            // What the project does have stays, and an optional value stays empty.
            await preview.getByText('Free plan').waitFor();
            assert.equal(await preview.getByText('Note').count(), 0);
            assert.equal(await preview.locator('i').count(), 0);
            assert.equal(await page.locator('.world .view-message').count(), 0);
            const notice = inspector.getByText('The preview does not have these parts');
            const words = await notice.innerText();

            const names = {
                vue: ['useWords', '$t', '$route', 'route', 'rows'],
                react: ['useWords', 'route', 'rows'],
            };

            for (const name of names[framework]) {
                assert.ok(words.includes(name), name + ' in: ' + words);
            }

            await shot(page, 'without-app-' + framework);

            // A component that works gets nothing extra.
            await add('Fine');
            await preview.getByText('Works alone').waitFor();
            assert.equal(await preview.getByText('Beta').count(), 0);
            assert.equal(await notice.count(), 0);

            // A function in a component uses the properties and the contents of that component.
            await add('Menu');
            await preview.getByText('Menu').waitFor();

            // A default in the code stays.
            if (framework === 'react') {
                await preview.getByText('More').waitFor();
            }

            if (framework === 'vue') {
                await preview.getByText('After').waitFor();
                // The app registers this component. Without it, the name leads to the file itself.
                await add('Footer');
                await preview.getByText('To the shop').waitFor();
                assert.equal(await preview.locator('.link').count(), 1);
            }

            // A part that needs another component shows its contents.
            await add('Help');
            await preview.getByText('Read this').waitFor();
            assert.equal(await page.locator('.world').getByText('Use Tip in Tips').count(), 0);

            // A value that is there keeps its empty parts, so a field does not get an error.
            await add('Field');
            await preview.getByText('Name').waitFor();
            assert.equal(await preview.getByText('Wrong').count(), 0);

            // Without anything to show, the canvas names what is missing. A mistake stays visible.
            await add('Wrong');
            await page
                .locator('.world')
                .getByText(/Nothing shows without words\. Cannot read .+today/)
                .waitFor();
        },
    );
}

const morePages = {
    vue: {
        'web/pages/team/Page.vue': `<script setup>import Row from './Row.vue'</script>
            <template><div style="height: 1200px"><b>Team page</b><Row /></div></template>`,
        'web/pages/team/Row.vue': '<template><p>One person</p></template>',
    },
    react: {
        'web/pages/team/Page.jsx': `import Row from './Row.jsx';
            export default function Team() { return <div style={{ height: 1200 }}><b>Team page</b><Row /></div> }`,
        'web/pages/team/Row.jsx': 'export default function Row() { return <p>One person</p> }',
    },
};

for (const framework of ['vue', 'react'] as const) {
    test(`a new ${framework} project starts with a choice of pages, and each one becomes a canvas`, async (t) => {
        const { page, frame, sidebar, add } = await studio(
            t,
            framework,
            morePages[framework],
            true,
        );
        const dialog = page.getByRole('dialog', { name: 'Import pages' });
        await dialog.waitFor();
        const cards = dialog.locator('label');
        assert.deepEqual(await cards.allInnerTexts(), ['Team', 'Welcome']);

        // Each card has a picture of the real page.

        function picture(index: number): Locator {
            return cards.nth(index).locator('iframe').contentFrame().locator('#preview');
        }

        await picture(0).getByText('One person').waitFor();
        await picture(1).getByText('Welkom').waitFor();
        await shot(page, 'import-pages-' + framework);
        const submit = dialog.getByRole('button', { name: /^Import (pages|\d)/ });
        assert.equal(await submit.isDisabled(), true);
        await dialog.getByRole('searchbox').fill('tea');
        assert.equal(await cards.count(), 1);
        await dialog.getByRole('button', { name: 'Select all' }).click();
        await dialog.getByRole('searchbox').fill('');
        await cards.last().click();
        await dialog.getByRole('button', { name: 'Import 2 pages' }).click();
        await dialog.waitFor({ state: 'detached' });

        // The first page takes the place of the empty canvas.
        const canvases = sidebar.locator('.canvas-row');
        await canvases.first().waitFor();
        assert.deepEqual(await canvases.allInnerTexts(), ['Team', 'Welcome']);
        await frame.getByText('Team page').waitFor();
        const layer = page.locator('.world [data-layer]:has(iframe)');
        const size = await layer.evaluate(({ style }) => [style.width, style.height]);
        assert.deepEqual(size, ['1440px', '1200px']);
        await sidebar.locator('.layer-tree').getByText('Row', { exact: true }).waitFor();
        await shot(page, 'imported-page-' + framework);
        await canvases.last().getByRole('button').first().click();
        await frame.locator('#preview').getByText('Welkom').waitFor();

        // The part of a page is a component, and the page is not in that list.
        await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
        assert.equal(await page.getByRole('button', { name: /^Add (Team|Welcome) / }).count(), 0);
        await sidebar.getByLabel('Library section').selectOption('pageParts');
        await add('Row');

        // Later, the same choice is beside the list of canvases.
        await sidebar.getByRole('button', { name: 'Design', exact: true }).click();
        await sidebar.getByRole('button', { name: 'Import pages' }).click();
        await cards.last().click();
        await dialog.getByRole('button', { name: 'Import 1 page' }).click();
        await canvases.nth(2).waitFor();
        assert.deepEqual(await canvases.allInnerTexts(), ['Team', 'Welcome', 'Welcome 2']);
    });
}

test('the list shows a component once, and its parts after a click', async (t) => {
    function part(text: string): string {
        return `<template><p>${text}</p></template>`;
    }

    const { page, frame, sidebar, add } = await studio(t, 'vue', {
        'web/components/Card/Card.vue': part('A card'),
        'web/components/Card/CardFooter.vue': part('A footer'),
        'web/components/Card/CardTitle.vue': part('A title'),
        'web/pages/team/Page.vue':
            '<script setup>import Row from \'./Row.vue\'</script><template><Row /></template>',
        'web/pages/team/Row.vue': part('A row'),
    });
    await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
    const names = sidebar.locator('.component-grip');
    const card = names.filter({ hasText: /^Card$/ });
    const title = names.filter({ hasText: /^CardTitle$/ });
    await card.waitFor();
    assert.equal(await names.filter({ hasText: /Card(Title|Footer)|Row/ }).count(), 0);
    const toggle = sidebar.getByRole('button', { name: 'Parts of Card', exact: true });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.click();
    await title.waitFor();
    await shot(page, 'component-parts');
    await add('CardTitle');
    await frame.locator('#preview').getByText('A title').waitFor();
    await sidebar.getByRole('button', { name: 'Components', exact: true }).click();

    // A search finds each file, also a part that is not in the list.
    await sidebar.getByRole('searchbox').fill('row');
    await names.filter({ hasText: /^Row$/ }).waitFor();
    await sidebar.getByRole('searchbox').fill('');
    await sidebar.getByLabel('Library section').selectOption('pageParts');
    await names.filter({ hasText: /^Row$/ }).waitFor();
    assert.equal(await names.count(), 1);
});

test('all pages become canvases at once, also the ones that nobody saw yet', async (t) => {
    const names = Array.from({ length: 24 }, (_, index) => 'Page' + (index + 10));
    const { page, frame, sidebar } = await studio(
        t,
        'vue',
        Object.fromEntries(
            names.map((name) => [
                `web/pages/${name}.vue`,
                `<template><div style="height: 1300px">${name} text</div></template>`,
            ]),
        ),
        true,
    );
    const dialog = page.getByRole('dialog', { name: 'Import pages' });
    // A search does not change what this button does.
    await dialog.getByRole('searchbox').fill('Page12');
    await dialog.getByRole('button', { name: 'Import all 25 pages' }).click();
    await dialog.waitFor({ state: 'detached' });
    const canvases = sidebar.locator('.canvas-row');
    await canvases.nth(24).waitFor();
    assert.equal(await canvases.count(), 25);
    // This page had no picture, so it gets its height on the canvas.
    await canvases.filter({ hasText: 'Page33' }).getByRole('button').first().click();
    await frame.locator('#preview').getByText('Page33 text').waitFor();
    const layer = page.locator('.world [data-layer]:has(iframe)');
    await page.waitForFunction(
        (element) => element?.getBoundingClientRect().height,
        await layer.elementHandle(),
    );
    assert.equal(await layer.evaluate((element) => (element as HTMLElement).offsetHeight), 1300);
});

test('a design does not get more canvases than it can save', async (t) => {
    const { page } = await studio(
        t,
        'vue',
        Object.fromEntries(
            Array.from({ length: 200 }, (_, index) => [
                `web/pages/Page${index}.vue`,
                '<template><p>Text</p></template>',
            ]),
        ),
        true,
    );
    const dialog = page.getByRole('dialog', { name: 'Import pages' });
    assert.equal(
        await dialog.getByRole('button', { name: 'Import all 201 pages' }).isDisabled(),
        true,
    );
    await dialog.getByText('This design has room for 200 canvases.').waitFor();
    await dialog.locator('label').first().click();
    assert.equal(await dialog.getByRole('button', { name: 'Import 1 page' }).isDisabled(), false);
});

test('a long name of a page does not make its card larger than the others', async (t) => {
    const names = [
        'First',
        'Second',
        'OverviewOfTheReasonsForAReturnPerCountryAndPerMonth',
        'Last',
    ];
    const { page } = await studio(
        t,
        'vue',
        Object.fromEntries(
            names.map((name) => [`web/pages/${name}.vue`, '<template><p>Text</p></template>']),
        ),
        true,
    );
    const cards = page.locator('[data-pages] label');
    await cards.nth(4).waitFor();
    await shot(page, 'page-names');
    const sizes = await cards.evaluateAll((elements) =>
        elements.map((element) => {
            const { width, height } = element.getBoundingClientRect();

            return Math.round(width) + ' x ' + Math.round(height);
        }),
    );
    assert.equal(new Set(sizes).size, 1, sizes.join(', '));
    const boxes = await cards
        .locator('input')
        .evaluateAll((elements) => elements.map((element) => element.clientWidth));
    assert.equal(new Set(boxes).size, 1, boxes.join(', '));
    // The end of the name that has no space shows as three dots.
    const isCut = await cards
        .getByText(/^Overview of the reasons for a return/)
        .evaluate((element) => element.scrollWidth > element.clientWidth);
    assert.equal(isCut, true);
});

test('a page shimmers like the logo until its picture is ready', async (t) => {
    const { page } = await studio(t, 'vue');
    const gate = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        await gate.opened;
        await route.continue();
    });
    await page.getByRole('button', { name: 'Design', exact: true }).click();
    await page.getByRole('button', { name: 'Import pages' }).click();
    const card = page.locator('[data-pages] label');
    const placeholder = card.locator('[data-ui=skeleton]');
    await placeholder.waitFor();
    await shot(page, 'page-loading');
    const moves = await placeholder.evaluate((element) =>
        element
            .getAnimations({ subtree: true })
            .map((animation) => (animation as CSSAnimation).animationName.split('-')[0]),
    );
    assert.ok(moves.includes('shimmer'), String(moves));
    // White looks like an empty page.
    const colors = await card
        .locator('> span')
        .first()
        .evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.notEqual(colors, 'rgb(255, 255, 255)');
    gate.open();
    await card.locator('iframe').contentFrame().locator('#preview').getByText('Welkom').waitFor();
    await placeholder.waitFor({ state: 'detached' });
});

test('a picture of a page only starts on the screen, because a browser stops hidden frames', async (t) => {
    const names = Array.from({ length: 40 }, (_, index) => 'Page' + (index + 10));
    const { page } = await studio(
        t,
        'vue',
        Object.fromEntries(
            names.map((name) => [
                `web/pages/${name}.vue`,
                `<template><p>${name} text</p></template>`,
            ]),
        ),
    );
    // A busy browser can report an old and a new place of a card at the same time.
    await page.evaluate(() => {
        const Original = window.IntersectionObserver;
        window.IntersectionObserver = class extends Original {
            constructor(report: IntersectionObserverCallback, options?: IntersectionObserverInit) {
                super((entries, observer) => {
                    const old = entries.map(({ target, isIntersecting }) => ({
                        target,
                        isIntersecting: ! isIntersecting,
                    }));
                    report([...old, ...entries] as IntersectionObserverEntry[], observer);
                }, options);
            }
        };
    });
    await page.getByRole('button', { name: 'Design', exact: true }).click();
    await page.getByRole('button', { name: 'Import pages' }).click();
    const list = page.locator('[data-pages]');
    const pictures = list.locator('iframe');
    await pictures.nth(7).waitFor();
    // Give the cards below the screen the time to start.
    await page.waitForTimeout(1500);
    const hidden = await list.evaluate((element) => {
        const { bottom } = element.getBoundingClientRect();

        return Array.from(element.querySelectorAll('iframe')).filter(
            (frame) => frame.getBoundingClientRect().top >= bottom,
        ).length;
    });
    assert.equal(hidden, 0);
    // A picture that is ready stays, also when its card leaves the screen and comes back.
    const first = list.locator('label').first();
    await first.locator('[data-ui=skeleton]').waitFor({ state: 'detached' });
    await first.locator('iframe').evaluate((frame) => frame.setAttribute('data-seen', ''));
    const last = list.locator('label').filter({ hasText: 'Page49' });
    await last.scrollIntoViewIfNeeded();
    await last.locator('iframe').contentFrame().getByText('Page49 text').waitFor();
    assert.equal(await list.getByText('did not respond').count(), 0);
    await first.scrollIntoViewIfNeeded();
    assert.equal(await first.locator('iframe[data-seen]').count(), 1);
    assert.equal(await first.locator('[data-ui=skeleton]').count(), 0);
});

test('the canvas shows that it waits, and builds a component only once', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    const builds: string[] = [];
    const gate = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        builds.push(route.request().postData()!);
        await gate.opened;
        await route.continue();
    });
    await add('Orders');
    await page.locator('aside.left').getByText('Building').waitFor();
    gate.open();
    await frame.locator('#preview').getByText('Bestellingen').waitFor();
    // The app opens its first page out of sight, and the component does not need that page.
    assert.equal(builds.length, 1);
});

test('the prepared layers open each deeper component without another request', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    const paths: string[] = [];
    page.on('requestfinished', (request) => {
        if (request.url().endsWith('/vite-outlines')) {
            paths.push(...request.postDataJSON().paths);
        }
    });
    await add('Market');
    await frame.locator('#preview').getByText('Fresh bread').waitFor();

    // The page itself uses the first two. The last one is in the stall.
    while (paths.length < 3) {
        await page.waitForEvent('requestfinished', { timeout: 5000 });
    }

    assert.deepEqual(paths.toSorted(), ['web/Frame.vue', 'web/Offer.vue', 'web/Stall.vue']);
    await page.context().route(/vite-(preview|outlines)$/, () => {});

    for (const name of ['Stall', 'Offer']) {
        await page.locator('.layer-tree').getByText(name, { exact: true }).dblclick();
        await page.locator('.component-path b').getByText(name).waitFor();
    }

    await page.locator('.layer-tree').getByText('Fresh bread').waitFor();
});

test('a component opens and changes before a large app is built again', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    // A person can open a component before its layers are prepared.
    await page.context().route('**/vite-outlines', (route) => route.abort());
    await add('Shop');
    await frame.locator('#preview').getByText('Fresh bread').waitFor();
    // Hold each complete build until the end. A large app needs many seconds for it.
    const gate = createGate();
    const outline = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        await (route.request().postDataJSON().outline ? outline : gate).opened;
        await route.continue();
    });
    const layers = page.locator('.layer-tree');
    await layers.getByText('Offer', { exact: true }).dblclick();
    await layers.locator('.animate-spin').waitFor();
    outline.open();
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
    await layers.getByText('Fresh bread').first().click();
    await page.keyboard.press('ControlOrMeta+d');
    await page.getByRole('button', { name: 'Review 1' }).waitFor();
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    // The layers follow the frame a moment later.
    await layers.getByText('Fresh bread').nth(1).waitFor();
    assert.equal(await layers.getByText('Fresh bread').count(), 2);
    await page.keyboard.press('ControlOrMeta+z');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor({ state: 'detached' });
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    gate.open();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    assert.equal(await frame.locator('#preview').getByText('Fresh bread').count(), 2);

    // The review shows the change at once too. Only a complete build allows a download.
    const check = createGate();
    await page.context().route('**/vite-changes', async (route) => {
        await check.opened;
        await route.continue();
    });
    await page.getByRole('button', { name: 'Review 1' }).click();
    const review = page.locator('dialog.project-changes');
    const reviewed = review.locator('iframe').contentFrame().locator('#preview');
    await reviewed.getByText('Fresh bread').nth(1).waitFor();
    await review.getByText('Checking these changes in a complete build…').waitFor();
    const download = review.getByRole('button', { name: 'Download patch' });
    assert.equal(await download.isDisabled(), true);
    await review.getByRole('button', { name: 'Show patch' }).click();
    assert.match(await review.locator('pre').innerText(), /\+.*Fresh bread/);
    await review.getByRole('button', { name: 'Show preview' }).click();
    check.open();
    await page.waitForFunction(
        () =>
            ! document.querySelector<HTMLButtonElement>(
                'dialog.project-changes footer button:last-of-type',
            )!.disabled,
    );
    assert.equal(await reviewed.getByText('Fresh bread').count(), 2);
    await review.getByRole('button', { name: 'Close' }).click();
});

// A component can load an image or a font while the person opens a part of it.
test('a component opens when its height changes in the meantime', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    await page.context().route('**/vite-outlines', (route) => route.abort());
    await add('Shop');
    const root = frame.locator('#preview > *').first();
    await root.getByText('Fresh bread').waitFor();
    const outline = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        await outline.opened;
        await route.continue();
    });
    const layers = page.locator('.layer-tree');
    await layers.getByText('Offer', { exact: true }).dblclick();
    await layers.locator('.animate-spin').waitFor();
    const size = page.locator('.world iframe').last();
    const { height } = (await size.boundingBox())!;
    await root.evaluate((element: HTMLElement) => (element.style.paddingBottom = '90px'));

    while ((await size.boundingBox())!.height < height + 50) {
        await page.waitForTimeout(20);
    }

    outline.open();
    await page.locator('.component-path b').getByText('Offer').waitFor();
});

// A frame has no network. The editor downloads an image only when the project names its address.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' shows the images of other websites that the project names', async (t) => {
        const files: Record<string, string> =
            framework === 'vue'
                ? {
                      'web/Gallery.vue': `<template><main>
                              <img class="logo" src="https://pictures.test/logo.png?a=1&amp;b=2" alt="Logo">
                              <img class="photo" :src="$say('photo')" alt="Photo">
                              <img class="none" src="https://pictures.test/none.png" alt="None">
                              <img class="made" :src="'https://pictures.test/' + $say('welcome') + '.png'" alt="Made">
                              <p class="cover">Cover</p><p class="inline" :style="{ backgroundImage: 'url(https://pictures.test/inline.png)' }">Inline</p>
                          </main></template>`,
                  }
                : {
                      'web/Gallery.jsx': `import { useSay } from './words.js';
                          export default function Gallery() { const say = useSay(); return <main>
                              <img className="logo" src="https://pictures.test/logo.png?a=1&amp;b=2" alt="Logo" />
                              <img className="photo" src={say('photo')} alt="Photo" />
                              <img className="none" src="https://pictures.test/none.png" alt="None" />
                              <img className="made" src={'https://pictures.test/' + say('welcome') + '.png'} alt="Made" />
                              <p className="cover">Cover</p><p className="inline" style={{ backgroundImage: 'url(https://pictures.test/inline.png)' }}>Inline</p>
                          </main> }`,
                  };
        const { page, frame, add } = await studio(t, framework, {
            ...files,
            'web/site.css': '.cover{background-image:url(https://pictures.test/cover.png)}',
        });
        const picture =
            'data:image/svg+xml,' +
            encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="37" height="19"/>');
        const asked: string[] = [];
        await page.context().route('**/local/web-images', async (route) => {
            const { addresses } = route.request().postDataJSON();
            asked.push(...addresses);
            const images = addresses.map((name: string) => [
                name,
                name.includes('none') ? null : picture,
            ]);
            await route.fulfill({ json: { images: Object.fromEntries(images) } });
        });
        await add('Gallery');
        const preview = frame.locator('#preview');
        await preview.getByText('Inline').waitFor();

        async function widths(): Promise<number[]> {
            return preview
                .locator('img')
                .evaluateAll((images: HTMLImageElement[]) =>
                    images.map(({ naturalWidth }) => naturalWidth),
                );
        }

        // The last two have no image, and show a neutral picture and not a broken one.
        for (let step = 0; step < 50 && (await widths())[1] !== 37; step++) {
            await page.waitForTimeout(50);
        }

        const [logo, photo, none, made] = await widths();
        assert.deepEqual([logo, photo], [37, 37]);
        assert.ok(none > 0 && made > 0);

        for (const name of ['cover', 'inline']) {
            const image = await preview
                .locator('.' + name)
                .evaluate((element) => getComputedStyle(element).backgroundImage);
            assert.match(image, /^url\("data:image\/svg/, name);
        }

        assert.deepEqual([...new Set(asked)].toSorted(), [
            'https://pictures.test/cover.png',
            'https://pictures.test/inline.png',
            'https://pictures.test/logo.png?a=1&b=2',
            'https://pictures.test/none.png',
            'https://pictures.test/photo.png?name=A+B',
        ]);
        assert.equal(asked.length, new Set(asked).size);
        await shot(page, 'web-images-' + framework);
    });
}

test('a component with a changed part opens again without a build of that component', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    await add('Market');
    const layers = page.locator('.layer-tree');

    async function open(): Promise<void> {
        for (const name of ['Stall', 'Offer']) {
            await layers.getByText(name, { exact: true }).dblclick();
            await page.locator('.component-path b').getByText(name).waitFor();
        }
    }

    await open();
    await layers.getByText('Fresh bread').first().click();
    await page.keyboard.press('ControlOrMeta+d');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    await page.waitForFunction(() =>
        Object.values(localStorage).some((text) => text.includes('"definitionVersion"')),
    );
    const complete: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('/vite-preview') && ! request.postDataJSON().outline) {
            complete.push(request.postDataJSON().path);
        }
    });
    await page.reload();
    await page.getByRole('button', { name: 'Untitled' }).click();
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    await page.locator('.world iframe:not([data-pending])').waitFor();
    assert.deepEqual(complete, ['web/Market.vue']);

    // The component opens and changes from there.
    await open();
    await layers.getByText('Fresh bread').nth(1).click();
    await page.keyboard.press('Backspace');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor({ state: 'detached' });
});

// Real components have layout components, tables and lists. A new component must find a place there.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' takes a component from the list in a real layout', async (t) => {
        const isVue = framework === 'vue';
        const files: Record<string, string> = isVue
            ? {
                  'web/Home.vue': `<script setup>import Box from './Box.vue'; import Plans from './Plans.vue'</script>
                      <template><Box><Box><p>Intro</p></Box><Plans /></Box></template>`,
                  'web/Box.vue': '<template><div style="padding:20px"><slot /></div></template>',
                  'web/Plans.vue': `<script setup>const plans = ['One', 'Two']</script>
                      <template><table style="width:600px"><tbody><tr><th style="height:80px">Plan</th>
                      <td v-for="plan in plans" :key="plan.id"><div style="height:120px"><b>{{ plan }}</b></div></td></tr></tbody></table></template>`,
                  'web/Chip.vue':
                      '<template><i style="display:block;height:20px">Chip</i></template>',
              }
            : {
                  'web/Home.jsx': `import Box from './Box.jsx'; import Plans from './Plans.jsx';
                      export default function Home() { return <Box><Box><p>Intro</p></Box><Plans /></Box> }`,
                  'web/Box.jsx':
                      'export default function Box({ children }) { return <div style={{ padding: 20 }}>{children}</div> }',
                  'web/Plans.jsx': `const plans = ['One', 'Two'];
                      export default function Plans() { return <table style={{ width: 600 }}><tbody><tr><th style={{ height: 80 }}>Plan</th>
                      {plans.map((plan) => <td key={plan}><div style={{ height: 120 }}><b>{plan}</b></div></td>)}</tr></tbody></table> }`,
                  'web/Chip.jsx':
                      'export default function Chip() { return <i style={{ display: "block", height: 20 }}>Chip</i> }',
              };
        const { page, frame, sidebar, add } = await studio(t, framework, files);
        await add('Home');
        const preview = frame.locator('#preview');
        await preview.getByText('Two').waitFor();
        await page.waitForTimeout(400);

        // Drag the component to a height in or below a text, and give the words at the pointer.
        async function drag(text: string, at: number, name?: string): Promise<string> {
            await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
            await sidebar.getByRole('searchbox', { name: /Find a component/ }).fill('Chip');
            const row = sidebar.locator('.component-grip').filter({ hasText: 'Chip' }).first();
            const from = (await row.boundingBox())!;
            const to = (await preview.getByText(text, { exact: true }).first().boundingBox())!;
            await page.mouse.move(from.x + 20, from.y + from.height / 2);
            await page.mouse.down();
            await page.mouse.move(to.x + 6, to.y + to.height * at, { steps: 8 });
            const words = await page.locator('.template-hint').innerText();

            if (name) {
                await shot(page, name);
            }

            await page.mouse.up();

            return words.replaceAll(/\s+/g, ' ');
        }

        // In the contents of a layout component, before anything is open.
        assert.match(await drag('Intro', 0.8), /after p/);
        await preview.getByText('Chip').waitFor();
        const intro = (await preview.getByText('Intro').boundingBox())!;
        assert.ok((await preview.getByText('Chip').boundingBox())!.y > intro.y);

        // In a cell of a table that opens on the page. The code has one row, so each row gets it.
        await page.locator('.layer-tree').getByText('Plans', { exact: true }).dblclick();
        await page.locator('.component-path b').getByText('Plans').waitFor();
        assert.match(await drag('One', 3, 'drop-' + framework), /inside div · in each row/);
        await preview.getByText('Chip').nth(2).waitFor();
        assert.equal(await preview.getByText('Chip').count(), 3);
        // The first new layer is selected, so its text and values are at hand.
        await page.locator('.layer-tree .selected').getByText('Chip').first().waitFor();
        await page.getByRole('button', { name: /^Review \d+$/ }).click();
        const review = page.locator('dialog.project-changes');
        const plans = isVue ? 'Plans.vue' : 'Plans.jsx';
        await review.getByRole('button', { name: plans, exact: true }).click();
        await review.getByRole('button', { name: 'Show patch' }).click();
        assert.match(await review.locator('pre').innerText(), /<\/b>\s*<Chip \/>/);
    });
}

// A frame has no network, so the editor gives it the fonts of the project.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' shows each text in its own weight before its component opens', async (t) => {
        const imported =
            'https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,100..1000&family=Lora:wght@400;700&display=swap';
        const { page, frame, add } = await studio(t, framework, {
            'web/site.css': `@import url('${imported}'); main { font-family: 'DM Sans' } b { font-family: Lora }`,
            ...(framework === 'vue'
                ? {
                      'web/Home.vue': `<script setup>import Card from './Card.vue'</script>
                          <template><main><h1 style="font-weight:400">Title</h1><Card /></main></template>`,
                      'web/Card.vue':
                          '<template><section><p style="font-weight:600">Medium text</p><b>Strong text</b></section></template>',
                  }
                : {
                      'web/Home.jsx': `import Card from './Card.jsx';
                          export default function Home() { return <main><h1 style={{ fontWeight: 400 }}>Title</h1><Card /></main> }`,
                      'web/Card.jsx':
                          'export default function Card() { return <section><p style={{ fontWeight: 600 }}>Medium text</p><b>Strong text</b></section> }',
                  }),
        });
        const asked: string[] = [];
        const headers = { 'Access-Control-Allow-Origin': '*' };
        await page.context().route('https://fonts.googleapis.com/**', (route) => {
            asked.push(route.request().url());

            return route.fulfill({
                contentType: 'text/css',
                headers,
                body: [
                    ['DM Sans', '100 1000', 'sans'],
                    ['Lora', '400', 'regular'],
                    ['Lora', '700', 'bold'],
                ]
                    .map(([name, weight, file]) => {
                        return `@font-face { font-family: '${name}'; font-weight: ${weight}; font-style: normal; src: url(https://fonts.gstatic.com/s/${file}.woff2) }`;
                    })
                    .join('\n'),
            });
        });
        const files: string[] = [];
        await page.context().route('https://fonts.gstatic.com/**', (route) => {
            files.push(route.request().url().split('/').at(-1)!);

            return route.fulfill({ body: testFont(), headers });
        });
        await add('Home');
        const preview = frame.locator('#preview');
        await preview.getByText('Strong text').waitFor();

        async function faces(): Promise<string[]> {
            return preview.evaluate(() =>
                [...document.fonts]
                    .filter((face) => face.status === 'loaded')
                    .map((face) => face.family.replaceAll('"', '') + ' ' + face.weight)
                    .sort(),
            );
        }

        for (let step = 0; step < 60 && (await faces()).length < 2; step++) {
            await page.waitForTimeout(50);
        }

        // The project names these files, and no text has the regular Lora.
        assert.deepEqual(await faces(), ['DM Sans 100 1000', 'Lora 700']);
        assert.deepEqual([...new Set(asked)], [imported]);
        assert.deepEqual(files.toSorted(), ['bold.woff2', 'sans.woff2']);
        const width = (await preview.getByText('Medium text').boundingBox())!;
        await page.locator('.layer-tree').getByText('Card', { exact: true }).dblclick();
        await page.locator('.component-path b').getByText('Card').waitFor();
        await page.waitForTimeout(400);
        assert.deepEqual(await preview.getByText('Medium text').boundingBox(), width);
        assert.equal((await faces()).length, 2);
        assert.equal(files.length, 2);
    });
}

// A package does not show its code, but its contents are in the file of the project.
test('the layers show what is inside a component of a package', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/kit.js': `import { defineComponent, h } from 'vue';
            export const Link = defineComponent({ props: ['href'], setup: (props, { slots }) => () => h('a', { href: props.href }, slots.default?.()) });`,
        'web/Home.vue': `<script setup>import Bar from './Bar.vue'</script>
            <template><main><Bar /></main></template>`,
        'web/Bar.vue': `<script setup>import { Transition } from 'vue'; import { Link } from './kit.js'</script>
            <template><header><Link href="/" class="home"><img src="./logo.svg" alt="Logo" width="80" height="40"><b>Start</b></Link>
            <Transition><p>Inside</p></Transition></header></template>`,
        'web/logo.svg':
            '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>',
    });
    await add('Home');
    await frame.locator('#preview').getByText('Start').waitFor();
    const layers = page.locator('.layer-tree');
    await layers.getByText('Bar', { exact: true }).dblclick();
    await page.locator('.component-path b').getByText('Bar').waitFor();
    await layers.getByText('Link', { exact: true }).waitFor();
    const names = await layers.locator('.tree-line').allInnerTexts();
    const titles = names.map((name) => name.trim().split(/\s+/)[0]);
    assert.deepEqual(titles, ['Bar', 'header', 'Link', 'img', 'b', 'p']);

    // A click on the picture finds its layer, and the inspector shows the picture.
    const box = (await frame.locator('#preview img').boundingBox())!;
    await page.keyboard.down('ControlOrMeta');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.up('ControlOrMeta');
    await layers.locator('.selected, [aria-selected="true"]').getByText('img').waitFor();
    await inspector.getByLabel('Alt text').waitFor();
    assert.equal(await inspector.getByLabel('Alt text').inputValue(), 'Logo');
    // A wide picture shows complete in a square.
    const thumb = inspector.locator('.picture-thumb');
    const { width, height } = (await thumb.boundingBox())!;
    assert.equal(width, height);
    assert.equal(
        await thumb.locator('img').evaluate((image) => getComputedStyle(image).objectFit),
        'contain',
    );
    await shot(page, 'package-layers');

    // The link passes its attributes on, so it can get styles too.
    await layers.getByText('Link', { exact: true }).click();
    await inspector.getByLabel('Radius', { exact: true }).waitFor();

    // A change goes to the tag inside the link, in the file of the project.
    await layers.getByText('img', { exact: true }).click();
    await inspector.getByLabel('Alt text').fill('Home page');
    await inspector.getByLabel('Alt text').press('Enter');
    await page.getByRole('button', { name: 'Review 1' }).click();
    const review = page.locator('dialog.project-changes');
    await review.getByRole('button', { name: 'Show patch' }).click();
    assert.match(await review.locator('pre').innerText(), /\+.*<Link .*alt="Home page"/);
});

for (const place of ['list', 'canvas'] as const) {
    test(`a double-click in the ${place} opens the component under the pointer, at each depth`, async (t) => {
        const { page, frame, add } = await studio(t, 'vue');
        await add('Market');
        const text = frame.locator('#preview').getByText('Fresh bread');
        await text.waitFor();
        await page.keyboard.press('Escape');
        const path = page.locator('.component-path');

        async function open(name: string): Promise<void> {
            await page.locator('.layer-tree').getByText(name, { exact: true }).waitFor();

            if (place === 'list') {
                await page.locator('.layer-tree').getByText(name, { exact: true }).dblclick();
            } else {
                const box = (await text.boundingBox())!;
                await page.mouse.dblclick(box.x + 200, box.y + box.height / 2);
            }

            await path.locator('b').getByText(name).waitFor();
        }

        await open('Stall');
        assert.match(await path.innerText(), /Market\s*\/\s*Stall/);
        await open('Offer');
        assert.match(await path.innerText(), /Market\s*\/\s*Stall\s*\/\s*Offer/);
        await path.getByRole('button', { name: 'Stall' }).click();
        assert.match(await path.innerText(), /Market\s*\/\s*Stall\s/);
        assert.doesNotMatch(await path.innerText(), /Offer/);
        await open('Offer');
        await path.getByRole('button', { name: 'Market' }).click();
        await path.waitFor({ state: 'detached' });
    });
}

test('an agent gets a picture with the state of the app, and hears about an empty part', async (t) => {
    const { root } = await studio(t, 'vue');
    const { name } = await viteProject(root);
    const { page } = createDocument().canvases[0];
    const path = name + '/web/Orders.vue';
    await projectTool({ root }, 'insert_component', { path, token: '' }, page);
    const { png, warnings } = await render(page, {}, { root });
    assert.ok(png);
    assert.deepEqual(warnings, ['The preview does not have these parts, so they do nothing: user']);

    if (process.env.SHOTS) {
        await writeFile(join(process.env.SHOTS, 'agent.png'), Buffer.from(png, 'base64'));
    }
});
