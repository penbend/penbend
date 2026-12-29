import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { applyEdits, placeKey } from '../src/frameworks/shared/texts.ts';
import { buildPreview, type Project, viteProject } from '../src/frameworks/shared/vite.ts';

const files: Record<string, string> = {
    'src/words.ts': 'export const imported = \'Save\';\nexport const words = { go: \'Go\' };\n',
    'src/locales/en.ts':
        'export default {\n    save: \'Save\',\n    menu: { open: \'Open\' },\n    items: \'{count} items\',\n};\n',
    'src/locales/de.js':
        'const de = { name: \'German\', translation: { cart: { empty: \'Nothing yet\' } } };\nexport const code = \'de\';\nexport { de, de as german };\n',
    'src/locales/nl.json': '{\n  "save": "Opslaan",\n  "menu": { "open": "Openen" }\n}\n',
};

async function projectWith(
    context: TestContext,
    framework: 'vue' | 'react',
    entry: string,
    source: string,
): Promise<Project> {
    const root = await mkdtemp(join(tmpdir(), 'penbend-texts-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const all = {
        ...files,
        [entry]: source,
        'vite.config.ts': `import host from '@vitejs/plugin-${framework}'; export default { plugins: [host()] };`,
        'src/Box.vue':
            '<script setup lang="ts">defineProps<{ label?: string }>();</script>\n<template><button><slot name="icon" />{{ label }}<slot /></button></template>',
        'src/Box.tsx':
            'export default function Box({ label, children }: { label?: string; children?: any }) { return <button>{label}{children}</button>; }',
    };

    for (const [path, code] of Object.entries(all)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), code);
    }

    return viteProject(root);
}

interface Case {
    script?: string;
    markup: string;
    // What the canvas shows for each part of the text.
    shown: string[];
    // The new text for a part, or undefined when the part cannot be saved.
    next: (string | undefined)[];
    // The changed code: in the component, or in another file.
    after?: string;
    file?: string;
}

const vue: Case[] = [
    {
        markup: '<p>&nbsp; Save &nbsp;{{ ask() }}</p>',
        shown: ['Save', 'Ann'],
        next: ['Keep', undefined],
        after: '<p>&nbsp; Keep &nbsp;{{ ask() }}</p>',
    },
    {
        script: 'const label = \'Save\\u00a0\';',
        markup: '<p>{{ label }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: '\'Keep\\u00a0\'',
    },
    { markup: '<p>Save</p>', shown: ['Save'], next: ['Keep'], after: '<p>Keep</p>' },
    {
        markup: '<button><i /> Save</button>',
        shown: ['Save'],
        next: ['Keep'],
        after: '<i /> Keep<',
    },
    { markup: '<p>{{ \'Save\' }}</p>', shown: ['Save'], next: ['It\'s'], after: '\'It\\\'s\'' },
    { markup: '<p>{{ `Save` }}</p>', shown: ['Save'], next: ['Keep'], after: '`Keep`' },
    {
        script: 'const name = ask();',
        markup: '<p>Hello {{ name }}, bye</p>',
        shown: ['Hello', 'Ann', ', bye'],
        next: ['Hi', undefined, ', ciao'],
        after: '<p>Hi {{ name }}, ciao</p>',
    },
    {
        script: 'const name = ask();',
        markup: '<p>{{ `Hello ${name}!` }}</p>',
        shown: ['Hello', 'Ann', '!'],
        next: ['Hi', undefined, '?'],
        after: '{{ `Hi ${name}?` }}',
    },
    {
        script: 'const name = ask();',
        markup: '<p>{{ \'Hello \' + name }}</p>',
        shown: ['Hello', 'Ann'],
        next: ['Hi', undefined],
        after: '{{ \'Hi \' + name }}',
    },
    {
        script: 'const label = \'Save\';',
        markup: '<p>{{ label }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: 'const label = \'Keep\';',
    },
    {
        script: 'import { ref } from \'vue\'; const label = ref(\'Save\');',
        markup: '<p>{{ label }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: 'ref(\'Keep\')',
    },
    {
        script: 'import { computed } from \'vue\'; const label = computed(() => ok ? \'Save\' : \'Stop\');',
        markup: '<p>{{ label }}</p>',
        shown: ['Stop'],
        next: ['End'],
        after: '\'Save\' : \'End\'',
    },
    {
        script: 'const texts = { button: { label: \'Save\' } };',
        markup: '<p>{{ texts.button.label }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: '{ label: \'Keep\' }',
    },
    {
        script: 'const list = [{ id: 1, name: \'Save\' }, { id: 2, name: \'Stop\' }];',
        markup: '<p v-for="item in list" :key="item.id">{{ item.name }}</p>',
        shown: ['Stop'],
        next: ['End'],
        after: '{ id: 2, name: \'End\' }',
    },
    {
        script: 'const ok = ask();',
        markup: '<p>{{ ok ? \'Save\' : \'Stop\' }}</p>',
        shown: ['Stop'],
        next: ['End'],
        after: '\'Save\' : \'End\'',
    },
    {
        script: 'const label = ask();',
        markup: '<p>{{ label || \'Save\' }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: 'label || \'Keep\'',
    },
    {
        script: 'import { imported } from \'./words\';',
        markup: '<p>{{ imported }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        file: 'src/words.ts',
        after: 'imported = \'Keep\'',
    },
    {
        script: 'const $t = ask();',
        markup: '<p>{{ $t(\'menu.open\') }}</p>',
        shown: ['Open'],
        next: ['Show'],
        file: 'src/locales/en.ts',
        after: 'open: \'Show\'',
    },
    {
        script: 'const $t = ask();',
        markup: '<p>{{ $t(\'save\') }}</p>',
        shown: ['Opslaan'],
        next: ['Bewaar "nu"'],
        file: 'src/locales/nl.json',
        after: '"save": "Bewaar \\"nu\\""',
    },
    {
        script: 'const $t = ask(); const ok = ask();',
        markup: '<p>{{ ok ? $t(\'save\') : $t(\'menu.open\') }}</p>',
        shown: ['Save'],
        next: ['Keep'],
        file: 'src/locales/en.ts',
        after: 'save: \'Keep\'',
    },
    {
        script: 'const $t = ask();',
        markup: '<input :placeholder="$t(\'save\')">',
        shown: ['Save'],
        next: ['Keep'],
        file: 'src/locales/en.ts',
        after: 'save: \'Keep\'',
    },
    {
        markup: '<input placeholder="Save">',
        shown: ['Save'],
        next: ['Keep'],
        after: 'placeholder="Keep"',
    },
    {
        script: 'import Box from \'./Box.vue\'; const $t = ask();',
        markup: '<Box :label="$t(\'save\')" />',
        shown: ['Save'],
        next: ['Keep'],
        file: 'src/locales/en.ts',
        after: 'save: \'Keep\'',
    },
    {
        script: 'import Box from \'./Box.vue\';',
        markup: '<Box><i /> Save</Box>',
        shown: ['Save'],
        next: ['Keep'],
        after: '<i /> Keep</Box>',
    },
    // These texts have no single place in the code.
    {
        script: 'const $t = ask();',
        markup: '<p>{{ $t(\'items\') }}</p>',
        shown: ['3 items'],
        next: [undefined],
    },
    {
        script: 'const user = ask();',
        markup: '<p>{{ user.name }}</p>',
        shown: ['Ann'],
        next: [undefined],
    },
    {
        script: 'const ok = ask();',
        markup: '<p>{{ ok ? \'Save\' : \'Save\' }}</p>',
        shown: ['Save'],
        next: [undefined],
    },
];

const react: Case[] = [
    {
        markup: '<p>&nbsp; Save &nbsp;{ask()}</p>',
        shown: ['Save', 'Ann'],
        next: ['Keep', undefined],
        after: '<p>&nbsp; Keep &nbsp;{ask()}</p>',
    },
    {
        script: 'const label = \'Save\\u00a0\';',
        markup: '<p>{label}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: '\'Keep\\u00a0\'',
    },
    { markup: '<p>Save</p>', shown: ['Save'], next: ['Keep'], after: '<p>Keep</p>' },
    {
        markup: '<button><i /> Save</button>',
        shown: ['Save'],
        next: ['Keep'],
        after: '<i /> Keep<',
    },
    { markup: '<p>{\'Save\'}</p>', shown: ['Save'], next: ['It\'s'], after: '\'It\\\'s\'' },
    {
        script: 'const name = ask();',
        markup: '<p>Hello {name}, bye</p>',
        shown: ['Hello', 'Ann', ', bye'],
        next: ['Hi', undefined, ', {ciao}'],
        after: '<p>Hi {name}, &#123;ciao&#125;</p>',
    },
    {
        script: 'const name = ask();',
        markup: '<p>{`Hello ${name}!`}</p>',
        shown: ['Hello', 'Ann', '!'],
        next: ['Hi', undefined, '?'],
        after: '{`Hi ${name}?`}',
    },
    {
        script: 'const [label] = useState(\'Save\');',
        markup: '<p>{label}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: 'useState(\'Keep\')',
    },
    {
        script: 'const list = [{ id: 1, name: \'Save\' }, { id: 2, name: \'Stop\' }];',
        markup: '<div>{list.map((item) => <p key={item.id}>{item.name}</p>)}</div>',
        shown: ['Stop'],
        next: ['End'],
        after: '{ id: 2, name: \'End\' }',
    },
    {
        script: 'const ok = ask();',
        markup: '<p>{ok ? \'Save\' : \'Stop\'}</p>',
        shown: ['Stop'],
        next: ['End'],
        after: '\'Save\' : \'End\'',
    },
    {
        script: 'const ok = ask();',
        markup: '<p>{ok && \'Save\'}</p>',
        shown: ['Save'],
        next: ['Keep'],
        after: 'ok && \'Keep\'',
    },
    {
        markup: '<p>{words.go}</p>',
        shown: ['Go'],
        next: ['Run'],
        file: 'src/words.ts',
        after: 'go: \'Run\'',
    },
    {
        script: 'const { t } = ask();',
        markup: '<p>{t(\'menu.open\')}</p>',
        shown: ['Open'],
        next: ['Show'],
        file: 'src/locales/en.ts',
        after: 'open: \'Show\'',
    },
    {
        script: 'const { t } = ask();',
        markup: '<Box label={t(\'save\')} />',
        shown: ['Save'],
        next: ['Keep'],
        file: 'src/locales/en.ts',
        after: 'save: \'Keep\'',
    },
    {
        // This language file has named exports, and its texts are one level deeper.
        script: 'const { t } = ask();',
        markup: '<p>{t(\'cart.empty\')}</p>',
        shown: ['Nothing yet'],
        next: ['Empty'],
        file: 'src/locales/de.js',
        after: 'empty: \'Empty\'',
    },
    { markup: '<Box><i /> Save</Box>', shown: ['Save'], next: ['Keep'], after: '<i /> Keep</Box>' },
    {
        markup: '<input placeholder="Save" />',
        shown: ['Save'],
        next: ['Keep'],
        after: 'placeholder="Keep"',
    },
    {
        script: 'const user = ask();',
        markup: '<p>{user.name}</p>',
        shown: ['Ann'],
        next: [undefined],
    },
];

for (const [framework, cases] of Object.entries({ vue, react }) as ['vue' | 'react', Case[]][]) {
    test(
        'every ' + framework + ' text finds the one place where it is written',
        async (context) => {
            const entry = framework === 'vue' ? 'src/Page.vue' : 'src/Page.tsx';
            await Promise.all(
                cases.map(async ({ script = '', markup, shown, next, after, file }) => {
                    const setup = 'declare function ask(): any;\n' + script;
                    const source =
                        framework === 'vue'
                            ? `<script setup lang="ts">\n${setup}\n</script>\n<template><main>${markup}</main></template>\n`
                            : `import { useState } from 'react';\nimport Box from './Box';\nimport { words } from './words';\ndeclare function ask(): any;\nexport default function Page() {\n${script}\nreturn <main>${markup}</main>;\n}\n`;
                    const project = await projectWith(context, framework, entry, source);
                    const preview = await buildPreview(project, entry);
                    const site = targets(preview.entry!).find((item) => item.texts?.length)!;
                    assert.ok(site, 'no text for ' + markup);
                    const keys = site.texts!.map((text, index) => placeKey(text, shown[index]));
                    assert.deepEqual(
                        keys.map((key) => key !== undefined),
                        next.map((value) => value !== undefined),
                        markup,
                    );

                    if (! after) {
                        return;
                    }

                    const edits = Object.fromEntries(
                        keys.flatMap((key, index) => (key ? [[key, next[index]!]] : [])),
                    );
                    const patch = patchEntry(preview.entry!, { [site.id]: edits });
                    const outside = patch.files.filter((edit) => edit.path === file);
                    const changed = file
                        ? applyEdits(preview.entry!.files![file], outside)
                        : patch.code;
                    assert.ok(changed.includes(after), markup + '\n' + changed);
                    assert.equal(patch.code === source, !! file, markup);
                    assert.equal(patch.changes.length > 0, true);
                }),
            );
        },
    );
}
