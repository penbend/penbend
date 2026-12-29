import assert from 'node:assert/strict';
import test from 'node:test';

import { shot, studio } from '../support/appStudio.ts';

for (const framework of ['vue', 'react'] as const) {
    test(`a ${framework} component shows with the words, state and styles of its app`, async (t) => {
        const { page, frame, sidebar, add } = await studio(t, framework);
        await add('Orders');
        await frame.locator('#preview').getByText('Bestellingen').waitFor();
        await frame.locator('#preview').getByText('Einde').waitFor();
        assert.equal(
            await frame.locator('#preview h1').evaluate((title) => getComputedStyle(title).color),
            'rgb(1, 2, 3)',
        );
        // The page of the app is not in the list, and a search finds it.
        await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
        const names = sidebar.locator('.component-grip');
        const welcome = names.filter({ hasText: 'Welcome' });
        assert.equal(await welcome.count(), 0);
        await sidebar.getByRole('searchbox').fill('orders');
        assert.equal(await names.count(), 1);
        await sidebar.getByRole('searchbox').fill('welcome');
        await welcome.waitFor();
        await shot(page, 'app-' + framework);
    });
}

test('an app without a user leaves that part of a component empty, and a mistake shows', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/Split.vue': `<script setup>import Broken from './Broken.vue'</script>
            <template><main><b>Before</b><Broken /><b>After</b></main></template>`,
        'web/Broken.vue': `<script setup>const words = null</script>
            <template><p>{{ words.today }}</p></template>`,
    });
    await add('Orders');
    await frame.locator('#preview').getByText('Einde').waitFor();
    await inspector.getByText(/so they do nothing: user$/).waitFor();
    assert.equal(await page.locator('.world').getByText('Cannot read properties').count(), 0);

    // One part with a mistake leaves the rest, and the inspector names what is missing.
    await add('Split');
    await frame.locator('#preview').getByText('After').waitFor();
    await inspector.getByText(/so they do nothing: words$/).waitFor();
    assert.equal(await page.locator('.world').getByText('Cannot read properties').count(), 0);

    // A component without any content shows its error.
    await add('Broken');
    await page.locator('.world').getByText('(reading \'today\')').waitFor();
});

// The application does not start here, because its server gives it words, a user and addresses.
const withoutApp = {
    vue: {
        'web/main.js': 'throw new Error(\'No server\');',
        'web/words.js': `import { defineComponent, h, inject } from 'vue';
            let words;
            export function useWords() { if (! words) throw new Error('Install the words first'); return words }
            export const useAccount = () => ({ page: undefined, plan: 'Free plan' });
            export const useErrors = () => ({});
            export const Tip = defineComponent({ setup(_, { slots }) {
                if (! inject('tips', null)) throw new Error('Use Tip in Tips');
                return () => h('span', slots.default());
            } });`,
        'web/Price.vue': `<script setup>
            import { inject } from 'vue';
            import { useAccount, useWords } from './words.js';
            defineProps({ rows: { type: Array, required: true }, label: { type: String, required: true }, note: String });
            const { say } = useWords();
            const { page, plan } = useAccount();
            const link = route('price.show', 1);
            const theme = inject('theme');
            </script>
            <template><section><h2>{{ $t('price.title') }}</h2><p>{{ say('price.text') }}</p>
            <a :href="$route('price')">{{ link }}</a><i v-for="row in rows" :key="row.id">{{ row.name.first }}</i>
            <u>{{ label.trim() }}{{ page.user.name }}{{ theme.color.name }}</u><b v-if="note">Note</b><em>{{ plan }}</em></section></template>`,
        'web/Fine.vue':
            '<template><main><p v-if="$beta">Beta</p><b>Works alone</b></main></template>',
        'web/Help.vue': `<script setup>import { Tip } from './words.js'</script>
            <template><div><Tip><b>Read this</b></Tip></div></template>`,
        'web/SiteLink.vue': '<template><SiteLink class="link"><slot /></SiteLink></template>',
        'web/Footer.vue': `<script setup>import Wrapped from './SiteLink.vue'</script>
            <template><footer><Wrapped><b>To the shop</b></Wrapped></footer></template>`,
        'web/Field.vue': `<script setup>import { useErrors, useWords } from './words.js'; const { say } = useWords(); const errors = useErrors();</script>
            <template><label>{{ say('field.name') }}<b v-if="errors.name">Wrong</b></label></template>`,
        'web/Menu.vue': `<script setup>import { h, useSlots } from 'vue';
            const props = defineProps({ items: { type: Array, required: true } });
            const slots = useSlots();
            const Items = () => [h('b', 'Menu'), ...props.items.map((item) => h('i', item.name))];
            const Contents = () => h('p', ['After', slots.default()]);</script>
            <template><nav><Items /><Contents /></nav></template>`,
        'web/Wrong.vue': `<script setup>const words = null</script>
            <template><p>{{ words.today }}</p></template>`,
    },
    react: {
        'web/main.jsx': 'throw new Error(\'No server\');',
        'web/words.jsx': `import { createContext, useContext } from 'react';
            let words;
            export const Theme = createContext(null);
            export function useWords() { if (! words) throw new Error('Install the words first'); return words }
            export const useAccount = () => ({ page: undefined, plan: 'Free plan' });
            export const useErrors = () => ({});
            export const Tips = createContext(null);
            export function Tip({ children }) { if (! useContext(Tips)) throw new Error('Use Tip in Tips'); return <span>{children}</span> }`,
        'web/Help.jsx': `import { Tip } from './words.jsx';
            export default function Help() { return <div><Tip><b>Read this</b></Tip></div> }`,
        'web/Price.tsx': `import { useContext } from 'react';
            import { Theme, useAccount, useWords } from './words.jsx';
            interface Row { id: number; name: { first: string } }
            export default function Price({ rows, label, note }: { rows: Row[]; label: string; note?: string }) {
                const { say } = useWords();
                const { page, plan } = useAccount();
                const theme = useContext(Theme);
                return <section><h2>{say('price.title')}</h2><p>{say('price.text')}</p><a href="/">{route('price.show', 1)}</a>
                    {rows.map((row) => <i key={row.id}>{row.name.first}</i>)}
                    <u>{label.trim()}{String(page.user.name)}{String(theme.color.name)}</u>{note && <b>Note</b>}<em>{plan}</em></section>
            }`,
        'web/Fine.jsx':
            'export default function Fine({ beta }) { return <main>{beta && <p>Beta</p>}<b>Works alone</b></main> }',
        'web/Field.jsx': `import { useErrors, useWords } from './words.jsx';
            export default function Field() { const { say } = useWords(); const errors = useErrors(); return <label>{say('field.name')}{errors.name && <b>Wrong</b>}</label> }`,
        'web/Menu.jsx':
            'export default function Menu({ items, more = [{ id: 1 }] }) { return <nav><b>Menu</b>{more.map(({ id }) => <u key={id}>More</u>)}{items.map((item) => <i key={item}>{item.name}</i>)}</nav> }',
        'web/Wrong.jsx':
            'export default function Wrong() { const words = null; return <p>{words.today}</p> }',
    },
};

for (const framework of ['vue', 'react'] as const) {
    test(
        framework +
            ' shows a component without its app, and does nothing where something is missing',
        async (t) => {
            const { page, frame, inspector, add } = await studio(
                t,
                framework,
                withoutApp[framework],
            );
            await add('Price');
            const preview = frame.locator('#preview');
            // A text function gives a readable text from the name.
            await preview.getByText('Title').waitFor();
            await preview.getByText('Text').waitFor();
            await preview.getByText('Show').waitFor();
            // What the project does have stays, and an optional value stays empty.
            await preview.getByText('Free plan').waitFor();
            assert.equal(await preview.getByText('Note').count(), 0);
            assert.equal(await preview.locator('i').count(), 0);
            assert.equal(await page.locator('.world .view-message').count(), 0);
            const notice = inspector.getByText('The preview does not have these parts');
            const words = await notice.innerText();

            const names = {
                vue: ['useWords', '$t', '$route', 'route', 'rows'],
                react: ['useWords', 'route', 'rows'],
            };

            for (const name of names[framework]) {
                assert.ok(words.includes(name), name + ' in: ' + words);
            }

            await shot(page, 'without-app-' + framework);

            // A component that works gets nothing extra.
            await add('Fine');
            await preview.getByText('Works alone').waitFor();
            assert.equal(await preview.getByText('Beta').count(), 0);
            assert.equal(await notice.count(), 0);

            // A function in a component uses the properties and the contents of that component.
            await add('Menu');
            await preview.getByText('Menu').waitFor();

            // A default in the code stays.
            if (framework === 'react') {
                await preview.getByText('More').waitFor();
            }

            if (framework === 'vue') {
                await preview.getByText('After').waitFor();
                // The app registers this component. Without it, the name leads to the file itself.
                await add('Footer');
                await preview.getByText('To the shop').waitFor();
                assert.equal(await preview.locator('.link').count(), 1);
            }

            // A part that needs another component shows its contents.
            await add('Help');
            await preview.getByText('Read this').waitFor();
            assert.equal(await page.locator('.world').getByText('Use Tip in Tips').count(), 0);

            // A value that is there keeps its empty parts, so a field does not get an error.
            await add('Field');
            await preview.getByText('Name').waitFor();
            assert.equal(await preview.getByText('Wrong').count(), 0);

            // Without anything to show, the canvas names what is missing. A mistake stays visible.
            await add('Wrong');
            await page
                .locator('.world')
                .getByText(/Nothing shows without words\. Cannot read .+today/)
                .waitFor();
        },
    );
}
