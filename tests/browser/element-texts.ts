import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { type Locator } from 'playwright-core';

import { boxOf } from '../support/browser.ts';
import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(
        framework + ' double-click edits a computed heading in the code, with undo and reset',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'heading',
            );
            const preview = frame(0);
            const heading = preview.locator('h1');
            const hit = page.locator('.world .site[data-site-name="h1"] .text-hit').first();
            const editor = heading.getByRole('textbox', { name: /^Edit Text · Message/ });
            const original = preview.getByRole('heading', { name: 'All files', exact: true });
            const changed = preview.getByRole('heading', { name: 'My files', exact: true });
            await page.locator('.layer-tree').getByText('h1', { exact: true }).first().click();
            await original.waitFor();
            await hit.hover();
            assert.equal(await page.locator('.vue-spacing .fit, .quick-type').count(), 0);
            await page.getByRole('button', { name: 'Font', exact: true }).waitFor();
            await hit.dblclick();
            await editor.fill('Discard me');
            await page.keyboard.press('Escape');
            await original.waitFor();
            await hit.dblclick();
            await editor.fill('My files');
            await page.keyboard.press('Enter');
            await changed.waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await original.waitFor();
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await changed.waitFor();
            await shot('heading');
            await button('Reset text').click();
            await original.waitFor();
            assert.equal(await page.getByText('Not saved to code').count(), 0);
            assert.equal(await fs.readFile(source, 'utf8'), base);
        },
    );

    test(
        framework +
            ' texts beside an icon have their own rows, and a translation saves to its file',
        async (t) => {
            const { page, frame, source, shot } = await workspace(
                t,
                framework === 'React',
                'texts',
            );
            const tree = page.locator('.layer-tree');
            const preview = frame(0);

            function row(name: string): Locator {
                return tree.getByRole('button', { name, exact: true });
            }

            function names(): Promise<string[]> {
                return tree
                    .locator('.tree-line')
                    .evaluateAll((rows: HTMLElement[]) =>
                        rows.map((item) => item.innerText.trim().split('\n')[0]),
                    );
            }

            async function type(value: string): Promise<void> {
                await preview.getByRole('textbox').fill(value);
                await page.keyboard.press('Enter');
            }

            await row('Hello').waitFor();
            const rows = await names();
            const button = rows.findIndex((name) => name.startsWith('button'));
            assert.match(rows[button + 1], /^svg/);
            assert.deepEqual(rows.slice(button + 2, button + 4), ['Hello', 'Ann']);

            // The space beside a short text belongs to it too.
            await tree.getByRole('button', { name: /^i short/ }).click();
            const short = await boxOf(page.locator('.world .site[data-site-name="i"]'));
            await page.mouse.dblclick(short.x + short.width - 4, short.y + short.height / 2);
            await type('brief');
            await preview.getByText('brief', { exact: true }).waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await preview.getByText('short', { exact: true }).waitFor();

            // A layer with one text has no row for it, so its own row starts the edit.
            await tree.getByRole('button', { name: /^i short/ }).dblclick();
            await type('brief');
            await preview.getByText('brief', { exact: true }).waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await preview.getByText('short', { exact: true }).waitFor();

            await row('Hello').dblclick();
            await type('Hi');
            await preview.getByRole('button', { name: 'Hi Ann', exact: true }).waitFor();
            await page.locator('.world .site[data-site-name="h1"]').click();
            await page.locator('.world .site[data-site-name="h1"] .text-hit').dblclick();
            await type('Good day');
            await preview.getByRole('heading', { name: 'Good day' }).waitFor();

            const total = page.locator('.world .site[data-site-name="p"] .text-hit').first();
            await tree.getByRole('button', { name: /^p/ }).first().click();
            await total.dblclick();
            await type('Many');
            await preview.getByText('Many visits', { exact: true }).waitFor();
            await page
                .getByText('Not saved to code. This text comes from data or a calculation.')
                .first()
                .waitFor();
            await shot('texts');

            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.getByRole('dialog', { name: 'Project changes' });
            await dialog
                .getByRole('group')
                .filter({ hasText: 'Not saved to code' })
                .getByText('Many')
                .waitFor();
            await dialog.getByRole('button', { name: 'en.json' }).click();
            await dialog.getByText('+{ "page": { "title": "Good day" } }').waitFor();
            await dialog.getByRole('button', { name: /^Message\./ }).click();
            await shot('texts-review');
            const hello = dialog.getByRole('checkbox', { name: /button/ });
            await hello.uncheck();
            await dialog.getByRole('button', { name: 'Apply 1 change to en.json' }).waitFor();
            await hello.check();
            await dialog.getByRole('button', { name: 'Apply 2 changes to 2 files' }).click();
            await dialog
                .getByRole('button', { name: /^Apply|^Write|^Confirm/ })
                .last()
                .click();
            await dialog.waitFor({ state: 'detached' });
            assert.match(await fs.readFile(source, 'utf8'), /\/>Hi \{/);
            assert.match(
                await fs.readFile(join(source, '../../locales/en.json'), 'utf8'),
                /Good day/,
            );
            await preview.getByRole('heading', { name: 'Good day' }).waitFor();
            await preview.getByRole('button', { name: 'Hi Ann', exact: true }).waitFor();

            // A text of the design survives the save and a change of the file on disk.
            await preview.getByText('Many visits', { exact: true }).waitFor();
            const code = await fs.readFile(source, 'utf8');
            await fs.writeFile(source, code.replace('short', 'small'));
            await preview.getByText('small', { exact: true }).waitFor();
            await preview.getByText('Many visits', { exact: true }).waitFor();
        },
    );

    test(framework + ' edits a text of a shared component in every use', async (t) => {
        const { page, frame, source, base, shot } = await workspace(
            t,
            framework === 'React',
            'shared-texts',
        );
        const tree = page.locator('.layer-tree');
        const buttons = frame(0).locator('main button');
        await tree.getByText('Info', { exact: true }).first().dblclick();
        const text = page.locator('.world .site[data-site-name="button"] .text-hit');
        await tree.getByText('button', { exact: true }).click();
        await text.dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        await page.keyboard.press('Enter');
        await buttons.filter({ hasText: 'Close' }).nth(1).waitFor();
        assert.deepEqual(await buttons.allTextContents(), ['Close3', 'Close3']);
        await shot('shared-text');
        await tree.getByText('b', { exact: true }).click();
        await page.locator('.world .site[data-site-name="b"] .text-hit').dblclick();
        await page
            .getByText('Not saved to code. This text comes from data or a calculation.')
            .first()
            .waitFor();
        assert.equal(await frame(0).getByRole('textbox').count(), 0);
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });

    test(framework + ' lists the components inside an opened component', async (t) => {
        const { page, frame, source, base } = await workspace(t, framework === 'React', 'nested');
        const rows = page.locator('.layer-tree .tree-line');

        function names(): Promise<string[]> {
            return rows.evaluateAll((lines: HTMLElement[]) =>
                lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
            );
        }

        await rows.filter({ hasText: 'Info' }).first().dblclick();
        await rows.filter({ hasText: 'h3' }).waitFor();
        await rows.filter({ hasText: 'Pair' }).waitFor();
        assert.deepEqual(
            (await names()).map((name) => name.split(' ')[0]),
            ['Info', 'article', 'h3', 'Badge', 'u', 'u', 'Tip', 'Badge', 'Pair'],
        );

        await rows.filter({ hasText: 'Badge' }).last().click();
        const box = await boxOf(page.locator('.selection'));
        const badge = await boxOf(frame(0).getByText('Two').first());
        assert.ok(Math.abs(box.x - badge.x) < 2 && Math.abs(box.width - badge.width) < 2);

        const inspector = page.locator('aside.right');
        const label = inspector.getByRole('textbox', { name: 'label', exact: true });
        assert.equal(await label.inputValue(), 'Two');
        assert.equal(
            await inspector.getByRole('textbox', { name: 'tone', exact: true }).inputValue(),
            'calm',
        );
        await label.fill('Changed');
        await label.press('Enter');
        await frame(0).getByText('Changed').nth(1).waitFor();
        assert.deepEqual(await frame(0).locator('b').allTextContents(), [
            'One',
            'Changed',
            'One',
            'Changed',
        ]);
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });
}
