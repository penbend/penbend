import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { type TestContext } from 'node:test';

import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from './browser.ts';
import { builder } from './engine.ts';
import { sameTimes, testFolder } from './folder.ts';

import type { FrameLocator, Locator, Page } from 'playwright-core';

// The components of an application use its words and its state. The page in the project has them.
export function site(start: string): string {
    return `<!doctype html><html lang="nl"><head>
    <script>window.words = { welcome: 'Welkom', orders: 'Bestellingen', end: 'Einde', photo: 'https://pictures.test/photo.png?name=A+B' }</script>
    <script>throw new Error('A mistake in a script of somebody else')</script></head>
    <body><div id="app"></div><script type="application/json" id="state">{"user":null}</script>
    <script type="module" src="${start}"></script></body></html>`;
}

export const projects = {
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

export interface Studio {
    page: Page;
    frame: FrameLocator;
    sidebar: Locator;
    inspector: Locator;
    root: string;
    add: (name: string) => Promise<void>;
}

export async function studio(
    t: TestContext,
    framework: 'vue' | 'react',
    files: Record<string, string> = {},
    choosesPages = false,
): Promise<Studio> {
    const base = await testFolder();
    const root = join(base, 'project');
    const dir = join(base, 'designs');
    await mkdir(dir);

    for (const [path, text] of Object.entries({ ...projects[framework], ...files })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    await symlink(resolve('node_modules'), join(root, 'node_modules'));
    await sameTimes(root);
    const config = join(base, 'editor/vite-local-test.json');
    await mkdir(dirname(config), { recursive: true });
    await writeFile(config, JSON.stringify({ root, write: false }));
    const { id, name } = await viteProject(root);
    const server = await launch({
        builder,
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

export async function shot(page: Page, name: string): Promise<void> {
    if (process.env.SHOTS) {
        await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    }
}
