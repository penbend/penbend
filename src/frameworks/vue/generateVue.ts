import { basename } from 'node:path';

import { parse } from '@vue/compiler-dom';

import { type Creation, importPath } from '../../core/creation.ts';
import { encode } from '../../core/encode.ts';
import { declaredProps } from './props.ts';
import { slotOutlets } from './slotOutlets.ts';

function literal(value: string): string {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}

function text(value: string): string {
    return encode(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}

export function vueInputs(source: string): {
    props: Record<string, 'string' | 'number' | 'boolean'>;
    required: string[];
    slots: string[];
} {
    const required: string[] = [];
    const props = declaredProps(source, required);
    const parsed = parse(source, { parseMode: 'sfc' });
    const template = parsed.children.find((child) => child.type === 1 && child.tag === 'template');
    const slots = template?.type === 1 ? Object.keys(slotOutlets(template.children)) : [];

    return { props, required, slots };
}

export function vueNote(spec: Creation): string {
    return `<script setup lang="ts">
withDefaults(defineProps<{
    title?: string
    description?: string
}>(), {
    title: ${literal(spec.title)},
    description: ${literal(spec.description)},
})
</script>

<template>
    <article class="note">
        <h2>{{ title }}</h2>
        <p>{{ description }}</p>
    </article>
</template>

<style scoped>
.note {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    border-radius: 20px;
    background: ${spec.accent};
    color: #fff;
    padding: 32px;
    font-family: inherit;
    overflow-wrap: anywhere;
}
.note::after {
    content: "";
    position: absolute;
    z-index: -1;
    top: -90px;
    right: -54px;
    width: 220px;
    height: 220px;
    border: 1px solid #ffffff36;
    border-radius: 50%;
    box-shadow: 0 0 0 18px #ffffff0f, 0 0 0 36px #ffffff0f, 0 0 0 54px #ffffff0f;
}
.note h2 { margin: 0 0 16px; font: 400 36px/1.1 Georgia, serif; letter-spacing: -.04em; }
.note p { margin: 0; max-width: 46ch; font-size: 16px; line-height: 1.5; }
</style>
`;
}

export function vuePage(spec: Creation): string {
    const paths = [spec.component, spec.include].filter((path): path is string => !! path);
    const aliases = paths.map((path, index) => {
        const name = basename(path, '.vue');

        return /^[A-Z][a-zA-Z0-9]*$/.test(name) &&
            ! [
                'Vue',
                'Teleport',
                'KeepAlive',
                'Transition',
                'TransitionGroup',
                'Suspense',
                'Component',
                'Slot',
                'Template',
            ].includes(name) &&
            paths.filter((currentPath) => basename(currentPath) === basename(path)).length === 1
            ? name
            : 'ProjectItem' + (index + 1);
    });
    const imports = paths
        .map(
            (path, index) =>
                'import ' + aliases[index] + ' from ' + literal(importPath(spec.page!, path)),
        )
        .join('\n');
    const items = aliases
        .map((name, index) => {
            const use = paths[index] === spec.include;
            const bindings = use
                ? Object.entries(spec.values ?? {})
                      .map(
                          ([key, value]) => ' :' + key + '="' + encode(JSON.stringify(value)) + '"',
                      )
                      .join('')
                : '';
            const slots = use ? Object.entries(spec.slots ?? {}) : [];
            const tag = '            <' + name + bindings;

            if (! slots.length) {
                return tag + ' />';
            }

            return (
                tag +
                '>\n' +
                slots
                    .map(
                        ([key, value]) =>
                            '                <template #' + key + '>' + text(value) + '</template>',
                    )
                    .join('\n') +
                '\n            </' +
                name +
                '>'
            );
        })
        .join('\n');

    return `${imports ? '<script setup lang="ts">\n' + imports + '\n</script>\n\n' : ''}<template>
    <main class="sheet">
        <h1>${text(spec.heading)}</h1>
        <section>
${items || '            <p>' + text(spec.description) + '</p>'}
        </section>
    </main>
</template>

<style scoped>
.sheet {
    box-sizing: border-box;
    min-height: 100vh;
    padding: clamp(24px, 5vw, 72px);
    background: var(--color-shell, #faf9f5);
    color: var(--color-ink, #213631);
    overflow-wrap: anywhere;
}
.sheet h1 {
    margin: 0 0 32px;
    font: 400 clamp(38px, 7vw, 76px)/1.08 Georgia, serif;
    letter-spacing: -.055em;
}
.sheet section {
    display: grid;
    gap: 20px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
    align-items: start;
}
.sheet p { margin: 0; font-size: 18px; line-height: 1.5; }
</style>
`;
}
