import { parse } from '@vue/compiler-dom';

import { declaredProps } from './props.ts';
import { slotOutlets } from './slotOutlets.ts';

import type { Creation } from '../../core/creation.ts';

function literal(value: string): string {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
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
