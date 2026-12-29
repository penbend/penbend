import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';

import { type Page } from 'playwright-core';

import { project, render, type RenderedApp } from '../support/realApp.ts';

// Small copies of a library that opens the page that the server names in the document, and that
// puts each page in a layout. Penbend must not know such a library by its name.
const readPage = `
    function readPage(id) {
        const script = document.querySelector('script[data-page="' + id + '"][type="application/json"]');
        return JSON.parse(script?.textContent ?? 'null');
    }
    function readOlderPage(id) {
        return JSON.parse(document.getElementById(id).dataset.page);
    }
`;
const vueLibrary = `
    import { createApp, h, shallowRef } from 'vue';
    ${readPage}
    const current = shallowRef();
    export const usePage = () => current.value;
    export async function createServerApp({ id = 'app', isOlder, resolve, layout }) {
        const page = current.value = isOlder ? readOlderPage(id) : readPage(id);
        const { default: component } = await resolve(page.component);
        const Layout = layout(page.component);
        const child = () => h(component, page.props);
        const view = { render: () => Layout ? h(Layout, component.layout, child) : child() };
        createApp(view).mount(document.getElementById(id));
    }
`;
const reactLibrary = `
    import { createContext, createElement as h, StrictMode, useContext, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    ${readPage}
    const PageContext = createContext(null);
    export const usePage = () => useContext(PageContext);
    function View({ page, component, layout }) {
        const [Component] = useState(() => component);
        const Layout = layout(page.component);
        const child = h(Component, page.props);
        return h(PageContext.Provider, { value: page }, Layout ? h(Layout, Component.layout, child) : child);
    }
    export async function createServerApp({ id = 'app', isOlder, resolve, layout }) {
        const page = isOlder ? readOlderPage(id) : readPage(id);
        const { default: component } = await resolve(page.component);
        createRoot(document.getElementById(id)).render(h(StrictMode, null, h(View, { page, component, layout })));
    }
`;

const page = '<html><body><div id="app" class="shell"></div></body></html>';
const styles = '#app { padding: 20px } .shell { color: rgb(1, 2, 3) }';

const vueApp = {
    'index.html': page.replace('</body>', '<script type="module" src="/src/start.ts"></script>$&'),
    'node_modules/vue-kit/index.js': vueLibrary,
    'src/start.ts': `
        import { createServerApp } from 'vue-kit';
        import Shell from './layouts/Shell.vue';
        import './start.css';
        const pages = import.meta.glob('./pages/**/*.vue');
        void createServerApp({
            resolve: (name) => pages['./pages/' + name + '.vue'](),
            layout: (name) => name.startsWith('open/') ? null : Shell,
        });
    `,
    'src/start.css': styles,
    'src/layouts/Shell.vue': `<script setup>
        import { provide } from 'vue'
        import Menu from '../components/Menu.vue'
        defineProps({ title: String })
        provide('shell', 'inside the shell')
    </script><template><section><Menu /><h1>{{ title }}</h1><slot /></section></template>`,
    'src/components/Menu.vue': `<script setup>
        import { inject } from 'vue'
        import { usePage } from 'vue-kit'
        const shell = inject('shell')
        if (! shell) throw new Error('Use Menu inside Shell.')
        const page = usePage()
    </script><template><nav>Menu {{ shell }} at {{ page.url }} for {{ page.props.auth.user.name }}</nav></template>`,
    'src/pages/account/SignIn.vue': `<script setup>
        defineProps({ status: String })
        defineOptions({ layout: { title: 'Sign in to your account' } })
    </script><template><form><p>Form {{ status }}</p></form></template>`,
    'src/pages/open/Welcome.vue': '<template><p>Welcome page</p></template>',
    'src/pages/Alpha.vue': '<template><p>Alpha page</p></template>',
};

const reactApp = {
    'index.html': page.replace('</body>', '<script type="module" src="/src/start.tsx"></script>$&'),
    'node_modules/react-kit/index.js': reactLibrary,
    'src/start.tsx': `
        import { createServerApp } from 'react-kit';
        import Shell from './layouts/shell';
        import './start.css';
        const pages = import.meta.glob('./pages/**/*.tsx');
        void createServerApp({
            resolve: (name) => pages['./pages/' + name + '.tsx'](),
            layout: (name) => name.startsWith('open/') ? null : Shell,
        });
    `,
    'src/start.css': styles,
    'src/layouts/shell.tsx': `
        import { createContext } from 'react';
        import { Menu } from '../components/menu';
        export const ShellContext = createContext(null);
        export default function Shell({ title, children }) {
            return <ShellContext.Provider value="inside the shell"><section><Menu /><h1>{title}</h1>{children}</section></ShellContext.Provider>
        }
    `,
    'src/components/menu.tsx': `
        import { useContext } from 'react';
        import { usePage } from 'react-kit';
        import { ShellContext } from '../layouts/shell';
        export function Menu() {
            const shell = useContext(ShellContext);
            if (! shell) throw new Error('Use Menu inside Shell.');
            const { url, props } = usePage();
            return <nav>Menu {shell} at {url} for {props.auth.user.name}</nav>
        }
    `,
    'src/pages/account/sign-in.tsx': `
        export default function SignIn({ status }: { status?: string }) {
            return <form><p>Form {status}</p></form>
        }
        SignIn.layout = { title: 'Sign in to your account' };
    `,
    'src/pages/open/welcome.tsx':
        'export default function Welcome() { return <p>Welcome page</p> }',
    'src/pages/alpha.tsx': 'export default function Alpha() { return <p>Alpha page</p> }',
};

const apps = {
    vue: {
        files: vueApp,
        start: 'src/start.ts',
        signIn: 'src/pages/account/SignIn.vue',
        welcome: 'src/pages/open/Welcome.vue',
        menu: 'src/components/Menu.vue',
    },
    react: {
        files: reactApp,
        start: 'src/start.tsx',
        signIn: 'src/pages/account/sign-in.tsx',
        welcome: 'src/pages/open/welcome.tsx',
        menu: 'src/components/menu.tsx',
    },
} as const;

function setProps(page: Page, values: Record<string, string>): Promise<void> {
    return page.evaluate((values) => {
        const { contentWindow } = document.querySelector('iframe')!;
        contentWindow!.postMessage({ action: 'props', values }, '*');
    }, values);
}

function readText({ preview }: RenderedApp): Promise<string> {
    return preview.innerText().then((text) => text.replace(/\s+/g, ' ').trim());
}

for (const framework of ['vue', 'react'] as const) {
    const { files, start, signIn, welcome, menu } = apps[framework];

    async function open(
        t: TestContext,
        path: string,
        changes: Record<string, string> = {},
    ): Promise<RenderedApp> {
        const dir = await project(t, framework, { ...files, ...changes });

        return render(t, dir, path);
    }

    test(`a ${framework} page that the server opens shows inside its layout`, async (t) => {
        const app = await open(t, signIn);
        await app.preview.getByText('Form').waitFor();
        // The user comes from the server, so only the name is empty.
        assert.equal(
            await readText(app),
            'Menu inside the shell at /account/sign-in for Sign in to your account Form',
        );
        const { failures, problem } = await app.state();
        assert.deepEqual(failures, []);
        assert.equal(problem, undefined);

        // The page is the only part with layers, and it follows a draft of its properties.
        const layers = await app.page.evaluate(() => window.mounted!.map(({ label }) => label));
        assert.equal(layers.join(' ').includes('Menu'), false);
        await setProps(app.page, { status: 'sent' });
        await app.preview.getByText('Form sent').waitFor();
        assert.match(await readText(app), /^Menu inside the shell/);
    });

    test(`a ${framework} app that reads its page from the element of the app also opens it`, async (t) => {
        const older = (files as Record<string, string>)[start];
        const app = await open(t, signIn, {
            [start]: older.replace('createServerApp({', 'createServerApp({ isOlder: true,'),
        });
        await app.preview.getByText('Sign in to your account').waitFor();
    });

    test(`a ${framework} page without a layout and a component stay on their own`, async (t) => {
        const page = await open(t, welcome);
        await page.preview.getByText('Welcome page').waitFor();
        assert.equal(await readText(page), 'Welcome page');

        // The app opens another page out of sight, which gives the component what it needs.
        const component = await open(t, menu);
        await component.preview.getByText('Menu inside the shell').waitFor();
        assert.match(await readText(component), /^Menu inside the shell at \/alpha for$/);
    });

    test(`the rules for the element of a ${framework} app change its pages, not its components`, async (t) => {
        const page = await open(t, signIn);
        const form = page.preview.locator('form');
        await form.waitFor();
        const place = page.preview.locator('#app');
        assert.equal(await place.evaluate((el) => getComputedStyle(el).padding), '20px');
        assert.equal(await form.evaluate((el) => getComputedStyle(el).color), 'rgb(1, 2, 3)');

        const component = await open(t, menu);
        await component.preview.getByText('Menu').waitFor();
        assert.equal(await component.preview.locator('#app').count(), 0);
    });
}

test('a component takes from the app only the properties that it needs', async (t) => {
    const dir = await project(t, 'vue', {
        ...vueApp,
        'src/layouts/Shell.vue': `<script setup>import Badge from '../components/Badge.vue'</script>
            <template><Badge look="quiet" label="From the app" class="small" /><slot /></template>`,
        'src/components/Badge.vue': `<script setup>
            defineProps({ look: { type: String, default: 'loud' }, label: { type: String, required: true } })
        </script><template><b>{{ label }} is {{ look }}</b></template>`,
    });
    const { preview } = await render(t, dir, 'src/components/Badge.vue');
    await preview.getByText('From the app is loud').waitFor();
    assert.equal(await preview.locator('b').getAttribute('class'), null);
});

test('the root component of an app shows in the element of the app', async (t) => {
    const dir = await project(t, 'vue', {
        'index.html': vueApp['index.html'],
        'src/start.ts': `import { createApp } from 'vue'; import App from './App.vue'; import './start.css';
            createApp(App).mount('#app');`,
        'src/start.css':
            '#app { display: grid; grid-template-columns: 1fr 1fr } body { margin: 0 }',
        'src/App.vue':
            '<template><header>Menu of the app</header><main>Text of the app</main></template>',
    });
    const { preview } = await render(t, dir, 'src/App.vue');
    await preview.getByText('Text of the app').waitFor();
    const header = (await preview.locator('header').boundingBox())!;
    const main = (await preview.locator('main').boundingBox())!;
    assert.equal(main.y, header.y);
    assert.ok(main.x >= header.x + header.width);
});
