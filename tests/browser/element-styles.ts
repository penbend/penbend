import assert from 'node:assert/strict';
import test from 'node:test';

import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(`${framework} keeps the width of a new line, also the width that a browser gives it`, async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'scope');
        await page.locator('.layer-tree .tree-line').filter({ hasText: 'h1' }).first().click();
        const target = frame(0).locator('h1').first();

        for (const line of ['border', 'outline']) {
            await page.getByRole('button', { name: 'Add ' + line, exact: true }).click();
            const label = line === 'border' ? 'Border width' : 'Outline width';
            const field = page.locator('aside.right').getByLabel(label, { exact: true });

            // A line with a style and without a width has 3 pixels.
            for (const width of ['5', '3']) {
                await field.fill(width);
                await field.press('Enter');
                const style = await target.elementHandle();
                await page.waitForTimeout(250);
                assert.match(
                    (await style!.getAttribute('style')) ?? '',
                    new RegExp(`${line}(?:-width)?: [^;]*\\b${width}px`),
                );
            }
        }
    });

    for (const place of ['page', 'opened component']) {
        test(`${framework} has no change after each style of a ${place} goes back`, async (t) => {
            const { page, frame } = await workspace(t, framework === 'React', 'scope');
            const rows = page.locator('.layer-tree .tree-line');
            const inspector = page.locator('aside.right');
            const review = page.getByRole('button', { name: /^Review \d+$/ });
            const [layer, element] = place === 'page' ? ['h1', 'h1'] : ['button', 'main button'];

            if (place !== 'page') {
                await rows.filter({ hasText: 'Info' }).first().dblclick();
                await page.locator('.component-path').getByText('Done').waitFor();
            }

            await rows.filter({ hasText: layer }).first().click();
            const target = frame(0).locator(element).first();

            async function style(): Promise<string> {
                return (await target.getAttribute('style')) ?? '';
            }

            const before = await style();

            async function press(name: string): Promise<void> {
                await page.getByRole('button', { name, exact: true }).first().click();
            }

            // The page follows the design after a short time.
            async function follows(isReady: (value: string) => boolean): Promise<void> {
                for (let tries = 0; tries < 40 && ! isReady(await style()); tries++) {
                    await page.waitForTimeout(50);
                }
            }

            async function unchanged(step: string): Promise<void> {
                await follows((value) => value === before);
                assert.equal(await style(), before, step);
                await review.first().waitFor({ state: 'detached' });
            }

            for (const [on, off] of [
                ['Hide layer', 'Show layer'],
                ['Add shadow', 'Remove shadow'],
                ['Add border', 'Remove border'],
                ['Add fill', 'Remove fill'],
            ]) {
                const add = page.getByRole('button', { name: on, exact: true });

                if (! (await add.count())) {
                    // A button has a fill and a border from the browser.
                    assert.match(on, /fill|border/);
                    continue;
                }

                await press(on);
                await review.first().waitFor();
                await press(off);
                await unchanged(off);
            }

            for (const [name, value] of [
                ['Opacity', '40'],
                ['Radius', '9'],
                ['Text color', '#336699'],
            ]) {
                const field = inspector.getByLabel(name, { exact: true }).first();
                const old = await field.inputValue();
                const shown = await style();
                await field.fill(value);
                await field.press('Enter');
                await review.first().waitFor();

                // The answer of the page replaces the text of the color field.
                await follows((next) => next !== shown);
                await page.waitForTimeout(150);
                await field.fill(old);
                await field.press('Enter');
                await unchanged(name);
            }

            // The styles of a layer are not a change for the same layer, also before the page
            // answers the last edit.
            const color = inspector.getByLabel('Text color', { exact: true }).first();
            const old = await color.inputValue();
            const shown = await style();
            await color.fill('#336699');
            await color.press('Enter');
            await follows((next) => next !== shown);
            await page.waitForTimeout(150);
            await color.fill(old);
            await color.press('Enter');
            await page.keyboard.press('ControlOrMeta+Alt+KeyC');
            await page.waitForTimeout(300);
            await page.keyboard.press('ControlOrMeta+Alt+KeyV');
            await page.waitForTimeout(300);
            await unchanged('Paste style');
        });
    }
}

test('a component without known props says that the code sets them', async (t) => {
    const { page } = await workspace(t, true, 'untyped');
    await page.locator('.layer-tree .tree-line').filter({ hasText: 'Blue' }).click();
    await page
        .locator('aside.right')
        .getByText('The code sets the props of this component.', { exact: true })
        .waitFor();
});

test('a shared Tailwind preview keeps the inline gap and selection through cancellation', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'scope');
    const rows = page.locator('.layer-tree button.item');
    await rows.filter({ hasText: 'Info' }).last().dblclick();
    const root = rows.filter({ hasText: 'button' }).first();
    await root.click();
    const gap = page.locator('aside.right input[aria-label="Gap"]');
    await gap.fill('18');
    await gap.press('Enter');
    const styled = frame(0).locator('button[style*="18px"]');
    await styled.nth(1).waitFor();

    await button('Component actions').click();
    await page.getByRole('menuitem', { name: 'Edit Tailwind classes' }).click();
    const radius = page.getByLabel('Tailwind Radius', { exact: true });
    await radius.click();
    await radius.locator('option[value="rounded-4xl"]').hover();
    // Each use of the component shows the new class at once, without a build.
    await frame(0).locator('button[style*="18px"][style*="border-radius"]').nth(1).waitFor();
    await page.keyboard.press('Escape');
    await frame(0).locator('button[style*="18px"]:not([style*="radius"])').nth(1).waitFor();
    assert.equal(await root.getAttribute('aria-current'), 'true');
});
