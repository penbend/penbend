import assert from 'node:assert/strict';
import test from 'node:test';

import { appOf } from '../src/core/apps.ts';
import { themeKey } from '../src/core/model.ts';
import {
    appInput,
    chooseApp,
    chooseStyles,
    currentApp,
    forgetStops,
    projectSource,
    rememberCatalog,
    rememberStop,
    stylesheetFor,
} from '../src/editor/preview/apps.ts';
import { fileKey, keyFor } from '../src/editor/preview/session.ts';

import type { Catalog } from '../src/editor/preview/vite.ts';

function catalog(apps: Catalog['apps'], css?: string): Catalog {
    const project: Catalog = {
        id: 'demo-' + Math.random(),
        name: 'demo',
        folders: [],
        writable: false,
        skipped: 0,
        css,
        apps,
        entries: [
            'ts/shop/Components/Cart.vue',
            'ts/panel/Components/Orders.vue',
            'ts/panel/Components/Users.vue',
            'components/Badge.vue',
        ].map((path) => ({
            path: 'demo/' + path,
            name: path.split('/').at(-1)!,
            type: 'component' as const,
            uses: [],
            tokens: [],
        })),
    };
    rememberCatalog(project);

    return project;
}

const shop = { name: 'Shop', start: 'ts/shop/index.ts', folder: 'ts/shop', css: 'css/shop.css' };
const panel = {
    name: 'Panel',
    start: 'ts/panel/index.ts',
    folder: 'ts/panel',
    css: 'css/panel.css',
};

test('a page uses its own app and a shared component uses the chosen app', () => {
    const project = catalog([shop, panel]);
    assert.equal(currentApp(project), panel, 'the app with the most files comes first');
    assert.equal(appOf(project, 'demo/ts/shop/Components/Cart.vue'), shop);
    assert.equal(appOf(project, 'demo/components/Badge.vue'), undefined);

    const cart = projectSource(project, 'demo/ts/shop/Components/Cart.vue');
    assert.deepEqual([cart.app, cart.stylesheet], [shop.start, shop.css]);
    const inPanel = projectSource(project, 'demo/components/Badge.vue');
    chooseApp(project, shop.start);
    const inShop = projectSource(project, 'demo/components/Badge.vue');
    assert.deepEqual([inPanel.app, inShop.app], [panel.start, shop.start]);
    assert.deepEqual([inPanel, inShop].map(stylesheetFor), [panel.css, shop.css]);
    assert.equal(projectSource(project, 'demo/ts/panel/Components/Users.vue').app, panel.start);

    // Each app needs its own preview and its own colors, but a review changes one file.
    assert.notEqual(keyFor(inPanel), keyFor(inShop));
    assert.notEqual(themeKey(inPanel), themeKey(inShop));
    assert.equal(fileKey(inPanel), fileKey(inShop));
});

test('a project with one app keeps its sources and keys', () => {
    const project = catalog([{ ...panel, css: 'css/other.css' }], 'src/style.css');
    const source = projectSource(project, 'demo/components/Badge.vue');
    assert.ok(! ('app' in source));
    assert.equal(source.stylesheet, 'src/style.css');
    assert.equal(stylesheetFor(source), undefined, 'the server uses the connected stylesheet');
    assert.equal(keyFor(source), 'vite:' + project.id + ':demo/components/Badge.vue');
    assert.equal(themeKey(source), project.id);

    // An older design can have another stylesheet with its layers.
    assert.equal(stylesheetFor({ ...source, stylesheet: 'src/old.css' }), undefined);
    const unknown = catalog(undefined, 'src/style.css');
    assert.equal(stylesheetFor(projectSource(unknown, 'demo/components/Badge.vue')), undefined);
});

test('a layer from before the apps gets the styles of its own app', () => {
    const project = catalog([shop, panel]);
    const layer = { vite: project.id, path: 'demo/ts/shop/Components/Cart.vue', values: {} };
    assert.equal(stylesheetFor(layer), shop.css);
    assert.equal(stylesheetFor({ ...layer, path: 'demo/components/Badge.vue' }), panel.css);
    assert.equal(stylesheetFor({ ...layer, app: 'ts/gone/index.ts' }), shop.css);
});

test('a person can choose the styles that Penbend could not find', () => {
    const project = catalog([{ ...shop, css: undefined }, panel]);
    chooseApp(project, shop.start);
    const before = projectSource(project, 'demo/components/Badge.vue');
    assert.equal(stylesheetFor(before), undefined);
    chooseStyles(project, 'css/found.css');
    const after = projectSource(project, 'demo/components/Badge.vue');
    assert.deepEqual([after.app, after.stylesheet], [shop.start, 'css/found.css']);
    assert.equal(stylesheetFor(before), 'css/found.css', 'also for a layer that was there');

    // Another computer does not know the choice, but the design does.
    const elsewhere = { ...project, id: project.id + '-other' };
    rememberCatalog(elsewhere);
    assert.equal(stylesheetFor({ ...after, vite: elsewhere.id }), 'css/found.css');
});

test('an app that stopped at its start stays out of the next builds', () => {
    const project = catalog([shop, panel]);
    const cart = projectSource(project, 'demo/ts/shop/Components/Cart.vue');
    const orders = projectSource(project, 'demo/ts/panel/Components/Orders.vue');
    assert.equal(appInput(cart)?.start, shop.start);
    rememberStop(cart);
    assert.deepEqual(appInput(cart), { stylesheet: shop.css });
    assert.equal(appInput(orders)?.start, panel.start);

    // A new list of the same files changes nothing. A person can ask for another try.
    rememberCatalog(project);
    assert.equal(appInput(cart)?.start, undefined);
    forgetStops(project.id);
    assert.equal(appInput(cart)?.start, shop.start);
});
