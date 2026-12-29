import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { shot, studio } from '../support/appStudio.ts';

import type { Page } from 'playwright-core';

async function review(page: Page, change: RegExp): Promise<void> {
    await page
        .locator('aside.right header')
        .getByRole('button', { name: /^Review \d+$/ })
        .click();
    const dialog = page.locator('dialog.project-changes');
    await dialog.getByRole('button', { name: change }).click();
    await page.getByRole('button', { name: 'Confirm update', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
}

const card = `export const sizes = { small: 1 };
export function CardTitle({ title = 'Title' }) {
    return <h3 style={{ padding: '4px' }}>{title}</h3>;
}
export function Card({ children }) {
    return <section style={{ padding: '8px' }}><b>Box</b>{children}</section>;
}
`;

test('each component of one React file goes to the canvas, opens and changes', async (t) => {
    const { page, frame, sidebar, inspector, root } = await studio(t, 'react', {
        'web/card.jsx': card,
        'web/Shop.jsx': `import { Card, CardTitle } from './card.jsx';
            export default () => <main><Card><CardTitle title="Bread" /></Card></main>;`,
    });
    await page.getByRole('button', { name: 'Components', exact: true }).first().click();
    const parts = sidebar.getByRole('button', { name: /parts of Card/i });
    await parts.click();
    await sidebar.getByText('CardTitle', { exact: true }).waitFor();
    assert.equal(await sidebar.getByText('sizes').count(), 0);
    await shot(page, 'react-parts');
    await page.getByRole('button', { name: 'Add CardTitle to canvas', exact: true }).click();
    const title = frame.locator('#preview h3');
    await title.getByText('Title').waitFor();
    assert.equal(await frame.locator('#preview section').count(), 0);
    await inspector.getByRole('textbox', { name: 'title', exact: true }).waitFor();

    // The layers of the other component stay out of the list.
    const layers = page.locator('.layer-tree');
    assert.equal(await layers.getByText('Box').count(), 0);

    await page.getByRole('button', { name: 'Components', exact: true }).first().click();
    await page.getByRole('button', { name: 'Add Shop to canvas', exact: true }).click();
    const shop = page.locator('.world iframe').last().contentFrame();
    await shop.getByText('Bread').waitFor();

    // Both components are in one file, so one review has the changes of both.
    for (const [name, layer, value] of [
        ['CardTitle', 'Bread', '50'],
        ['Card', 'section', '70'],
    ]) {
        await layers.getByText(name, { exact: true }).last().dblclick();
        await page.locator('.component-path b').getByText(name).waitFor();
        await layers.getByText(layer, { exact: true }).first().click();
        const opacity = inspector.getByLabel('Opacity', { exact: true }).first();
        await opacity.fill(value);
        await opacity.press('Tab');
        await page.getByRole('button', { name: 'Done', exact: true }).click();
    }

    await shot(page, 'react-parts-changed');
    await review(page, /Apply 2 changes/);
    assert.equal(
        await readFile(join(root, 'web/card.jsx'), 'utf8'),
        card
            .replace('padding: \'4px\'', 'padding: \'4px\', opacity: "0.5"')
            .replace('padding: \'8px\'', 'padding: \'8px\', opacity: "0.7"'),
    );
    await page.getByRole('button', { name: /^Review \d+$/ }).waitFor({ state: 'detached' });
});

const styles = {
    'src/style.css': '@import "tailwindcss" source("../web");',
    'web/site.css': '@import "../src/style.css";',
    'web/looks.js': `const join = (...classes) => classes.filter(Boolean).join(' ');
const variants = (base, { tones }) => ({ tone = 'light', className } = {}) => join(base, tones[tone], className);
export const look = variants('inline-flex rounded-md p-4', {
    tones: { dark: 'bg-black', light: 'bg-white' },
});
`,
};
// A component of a package draws the element in the Vue button. The React button chooses its tag.
const buttons = {
    vue: {
        'web/Buy.vue': `<script setup>import { Base } from './base.js'; import { look } from './looks.js'; defineProps({ tone: String })</script>
<template><Base as="button" :class="look({ tone })">Buy</Base></template>`,
        'web/base.js': `import { h } from 'vue';
export const Base = { inheritAttrs: false, props: { as: String }, setup: (props, { attrs, slots }) => () => h(props.as, attrs, slots) };`,
        'web/Shop.vue': `<script setup>import Buy from './Buy.vue'</script>
<template><main><Buy /></main></template>`,
    },
    react: {
        'web/Buy.jsx': `import { look } from './looks.js';
function Buy({ tone, className, isLink = false, ...props }) {
    const Tag = isLink ? 'a' : 'button';
    return <Tag className={look({ tone, className })} {...props}>Buy</Tag>;
}
export { Buy };`,
        'web/Shop.jsx': `import { Buy } from './Buy';
export default () => <main><Buy /></main>;`,
    },
};

for (const framework of ['vue', 'react'] as const) {
    test(framework + ' changes a class in the file that holds the look of a button', async (t) => {
        const { page, frame, inspector, root, add } = await studio(t, framework, {
            ...styles,
            ...buttons[framework],
            'vite.config.js': `import host from '@vitejs/plugin-${framework}';
                import tailwind from '@tailwindcss/vite';
                export default { plugins: [host(), tailwind()] };`,
        });
        await add('Shop');
        const button = frame.locator('#preview button');
        await button.waitFor();
        assert.equal(await button.evaluate((el) => getComputedStyle(el).borderRadius), '6px');
        const layers = page.locator('.layer-tree');
        await layers.getByText('Buy', { exact: true }).first().dblclick();
        await page.locator('.component-path b').getByText('Buy').waitFor();
        await layers.locator('button.item').nth(1).click();
        const radius = inspector.getByLabel('Radius', { exact: true }).first();
        await radius.fill('12');
        await radius.press('Tab');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: 'Review 1' })
            .waitFor();
        await frame.locator('#preview button.rounded-xl').waitFor();
        assert.equal(await button.evaluate((el) => getComputedStyle(el).borderRadius), '12px');
        await shot(page, framework + '-shared-look');
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await review(page, /Apply 1 change/);
        assert.equal(
            await readFile(join(root, 'web/looks.js'), 'utf8'),
            styles['web/looks.js'].replace('rounded-md', 'rounded-xl'),
        );
        const [path, code] = Object.entries(buttons[framework])[0];
        assert.equal(await readFile(join(root, path), 'utf8'), code);
    });
}
