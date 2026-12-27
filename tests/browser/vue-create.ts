import assert from 'node:assert/strict';
import fs from 'node:fs';

import { boxOf } from '../support/browser.ts';
import {
    openProjectMenu,
    pickFont,
    projectAction,
    scenario,
    type Studio,
} from '../support/vueStudio.ts';

import type { FrameLocator } from 'playwright-core';

scenario(
    'project menu and inspector controls stay with their respective panels',
    async ({ page, btn }) => {
        const trigger = btn('Project menu');
        const menu = page.getByRole('menu', { name: 'Project menu' });
        await trigger.focus();
        await page.keyboard.press('ArrowDown');
        await menu.waitFor();
        assert.equal(await page.locator(':focus').innerText(), 'Back to files');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.locator(':focus').innerText(), 'Project library');
        await page.keyboard.press('Escape');
        await menu.waitFor({ state: 'hidden' });
        assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
        assert.equal(await page.locator('aside.left .project-actions').count(), 0);
        await openProjectMenu(page);
        await page.mouse.click(700, 500);
        await menu.waitFor({ state: 'hidden' });
        const hide = page
            .locator('aside.right header')
            .getByRole('button', { name: 'Collapse inspector' });
        await hide.click();
        const reopen = btn('Open inspector');
        const box = await boxOf(reopen);
        assert.ok(box.x > page.viewportSize()!.width - 65 && box.y < 25);
        await reopen.click();
        await hide.waitFor();
        await page.setViewportSize({ width: 720, height: 790 });
        await reopen.waitFor();
        assert.ok(await page.locator('aside.left').isVisible());
        await reopen.click();
        assert.equal(await page.locator('aside.left').count(), 0);
        await hide.click();
        await btn('Open Design panel').click();
        await openProjectMenu(page);
        await page.keyboard.press('Escape');
        await reopen.click();
        await hide.waitFor();
        assert.equal(await page.locator('aside.left').count(), 0);
    },
);

interface NoteReview {
    preview: FrameLocator;
    child: string;
}

async function reviewNote({ page, btn, snap, dialog, label, root }: Studio): Promise<NoteReview> {
    await projectAction(page, 'New Vue component');
    await label('Component name').fill('SessionCard');
    await dialog.getByText('already exists', { exact: false }).waitFor();
    assert.equal(await btn('Build & review').isDisabled(), true);
    await label('Component name').fill('StudioNote');
    await label('Title').fill('Open studio');
    await label('Description').fill(
        'Prints, small editions and work in progress. Drop in from 18:30.',
    );
    await label('Fill').fill('#854633');
    await snap('setup');
    await btn('Close new files').click();
    await page.reload();
    await projectAction(page, 'New Vue component');
    assert.equal(await label('Title').inputValue(), 'Open studio');
    assert.equal(await label('Component name').inputValue(), 'StudioNote');
    await btn('Build & review').click();
    const preview = dialog.frameLocator('iframe[title="Component preview"]');
    await preview.getByText('Open studio', { exact: true }).waitFor();
    const child = root + '/src/components/StudioNote.vue';
    assert.ok(! fs.existsSync(child));

    return { preview, child };
}

scenario('create a component, and change a prop of its instance on the canvas', async (context) => {
    const { page, btn, shot, snap, dialog, initial, board } = context;
    const { preview, child } = await reviewNote(context);
    await btn('390').click();
    await preview.getByText('Open studio', { exact: true }).waitFor();
    await snap('phone');
    await btn('Create component').click();
    await dialog.waitFor({ state: 'hidden' });
    const code = fs.readFileSync(child, 'utf8');
    assert.equal(fs.readFileSync(board, 'utf8'), initial);
    assert.match(code, /Open studio/);
    const live = page.frameLocator('.world iframe').first();
    await live.getByText('Open studio', { exact: true }).waitFor();
    await shot('canvas');
    const field = page
        .locator('.right label.prop')
        .filter({ hasText: 'title' })
        .locator('input')
        .first();
    await field.fill('Studio sale');
    await field.blur();
    await live.getByText('Studio sale', { exact: true }).waitFor();
    // The instance has this value. The file keeps its own.
    assert.equal(fs.readFileSync(child, 'utf8'), code);
    await projectAction(page, 'Project library');
    await page
        .locator('.library-rows')
        .getByText('atlas/src/components/StudioNote.vue', { exact: true })
        .waitFor();
});

scenario(
    'download exactly the reviewed code of a shared project',
    async (context) => {
        const { page, btn, dialog } = context;
        const { child } = await reviewNote(context);

        await dialog.getByText('Penbend cannot save', { exact: false }).waitFor();
        assert.equal(await btn('Create component').count(), 0);
        const dl = page.waitForEvent('download');
        await btn('Download file').click();
        const file = await dl;
        assert.equal(file.suggestedFilename(), 'StudioNote.vue');
        assert.equal(
            fs.readFileSync(await file.path(), 'utf8'),
            await dialog.locator('pre').textContent(),
        );
        assert.ok(! fs.existsSync(child));
    },
    { shared: true },
);

scenario('extract a frame, keep the drawing and override a named prop', async (context) => {
    const { page, btn, shot, snap, dialog, label, root } = context;
    const left = page.locator('.left');

    async function draw(key: string, x: number, y: number, w: number, h: number): Promise<void> {
        await page.keyboard.press(key);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + w, y + h, { steps: 10 });
        await page.mouse.up();
    }

    async function rename(str: string): Promise<void> {
        const n = page.getByLabel('Layer name');
        await n.fill(str);
        await n.blur();
    }

    async function fill(str: string): Promise<void> {
        const n = page.getByLabel('Custom fill');
        await n.fill(str);
        await n.blur();
    }

    async function text(
        x: number,
        y: number,
        w: number,
        h: number,
        value: string,
        color: string,
        name: string,
    ): Promise<void> {
        await draw('t', x, y, w, h);
        const n = page.locator('.direct-text');
        await n.fill(value);
        await n.blur();
        await rename(name);
        await fill(color);
    }

    await draw('f', 589, 285, 426, 258);
    await rename('Entry badge');
    await fill('#183d39');
    await draw('o', 906, 307, 70, 70);
    await fill('#e2ef8b');
    await text(615, 312, 236, 48, 'STUDIO   /   01', '#e2ef8b', 'Label');
    await text(615, 397, 359, 78, 'Artist pass', '#f9f8ee', 'Pass name');
    await pickFont(page, 'serif');
    const fontSize = page.locator('.right input[inputmode=decimal]').filter({ visible: true });
    const n = await fontSize.evaluateAll((nodes: HTMLOptionElement[]) =>
        nodes.findIndex((n) => n.value === '24'),
    );

    if (n !== -1) {
        await fontSize.nth(n).fill('51');
        await fontSize.nth(n).blur();
    }

    await text(615, 482, 320, 36, '14 June    ·    All sessions', '#f9f8ee', 'Date');
    await left.locator('.item').filter({ hasText: 'Entry badge' }).first().click();
    await page.mouse.move(120, 58);
    await shot('frame');
    await projectAction(page, 'New Vue component');
    assert.equal(await label('Component name').inputValue(), 'EntryBadge');
    await snap('frame-setup');
    await btn('Build & review').click();
    const view = dialog.frameLocator('iframe[title="Component preview"]');
    await view.getByText('Artist pass').waitFor();
    await snap('frame-review');
    await btn('Create component').click();
    await dialog.waitFor({ state: 'hidden' });
    const created = fs.readFileSync(root + '/src/components/EntryBadge.vue', 'utf8');
    assert.match(created, /passName\?: string/);
    const live = page.frameLocator('.world iframe').first();
    await live.getByText('Artist pass').waitFor();
    const prop = page
        .locator('.right label.prop')
        .filter({ hasText: 'passName' })
        .locator('input')
        .first();
    await prop.fill('Speaker pass');
    await prop.blur();
    await live.getByText('Speaker pass').waitFor();
    await page.mouse.move(120, 58);
    await shot('extracted');
    await shot('drawing', { x: 329, y: 311, width: 463, height: 309 });
    await shot('instance', { x: 806, y: 322, width: 466, height: 322 });
    await shot('properties', { x: 1298, y: 305, width: 281, height: 388 });
});

scenario('compare versions after reload and reuse a rejected option', async (context) => {
    const { page, btn, snap, dialog, label, root } = context;
    const { preview, child } = await reviewNote(context);

    async function save(name: string): Promise<void> {
        await label('Version name').fill(name);
        await btn('Save version').click();
        await dialog.getByText(name + ' saved', { exact: true }).waitFor();
    }

    await save('Terracotta');
    await btn('Edit details').click();
    await label('Title').fill('Gallery walk');
    await label('Description').fill(
        'Follow the lanterns to the print room. Tours leave every half hour.',
    );
    await label('Fill').fill('#3a3975');
    await btn('Build & review').click();
    await preview.getByText('Gallery walk', { exact: true }).waitFor();
    await save('Indigo');
    await btn('Close new files').click();
    await page.reload();
    await projectAction(page, 'New Vue component');
    await btn('Build & review').click();
    await preview.getByText('Gallery walk', { exact: true }).waitFor();
    await label('Compare with').selectOption({ label: 'Terracotta' });
    await btn('Compare').click();
    const pane = dialog.locator('.pair');
    await pane.frameLocator('iframe').last().getByText('Open studio', { exact: true }).waitFor();
    await btn('390').click();
    await pane.frameLocator('iframe').first().getByText('Gallery walk', { exact: true }).waitFor();
    await pane.frameLocator('iframe').last().getByText('Open studio', { exact: true }).waitFor();
    await snap('compare');
    await btn('Review Terracotta').click();
    await preview.getByText('Open studio', { exact: true }).waitFor();
    await btn('Create component').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.match(fs.readFileSync(child, 'utf8'), /Open studio/);
    assert.doesNotMatch(fs.readFileSync(child, 'utf8'), /Gallery walk/);
    await projectAction(page, 'New Vue component');
    await label('Saved versions').selectOption({ label: 'Indigo' });
    await btn('Load copy').click();
    assert.equal(await label('Title').inputValue(), 'Gallery walk');
    assert.equal(await label('Component name').inputValue(), 'StudioNote2');
    await btn('Build & review').click();
    await preview.getByText('Gallery walk', { exact: true }).waitFor();
    assert.match((await dialog.locator('.source-pane').textContent()) ?? '', /StudioNote2.vue/);
    assert.ok(! fs.existsSync(root + '/src/components/StudioNote2.vue'));
});
