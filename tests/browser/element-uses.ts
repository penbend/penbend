import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import { boxOf } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(framework + ' edits the selected use in place without replacing its caller', async (t) => {
        const { page, frame, button, source, base, definition } = await workspace(
            t,
            framework === 'React',
            'scope',
        );
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await button('Tablet').click();
        const preview = page.locator('.world iframe');
        await page.waitForFunction(
            () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 768,
        );
        const second = frame(0).locator('button').nth(1);
        const before = await boxOf(second);
        await second.evaluate((node) => {
            window.originalButton = node;
        });
        const rows = page.locator('.layer-tree button.item');
        await rows.filter({ hasText: 'Info' }).last().dblclick();
        const done = page.locator('.component-path').getByText('Done', { exact: true });
        await done.waitFor();
        assert.equal(await preview.count(), 1);
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        assert.deepEqual(await boxOf(second), before);
        const root = rows.filter({ hasText: 'button' }).first();
        await root.click();
        const overlay = await boxOf(page.locator('.world .site[data-site-name="button"]'));
        assert.ok(Math.abs(overlay.y - before.y) < 2);
        await done.click();
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        assert.equal(
            await rows.filter({ hasText: 'Info' }).last().getAttribute('aria-current'),
            'true',
        );
        await rows.filter({ hasText: 'Info' }).last().dblclick();
        await root.click();
        const gap = page.locator('aside.right input[aria-label="Gap"]');

        async function expectGap(value: string): Promise<void> {
            const gaps = await frame(0)
                .locator('button')
                .evaluateAll((buttons) => buttons.map((node) => getComputedStyle(node).gap));
            assert.deepEqual(gaps, [value, value]);
        }

        const label = page.locator('aside.right .metric > span').filter({ hasText: /^Gap$/ });
        await label.scrollIntoViewIfNeeded();
        const box = await boxOf(label);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 10, y, { steps: 5 });
        await frame(0).locator('button[style*="14px"]').first().waitFor();
        await expectGap('14px');
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await frame(0).locator('button[style*=": 4px"]').first().waitFor();
        await expectGap('4px');
        await gap.fill('18');
        await gap.press('Enter');
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        await expectGap('18px');
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        await fs.writeFile(source, base.replace('Heading', 'Changed'));
        await frame(0).getByText('Changed').waitFor();
        await expectGap('18px');
        await root.waitFor();
        const updated = await boxOf(page.locator('.world .site[data-site-name="button"]'));
        assert.ok(Math.abs(updated.y - (await boxOf(second)).y) < 2);
        await page.keyboard.press('Escape');
        await page.keyboard.press('ControlOrMeta+z');
        await frame(0).locator('button[style*=": 4px"]').first().waitFor();
        await expectGap('4px');
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        await page.getByText('Saved', { exact: true }).first().waitFor();
        await page.reload();
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        assert.equal(await fs.readFile(source, 'utf8'), base.replace('Heading', 'Changed'));

        const original = await fs.readFile(definition, 'utf8');
        await fs.writeFile(definition, original.replace('short', 'Replacement'));
        const replacement = frame(0).getByText('Replacement').first();
        await replacement.waitFor();
        await expectGap('4px');
        await page.reload();
        await replacement.waitFor();
        await expectGap('4px');
        await fs.writeFile(definition, original);
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        await expectGap('18px');
    });

    test(framework + ' keeps inserted layers selectable in a shared component', async (t) => {
        const { page, frame, button } = await workspace(t, framework === 'React', 'structure');
        const rows = page.locator('.layer-tree button.item');
        const component = rows.filter({ hasText: 'Info' }).last();
        const spans = rows.filter({ hasText: 'span' });
        await component.dblclick();
        await spans.first().click();
        await page.locator('.structure-toggle').click();
        await page.locator('.structure .duplicate').click();
        const duplicates = frame(0).locator('article > span:nth-child(2)');
        await duplicates.last().waitFor();
        assert.equal(await duplicates.count(), 2);
        await spans.nth(1).click();
        const selected = await boxOf(frame(0).locator('article').last().locator('span').nth(1));
        const overlay = await boxOf(page.locator('.world .site[data-site-name="span"]').nth(1));
        assert.ok(Math.abs(overlay.x - selected.x) < 2);
        await button('Done').click();
        await component.dblclick();
        await spans.nth(1).click();
        assert.equal(await page.locator('.world iframe').count(), 1);
        await page.keyboard.press('ControlOrMeta+z');
        await duplicates.first().waitFor({ state: 'detached' });
        await frame(0).getByText('Second').waitFor();
    });

    for (const key of ['Delete', 'Backspace']) {
        test(
            framework + ' ' + key + ' removes only the selected layer of a connected page',
            async (t) => {
                const { page, frame, source, base } = await workspace(
                    t,
                    framework === 'React',
                    'heading',
                );
                const layers = frame(0).locator('main > *');

                function tags(): Promise<string[]> {
                    return layers.evaluateAll((nodes) => nodes.map((node) => node.localName));
                }

                const paragraph = page
                    .locator('.layer-tree button.item')
                    .filter({ hasText: 'short' })
                    .last();
                await paragraph.click();
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);
                await page.keyboard.press(key);
                await frame(0).getByText('short').waitFor({ state: 'detached' });
                assert.deepEqual(await tags(), ['h1', 'span']);

                // The parent is selected now. It is the root of the page, so it stays.
                await page.keyboard.press(key);
                await page
                    .getByText('Select a movable layer in a Local Vite template to remove it.')
                    .waitFor();
                assert.deepEqual(await tags(), ['h1', 'span']);
                assert.equal(await page.locator('.world iframe').count(), 1);

                await page.keyboard.press('ControlOrMeta+z');
                await frame(0).getByText('short').waitFor();
                assert.deepEqual(await tags(), ['h1', 'p', 'span']);
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);

                await page.keyboard.press('ControlOrMeta+Shift+z');
                await frame(0).getByText('short').waitFor({ state: 'detached' });
                assert.deepEqual(await tags(), ['h1', 'span']);
                await page.keyboard.press('ControlOrMeta+z');
                await frame(0).getByText('short').waitFor();
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);
                assert.equal(await fs.readFile(source, 'utf8'), base);
            },
        );
    }

    test(framework + ' keeps component focus aligned with the preview width', async (t) => {
        const { page, button } = await workspace(t, framework === 'React', 'usage');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await button('Tablet').click();

        const card = page.locator('.world .site[data-site-name="Info"]');
        const preview = page.locator('.world iframe');
        await page.waitForFunction(
            () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 768,
        );
        await page.locator('.layer-tree').getByText('Info', { exact: true }).click();
        const original = await boxOf(card);
        await card.dblclick({ position: { x: 5, y: 5 } });
        await page.locator('.component-path').waitFor();
        await preview
            .contentFrame()
            .locator('#preview')
            .getByText(/short First Studio/)
            .waitFor();
        assert.equal(await preview.count(), 1);
        assert.equal(await preview.evaluate((element: HTMLElement) => element.offsetWidth), 768);
        const focused = await boxOf(page.locator('.world .site[data-site-name="div"]'));

        for (const key of ['x', 'y', 'width'] as const) {
            assert.ok(Math.abs(original[key] - focused[key]) < 2, key + ' shifted during focus');
        }

        await page.locator('.component-path').getByText('Done', { exact: true }).click();
        await card.waitFor();
        assert.equal(await preview.evaluate((element: HTMLElement) => element.offsetWidth), 768);
    });

    test(
        framework + ' keeps bound props in source details and editable props in the inspector',
        async (t) => {
            const { page, shot } = await workspace(t, framework === 'React', 'bound');
            await page.locator('.layer-tree').getByText('Info', { exact: true }).first().click();

            const inspector = page.locator('aside.right');
            const fields = inspector.locator('.instance');
            const links = fields.getByText('links', { exact: true });
            await links.waitFor();
            assert.doesNotMatch(await fields.innerText(), /options|Controlled by code/i);
            await shot('design-props');

            assert.equal(
                await inspector.getByRole('button', { name: 'Inspect', exact: true }).count(),
                0,
            );
            assert.equal(
                await inspector.getByRole('button', { name: 'Design properties' }).count(),
                0,
            );
            await inspector.getByRole('button', { name: 'Component actions' }).click();
            await page.getByRole('menuitem', { name: 'View source' }).click();
            await fields.locator('.source-view pre').waitFor();
            await fields.getByText('Controlled by code · options', { exact: true }).waitFor();
            await shot('inspect-props');

            await inspector.getByRole('button', { name: 'Close details', exact: true }).click();
            await links.click();
            assert.equal(
                await fields.getByRole('textbox', { name: 'label' }).inputValue(),
                'Studio',
            );
            assert.doesNotMatch(await fields.innerText(), /options|Controlled by code/i);
        },
    );
}
