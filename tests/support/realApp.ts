import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { type Locator, type Page } from 'playwright-core';

import { sandboxDocument } from '../../src/editor/preview/document.ts';
import { buildPreview, viteProject } from '../../src/frameworks/shared/vite.ts';
import { frame as shell } from '../../src/server/frame.ts';
import { type FrameRequest, openBrowser } from './browser.ts';

import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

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

export async function project(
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

export interface AppState {
    failures: string[];
    requests: FrameRequest[];
    problem: string | undefined;
}

export interface RenderedApp {
    page: Page;
    preview: Locator;
    state: () => Promise<AppState>;
    css: string;
    start: string | undefined;
}

export async function render(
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
