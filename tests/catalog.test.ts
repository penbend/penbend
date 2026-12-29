import assert from 'node:assert/strict';
import test from 'node:test';

import { pagesOf } from '../src/frameworks/shared/pages.ts';
import {
    canIndex,
    catalogFile,
    inspectFile,
    isPage,
    resolveColor,
} from '../src/frameworks/shared/scan.ts';

test('folder scan omits dependencies, build output, hidden files, env and unrelated files', () => {
    for (const path of [
        'vendor/a.vue',
        'app/.env',
        'app/.secret/Foo.vue',
        'app/node_modules/ui/Data.vue',
        'app/dist/styles.css',
        'app/main.php',
        'storage/framework/cache/foo.css',
        'app/../app.vue',
        'app/test.spec.ts',
        'public/build/s.css',
    ]) {
        assert.equal(canIndex(path), false, path);
    }

    assert.equal(canIndex('app/resources/ts/Pages/Profile/Page.vue'), true);
    assert.equal(canIndex('app/resources/theme.css'), true);
});
test('reads nested Vue components and scoped CSS without executing source', () => {
    const file = catalogFile(
        'app/Albums/List.vue',
        `<script setup>throw Error('must never run')</script>
 <template><div><ArtistCard :name="name"><template #footer><my-tag/></template></ArtistCard><ArtistCard/></div></template>
 <style scoped>.label{--font-gap: 12px}</style>`,
    );
    assert.equal(file.type, 'component');
    assert.deepEqual(file.uses, ['ArtistCard', 'my-tag']);
    assert.equal(file.tokens[0].name, '--font-gap');
});
test('the catalog tells a page from a component', async () => {
    const pages = [
        'src/App.vue',
        'app/pages/Albums/Show.vue',
        'app/Views/Home.jsx',
        'app/Albums/Page.vue',
    ];

    for (const path of pages) {
        assert.equal(isPage(path), true, path);
        const text = path.endsWith('.vue')
            ? '<template><b/></template>'
            : 'export default function Home() { return <b/> }';
        assert.equal((await inspectFile(path, text))[0].type, 'page', path);
    }

    for (const path of [
        'app/pages/Albums/Components/ArtistCard.vue',
        'app/pages/Albums/partials/Songs.vue',
        'app/Components/Page/Page.vue',
        'src/shell/App.vue',
    ]) {
        assert.equal(isPage(path), false, path);
        assert.equal((await inspectFile(path, '<template><b/></template>'))[0].type, 'component');
    }
});
test('a file that another page uses is a part of that page', () => {
    const files = {
        'web/src/App.vue': 'import Home from "./pages/Home.vue"',
        'web/src/pages/Home.vue':
            'import Total from "@/pages/cart/_Total.vue"; import Row from "./list/Row"',
        'web/src/pages/list/Row.vue': 'import { ref } from "vue"',
        'web/src/pages/cart/_Total.vue': 'const Later = lazy(() => import("../dialogs/index.vue"))',
        'web/src/pages/cart/Page.vue': 'export { default } from "../Home.vue.old"',
        'web/src/pages/dialogs/index.vue': '',
        'web/src/pages/Total.vue': '',
    };
    assert.deepEqual(pagesOf(new Map(Object.entries(files))), [
        // The part of a page loads this one later.
        'web/src/pages/dialogs/index.vue',
        'web/src/App.vue',
        'web/src/pages/Home.vue',
        'web/src/pages/cart/Page.vue',
        'web/src/pages/Total.vue',
    ]);
});
test('a component that an app loads later is a page, in any folder', () => {
    const components = {
        'web/src/App.vue': '',
        'web/src/tools/clock/clock.vue': 'import(\'../../parts/Dialog.vue\')',
        'web/src/tools/notes.vue': '',
        'web/src/parts/Dialog.vue': '',
        'web/src/parts/Button.vue': '',
        'web/src/features/users/index.tsx': '',
        'web/src/features/login.tsx': '',
        'web/src/features/help.tsx': '',
        'web/src/app/router.tsx': `const routes = [
            { path: '/users', lazy: () => import('@/features/users') },
            { path: '/login', lazy: () => import( /* webpackChunkName: "login" */ "@/features/login") },
            { path: '/help', lazy: () => import(\`../features/help.tsx\`) }]`,
        'other/src/features/login.tsx': '',
    };
    const scripts = {
        'web/src/tools/clock/index.ts': `import Button from '../../parts/Button.vue';
            export const tool = { component: () => import('./clock.vue') }`,
        'web/src/tools/index.ts': 'const load = (name) => import(name); import(\'lodash/Button\')',
        'web/src/routes.js': 'export default [() => import(\'@/tools/notes.vue\')]',
    };
    assert.deepEqual(
        pagesOf(new Map(Object.entries(components)), new Map(Object.entries(scripts))).sort(),
        [
            'web/src/App.vue',
            'web/src/features/help.tsx',
            'web/src/features/login.tsx',
            'web/src/features/users/index.tsx',
            // A dialog can load later too. That does no harm, because a search finds each page.
            'web/src/parts/Dialog.vue',
            'web/src/tools/clock/clock.vue',
            'web/src/tools/notes.vue',
        ],
    );
});
test('reads theme aliases and rejects ambiguous or cyclic color links', () => {
    const { tokens } = catalogFile(
        'ui.css',
        '@theme {--primary:var(--blue); --blue:#01020b;--a:var(--b);--b:var(--a);--c:#fff;--c:#000;}',
    );
    assert.equal(resolveColor(tokens[0], tokens), '#01020b');
    assert.equal(resolveColor(tokens[2], tokens), undefined);
    assert.equal(resolveColor({ ...tokens[0], value: 'var(--c)' }, tokens), undefined);
    assert.equal(resolveColor({ ...tokens[0], value: 'url(//example.com)' }, tokens), undefined);
});
test('preview helpers are available without adding them to the Vue and CSS catalog', async () => {
    const { canPreview } = await import('../src/frameworks/shared/scan.ts');

    for (const path of ['project/src/prices.ts', 'project/src/dates.js']) {
        assert.equal(canPreview(path), true);
        assert.equal(canIndex(path), false);
    }

    for (const path of [
        'project/.hidden.js',
        'project/vendor/a.ts',
        'node_modules/vue.js',
        'project/a.php',
    ]) {
        assert.equal(canPreview(path), false);
    }
});
