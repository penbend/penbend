import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { type Locator, type Page } from 'playwright-core';

import { createDocument } from '../../src/core/document.ts';
import { add } from '../../src/core/model.ts';
import { sandboxDocument } from '../../src/editor/preview/document.ts';
import { buildPreview, renderShared, viteProject } from '../../src/frameworks/shared/vite.ts';
import { connections } from '../../src/server/connections.ts';
import { frame as shell } from '../../src/server/frame.ts';
import { createLibrary } from '../../src/server/library.ts';
import { launch } from '../../src/server/server.ts';
import { type FrameRequest, openBrowser } from '../support/browser.ts';
import { builder } from '../support/engine.ts';

import type { AddressInfo } from 'node:net';

// Small copies of what a router, a store and a message library do with the browser and
// the framework. Penbend must not know a library by its name.
const libraries = {
    'vue-kit/index.js': `
        import { computed, defineComponent, h, inject, provide, ref, shallowRef } from 'vue';
        const routerKey = Symbol('router');
        const messageKey = Symbol('message');
        export function createRouter(routes, guard) {
            const path = ref(location.pathname);
            const page = shallowRef();
            history.replaceState({ position: 0 }, '', location.pathname + '?started');
            const router = {
                path,
                page,
                install(app) {
                    app.provide(routerKey, router);
                    Object.defineProperty(app.config.globalProperties, '$path', { enumerable: true, get: () => path.value });
                    app.component('PageView', defineComponent(() => () => page.value ? h(page.value) : null));
                    const target = guard?.() ?? path.value;
                    routes[target]?.().then((module) => { page.value = module.default });
                },
            };
            return router;
        }
        export const useRouter = () => inject(routerKey);
        export const MessageProvider = defineComponent((_, { slots }) => {
            provide(messageKey, (text) => 'message ' + text);
            return () => slots.default?.();
        });
        export function useMessage() {
            const message = inject(messageKey, null);
            if (! message) throw new Error('No outer message provider.');
            return message;
        }
    `,
    'react-kit/index.js': `
        import { createContext, createElement as h, useContext, useEffect, useState } from 'react';
        const RouterContext = createContext(null);
        const PageContext = createContext(null);
        export function RouterProvider({ routes }) {
            const [path] = useState(location.pathname);
            const [data, setData] = useState();
            const route = routes[path];
            useEffect(() => { history.pushState({}, '', path); route?.load?.().then(setData, () => {}) }, []);
            return h(RouterContext.Provider, { value: { path, data } }, h(routes.layout, null, route ? h(route.page) : null));
        }
        export function useRouter() {
            const router = useContext(RouterContext);
            if (! router) throw new Error('useRouter needs a router.');
            return router;
        }
    `,
};

async function project(
    t: TestContext,
    framework: 'vue' | 'react',
    files: Record<string, string>,
): Promise<string> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-app-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    await fs.mkdir(join(dir, 'node_modules'));

    for (const name of await fs.readdir('node_modules')) {
        if (! name.startsWith('.')) {
            await fs.symlink(resolve('node_modules', name), join(dir, 'node_modules', name));
        }
    }

    const name = framework + '-kit';
    const all = {
        'package.json': '{}',
        'index.html': `<html class="brand"><body><div id="app">Loading</div><div id="layers"></div><script type="module" src="/src/start.${framework === 'vue' ? 'ts' : 'tsx'}"></script></body></html>`,
        'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { plugins: [plugin()] };`,
        ['node_modules/' + name + '/package.json']: '{"type":"module","exports":"./index.js"}',
        ['node_modules/' + name + '/index.js']: libraries[`${framework}-kit/index.js`],
        ...files,
    };

    for (const [file, contents] of Object.entries(all)) {
        const path = join(dir, file);
        await fs.mkdir(dirname(path), { recursive: true });
        await fs.writeFile(path, contents);
    }

    return dir;
}

interface AppState {
    failures: string[];
    requests: FrameRequest[];
    problem: string | undefined;
}

interface RenderedApp {
    page: Page;
    preview: Locator;
    state: () => Promise<AppState>;
    css: string;
    start: string | undefined;
}

async function render(
    t: TestContext,
    dir: string,
    file: string,
    address?: string,
    host = '127.0.0.1',
): Promise<RenderedApp> {
    const { js, css, start } = await buildPreview(await viteProject(dir), file);
    const server = createServer((request, response) => {
        const own = request.url?.includes('penbend-frame');
        response.writeHead(200, own ? shell.headers : { 'Content-Type': 'text/html' });
        response.end(own ? shell.body : '<body></body>');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const browser = await openBrowser(t, [`--host-resolver-rules=MAP ${host} 127.0.0.1`]);
    t.after(() => server.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const origin = `http://${host}:` + (server.address() as AddressInfo).port;
    await page.goto(origin);
    await page.evaluate(
        ({ doc, url }) => {
            const frame = document.createElement('iframe');
            frame.sandbox = 'allow-scripts';
            window.failures = [];
            window.addEventListener('message', ({ data }) => {
                if (data === 'penbend-frame') {
                    frame.contentWindow!.postMessage(doc, '*');
                }

                // A failed part can leave the rest of the preview.
                window.failures.push(...[data.error, data.failures].flat().filter(Boolean));

                if (data.requests) {
                    window.requests = data.requests;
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

            if (url) {
                frame.src = url;
            } else {
                frame.srcdoc = doc;
            }

            document.body.append(frame);
        },
        {
            doc: sandboxDocument(
                'document.head.appendChild(document.createElement("style")).textContent=' +
                    JSON.stringify(css),
                { module: js },
            ),
            url: address && origin + address + '?penbend-frame',
        },
    );
    await page.waitForFunction(() => window.failures.length || window.mounted);

    function state(): Promise<AppState> {
        return page.evaluate(() => ({
            failures: window.failures,
            requests: window.requests ?? [],
            problem: window.problem,
        }));
    }

    return { page, preview: page.frameLocator('iframe').locator('#preview'), state, css, start };
}

const vueApp = {
    'src/start.ts': `
        import { createApp } from 'vue';
        import { createRouter } from 'vue-kit';
        import App from './App.vue';
        import Tag from './Tag.vue';
        import './start.css';
        fetch('https://analytics.example/track', { method: 'POST' });
        await Promise.resolve();
        createApp(App)
            .use(createRouter({ '/': () => import('./Home.vue'), '/users/7': () => import('./User.vue') }))
            .component('ProjectTag', Tag)
            .mount('#app');
    `,
    'src/start.css': '.brand article { color: rgb(1, 2, 3) }',
    'src/App.vue': `<script setup>
        import { provide } from 'vue'
        import { MessageProvider } from 'vue-kit'
        provide('theme', 'theme from App')
    </script><template><MessageProvider><header>Header {{ $path }}</header><PageView /></MessageProvider></template>`,
    'src/Tag.vue': '<template><b>Tag</b></template>',
    'src/Home.vue': '<template><h1>Home page</h1></template>',
    'src/User.vue': `<script setup>
        import Card from './Card.vue'
        import Tabs from './Tabs.vue'
        import Tab from './Tab.vue'
    </script><template><h1>User page</h1><Card /><Tabs><Tab /></Tabs></template>`,
    'src/Card.vue': `<script setup>
        import { inject } from 'vue'
        import { useMessage, useRouter } from 'vue-kit'
        const theme = inject('theme')
        const message = useMessage()
        const { path } = useRouter()
    </script><template><article><ProjectTag /> {{ theme }} | {{ message('ok') }} | {{ path }}</article></template>`,
    'src/Tabs.vue': `<script setup>
        import { provide } from 'vue'
        provide('tabs', 'inside Tabs')
    </script><template><div><slot /></div></template>`,
    'src/Tab.vue': `<script setup>
        import { inject } from 'vue'
        const tabs = inject('tabs', null)
        if (! tabs) throw new Error('Use Tab inside Tabs.')
    </script><template><button>Tab {{ tabs }}</button></template>`,
};

test('a Vue component gets the plugins, global components, styles and providers of the real app', async (t) => {
    const dir = await project(t, 'vue', vueApp);
    const { page, preview, state } = await render(t, dir, 'src/Card.vue');
    await preview.getByText('Tag theme from App | message ok |').waitFor();
    assert.equal(
        await preview.locator('article').evaluate((el) => getComputedStyle(el).color),
        'rgb(1, 2, 3)',
    );
    // The application runs out of sight, and the preview reports only its own layers.
    assert.equal(await page.frameLocator('iframe').locator('#app').isVisible(), false);
    assert.equal(await page.frameLocator('iframe').locator('#layers').count(), 1);
    assert.deepEqual((await state()).failures, []);
});

test('an app works when the editor has no secure address, and the first error is the reason', async (t) => {
    const dir = await project(t, 'vue', {
        ...vueApp,
        'src/Card.vue': `<script setup>const id = 'card-' + window.crypto.randomUUID()</script>
            <template><p :id="id">Card with an ID</p></template>`,
        'src/Broken.vue': `<script setup>
            const words = window.missing.words
            const say = (key) => words[key]
        </script><template><p>{{ say('hello') }}</p></template>`,
    });
    // A browser gives some functions only to a page on https or on this computer.
    const card = await render(t, dir, 'src/Card.vue', undefined, 'editor.test');
    assert.equal(await card.page.evaluate(() => window.isSecureContext), false);
    const id = await card.preview.getByText('Card with an ID').getAttribute('id');
    assert.match(id!, /^card-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    // Without its setup, the template fails too. That second error tells nothing.
    const broken = await render(t, dir, 'src/Broken.vue');
    await broken.page.waitForTimeout(200);
    const { failures } = await broken.state();
    assert.match(failures.at(-1)!, /reading 'words'/);
    assert.equal(new Set(failures).size, 1);
});

test('a Vue component that needs its parent finds it in the app, or works without it', async (t) => {
    const dir = await project(t, 'vue', vueApp);
    const tab = await render(t, dir, 'src/Tab.vue', '/users/7');
    await tab.preview.getByRole('button', { name: 'Tab inside Tabs' }).waitFor();
    const alone = await render(t, dir, 'src/Tab.vue', '/');
    await alone.preview.getByRole('button', { name: 'Tab' }).waitFor();
    assert.deepEqual((await alone.state()).failures, []);
});

const reactApp = {
    'src/start.tsx': `
        import { createContext, StrictMode } from 'react';
        import ReactDOM from 'react-dom/client';
        import { RouterProvider } from 'react-kit';
        import { Layout } from './Layout';
        import { User } from './User';
        import { StoreProvider } from './store';
        const routes = { layout: Layout, '/': { page: () => <h1>Home page</h1> }, '/users/7': { page: User, load: async () => (await fetch('/api/user')).json() } };
        const container = document.getElementById('app');
        if (! container) throw new Error('No container');
        ReactDOM.createRoot(container).render(<StrictMode><StoreProvider><RouterProvider routes={routes} /></StoreProvider></StrictMode>);
    `,
    'src/store.tsx': `
        import { createContext, useContext, useState } from 'react';
        const Store = createContext(null);
        export function StoreProvider({ children }) { const [count] = useState(3); return <Store.Provider value={{ count }}>{children}</Store.Provider> }
        export const useStore = () => useContext(Store).count;
    `,
    'src/Layout.tsx': `
        import { createContext } from 'react';
        export const Theme = createContext('no theme');
        export function Layout({ children }) { return <Theme.Provider value="theme from Layout"><header>Header</header>{children}</Theme.Provider> }
    `,
    'src/User.tsx': `
        import { useRouter } from 'react-kit';
        import { Card } from './Card';
        export function User() { const { data } = useRouter(); return <><h1>User page {data?.city}</h1><Card /></> }
    `,
    'src/Card.tsx': `
        import { useContext } from 'react';
        import { useRouter } from 'react-kit';
        import { Theme } from './Layout';
        import { useStore } from './store';
        export function Card() {
            const { path, data } = useRouter();
            return <article>{useContext(Theme)} | store {useStore()} | {path} | {data?.city ?? 'no city'}</article>
        }
    `,
};

test('a React component gets the providers of an app without a place for children', async (t) => {
    const dir = await project(t, 'react', reactApp);
    const { preview, state } = await render(t, dir, 'src/Card.tsx');
    await preview.getByText('theme from Layout | store 3').waitFor();
    assert.deepEqual((await state()).failures, []);
});

// One file with many icons, in the public folder and as an import. Both have an icon with the same name.
function sheet(width: number): string {
    return `<svg xmlns="http://www.w3.org/2000/svg">
    <symbol id="one"><rect width="${width}" height="5"/></symbol>
    <symbol id="two"><rect width="${width * 2}" height="5"/></symbol>
</svg>`;
}

const icons = {
    vue: [
        'src/Icons.vue',
        `<script setup>
        import { ref } from 'vue'
        import own from './own.svg'
        const name = ref('one')
        const base = import.meta.env.BASE_URL
    </script><template><button @click="name = 'two'">
        <svg><use href="/icons.svg#one" /></svg>
        <svg><use xlink:href="/icons.svg#two" /></svg>
        <svg><use :href="'/icons.svg#' + name" /></svg>
        <svg><use :href="\`\${base}icons.svg#two\`" /></svg>
        <svg><use :href="own + '#one'" /></svg>
    </button></template>`,
    ],
    react: [
        'src/Icons.tsx',
        `import { useState } from 'react'
        import own from './own.svg'
        const base = import.meta.env.BASE_URL
        export default function Icons() {
            const [name, setName] = useState('one')
            return <button onClick={() => setName('two')}>
                <svg><use href="/icons.svg#one" /></svg>
                <svg><use xlinkHref="/icons.svg#two" /></svg>
                <svg><use href={'/icons.svg#' + name} /></svg>
                <svg><use href={\`\${base}icons.svg#two\`} /></svg>
                <svg><use href={own + '#one'} /></svg>
            </button>
        }`,
    ],
};

for (const [framework, [file, source]] of Object.entries(icons)) {
    test(framework + ' shows icons from a file with many icons', async (t) => {
        const dir = await project(t, framework as 'vue' | 'react', {
            'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { base: '/shop/', plugins: [plugin()] };`,
            [file]: source,
            'public/icons.svg': sheet(10),
            'src/own.svg': sheet(7),
        });
        const { preview, state } = await render(t, dir, file, '/users/7');

        function widths(): Promise<number[]> {
            return preview
                .locator('use')
                .evaluateAll((all) => all.map((use) => (use as SVGUseElement).getBBox().width));
        }

        await preview.locator('use').first().waitFor({ state: 'attached' });
        assert.deepEqual(await widths(), [10, 20, 10, 20, 7]);
        await preview.locator('button').evaluate((button: HTMLElement) => button.click());
        await preview.locator('use[href$="two"]').nth(1).waitFor({ state: 'attached' });
        assert.deepEqual(await widths(), [10, 20, 20, 20, 7]);
        assert.deepEqual((await state()).failures, []);
    });
}

test('sample answers replace the server, and each missing answer has a name', async (t) => {
    const dir = await project(t, 'react', reactApp);
    const missing = await render(t, dir, 'src/Card.tsx', '/users/7');
    await missing.preview.getByText('| /users/7 | no city').waitFor();
    assert.deepEqual((await missing.state()).requests, [
        { name: 'GET /api/user', answered: false },
    ]);
    await fs.writeFile(join(dir, 'penbend.data.json'), '{ "GET /api/user": { "city": "Hapert" } }');
    // The answer arrives after the first render of the application.
    const { preview, state } = await render(t, dir, 'src/Card.tsx', '/users/7');
    await preview.getByText('| /users/7 | Hapert').waitFor();
    assert.deepEqual((await state()).requests, [{ name: 'GET /api/user', answered: true }]);
});

test('old and new request code read the same sample answer', async (t) => {
    const dir = await project(t, 'vue', {
        'src/start.ts':
            'import { createApp } from \'vue\'; import Page from \'./Page.vue\'; createApp(Page).mount(\'#app\')',
        'src/Page.vue': `<script setup>
            import { onMounted, ref } from 'vue'
            const names = ref([])
            onMounted(async () => {
                const request = new XMLHttpRequest()
                request.responseType = 'json'
                request.open('GET', '/api/users?page=2')
                request.onload = () => names.value.push(request.status + request.response[0].name)
                request.send()
                names.value.push((await (await fetch(new Request('/api/users'))).json())[0].name)
                await fetch('/api/none')
            })
        </script><template><p>{{ names.toSorted().join(' ') }}</p></template>`,
        'penbend.data.json': JSON.stringify({
            'GET /api/users': [{ name: 'Ada' }],
            'GET /api/users?page=2': [{ name: 'Bo' }],
        }),
    });
    const { preview, state } = await render(t, dir, 'src/Page.vue', '/');
    await preview.getByText('200Bo Ada').waitFor();
    const { failures, requests } = await state();
    assert.deepEqual(failures, []);
    assert.deepEqual(
        requests.find(({ answered }) => ! answered),
        { name: 'GET /api/none', answered: false },
    );
});

test('a start file that waits for its server leaves a preview and says what is missing', async (t) => {
    const dir = await project(t, 'vue', {
        ...vueApp,
        'src/start.ts': `
            import { createApp } from 'vue';
            import App from './App.vue';
            fetch('/api/track', { method: 'POST' });
            async function start() {
                const user = await (await fetch('/api/session')).json();
                createApp(App).provide('user', user.name).mount('#app');
            }
            start();
        `,
        'src/Plain.vue':
            '<script setup>import { inject } from \'vue\'; const user = inject(\'user\', \'nobody\')</script><template><p>Hello {{ user }}</p></template>',
    });
    const missing = await render(t, dir, 'src/Plain.vue');
    await missing.preview.getByText('Hello nobody').waitFor();
    const { failures, requests, problem } = await missing.state();
    assert.deepEqual(failures, []);
    assert.deepEqual(
        requests.map(({ name }) => name),
        ['POST /api/track', 'GET /api/session'],
    );
    // The app continues without the first request, and stops without the second one.
    assert.match(problem ?? '', /GET \/api\/session/);
    await fs.writeFile(join(dir, 'penbend.data.json'), '{ "GET /api/session": { "name": "Ada" } }');
    const answered = await render(t, dir, 'src/Plain.vue');
    await answered.preview.getByText('Hello Ada').waitFor();
    assert.equal((await answered.state()).problem, undefined);
});

test('a Vue app that breaks before it mounts still gives what it has', async (t) => {
    const dir = await project(t, 'vue', {
        ...vueApp,
        'src/start.ts': `
            import { createApp } from 'vue';
            import App from './App.vue';
            import Tag from './Tag.vue';
            createApp(App).component('ProjectTag', Tag);
            throw new Error('No API key');
        `,
        'src/App.vue':
            '<script setup>import { provide } from \'vue\'; provide(\'theme\', \'theme from App\')</script><template><p>App</p></template>',
        'src/Part.vue':
            '<script setup>import { inject } from \'vue\'; const theme = inject(\'theme\')</script><template><p><ProjectTag /> {{ theme }}</p></template>',
    });
    const { preview, state } = await render(t, dir, 'src/Part.vue');
    await preview.getByText('Tag theme from App').waitFor();
    assert.equal((await state()).problem, 'No API key');
});

test('a start file that breaks or does not build never takes the preview with it', async (t) => {
    for (const start of [
        'import \'./missing\'',
        'import \'vue\'; throw new Error(\'Set the API key.\')',
    ]) {
        const dir = await project(t, 'vue', { ...vueApp, 'src/start.ts': start });
        const { preview, state } = await render(t, dir, 'src/Home.vue');
        await preview.getByText('Home page').waitFor();
        assert.match((await state()).problem ?? '', /missing|Set the API key/);
        assert.deepEqual((await state()).failures, []);
    }
});

test('a preview leaves out the pages that the app does not open', async (t) => {
    const dir = await project(t, 'vue', vueApp);
    const app = await viteProject(dir);
    const first = await renderShared(app, 'src/Card.vue');
    assert.doesNotMatch(first.js, /Home page|User page/);
    assert.equal(first.start, 'src/start.ts');
    // Another component of the app must not refresh this preview.
    const files = first.watched!.map(([path]) => path);
    assert.ok(files.includes('src/start.ts'));
    assert.ok(! files.includes('src/App.vue') && ! files.includes('src/Tag.vue'));
    const next = await renderShared(app, 'src/App.vue', undefined, [], ['src/User.vue']);
    assert.match(next.js, /User page/);
    assert.doesNotMatch(next.js, /Home page/);
    assert.ok(next.watched?.some(([path]) => path === 'src/User.vue'));
});

test('the canvas saves sample data for a component of the app, and applies an edit', async (t) => {
    const root = await project(t, 'vue', {
        ...vueApp,
        'src/User.vue': `<script setup>
            import { ref } from 'vue'
            const user = ref()
            fetch('/api/user').then((response) => response.json()).then((data) => { user.value = data })
        </script><template><h1>User page</h1><p>City {{ user?.city ?? 'unknown' }}</p></template>`,
        // This component works alone, and shows nothing when somebody changes its text.
        'src/Strict.vue': `<script setup>
            import { onMounted, ref } from 'vue'
            const title = ref()
            onMounted(() => {
                if (title.value.textContent === 'Strict title') return
                title.value.remove()
                throw new Error('Wrong title')
            })
        </script><template><h2 ref="title">Strict title</h2></template>`,
    });
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-canvas-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
    const folders = await connections(dir, [{ dir: root, writable: true }], dir, dir);
    const [{ id, name }] = folders.projects;
    const doc = createDocument();

    for (const [index, file] of ['User', 'Strict'].entries()) {
        const layer = add(doc.canvases[0].page, 'vue', 0, index * 900);
        layer.name = file;
        layer.source = { vite: id, path: name + '/src/' + file + '.vue', values: {} };
    }

    await createLibrary(dir).save('App.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const host = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    const browser = await openBrowser(t);
    t.after(() => host.close());
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(9000);
    await page.goto(host.url + '#file=App.penbend');
    const app = page.frameLocator('.world [data-layer] iframe').first();
    await app.getByText('City unknown').waitFor();
    await page.locator('.layer-tree').getByText('User', { exact: true }).first().click();
    const inspector = page.locator('aside.right');

    // A frame loads again when its layer moves to another place in the page.
    await page
        .locator('.world [data-layer]:has(iframe)')
        .first()
        .evaluate((layer) => {
            layer.parentNode!.append(layer);
            layer.parentNode!.prepend(layer);
        });
    await app.locator('#preview').getByText('City unknown').waitFor();

    await inspector.getByText('GET /api/user').click();
    const answer = inspector.getByLabel('Answer for GET /api/user');
    await answer.fill('{ city: }');
    await inspector.getByRole('button', { name: 'Save sample' }).click();
    await inspector.getByRole('alert').waitFor();
    await answer.fill('{ "city": "Hapert" }');
    await inspector.getByRole('button', { name: 'Save sample' }).click();
    await app.getByText('City Hapert').waitFor();
    const saved = JSON.parse(await fs.readFile(join(root, 'penbend.data.json'), 'utf8'));
    assert.deepEqual(saved, { 'GET /api/user': { city: 'Hapert' } });

    // A preview that fails in the review gives a warning. It must not stop the change.
    await page.locator('.layer-tree').getByText('Strict', { exact: true }).first().click();
    await page.locator('.layer-tree').getByText('Strict title').first().click();
    const text = inspector.getByLabel('Text', { exact: true }).first();
    await text.fill('New title');
    // The component stops at once with this title, and its field can already be gone.
    await page.keyboard.press('Enter');
    await page
        .locator('aside.right header')
        .getByRole('button', { name: /^Review/ })
        .click();
    const review = page.locator('dialog.project-changes');
    await review.getByText('No preview for Strict.vue').waitFor();
    await review.getByRole('button', { name: /^Apply/ }).click();
    await review.getByRole('button', { name: 'Confirm update' }).click();
    await review.waitFor({ state: 'detached' });
    assert.match(await fs.readFile(join(root, 'src/Strict.vue'), 'utf8'), />New title</);
});
