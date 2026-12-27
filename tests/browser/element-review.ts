import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import { workspace } from '../support/workspace.ts';

for (const framework of ['Vue', 'React']) {
    test(framework + ' previews and applies only a nested literal at its usage', async (t) => {
        const { page, frame, button, source, base, shot } = await workspace(
            t,
            framework === 'React',
            'usage',
        );
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().click();
        const inspector = page.locator('aside.right');
        await inspector.locator('summary').filter({ hasText: 'options' }).click();
        const title = inspector.getByRole('textbox', { name: 'title', exact: true });
        assert.equal(await title.inputValue(), 'First');
        await title.fill('Header');
        await title.press('Tab');
        await frame(0)
            .getByText(/Header Studio/)
            .waitFor();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review \d+$/ })
            .click();
        const dialog = page.locator('dialog.project-changes');
        await dialog
            .frameLocator('iframe')
            .locator('#preview')
            .getByText(/Header Studio/)
            .waitFor();
        assert.equal(await fs.readFile(source, 'utf8'), base);
        await shot('caller');
        await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
        await button('Confirm update').click();
        await dialog.waitFor({ state: 'detached' });
        const saved = await fs.readFile(source, 'utf8');
        assert.equal(saved, base.replace('First', 'Header'));
    });

    test(framework + ' invalidates partial review when its source changes', async (t) => {
        const { page, button, source, base } = await workspace(t, framework === 'React', true);
        const dialog = page.locator('dialog.project-changes');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review \d+$/ })
            .click();
        await dialog.getByRole('checkbox').first().uncheck();
        await dialog.frameLocator('iframe').locator('#preview').getByText(/short/).waitFor();
        const external = base.replace('First', 'New title');
        await fs.writeFile(source, external);
        await dialog.getByText(/Close this review and review the full draft/).waitFor();
        assert.equal(await dialog.getByRole('button', { name: /Apply 1 change/ }).count(), 0);
        await button('Close project changes').click();
        assert.equal(await fs.readFile(source, 'utf8'), external);
    });

    test(
        framework + ' applies only a selected component insertion and retains the linked move',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                true,
            );
            const dialog = page.locator('dialog.project-changes');

            async function chooseInsertion(): Promise<void> {
                await page
                    .locator('aside.right header')
                    .getByRole('button', { name: /^Review \d+$/ })
                    .click();
                await dialog.getByRole('checkbox').first().uncheck();
                const preview = dialog.frameLocator('iframe').locator('#preview');
                await preview.getByText(/short/).waitFor();
                assert.deepEqual(await preview.locator('main p').allTextContents(), [
                    'First',
                    'Second',
                ]);
                await button('Show patch').click();
                await dialog.locator('pre .add').filter({ hasText: 'Info' }).first().waitFor();
            }

            await chooseInsertion();
            await shot('operations');
            await button('Close project changes').click();
            assert.equal(await fs.readFile(source, 'utf8'), base);
            await chooseInsertion();
            await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            assert.match(await fs.readFile(source, 'utf8'), /First.*Second.*<Info/s);

            for (const index of [0, 1, 2]) {
                await frame(index).getByText(/short/).waitFor();
                assert.deepEqual(await frame(index).locator('main p').allTextContents(), [
                    'Second',
                    'First',
                ]);
            }

            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            await dialog.getByRole('checkbox').first().waitFor();
            assert.equal(await dialog.getByRole('checkbox').count(), 1);
        },
    );
}
