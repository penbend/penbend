import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';

import { elementClasses, withoutDrafts } from '../src/core/utilities.ts';
import { planStyles } from '../src/editor/inspector/styleEdits.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import { applyPreview, buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';
import { classesWith, fieldsOf } from './tailwindClasses.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

const helpers = `export const cn = (...values) => values.flat().filter(Boolean).join(' ');
export const variants = (base, { options }) => ({ look }) => cn(base, options[look]);
`;

async function projectWith(
    context: TestContext,
    files: Record<string, string>,
): Promise<{ project: Project; root: string }> {
    const root = await mkdtemp(join(tmpdir(), 'penbend-classes-'));
    context.after(() => rm(root, { recursive: true, force: true }));
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const framework = Object.keys(files).some((path) => path.endsWith('.vue')) ? 'vue' : 'react';
    const all = {
        'vite.config.ts': `import host from '@vitejs/plugin-${framework}';
            import tailwind from '@tailwindcss/vite';
            export default { plugins: [host(), tailwind()] };`,
        'src/style.css': '@import "tailwindcss";',
        'src/lib/helpers.js': helpers,
        ...files,
    };

    for (const [path, text] of Object.entries(all)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    return { root, project: await viteProject(root, 'src/style.css') };
}

const look = `variants('inline-flex rounded-md px-4', {
    options: {
        plain: 'bg-white',
        outline: 'border bg-gray-100 hover:bg-gray-200',
        small: 'h-8 rounded-md',
    },
})`;

for (const framework of ['vue', 'react']) {
    test(
        framework + ': a class in a call or an expression changes in its own string',
        async (context) => {
            const list =
                'cn(\'flex p-4\', isOpen && \'p-8 gap-2\', isWide ? \'w-96\' : [\'w-48\'], { \'text-xl\': isBig }, more)';
            const path = framework === 'vue' ? 'src/Card.vue' : 'src/Card.jsx';
            const source =
                framework === 'vue'
                    ? `<script setup>
import { cn } from './lib/helpers';
defineProps(['isOpen', 'isWide', 'isBig', 'more']);
</script>
<template><div class="shadow-sm" :class="${list}">Card</div></template>`
                    : `import { cn } from './lib/helpers';
export default function Card({ isOpen, isWide, isBig, more }) {
    return <div className={${list}}>Card</div>;
}`;
            const { project, root } = await projectWith(context, { [path]: source });
            const { entry, version } = await buildPreview(project, path);
            const [site] = entry!.elements;
            const shown = 'flex p-4 w-48 text-xl';

            function change(shownNow: string, property: string, value: string): string {
                const field = fieldsOf(entry!, site, shownNow).find(
                    (item) => item.property === property && ! item.breakpoint && ! item.state,
                );
                assert.ok(field, property);

                return patchEntry(entry!, { [site.id]: { [field.key]: value } }).code;
            }

            assert.equal(change(shown, 'padding', 'p-6'), source.replace('p-4', 'p-6'));
            assert.equal(change(shown, 'width', 'w-64'), source.replace('w-48', 'w-64'));
            assert.equal(change('flex w-96', 'width', 'w-64'), source.replace('w-96', 'w-64'));
            assert.equal(
                change(shown, 'font-size', 'text-sm'),
                source.replace('text-xl', 'text-sm'),
            );
            assert.equal(
                change(shown + ' gap-2', 'gap', 'gap-3'),
                source.replace('gap-2', 'gap-3'),
            );
            // A new class goes to the classes that the element always has.
            const fixed = framework === 'vue' ? 'shadow-sm' : 'flex p-4';
            assert.equal(
                change(shown, 'opacity', 'opacity-50'),
                source.replace(fixed, fixed + ' opacity-50'),
            );
            // This class comes from the user of the component.
            const classes = elementClasses(entry!.utilities, site.element!, shown + ' bg-black');
            assert.deepEqual(classes?.unplaced, ['bg-black']);
            assert.ok(! classes.fields.some((field) => field.key === 'tw-bg'));

            const key = fieldsOf(entry!, site, shown).find(
                ({ property }) => property === 'padding',
            )!.key;
            const edits = { [site.id]: { [key]: 'p-6' } };
            assert.equal(classesWith(entry!, site, edits, shown), 'flex p-6 w-48 text-xl');
            assert.equal(withoutDrafts('flex p-6 w-48', [['p-4', 'p-6']]), 'flex w-48 p-4');
            await applyPreview(project, path, version!, edits, () => true);
            assert.equal(await readFile(join(root, path), 'utf8'), source.replace('p-4', 'p-6'));
        },
    );

    test(
        framework + ': the variants of a component change in the file that has them',
        async (context) => {
            const path = framework === 'vue' ? 'src/button/Button.vue' : 'src/button/Button.jsx';
            const source =
                framework === 'vue'
                    ? `<script setup>
import { cn } from '../lib/helpers';
import { buttonLook } from '.';
const props = defineProps({ look: { type: String, default: 'outline' }, class: String });
</script>
<template><button :class="cn(buttonLook({ look }), props.class)"><slot /></button></template>`
                    : `import { cn } from '../lib/helpers';
import { buttonLook } from './index.js';
export default function Button({ className, look = 'outline', isLink, ...props }) {
    const Tag = isLink ? 'a' : 'button';
    return <Tag className={cn(buttonLook({ look, className }))} {...props} />;
}`;
            const index = 'src/button/index.js';
            const text = `import { variants } from '../lib/helpers';\nexport const buttonLook = ${look};\n`;
            const { project, root } = await projectWith(context, { [path]: source, [index]: text });
            const { entry, version } = await buildPreview(project, path);
            const [site] = entry!.elements;
            const fields = fieldsOf(entry!, site, 'inline-flex rounded-md px-4 border bg-gray-100');

            function keyOf(property: string): string {
                return fields.find((field) => field.property === property && ! field.state)!.key;
            }

            // The small look has the same class, and this button does not have that look.
            const small = 'inline-flex rounded-md px-4 h-8';
            const { unplaced } = elementClasses(entry!.utilities, site.element!, small)!;
            assert.deepEqual(unplaced, ['rounded-md']);

            const edits = {
                [site.id]: {
                    [keyOf('background-color')]: 'bg-gray-300',
                    [keyOf('border-radius')]: 'rounded-xl',
                    [keyOf('opacity')]: 'opacity-90',
                },
            };
            const { code, files } = patchEntry(entry!, edits);
            assert.equal(code, source);
            assert.deepEqual([...new Set(files.map((file) => file.path))], [index]);
            const proposals = [{ path, version: version!, edits }];
            const { fingerprint } = await reviewChanges(project, proposals);
            const storage = join(root, 'recovery');
            await mkdir(storage);
            await applyChanges(project, proposals, fingerprint, () => true, storage);
            assert.equal(await readFile(join(root, path), 'utf8'), source);
            assert.equal(
                await readFile(join(root, index), 'utf8'),
                text
                    .replace('bg-gray-100', 'bg-gray-300')
                    .replace('rounded-md px-4', 'rounded-xl px-4 opacity-90'),
            );
        },
    );
}

test('a part of a class next to a value is not a class', async (context) => {
    const path = 'src/Tag.vue';
    const source = `<script setup>defineProps(['tone', 'size']);</script>
<template><p :class="\`p-4 text-\${tone} flex-\${size} gap-2\`">Tag</p></template>`;
    const { project } = await projectWith(context, { [path]: source });
    const { entry } = await buildPreview(project, path);
    const [site] = entry!.elements;
    assert.deepEqual(
        site.element!.classes!.places.filter(({ isNew }) => ! isNew).map(({ value }) => value),
        ['p-4', 'gap-2'],
    );
    const gap = fieldsOf(entry!, site, 'p-4 text-red flex-2 gap-2').find(
        ({ property, breakpoint }) => property === 'gap' && ! breakpoint,
    )!;
    const { code } = patchEntry(entry!, { [site.id]: { [gap.key]: 'gap-8' } });
    assert.equal(code, source.replace('gap-2', 'gap-8'));
});

test('four equal sides without a class are one padding in the code', async (context) => {
    const path = 'src/Tag.vue';
    const { project } = await projectWith(context, {
        [path]: '<template><p style="margin-top: 2px">Tag</p></template>',
    });
    const { entry } = await buildPreview(project, path);
    const { id } = entry!.elements[0];

    function sides(kind: string): Record<string, string> {
        return Object.fromEntries(
            ['top', 'right', 'bottom', 'left'].map((side) => [kind + '-' + side, '18px']),
        );
    }

    assert.match(patchEntry(entry!, { [id]: sides('padding') }).code, /2px; padding: 18px;"/);
    // The code already has one side, so the others stay sides too.
    assert.match(
        patchEntry(entry!, { [id]: sides('margin') }).code,
        /margin-top: 18px; margin-right: 18px; margin-bottom: 18px; margin-left: 18px;"/,
    );
});

for (const theme of ['@theme', '@theme inline']) {
    test(theme + ': a class with a calculated size of the theme has a value', async (context) => {
        const path = 'src/Tag.vue';
        const { project } = await projectWith(context, {
            [path]: '<template><p>Tag</p></template>',
            'src/style.css': `@import "tailwindcss";
                ${theme} { --radius-md: calc(var(--radius) - 2px); --radius-lg: var(--radius); }
                :root { --radius: 0.625rem; }`,
        });
        const { entry } = await buildPreview(project, path);
        const utilities = fieldsOf(entry!, entry!.elements[0], '').map((field) => ({
            ...field,
            rootSize: 16,
        }));

        for (const [value, name] of [
            ['8px', 'rounded-md'],
            ['10px', 'rounded-lg'],
        ]) {
            const { changes } = planStyles({ values: {}, utilities }, { 'border-radius': value });
            assert.deepEqual(Object.values(changes!), [name]);
        }
    });
}
