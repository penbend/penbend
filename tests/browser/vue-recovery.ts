import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname } from 'node:path';

import { boxOf } from '../support/browser.ts';
import { addBoard, openProjectMenu, projectAction, scenario } from '../support/vueStudio.ts';

import type { Locator } from 'playwright-core';

interface Failure {
    status: number;
    stdout: Buffer;
    stderr: Buffer;
}

// The process of an interrupted write ends with this code on purpose.
function stopped(error: unknown): boolean {
    const { status, stderr } = error as Failure;

    if (status !== 79) {
        console.log(stderr.toString().slice(-440));
    }

    return status === 79;
}

scenario('recover an interrupted creation', async (context) => {
    const { page, btn, snap, dialog, root, config, request } = context;

    const design = {
        component: 'src/components/EventNote.vue',
        title: 'Closing night',
        description: 'Welcome',
        accent: '#194e4e',
    };
    const catalog = await request({ action: 'index' });
    const review = await request({ id: catalog.id, action: 'plan', design });
    const job = `import {createFiles} from 'penbend/server/newFiles.ts';import {viteProject} from 'penbend/frameworks/shared/vite.ts';const project=await viteProject(${JSON.stringify(root)});process.chdir(project.root);await createFiles(project,${JSON.stringify(design)},'${review.fingerprint}',()=>true,async()=>process.exit(79),${JSON.stringify(dirname(config))})`;
    assert.throws(
        () => execFileSync(process.execPath, ['--input-type=module', '-e', job], { stdio: 'pipe' }),
        stopped,
    );
    await projectAction(page, 'New Vue component');
    await dialog.getByText('Created', { exact: true }).waitFor();
    await snap('recover');
    await btn('Finish creation').click();
    await dialog.waitFor({ state: 'hidden' });

    for (const file of review.files) {
        assert.equal(fs.readFileSync(root + '/' + file.path, 'utf8'), file.code);
    }

    assert.equal((await request({ action: 'index' })).pending, undefined);
});

scenario('download the original and restore an interrupted update', async (context) => {
    const { page, btn, shot, initial, board, root, config, request } = context;

    const { id } = await request({ action: 'index' });
    const first = 'src/components/Board.vue';
    const second = 'src/components/SessionCard.vue';
    const files = [];

    for (const path of [first, second]) {
        const preview = await request({ action: 'preview', id, path });
        files.push({
            path,
            version: preview.version,
            edits: { [preview.entry.elements[0].id]: { 'border-radius': '52px' } },
        });
    }

    const review = await request({ action: 'changes', id, files });
    const job = `import {applyChanges} from 'penbend/server/changeRecovery.ts';import {viteProject} from 'penbend/frameworks/shared/vite.ts';const project=await viteProject(${JSON.stringify(root)});process.chdir(project.root);await applyChanges(project,${JSON.stringify(files)},'${review.fingerprint}',()=>true,${JSON.stringify(dirname(config))},async()=>process.exit(79))`;
    assert.throws(
        () => execFileSync(process.execPath, ['--input-type=module', '-e', job], { stdio: 'pipe' }),
        stopped,
    );
    assert.match(fs.readFileSync(board, 'utf8'), /52px/);
    await projectAction(page, 'Project library');
    await btn('Local Vite').click();
    await page.getByRole('button', { name: 'Recover file updates', exact: true }).last().click();
    const dialog = page.locator('dialog.update-recovery');
    await dialog.getByText('Updated', { exact: true }).waitFor();
    await shot('restore', await boxOf(dialog));
    const dl = page.waitForEvent('download');
    await btn('Original').click();
    assert.equal(fs.readFileSync(await (await dl).path(), 'utf8'), initial);
    await btn('Restore originals').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal((await request({ action: 'index' })).interrupted, undefined);
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
});

scenario(
    'save a conflict across reload and remove its browser copy',
    async (context) => {
        const { page, btn, shot, initial, board } = context;
        // The person confirms before the editor sees the change of the file. Stop its questions at
        // the start, because one that is under way can still see the change.
        await page.route('**/vite-status', (route) => route.abort());
        await addBoard(page);
        await page.locator('.text-hit').first().waitFor();
        const title = 'Type in motion';
        const panels = page.locator('aside.left .item').filter({ hasText: 'SessionCard' });

        function away(): Promise<void> {
            return page.mouse.move(302, 32);
        }

        await btn('Theme').click();
        await btn('--color-lagoon').click();
        const color = page.getByLabel('--color-lagoon hex', { exact: true });
        await color.fill('#16534d');
        await color.press('Enter');
        await btn('Design').click();
        await btn('All sizes').click();

        function get(i: number, text: string): Locator {
            return page.frameLocator('.world iframe').nth(i).getByText(text, { exact: true });
        }

        async function all(text: string): Promise<void> {
            for (let i = 0; i < 3; i++) {
                await get(i, text).first().waitFor();
            }
        }

        await all(title);

        for (let i = 0; i < 3; i++) {
            assert.equal(
                await page
                    .frameLocator('.world iframe')
                    .nth(i)
                    .locator('html')
                    .evaluate((n) => n.clientWidth),
                [1440, 768, 390][i],
            );
        }

        await away();
        await shot('links');
        await btn('390').click();
        await panels.first().click();
        const field = page
            .locator('.right label.prop')
            .filter({ hasText: 'title' })
            .locator('input')
            .first();

        async function edit(value: string): Promise<void> {
            await field.fill(value);
            await field.blur();
        }

        await edit('Shape lab');
        await all('Shape lab');
        assert.equal(await page.locator('.linked-outline').count(), 2);
        await away();
        await shot('linked-edit');
        const host = page
            .locator('.right label.prop')
            .filter({ hasText: 'host' })
            .locator('input')
            .first();
        await host.fill('Sam Chen');
        await host.blur();
        await all('Sam Chen');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review(?: \d+)?$/ })
            .click();
        const review = page.locator('dialog.project-changes');
        const result = review.frameLocator('iframe');
        await result.getByText('Sam Chen').waitFor();
        await result.getByText('Shape lab').waitFor();
        await review.locator('label').filter({ hasText: 'host' }).getByRole('checkbox').uncheck();
        await result.getByText('Lou Martin').waitFor();
        await result.getByText('Shape lab').waitFor();
        const submit = btn('Apply 1 change to Board.vue');
        await submit.click();
        await btn('Confirm update').waitFor();
        assert.equal(fs.readFileSync(board, 'utf8'), initial);
        await away();
        const teamEdit = initial.replace(
            '<SessionCard :afternoon="false" />',
            '<SessionCard :afternoon="false" title="Team edit" />',
        );
        fs.writeFileSync(board, teamEdit);
        await btn('Confirm update').click();
        const conflict = page.locator('dialog.review');
        const compare = conflict.locator('.versions pre');
        await compare.nth(2).waitFor();
        assert.match(await compare.nth(1).innerText(), /Team edit/);
        assert.match(await compare.nth(2).innerText(), /Shape lab/);
        assert.doesNotMatch(await compare.nth(2).innerText(), /Sam Chen/);
        assert.equal(fs.readFileSync(board, 'utf8'), teamEdit);
        assert.equal(await submit.count(), 0);
        const r = await boxOf(conflict);
        await shot('recovery', r);
        await shot('recovery-detail', {
            x: r.x + 6,
            y: r.y + 68,
            width: r.width - 12,
            height: r.height - 76,
        });

        for (const name of ['Download proposal', 'Download full draft']) {
            const download = page.waitForEvent('download');
            await btn(name).click();
            const item = await download;
            const text = fs.readFileSync(await item.path(), 'utf8');
            assert.equal(text.includes('Sam Chen'), name === 'Download full draft');
            assert.ok(text.includes('Shape lab'));
            assert.ok(! text.includes('Team edit'));
        }

        await btn('Save conflict in browser').click();
        await conflict.getByText('Saved in this browser', { exact: false }).first().waitFor();
        await btn('Close').click();
        await all('Sam Chen');
        await all('Shape lab');
        await page.reload();
        await projectAction(page, 'Saved conflicts');
        const archive = page.locator('dialog.archive');
        await archive.locator('pre').nth(2).waitFor();
        await shot('archive', await boxOf(archive));

        for (const [name, source] of [
            ['Download base', initial],
            ['Download disk copy', teamEdit],
        ]) {
            const dl = page.waitForEvent('download');
            await btn(name).click();
            const file = await dl;
            assert.equal(fs.readFileSync(await file.path(), 'utf8'), source);
        }

        assert.match(await archive.locator('.versions pre').nth(2).innerText(), /Shape lab/);
        await btn('Remove saved copy').click();
        await btn('Keep copy').click();
        await btn('Remove saved copy').click();
        await btn('Confirm removal').click();
        await archive.waitFor({ state: 'hidden' });
        await page.reload();
        const menu = await openProjectMenu(page);
        await menu.getByRole('menuitem', { name: 'New Vue component' }).waitFor();
        assert.equal(await menu.getByRole('menuitem', { name: /Saved conflicts/ }).count(), 0);
        assert.equal(fs.readFileSync(board, 'utf8'), teamEdit);
    },
    { width: 1980 },
);
