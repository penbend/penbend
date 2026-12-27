import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { boxOf } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

test('a wrapper shows the values that it passes on, and its component opens with its layers', async (t) => {
    const { page, frame, source, base, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    const inspector = page.locator('aside.right');
    await rows.filter({ hasText: 'Info' }).click();
    await inspector.getByText('Set by Message', { exact: true }).waitFor();
    const list = inspector.locator('.controlled');
    assert.deepEqual(await list.locator('dt').allInnerTexts(), [
        'label',
        'hint',
        'modelValue',
        'size',
    ]);
    // The wrapper sets no size, so the component uses its own default.
    assert.deepEqual(await list.locator('dd').allInnerTexts(), [
        'short',
        'Not set',
        'Penbend',
        'md',
    ]);
    assert.equal(await inspector.getByRole('textbox').count(), 0);
    await shot('wrapper');

    await rows.filter({ hasText: 'Info' }).dblclick();
    await page.locator('.component-path').getByText('Done', { exact: true }).waitFor();
    await rows.filter({ hasText: 'Badge' }).waitFor();
    assert.deepEqual(
        await rows.evaluateAll((lines: HTMLElement[]) =>
            lines.map((line) => line.innerText.trim().split(/\s+/)[0]),
        ),
        ['Info', 'Frame', 'section', 'Query', 'Badge'],
    );
    await shot('wrapper-opened');

    // The frame has its own file, so it shows its props here and its styles after it opens.
    const wrapper = rows.filter({ hasText: 'Frame' });
    await wrapper.locator('svg.pink').waitFor();
    await wrapper.click();
    await inspector.getByText('Set by Info', { exact: true }).waitFor();
    assert.deepEqual(await list.locator('dd').allInnerTexts(), ['short']);
    assert.equal(await inspector.getByLabel('Text color', { exact: true }).count(), 0);
    assert.equal(await inspector.getByLabel('Radius', { exact: true }).count(), 0);

    await rows.filter({ hasText: 'Query' }).click();
    const box = await boxOf(page.locator('.selection'));
    const input = await boxOf(frame(0).locator('input'));
    assert.ok(Math.abs(box.x - input.x) < 2 && Math.abs(box.width - input.width) < 2);

    await rows.filter({ hasText: 'Badge' }).click();
    const name = inspector.getByRole('textbox', { name: 'name', exact: true });
    await name.fill('Hide');
    await name.press('Enter');
    await frame(0).getByText('Hide').waitFor();
    assert.equal(await frame(0).locator('input').inputValue(), 'Penbend');
    assert.equal(await fs.readFile(source, 'utf8'), base);
});

test('a component opens in place inside another one, and its styles show at once', async (t) => {
    const { page, frame, definition, source, base, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    const path = page.locator('.component-path');
    const inspector = page.locator('aside.right');
    const builds: string[] = [];
    page.on('request', (request) => {
        const body = request.postData() ?? '';

        if (body.includes('"shared":[{')) {
            builds.push(body);
        }
    });

    async function change(layer: string, name: string, value: string): Promise<void> {
        await rows.filter({ hasText: layer }).click();
        const field = inspector.getByLabel(name, { exact: true }).first();
        await field.fill(value);
        await field.press('Enter');
    }

    const label = frame(0).locator('label');
    const before = await boxOf(label);
    await rows.filter({ hasText: 'Info' }).dblclick();
    await change('Query', 'Radius', '23');
    await frame(0).locator('input[style*="23px"]').waitFor();

    await rows.filter({ hasText: 'Frame' }).dblclick();
    await path.getByText('Frame').waitFor();
    await rows.filter({ hasText: 'label' }).waitFor();
    assert.deepEqual(await boxOf(label), before);
    assert.equal(await frame(0).locator('input').inputValue(), 'Penbend');
    await rows.filter({ hasText: 'label' }).click();
    const box = await boxOf(page.locator('.selection'));
    assert.ok(Math.abs(box.x - before.x) < 2 && Math.abs(box.y - before.y) < 2);
    await change('label', 'Text color', '#ff8800');
    await frame(0).locator('label[style*="rgb(255, 136, 0)"]').waitFor();
    await frame(0).locator('input[style*="23px"]').waitFor();
    assert.deepEqual(builds, []);
    await shot('wrapper-inside');

    await path.getByText('Info').click();
    await path.getByText('Message').waitFor();
    assert.equal(
        await rows.filter({ hasText: 'Frame' }).locator('button.item').getAttribute('aria-current'),
        'true',
    );
    await path.getByText('Done', { exact: true }).click();
    await path.waitFor({ state: 'detached' });
    await frame(0).locator('label[style*="rgb(255, 136, 0)"]').waitFor();
    assert.equal(await fs.readFile(source, 'utf8'), base);
    const file = join(dirname(definition), 'Frame.vue');
    assert.doesNotMatch(await fs.readFile(file, 'utf8'), /ff8800/);
});

test('a color stays after a drag in the picker, and a drag back adds no step', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    await button('Edit text color').click();
    const square = await page.locator('.paint-picker:popover-open .spectrum').boundingBox();
    assert.ok(square);
    const { x, y } = square;
    const root = frame(0).locator('section');
    const field = page.locator('aside.right input[aria-label="Text color"]');

    async function drag(from: number, to: number): Promise<void> {
        await page.mouse.move(x + from, y + 40);
        await page.mouse.down();

        for (let step = 1; step <= 4; step++) {
            await page.mouse.move(x + from + ((to - from) * step) / 4, y + 40);
            await page.waitForTimeout(30);
        }

        await page.mouse.up();
        await page.waitForTimeout(200);
    }

    const before = await field.inputValue();
    await drag(40, 150);
    const first = await field.inputValue();
    assert.notEqual(first, before);
    assert.match((await root.getAttribute('style')) ?? '', /color: rgb/);

    await drag(150, 60);
    const second = await field.inputValue();
    assert.notEqual(second, first);

    // This drag ends at the color that is already there.
    await drag(60, 60);
    await button('Undo').click();
    await page.waitForFunction(
        (value) =>
            document.querySelector<HTMLInputElement>('aside.right input[aria-label="Text color"]')
                ?.value === value,
        first,
    );
});

test('a color token stays after a slow click', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    await button('Edit text color').click();
    const picker = page.locator('.paint-picker:popover-open');
    await picker.getByRole('button', { name: 'Tokens', exact: true }).click();
    const name = '--color-black';
    const token = picker.locator(`.token-list [data-tooltip="${name}"]`);
    // Tailwind has this color, and not the project, so only a search finds it.
    await picker.locator('.token-list button').first().waitFor();
    assert.equal(await token.count(), 0);
    await picker.getByRole('searchbox').fill('black');
    await token.hover();
    const root = frame(0).locator(`section[style*="var(${name})"]`);
    await root.waitFor();
    await token.click();
    await picker.waitFor({ state: 'detached' });
    await page.mouse.move(700, 850);
    await page.waitForTimeout(200);
    assert.equal(await root.count(), 1);

    // The page changes the color in steps. The field shows the last one.
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('aside.right input[aria-label="Text color"]')
                ?.value === '#000000',
    );
});

test('a double-click on the canvas opens each component down to its layers', async (t) => {
    const { page, frame } = await workspace(t, false, 'wrapper');
    const path = page.locator('.component-path');
    const { x, y, width, height } = await boxOf(frame(0).locator('label'));

    function open(): Promise<void> {
        return page.mouse.dblclick(x + width / 2, y + height / 2);
    }

    await page.locator('.layer-tree .tree-line').filter({ hasText: 'Info' }).dblclick();
    await path.getByText('Info').waitFor();
    await page.locator('.world .site[data-site-name="Frame"]').waitFor();
    await open();
    await path.getByText('Frame').waitFor();
    await page.locator('.layer-tree .tree-line').filter({ hasText: 'label' }).waitFor();
    await page.locator('.world .site[data-site-name="label"]').waitFor();
    assert.equal(await page.getByText('This text comes from').count(), 0);

    // There is nothing left to open, so now the editor says where to change the text.
    await open();
    await page
        .getByText('This text comes from a prop. Change it where the component is used.')
        .first()
        .waitFor();
});

test('each layer of an opened component has a row or a reason, and one name', async (t) => {
    const { page } = await workspace(t, false, 'imported');
    const rows = page.locator('.layer-tree .tree-line');
    const inspector = page.locator('aside.right');
    const wide = rows.filter({ hasText: 'span' });
    await wide.click();
    await inspector.getByText('span', { exact: true }).first().waitFor();
    assert.equal(await page.locator('.world .site[data-site-name="component"]').count(), 1);
    await wide.hover();
    assert.equal(await rows.filter({ hasText: 'component' }).count(), 0);

    await rows.filter({ hasText: 'Info' }).dblclick();
    await page.locator('.component-path').getByText('Info').waitFor();
    await rows.filter({ hasText: 'Query' }).waitFor();
    await inspector
        .getByText('Query comes from ../controls. Penbend can show it', { exact: false })
        .waitFor();
    await rows.first().click();
    await page.getByRole('button', { name: 'Select root layer', exact: true }).click();
    await inspector.getByText('Query comes from ../controls.', { exact: false }).waitFor();
    await page.locator('.component-path').getByText('Done', { exact: true }).click();

    await rows.filter({ hasText: 'Bare' }).dblclick();
    await page.locator('.component-path').getByText('Bare').waitFor();
    await inspector
        .getByText('This component has no layers that you can edit here.', { exact: false })
        .waitFor();
    assert.equal(
        await page.getByRole('button', { name: 'Select root layer', exact: true }).count(),
        0,
    );
});

test('Review shows a shared component with its values, on the background that it has on the canvas', async (t) => {
    const { page, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'Frame' }).dblclick();
    await rows.filter({ hasText: 'label' }).click();
    const field = page.locator('aside.right').getByLabel('Text color', { exact: true }).first();
    await field.fill('#ff8800');
    await field.press('Enter');
    await page.locator('.component-path').getByText('Done', { exact: true }).click();
    await page
        .getByRole('button', { name: /^Review \d+$/ })
        .last()
        .click();
    const frame = page.locator('dialog .viewport iframe');
    await frame.contentFrame().locator('label').getByText('short').waitFor();
    await shot('review-shared');
    assert.equal(await frame.evaluate((el) => getComputedStyle(el).colorScheme), 'normal');

    function background(el: Element): string {
        return getComputedStyle(el).backgroundColor;
    }

    assert.equal(
        await frame.locator('..').evaluate(background),
        await page.locator('.world iframe').first().evaluate(background),
    );
});

test('Review takes the values of an older draft from the layer that shows the component', async (t) => {
    const { page, shot } = await workspace(t, false, 'draft');
    await page
        .getByRole('button', { name: /^Review \d+$/ })
        .last()
        .click();
    const frame = page.locator('dialog .viewport iframe').contentFrame();
    await frame.locator('section').waitFor();
    await shot('review-draft');
    await frame.locator('label').getByText('short').waitFor();
    assert.equal(await frame.locator('input').inputValue(), 'Penbend');
});

test('the number and the mode of a size have their own space', async (t) => {
    const { page } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    const sizes = page.locator('aside.right .sized.hugging');
    await sizes.first().waitFor();
    const gaps = await sizes.evaluateAll((fields) =>
        fields.map((field) => {
            const mode = field.querySelector('select')!;
            const input = field.querySelector('input')!;
            mode.add(new Option('spacing × 9', 'long', true, true));

            return mode.getBoundingClientRect().left - input.getBoundingClientRect().right;
        }),
    );
    assert.ok(gaps.length > 0 && gaps.every((gap) => gap >= -1), JSON.stringify(gaps));
});
