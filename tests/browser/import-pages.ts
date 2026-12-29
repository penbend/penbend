import assert from 'node:assert/strict';
import test from 'node:test';

import { shot, studio } from '../support/appStudio.ts';
import { createGate } from '../support/browser.ts';

import type { Locator } from 'playwright-core';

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
    // What Penbend calls a page is a guess, so a search and the command menu find a page too.
    const team = names.filter({ hasText: /^team \/ Page$/ });
    assert.equal(await team.count(), 0);
    await sidebar.getByRole('searchbox').fill('team/page');
    await team.waitFor();
    await sidebar.getByRole('searchbox').fill('');
    await team.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByLabel('Search commands', { exact: true }).fill('team/page');
    await page.getByRole('option').filter({ hasText: 'web/pages/team/Page.vue' }).waitFor();
    await page.keyboard.press('Escape');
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
    await page.emulateMedia({ reducedMotion: 'no-preference' });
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
