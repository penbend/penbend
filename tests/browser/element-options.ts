import assert from 'node:assert/strict';
import test from 'node:test';

import { type Locator, type Request } from 'playwright-core';

import { boxOf, createGate } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

for (const last of ['rounded-lg', 'rounded-4xl']) {
    test(
        'a shared Tailwind change to ' + last + ' keeps its tool open while the project builds',
        async (t) => {
            const { page, frame, button } = await workspace(t, false, 'scope');
            const rows = page.locator('.layer-tree button.item');
            await rows.filter({ hasText: 'Info' }).last().dblclick();
            await rows.filter({ hasText: 'button' }).first().click();
            await button('Component actions').click();
            await page.getByRole('menuitem', { name: 'Edit Tailwind classes' }).click();
            const radius = page.getByLabel('Tailwind Radius', { exact: true });
            await radius.waitFor();
            const opened = await radius.elementHandle();

            // The preview of the first change starts while the project still builds the second change.
            async function hold(
                url: RegExp,
                matches: (request: Request) => boolean = () => true,
            ): Promise<() => void> {
                const gate = createGate();
                await page.route(url, async (route) => {
                    if (matches(route.request())) {
                        await gate.opened;
                    }

                    await route.fallback();
                });

                return gate.open;
            }

            const startPreview = await hold(/penbend-frame/);
            await radius.selectOption('rounded-4xl');
            await page.locator('.world iframe').nth(1).waitFor({ state: 'attached' });
            const finishBuild = await hold(/vite/, (request) => request.method() === 'POST');
            await radius.selectOption('rounded-lg');
            startPreview();
            await frame(0).locator('button.rounded-4xl').first().waitFor();
            await page.waitForFunction(
                () => document.querySelectorAll('.world iframe').length === 1,
            );
            await radius.selectOption(last);
            finishBuild();
            await frame(0)
                .locator('button.' + last)
                .first()
                .waitFor();
            const size = last === 'rounded-lg' ? '8px' : '32px';
            await page.locator('aside.right').getByText(size, { exact: true }).first().waitFor();
            assert.equal(await opened.evaluate((element) => element.isConnected), true);
        },
    );
}

for (const react of [false, true]) {
    test(
        (react ? 'React' : 'Vue') + ' keeps the options in place while hovering previews one',
        async (t) => {
            const { page, frame } = await workspace(t, react, 'scope');
            const rows = page.locator('.layer-tree button.item');
            await rows.filter({ hasText: 'Info' }).last().dblclick();
            await rows.filter({ hasText: 'button' }).first().click();
            const align = page.getByLabel('Align items', { exact: true });
            await align
                .locator('option:checked')
                .filter({ hasText: 'normal' })
                .waitFor({ state: 'attached' });
            await align.click();
            const center = align.locator('option[value="center"]');
            const place = await boxOf(center);

            async function applied(value: string): Promise<void> {
                return frame(0)
                    .locator('button')
                    .first()
                    .evaluate(
                        (element, value) =>
                            new Promise<void>((done) => {
                                function check(): void {
                                    if (getComputedStyle(element).alignItems === value) {
                                        done();
                                    } else {
                                        setTimeout(check, 20);
                                    }
                                }

                                check();
                            }),
                        value,
                    );
            }

            await center.hover();
            await applied('center');
            await page.waitForTimeout(300);
            assert.deepEqual(await boxOf(center), place);
            await page.keyboard.press('Escape');
            await applied('normal');
            await align.selectOption('center');
            await applied('center');
            await align
                .locator('option:checked')
                .filter({ hasText: 'Center' })
                .waitFor({ state: 'attached' });
        },
    );
}

test('a chosen option fits on one line beside its reset button', async (t) => {
    const { page } = await workspace(t, false, 'scope');
    const rows = page.locator('.layer-tree button.item');
    await rows.filter({ hasText: 'Info' }).last().dblclick();
    await rows.filter({ hasText: 'button' }).first().click();
    const justify = page.getByLabel('Justify', { exact: true });
    await justify.selectOption('space-between');
    await page.getByRole('button', { name: 'Reset Justify', exact: true }).waitFor();
    const cut = await justify.evaluate((element: HTMLSelectElement) => {
        const style = getComputedStyle(element);
        const text = document.createElement('canvas').getContext('2d')!;
        text.font = style.font;
        const room =
            element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

        return [...element.options]
            .map((option) => option.text.trim())
            .filter((name) => text.measureText(name).width > room);
    });
    assert.deepEqual(cut, []);
    const lines = await justify.evaluate((element: HTMLSelectElement) => {
        element.selectedOptions[0].textContent = 'An option with a very long name';

        return element.scrollHeight / element.clientHeight;
    });
    assert.equal(lines, 1);
});

test('the border fields describe the sides that have a border', async (t) => {
    const { page, frame } = await workspace(t, false, 'border');

    function row(name: string | RegExp): Locator {
        return page.locator('.layer-tree').getByRole('button', { name });
    }

    const color = page.getByLabel('Border color', { exact: true });
    await row(/^p short/).click();
    await color.waitFor();
    assert.equal(await color.inputValue(), '#336699');
    assert.equal(await page.getByLabel('Border side', { exact: true }).inputValue(), 'bottom');
    await page.getByRole('button', { name: 'Border style', exact: true }).click();
    assert.equal(await page.getByRole('menuitemradio', { checked: true }).innerText(), 'Solid');
    await page.keyboard.press('Escape');
    await color.fill('#ff8800');
    await page.keyboard.press('Enter');
    await frame(0).locator('p[style*="255, 136, 0"]').waitFor();
    assert.equal(
        await frame(0)
            .locator('p')
            .evaluate((element) => getComputedStyle(element).borderWidth),
        '0px 0px 1px',
    );
    await row(/^i long/).click();
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('[aria-label="Border color"]')?.value ===
            'Mixed',
    );
});

for (const react of [false, true]) {
    test(
        (react ? 'React' : 'Vue') + ' lists the elements that the page shows at the current width',
        async (t) => {
            const { page, frame } = await workspace(t, react, 'unseen');
            const rows = page.locator('.layer-tree .tree-line');

            function row(name: string | RegExp): Locator {
                return page.locator('.layer-tree').getByRole('button', { name });
            }

            function names(): Promise<string[]> {
                return rows.evaluateAll((lines: HTMLElement[]) =>
                    lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
                );
            }

            // The wrapper of the buttons and the spacer are a part of the layout. The hidden menu is not.
            const header = [
                'Message',
                'main',
                'header',
                'b short',
                'spacer',
                'div',
                'button Import',
                'button Create',
            ];
            await row(/^em/).waitFor();
            assert.deepEqual(await names(), [...header, 'em Small']);
            assert.equal(await page.locator('.layer-tree .tree-line.muted').count(), 0);

            await row(/^Message/).click();
            await page.getByRole('button', { name: 'Desktop', exact: true }).click();
            await row(/^strong/).waitFor();
            assert.deepEqual(await names(), [...header, 'strong Large']);
            await page.getByRole('button', { name: 'Mobile', exact: true }).click();
            await row(/^em/).waitFor();
            assert.deepEqual(await names(), [...header, 'em Small']);

            // An empty flexible element has a width, so the canvas can point at it.
            await row(/^spacer/).click();
            await page.locator('.selection > span').filter({ hasText: 'spacer' }).waitFor();
            await page.getByLabel('Width', { exact: true }).first().waitFor();

            // A click on the canvas still passes a wrapper that has no box.
            await row(/^header/).click();
            await frame(0).getByText('Import').waitFor();
            await page
                .locator('.world [data-site-name="button"]')
                .first()
                .dblclick({ position: { x: 4, y: 4 } });
            await row(/^button Import/)
                .and(page.locator('[aria-current=true]'))
                .waitFor();
        },
    );
}

test('layer diamonds identify components that open on double-click', async (t) => {
    const { page } = await workspace(t, false, 'layers');

    function row(name: string): Locator {
        return page.locator('.layer-tree button.item').filter({ hasText: name });
    }

    const path = page.locator('.component-path');
    await row('Info').locator('svg.pink').waitFor();
    assert.match(
        (await row('Info').getAttribute('data-tooltip')) ?? '',
        /Double-click to edit component/,
    );

    for (const [name, icon] of [
        ['Glyph', 'spline'],
        ['Query', 'text-cursor-input'],
    ]) {
        const control = row(name);
        await control.locator('svg.lucide-' + icon).waitFor();
        await control.dblclick();
        assert.equal(await control.getAttribute('aria-current'), 'true');
        assert.equal(await path.count(), 0);
        assert.equal(await page.locator('.trail .lucide-diamond').count(), 0);
    }

    await row('Info').dblclick();
    await path.getByText('Done', { exact: true }).waitFor();
});
