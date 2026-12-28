import assert from 'node:assert/strict';
import test from 'node:test';

import { studio } from '../support/appStudio.ts';
import { eventually } from '../support/browser.ts';

import type { Page } from 'playwright-core';

test('a color of an element can use each color token of the project', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/site.css': `:root { --gray-300: oklch(0.872 0.01 258.338); --line: var(--gray-300);
            --ink: 222 47% 11%; --text-strong: hsl(var(--ink)) }`,
        'web/Note.vue': '<template><main><p>Read this</p></main></template>',
    });
    await add('Note');
    const text = frame.locator('#preview p');
    await text.waitFor();
    await page.locator('.layer-tree').getByText('p', { exact: true }).click();
    await inspector.getByRole('button', { name: 'Choose text color token' }).click();
    const tokens = page.locator('.token-list button');
    await tokens.first().waitFor();
    assert.deepEqual(await tokens.locator('span.truncate').allInnerTexts(), [
        'gray-300',
        'line',
        'text-strong',
    ]);
    await tokens.filter({ hasText: 'text-strong' }).click();
    await frame.locator('p[style*="--text-strong"]').waitFor();
    assert.equal(
        await text.evaluate((element) => getComputedStyle(element).color),
        'rgb(15, 23, 41)',
    );
});

// Choose a token for a field, as a person does with the button in that field.
async function chooseToken(page: Page, field: string, token: string): Promise<void> {
    const button = page
        .locator('aside.right')
        .getByRole('button', { name: `Choose ${field} token`, exact: true });
    await button.click();
    const menu = page.locator('.token-picker:popover-open');
    await menu.locator('.token-list button').first().waitFor();

    if (! (await menu.getByRole('button', { name: token }).count())) {
        await menu.getByRole('searchbox').fill(token);
    }

    await menu.getByRole('button', { name: token }).first().click();
    await menu.waitFor({ state: 'detached' });
}

for (const framework of ['vue', 'react'] as const) {
    test(framework + ' uses a token of the project for each measure of an element', async (t) => {
        const { page, frame, add } = await studio(t, framework, {
            'web/site.css': `:root { --radius-card: 0.75rem; --space-4: 16px; --gutter: calc(var(--space-4) * 2);
                --panel: 200px; --shadow-card: 0 2px 4px #112233; --text-lead: 21px; --tracking-wide: 2px }`,
            ...(framework === 'vue'
                ? { 'web/Note.vue': '<template><main><p>Read this</p></main></template>' }
                : {
                      'web/Note.jsx':
                          'export default function Note() { return <main><p>Read this</p></main> }',
                  }),
        });
        await add('Note');
        const text = frame.locator('#preview p');
        await text.waitFor();
        await page.locator('.layer-tree').getByText('p', { exact: true }).click();

        for (const [field, token, property, value] of [
            ['radius', 'radius-card', 'border-radius', '12px'],
            ['width', 'panel', 'width', '200px'],
            ['padding', 'space-4', 'padding', '16px'],
            ['margin top', 'gutter', 'margin-top', '32px'],
            ['font size', 'text-lead', 'font-size', '21px'],
            ['letter spacing', 'tracking-wide', 'letter-spacing', '2px'],
            ['shadow', 'shadow-card', 'box-shadow', 'rgb(17, 34, 51) 0px 2px 4px 0px'],
        ]) {
            await chooseToken(page, field, token);
            await eventually(async () =>
                assert.equal(
                    await text.evaluate(
                        (element, name) => getComputedStyle(element).getPropertyValue(name),
                        property,
                    ),
                    value,
                    field,
                ),
            );
        }

        // The field shows the size, and its button stays in view because it has a token.
        const radius = page.locator('aside.right').getByLabel('Radius', { exact: true });
        await eventually(async () => assert.equal(await radius.inputValue(), '12'));
        await page.getByRole('button', { name: /^Review \d+$/ }).click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: 'Show patch' }).click();
        const patch = await review.locator('pre').innerText();
        assert.match(patch, /border-?radius\W+var\(--radius-card\)/i);
        assert.match(patch, /margin-?top\W+var\(--gutter\)/i);
        assert.match(patch, /box-?shadow\W+var\(--shadow-card\)/i);
    });
}

test('a token is a class in a project with Tailwind, and a search finds its steps', async (t) => {
    const { page, frame, add } = await studio(t, 'vue', {
        'vite.config.js': `import vue from '@vitejs/plugin-vue'; import tailwind from '@tailwindcss/vite';
            export default { plugins: [vue(), tailwind()] };`,
        'web/main.js': `import { createApp } from 'vue'; import '../src/style.css';
            createApp({ render: () => 'App' }).mount('#app');`,
        'src/style.css': `@import 'tailwindcss';
            @theme { --radius-card: 12px; --spacing-gutter: 24px; --color-harbor: #123456 }`,
        'web/Note.vue': '<template><main><p class="p-2">Read this</p></main></template>',
    });
    await add('Note');
    const text = frame.locator('#preview p');
    await text.waitFor();
    await page.locator('.layer-tree').getByText('p', { exact: true }).click();
    await chooseToken(page, 'padding', 'spacing-gutter');
    await frame.locator('p.p-gutter:not(.p-2)').waitFor();
    await chooseToken(page, 'padding', 'p-4');
    await frame.locator('p.p-4:not(.p-gutter)').waitFor();

    // The tooltip shows what a person can write in the code, for a variable and for a class.
    await page.getByRole('button', { name: 'Choose padding token', exact: true }).click();
    const menu = page.locator('.token-picker:popover-open');
    await menu.locator('[data-tooltip="--spacing-gutter"]').waitFor();
    await menu.getByRole('searchbox').fill('p-4');
    await menu.locator('[data-tooltip="p-4"]').waitFor();
    await page.locator('.layer-tree').getByText('main', { exact: true }).click();
    await chooseToken(page, 'radius', 'radius-card');
    await frame.locator('main.rounded-card').waitFor();
});

test('a drawn layer can use the tokens of the project on its canvas', async (t) => {
    const { page, frame, add } = await studio(t, 'vue', {
        'web/site.css': ':root { --radius-card: 0.75rem; --line: oklch(0.872 0.01 258.338) }',
        'web/Note.vue': '<template><main><p>Read this</p></main></template>',
    });
    await add('Note');
    await frame.locator('#preview p').waitFor();
    await page.keyboard.press('r');
    await page.mouse.move(480, 160);
    await page.mouse.down();
    await page.mouse.move(640, 260, { steps: 4 });
    await page.mouse.up();
    const drawn = page.locator('.world > [data-layer]:not(.board-name)').last();

    function look(): Promise<string[]> {
        return drawn.evaluate((element) => {
            const { borderTopLeftRadius, backgroundColor } = getComputedStyle(element);

            return [borderTopLeftRadius, backgroundColor];
        });
    }

    const [, before] = await look();
    await chooseToken(page, 'radius', 'radius-card');
    await eventually(async () => assert.deepEqual(await look(), ['12px', before]));
    // The fill starts with a color of the design.
    await page.locator('aside.right .linked').filter({ hasText: 'subtle' }).click();
    const line = page.locator('.token-list [data-tooltip="--line"]');
    await line.hover();
    await eventually(async () => assert.equal((await look())[1], 'rgb(209, 213, 220)'));
    await line.click();
    await page.mouse.move(700, 700);
    await eventually(async () => assert.deepEqual(await look(), ['12px', 'rgb(209, 213, 220)']));

    // The color and its token are one step.
    await page.keyboard.press('ControlOrMeta+z');
    await eventually(async () => assert.deepEqual(await look(), ['12px', before]));
});
