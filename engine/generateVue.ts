import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { parse } from '@vue/compiler-dom';

import { alignments, decorations, fonts, projectSans } from '../resources/ts/playground/appearance.ts';
import { type Creation, importPath } from '../resources/ts/playground/creation.ts';
import { exportVue } from '../resources/ts/playground/export.ts';
import {
    frameTags,
    type Layer,
    layoutKeys,
    type LayoutValues,
    limits,
    type Page,
} from '../resources/ts/playground/model.ts';
import { slotOutlets } from '../resources/ts/preview/slotOutlets.ts';
import { drawnComponents, type Structure } from '../resources/ts/preview/structure.ts';
import { declaredProps } from './props.ts';
import { encode } from './types.ts';
import { fileAt, type Project } from './vite.ts';
import { destination } from './vueDestination.ts';

// Generate Vue only from the structured design. Never accept SFC, CSS, import
// specifier or JavaScript strings from a client as a file body.
const hex = /^#[0-9a-f]{6}$/i;
const color = /^(?:transparent|#[0-9a-f]{6}|var\(--[a-z][\w-]{0,80}\))$/i;
function literal(value: string) {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}
function text(value: string) {
    return encode(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}
function valid(value: unknown, limit = 240): asserts value is string {
    if (typeof value !== 'string' || value.includes('\0') || value.length > limit)
        throw Error('Invalid text or name.');
}
async function knownComponent(project: Project, path: string) {
    if (! /^(?:[\w-]+\/)+[\w-]+\.vue$/.test(path) || ! /(^|\/)components\//i.test(path))
        throw Error('Choose a project component.');
    return readFile(await fileAt(project.root, path), 'utf8');
}
export async function componentInputs(project: Project, path: string) {
    const source = await knownComponent(project, path);
    const required: string[] = [];
    const props = declaredProps(source, required);
    const parsed = parse(source, { parseMode: 'sfc' });
    const template = parsed.children.find((n) => n.type === 1 && n.tag === 'template');
    const slots = template?.type === 1 ? Object.keys(slotOutlets(template.children)) : [];
    return { props, required, slots };
}
function checkInputs(
    inputs: Awaited<ReturnType<typeof componentInputs>>,
    values: Creation['values'] = {},
    slots: Creation['slots'] = {},
) {
    for (const name of inputs.required)
        if (! Object.hasOwn(values, name)) throw Error('Provide required prop ' + name + '.');
    for (const [key, value] of Object.entries(values)) {
        if (
            ! Object.hasOwn(inputs.props, key) ||
            inputs.props[key] !== typeof value ||
            (typeof value === 'number' && ! Number.isFinite(value))
        )
            throw Error('Unsupported component prop ' + key);
        if (typeof value === 'string') valid(value, 10000);
    }
    for (const [name, value] of Object.entries(slots)) {
        if (! inputs.slots.includes(name)) throw Error('Unsupported slot ' + name);
        valid(value, 2000);
    }
}
function validateLayout(value: Partial<LayoutValues>) {
    for (const quad of [value.insets, value.corners]) {
        if (
            quad != null &&
            (! Array.isArray(quad) ||
                quad.length !== 4 ||
                ! quad.every((n) => Number.isFinite(n) && n >= 0 && n <= 9999))
        )
            throw Error('Invalid edge dimensions.');
    }
    if (
        (value.font !== undefined && ! fonts.includes(value.font)) ||
        (value.align !== undefined && ! alignments.includes(value.align)) ||
        (value.italic !== undefined && typeof value.italic !== 'boolean') ||
        (value.decoration !== undefined && ! decorations.includes(value.decoration)) ||
        (value.weight !== undefined &&
            (! Number.isInteger(value.weight) ||
                value.weight < 100 ||
                value.weight > 900 ||
                value.weight % 100 !== 0)) ||
        (value.lineHeight !== undefined &&
            (! Number.isFinite(value.lineHeight) || value.lineHeight < 0 || value.lineHeight > 9999)) ||
        (value.spacing !== undefined &&
            (! Number.isFinite(value.spacing) || Math.abs(value.spacing) > 100))
    )
        throw Error('Unsupported typography.');

    for (const n of [value.x, value.y])
        if (n !== undefined && (! Number.isFinite(n) || Math.abs(n) > 1000000))
            throw Error('Invalid responsive position.');
    for (const key of ['w', 'h', 'padding', 'gap', 'radius', 'size'] as const) {
        const n = value[key];
        if (n !== undefined && (! Number.isFinite(n) || n < 0 || n > 1000000))
            throw Error('Invalid responsive dimension.');
    }
    for (const mode of [value.widthMode, value.heightMode])
        if (mode !== undefined && ! ['hug', 'fill', 'fixed'].includes(mode))
            throw Error('Invalid size mode.');
    for (const key of [...limits, 'rowGap'] as const) {
        const n = value[key];
        if (n != null && (! Number.isFinite(n) || n < 0 || n > 9999))
            throw Error('Invalid size constraint.');
    }
    for (const key of ['columns', 'rows', 'columnSpan', 'rowSpan'] as const) {
        const n = value[key];
        if (n !== undefined && (! Number.isInteger(n) || n < (key === 'rows' ? 0 : 1) || n > 64))
            throw Error('Invalid grid dimension.');
    }
    if (value.wrap !== undefined && typeof value.wrap !== 'boolean')
        throw Error('Invalid wrapping mode.');
    if (value.layout !== undefined && ! ['row', 'column', 'free', 'grid'].includes(value.layout))
        throw Error('Invalid layout.');
    if (
        value.justify !== undefined &&
        ! ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'].includes(
            value.justify,
        )
    )
        throw Error('Invalid distribution.');
    if (
        value.items !== undefined &&
        ! ['flex-start', 'center', 'flex-end', 'stretch'].includes(value.items)
    )
        throw Error('Invalid alignment.');
    if (value.fill !== undefined && (typeof value.fill !== 'string' || ! color.test(value.fill)))
        throw Error('Invalid fill.');
}
async function validateFrame(project: Project, frame: Page) {
    if (
        ! Array.isArray(frame.nodes) ||
        frame.nodes.length < 1 ||
        frame.nodes.length > 200 ||
        frame.nodes[0].kind !== 'frame' ||
        frame.nodes[0].parent !== null ||
        frame.viteTokens
    )
        throw Error('Select one frame with up to 200 layers.');
    const outlets = new Map<string, string[]>();
    const seen = new Map<string, Layer>();
    for (const [key, value] of Object.entries(frame.tokens)) {
        if (! /^[a-z][\w-]{0,80}$/i.test(key) || typeof value !== 'string' || ! hex.test(value))
            throw Error('Use solid canvas colors.');
    }
    for (const layer of frame.nodes) {
        if (! ['frame', 'rect', 'circle', 'text', 'vue'].includes(layer.kind))
            throw Error(
                'Replace sample images and PlaceCard with project components before creating a Vue file.',
            );
        if (
            typeof layer.id !== 'string' ||
            ! /^layer\d+$/.test(layer.id) ||
            seen.has(layer.id) ||
            layer.linked ||
            (layer.slotName !== undefined
                ? ! layer.parent || ! outlets.get(layer.parent)?.includes(layer.slotName)
                : layer !== frame.nodes[0] && seen.get(layer.parent!)?.kind !== 'frame') ||
            (layer.beforeText !== undefined &&
                (! layer.slotName || typeof layer.beforeText !== 'boolean'))
        )
            throw Error('Invalid frame hierarchy.');
        validateLayout(layer);
        for (const [key, override] of Object.entries(layer.responsive ?? {})) {
            if (
                ! ['mobile', 'tablet'].includes(key) ||
                ! override ||
                typeof override !== 'object' ||
                Object.keys(override).some((k) => ! layoutKeys.includes(k as keyof LayoutValues))
            )
                throw Error('Invalid responsive property.');
            validateLayout(override);
        }
        seen.set(layer.id, layer);
        valid(layer.name);
        valid(layer.text, 10000);
        for (const value of [
            layer.w,
            layer.h,
            layer.x,
            layer.y,
            layer.padding,
            layer.gap,
            layer.radius,
            layer.stroke,
            layer.opacity,
            layer.weight,
            layer.size,
        ]) {
            if (! Number.isFinite(value) || Math.abs(value) > 1000000)
                throw Error('Invalid layer dimensions.');
        }
        if (
            ! ['free', 'column', 'row', 'grid'].includes(layer.layout) ||
            (layer.tag !== undefined && (layer.kind !== 'frame' || ! frameTags.includes(layer.tag))) ||
            (layer.font !== projectSans && ! fonts.includes(layer.font)) ||
            ! alignments.includes(layer.align) ||
            typeof layer.fill !== 'string' ||
            ! color.test(layer.fill) ||
            typeof layer.border !== 'string' ||
            ! color.test(layer.border)
        )
            throw Error('Unsupported layer style.');
        const source = layer.source;
        if (layer.kind !== 'vue') {
            if (source) throw Error('Invalid source.');
            continue;
        }
        if (
            ! source ||
            source.vite !== project.id ||
            ! source.path.startsWith(project.name + '/') ||
            source.structure ||
            source.stylesheet ||
            Object.keys(source.nested ?? {}).length
        )
            throw Error('Use saved components from this project. Apply or reset nested changes first.');
        const inputs = await componentInputs(project, source.path.slice(project.name.length + 1));
        checkInputs(inputs, source.values, source.slots);
        outlets.set(layer.id, inputs.slots);
    }
}
function note(spec: Creation) {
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

function page(spec: Creation) {
    const paths = [spec.component, spec.include].filter((p): p is string => !! p);
    const aliases = paths.map((path, i) => {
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
            paths.filter((p) => basename(p) === basename(path)).length === 1
            ? name
            : 'ProjectItem' + (i + 1);
    });
    const imports = paths
        .map((p, i) => 'import ' + aliases[i] + ' from ' + literal(importPath(spec.page!, p)))
        .join('\n');
    const items = aliases
        .map((name, i) => {
            const use = paths[i] === spec.include;
            const bindings = use
                ? Object.entries(spec.values ?? {})
                      .map(([key, v]) => ' :' + key + '="' + encode(JSON.stringify(v)) + '"')
                      .join('')
                : '';
            const slots = use ? Object.entries(spec.slots ?? {}) : [];
            const tag = '            <' + name + bindings;
            if (! slots.length) return tag + ' />';
            return (
                tag +
                '>\n' +
                slots
                    .map(
                        ([key, v]) =>
                            '                <template #' + key + '>' + text(v) + '</template>',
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

async function frameCode(project: Project, path: string, frame: Page) {
    await validateFrame(project, frame);
    return exportVue(frame, frame.nodes[0].id, (dependency) =>
        importPath(path, dependency.slice(project.name.length + 1)),
    );
}

// Draft imports can only be resolved to a validated, generated component.
export async function frameFiles(project: Project, structure?: Structure) {
    const files = new Map<string, string>();
    const paths = new Set<string>();
    for (const { path, frame } of drawnComponents(structure)) {
        const file = await destination(project, path, false);
        const code = await frameCode(project, path, frame);
        if (files.get(file) === code) continue;
        if (paths.has(path.toLowerCase())) throw Error('Two drawings use the same component name.');
        paths.add(path.toLowerCase());
        files.set(file, code);
    }
    for (const step of structure?.steps ?? [])
        if (step.kind === 'extract') {
            const file = await destination(project, step.path, false);
            if (paths.has(step.path.toLowerCase())) throw Error('Choose a unique component name.');
            paths.add(step.path.toLowerCase());
            // Reserve the path only. The template transform fills it from the actual source.
            files.set(file, '');
        }
    return files;
}

export async function generate(project: Project, spec: Creation) {
    if (! spec.component && ! spec.page) throw Error('Choose a page or component.');
    for (const value of [spec.heading, spec.title, spec.accent]) valid(value);
    valid(spec.description, 2000);
    if (! hex.test(spec.accent)) throw Error('Invalid accent.');
    if (spec.include) {
        if (! spec.page) throw Error('Choose a page to use an existing component.');
        checkInputs(await componentInputs(project, spec.include), spec.values, spec.slots);
    } else if (spec.values || spec.slots) throw Error('Select an existing component first.');
    if (spec.frame && ! spec.component) throw Error('Choose a component for the frame.');
    const files: { path: string; code: string; isPage: boolean }[] = [];
    if (spec.component) {
        const code = spec.frame ? await frameCode(project, spec.component, spec.frame) : note(spec);
        files.push({ path: spec.component, code, isPage: false });
    }
    if (spec.page) files.push({ path: spec.page, code: page(spec), isPage: true });
    return files;
}
