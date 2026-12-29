import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { shot, studio } from '../support/appStudio.ts';
import { boxOf, eventually } from '../support/browser.ts';

const examples = {
    vue: {
        path: 'web/Account.vue',
        row: '<b>{{ item }}</b>',
        changed: '<b style="opacity: 0.5;">{{ item }}</b>',
        files: {
            'web/Account.vue': `<script setup>
import { Form, List } from './kit.js'; import Late from './Late.vue'; const data = { id: 'account' };
</script>
<template><main><Form v-bind="data" v-slot="{ errors }"><label>Name</label><p>{{ errors.name }}</p></Form>
<List v-slot="{ item }"><b>{{ item }}</b></List><Late /></main></template>`,
            'web/kit.js': `import { h } from 'vue';
                export const Form = { setup: (_, { slots }) => () => h('form', slots.default({ errors: { name: 'Required' } })) };
                export const List = { setup: (_, { slots }) => () => h('ul', ['One', 'Two'].map((item) => h('li', slots.default({ item })))) };`,
            // The component starts empty, and gives its ref another element.
            'web/Late.vue': `<script setup>import { onMounted, ref } from 'vue'; const isReady = ref(false);
                onMounted(() => setTimeout(() => { isReady.value = true }, 300)); defineExpose({ $el: undefined })</script>
                <template><section v-if="isReady">Ready</section></template>`,
        },
    },
    react: {
        path: 'web/Account.jsx',
        row: '<b>{item}</b>',
        changed: '<b style={{ opacity: "0.5" }}>{item}</b>',
        files: {
            'web/Account.jsx': `import { Form, List } from './kit.js'; import Late from './Late.jsx'; const data = { id: 'account' };
export default function Account() {
    return <main><Form {...data}>{({ errors }) => (<><label>Name</label><p>{errors.name}</p></>)}</Form>
        <List>{({ item }) => <b>{item}</b>}</List><Late /></main>;
}`,
            'web/kit.js': `import { createElement as h } from 'react';
                export const Form = ({ children, ...props }) => h('form', props, children({ errors: { name: 'Required' } }));
                export const List = ({ children }) => h('ul', null, ['One', 'Two'].map((item) => h('li', { key: item }, children({ item }))));`,
            // The component starts empty, and has two elements then.
            'web/Late.jsx': `import { useEffect, useState } from 'react';
                export default function Late() {
                    const [isReady, setReady] = useState(false);
                    useEffect(() => { setTimeout(() => setReady(true), 300) }, []);
                    return isReady ? <><section>Ready</section><i>Set</i></> : null;
                }`,
        },
    },
};

for (const framework of ['vue', 'react'] as const) {
    test(`${framework} shows and changes the contents that a component gives values to`, async (t) => {
        const { path, row, changed, files } = examples[framework];
        const { page, frame, sidebar, inspector, root, add } = await studio(t, framework, files);
        await add('Account');
        await frame.getByText('Ready').waitFor();
        await sidebar.getByRole('button', { name: 'Design', exact: true }).click();
        const layers = sidebar.locator('.layer-tree');
        await layers.getByText('Late', { exact: true }).waitFor();

        // The list shows its contents twice, and the code has them once.
        for (const name of ['Form', 'label', 'p', 'List', 'b', 'Late']) {
            assert.equal(await layers.getByText(name, { exact: true }).count(), 1, name);
        }

        await layers.getByText('b', { exact: true }).click();
        const overlay = await boxOf(page.locator('.world .site[data-site-name="b"]'));
        const first = await boxOf(frame.locator('b').first());
        assert.ok(Math.abs(overlay.y - first.y) < 2);
        const opacity = inspector.getByLabel('Opacity', { exact: true }).first();
        await opacity.fill('50');
        await opacity.press('Enter');

        for (const item of ['One', 'Two']) {
            await frame.locator('b[style*="0.5"]').getByText(item).waitFor();
        }

        await shot(page, 'given-contents-' + framework);
        await page.getByRole('button', { name: /^Review(?: \d+)?$/ }).click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: /^Apply 1 change/ }).click();
        await page.getByRole('button', { name: 'Confirm update', exact: true }).click();
        await review.waitFor({ state: 'hidden' });
        const source: string = files[path as keyof typeof files];
        assert.equal(await readFile(join(root, path), 'utf8'), source.replace(row, changed));
    });
}

test('a React component that another one copies stays a layer with its text', async (t) => {
    const source = `import { Trigger, Drawer } from './kit.jsx'; import Button from './Button.jsx';
export default function Account() {
    return <main><Trigger asChild><Button size="small">Open menu</Button></Trigger>
        <Drawer opens={<Button>Update profile</Button>} /></main>;
}`;
    const { page, frame, sidebar, inspector, root, add } = await studio(t, 'react', {
        'web/Account.jsx': source,
        // Many packages give a child their own properties in this way.
        'web/kit.jsx': `import { Children, cloneElement } from 'react';
            export const Trigger = ({ children }) => cloneElement(Children.only(children), { ...children.props, 'data-state': 'closed' });
            export const Drawer = ({ opens }) => <section><Trigger>{opens}</Trigger></section>;`,
        'web/Button.jsx': `export default function Button({ children, size, ...props }) {
            return <button {...props}><span>{children}</span></button>;
        }`,
    });
    await add('Account');
    await frame.getByText('Update profile').waitFor();
    await sidebar.getByRole('button', { name: 'Design', exact: true }).click();
    const layers = sidebar.locator('.layer-tree');
    await eventually(async () =>
        assert.equal(await layers.getByText('Button', { exact: true }).count(), 2),
    );
    assert.equal(await frame.locator('button[data-state="closed"]').count(), 2);

    // The size belongs to this button only.
    await layers.getByText('Button', { exact: true }).first().click();
    assert.equal(await inspector.getByLabel('size', { exact: true }).inputValue(), 'small');

    for (const [text, next] of [
        ['Open menu', 'Show menu'],
        ['Update profile', 'Change profile'],
    ]) {
        const box = await boxOf(frame.getByText(text));

        await eventually(async () => {
            await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
            await frame.locator('[contenteditable]').waitFor({ timeout: 500 });
        });
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type(next);
        await page.keyboard.press('Enter');
        await frame.getByText(next).waitFor();
    }

    await page.getByRole('button', { name: /^Review(?: \d+)?$/ }).click();
    const review = page.locator('dialog.project-changes');
    await review.getByRole('button', { name: /^Apply 2 changes/ }).click();
    await page.getByRole('button', { name: 'Confirm update', exact: true }).click();
    await review.waitFor({ state: 'hidden' });
    assert.equal(
        await readFile(join(root, 'web/Account.jsx'), 'utf8'),
        source.replace('Open menu', 'Show menu').replace('Update profile', 'Change profile'),
    );
});
