import { readFile } from 'node:fs/promises';

import {
    type ComponentInputs,
    type Creation,
    creationKey,
    importPath,
} from '../../core/creation.ts';
import { validImage } from '../../core/images.ts';
import { validLayerStyles } from '../../core/layerStyle.ts';
import {
    frameTags,
    type Layer,
    layoutKeys,
    type LayoutValues,
    limits,
    type Page,
    type PropValue,
} from '../../core/model.ts';
import { alignments, decorations, validFont } from '../../core/typography.ts';
import { isReact } from '../adapter.ts';
import { exportReact } from '../react/export.ts';
import { reactInputs, reactNote, reactPage } from '../react/generate.ts';
import { exportVue } from '../vue/export.ts';
import { vueInputs, vueNote, vuePage } from '../vue/generateVue.ts';
import { loadConfig } from './config.ts';
import { destination } from './destination.ts';
import { reactPictures, vuePictures } from './pictures.ts';
import { fileAt, type Project } from './project.ts';
import { imageAddresses, publicFolder } from './projectImages.ts';
import { drawnComponents, type Structure } from './structure.ts';

// Generate files only from the structured design. Never accept SFC, CSS, import
// specifier or JavaScript strings from a client as a file body.
const hex = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;
const color = /^(?:transparent|#[0-9a-f]{6}(?:[0-9a-f]{2})?|var\(--[a-z][\w-]{0,80}\))$/i;

function valid(value: unknown, limit = 240): asserts value is string {
    if (typeof value !== 'string' || value.includes('\0') || value.length > limit) {
        throw new Error('Invalid text or name.');
    }
}

export async function componentInputs(
    project: Project,
    path: string,
    exportName?: string,
): Promise<ComponentInputs & { exportName?: string }> {
    if (
        typeof path !== 'string' ||
        (isReact(path)
            ? ! /^(?:[\w-]+\/)*[\w-]+\.[jt]sx$/.test(path)
            : ! /^(?:[\w-]+\/)+[\w-]+\.vue$/.test(path) || ! /(^|\/)components\//i.test(path))
    ) {
        throw new Error('Choose a project component.');
    }

    const source = await readFile(await fileAt(project.root, path), 'utf8');

    return isReact(path) ? reactInputs(source, exportName) : vueInputs(source);
}

function checkInputs(
    inputs: ComponentInputs,
    values: Record<string, PropValue> = {},
    slots: Creation['slots'] = {},
): void {
    for (const name of inputs.required) {
        if (! Object.hasOwn(values, name)) {
            throw new Error('Provide required prop ' + name + '.');
        }
    }

    for (const [key, value] of Object.entries(values)) {
        if (
            ! Object.hasOwn(inputs.props, key) ||
            inputs.props[key] !== typeof value ||
            (typeof value === 'number' && ! Number.isFinite(value))
        ) {
            throw new Error('Unsupported component prop ' + key);
        }

        if (typeof value === 'string') {
            valid(value, 10000);
        }
    }

    for (const [name, value] of Object.entries(slots)) {
        if (! inputs.slots.includes(name)) {
            throw new Error('Unsupported slot ' + name);
        }

        valid(value, 2000);
    }
}

function validateLayout(value: Partial<LayoutValues>): void {
    for (const quad of [value.insets, value.corners]) {
        if (
            quad != null &&
            (! Array.isArray(quad) ||
                quad.length !== 4 ||
                ! quad.every((value) => Number.isFinite(value) && value >= 0 && value <= 9999))
        ) {
            throw new Error('Invalid edge dimensions.');
        }
    }

    if (
        (value.font !== undefined && ! validFont(value.font)) ||
        (value.align !== undefined && ! alignments.includes(value.align)) ||
        (value.italic !== undefined && typeof value.italic !== 'boolean') ||
        (value.decoration !== undefined && ! decorations.includes(value.decoration)) ||
        (value.weight !== undefined &&
            (! Number.isInteger(value.weight) ||
                value.weight < 100 ||
                value.weight > 900 ||
                value.weight % 100 !== 0)) ||
        (value.lineHeight !== undefined &&
            (! Number.isFinite(value.lineHeight) ||
                value.lineHeight < 0 ||
                value.lineHeight > 9999)) ||
        (value.spacing !== undefined &&
            (! Number.isFinite(value.spacing) || Math.abs(value.spacing) > 100))
    ) {
        throw new Error('Unsupported typography.');
    }

    for (const coordinate of [value.x, value.y]) {
        if (
            coordinate !== undefined &&
            (! Number.isFinite(coordinate) || Math.abs(coordinate) > 1000000)
        ) {
            throw new Error('Invalid responsive position.');
        }
    }

    for (const key of ['w', 'h', 'padding', 'gap', 'radius', 'size'] as const) {
        const numericValue = value[key];

        if (
            numericValue !== undefined &&
            (! Number.isFinite(numericValue) || numericValue < 0 || numericValue > 1000000)
        ) {
            throw new Error('Invalid responsive dimension.');
        }
    }

    for (const mode of [value.widthMode, value.heightMode]) {
        if (mode !== undefined && ! ['hug', 'fill', 'fixed'].includes(mode)) {
            throw new Error('Invalid size mode.');
        }
    }

    for (const key of [...limits, 'rowGap'] as const) {
        const currentNumericValue = value[key];

        if (
            currentNumericValue != null &&
            (! Number.isFinite(currentNumericValue) ||
                currentNumericValue < 0 ||
                currentNumericValue > 9999)
        ) {
            throw new Error('Invalid size constraint.');
        }
    }

    for (const key of ['columns', 'rows', 'columnSpan', 'rowSpan'] as const) {
        const n = value[key];

        if (n !== undefined && (! Number.isInteger(n) || n < (key === 'rows' ? 0 : 1) || n > 64)) {
            throw new Error('Invalid grid dimension.');
        }
    }

    if (value.wrap !== undefined && typeof value.wrap !== 'boolean') {
        throw new Error('Invalid wrapping mode.');
    }

    if (value.layout !== undefined && ! ['row', 'column', 'free', 'grid'].includes(value.layout)) {
        throw new Error('Invalid layout.');
    }

    if (
        value.justify !== undefined &&
        ! [
            'flex-start',
            'center',
            'flex-end',
            'space-between',
            'space-around',
            'space-evenly',
        ].includes(value.justify)
    ) {
        throw new Error('Invalid distribution.');
    }

    if (
        value.items !== undefined &&
        ! ['flex-start', 'center', 'flex-end', 'stretch'].includes(value.items)
    ) {
        throw new Error('Invalid alignment.');
    }

    if (value.fill !== undefined && (typeof value.fill !== 'string' || ! color.test(value.fill))) {
        throw new Error('Invalid fill.');
    }
}

async function validateFrame(
    project: Project,
    frame: Page,
    react: boolean,
): Promise<Map<string, string>> {
    if (
        ! Array.isArray(frame.nodes) ||
        frame.nodes.length < 1 ||
        frame.nodes.length > 200 ||
        frame.nodes[0].kind !== 'frame' ||
        frame.nodes[0].parent !== null ||
        frame.viteTokens
    ) {
        throw new Error('Select one frame with up to 200 layers.');
    }

    const exports = new Map<string, string>();
    const outlets = new Map<string, string[]>();
    const seen = new Map<string, Layer>();

    for (const [key, value] of Object.entries(frame.tokens)) {
        if (! /^[a-z][\w-]{0,80}$/i.test(key) || typeof value !== 'string' || ! hex.test(value)) {
            throw new Error('Use solid canvas colors.');
        }
    }

    for (const layer of frame.nodes) {
        if (
            ! ['frame', 'rect', 'circle', 'text', 'vue'].includes(layer.kind) &&
            ! (layer.kind === 'image' && validImage(layer.image))
        ) {
            throw new Error(
                'Replace sample images and PlaceCard before creating a file. Choose your own image or a project component.',
            );
        }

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
        ) {
            throw new Error('Invalid frame hierarchy.');
        }

        validateLayout(layer);

        for (const [key, override] of Object.entries(layer.responsive ?? {})) {
            if (
                ! ['mobile', 'tablet'].includes(key) ||
                ! override ||
                typeof override !== 'object' ||
                Object.keys(override).some((key) => ! layoutKeys.includes(key as keyof LayoutValues))
            ) {
                throw new Error('Invalid responsive property.');
            }

            validateLayout(override);
        }

        seen.set(layer.id, layer);
        valid(layer.name);
        valid(layer.text, 10000);
        valid(layer.alt ?? '', 2000);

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
            if (! Number.isFinite(value) || Math.abs(value) > 1000000) {
                throw new Error('Invalid layer dimensions.');
            }
        }

        if (
            ! ['free', 'column', 'row', 'grid'].includes(layer.layout) ||
            (layer.tag !== undefined &&
                (layer.kind !== 'frame' || ! frameTags.includes(layer.tag))) ||
            ! validFont(layer.font) ||
            ! alignments.includes(layer.align) ||
            typeof layer.fill !== 'string' ||
            ! color.test(layer.fill) ||
            typeof layer.border !== 'string' ||
            ! color.test(layer.border) ||
            ! validLayerStyles(layer.styles)
        ) {
            throw new Error('Unsupported layer style.');
        }

        const source = layer.source;

        if (layer.kind !== 'vue') {
            if (source) {
                throw new Error('Invalid source.');
            }

            continue;
        }

        if (
            ! source ||
            source.vite !== project.id ||
            isReact(source.path) !== react ||
            ! source.path.startsWith(project.name + '/') ||
            source.structure ||
            source.stylesheet ||
            Object.keys(source.nested ?? {}).length
        ) {
            throw new Error(
                'Use saved components from this project. Apply or reset nested changes first.',
            );
        }

        const inputs = await componentInputs(
            project,
            source.path.slice(project.name.length + 1),
            source.exportName,
        );

        if (inputs.exportName) {
            exports.set(layer.id, inputs.exportName);
        }

        checkInputs(inputs, source.values, source.slots);
        outlets.set(layer.id, inputs.slots);
    }

    return exports;
}

async function frameCode(project: Project, path: string, frame: Page): Promise<string> {
    const exports = await validateFrame(project, frame, isReact(path));

    function relative(dependency: string): string {
        return importPath(path, dependency.slice(project.name.length + 1));
    }

    const names = frame.nodes.flatMap((layer) => layer.image ?? []);
    let folder: string | undefined;

    if (names.length) {
        const { config } = await loadConfig(project, 'production');
        folder = await publicFolder(project.root, config.publicDir);
    }

    const addresses = await imageAddresses(project, names, path, folder);
    const root = frame.nodes[0].id;

    if (! isReact(path)) {
        return exportVue(frame, root, relative, vuePictures(addresses));
    }

    // The component calls its texts text1, text2 and so on.
    const texts = frame.nodes.map((_, index) => 'text' + (index + 1));
    const { images, imports } = reactPictures(addresses, '', texts);

    return exportReact(frame, root, {
        path,
        relative,
        exports,
        images,
        pictures: imports.values(),
    });
}

// Draft imports can only be resolved to a validated, generated component.
export async function frameFiles(
    project: Project,
    structure?: Structure,
    owner?: string,
): Promise<Map<string, string>> {
    for (const step of structure?.steps ?? []) {
        if (owner && 'path' in step && isReact(step.path) !== isReact(owner)) {
            throw new Error('Choose a component from the same framework.');
        }
    }

    const files = new Map<string, string>();
    const paths = new Set<string>();

    for (const { path, frame } of drawnComponents(structure)) {
        const file = await destination(project, path, false);
        const code = await frameCode(project, path, frame);

        if (files.get(file) === code) {
            continue;
        }

        if (paths.has(creationKey(path))) {
            throw new Error('Two drawings use the same component name.');
        }

        paths.add(creationKey(path));
        files.set(file, code);
    }

    for (const step of structure?.steps ?? []) {
        if (step.kind === 'extract') {
            const file = await destination(project, step.path, false);

            if (paths.has(creationKey(step.path))) {
                throw new Error('Choose a unique component name.');
            }

            paths.add(creationKey(step.path));
            // Reserve the path only. The template transform fills it from the actual source.
            files.set(file, '');
        }
    }

    return files;
}

export async function generate(
    project: Project,
    spec: Creation,
): Promise<{ path: string; code: string; isPage: boolean }[]> {
    if (! spec.component && ! spec.page) {
        throw new Error('Choose a page or component.');
    }

    for (const value of [spec.heading, spec.title, spec.accent]) {
        valid(value);
    }

    valid(spec.description, 2000);

    if (! hex.test(spec.accent)) {
        throw new Error('Invalid accent.');
    }

    const react = isReact(spec.page ?? spec.component!);

    if (
        [spec.component, spec.include, spec.insert?.path].some(
            (path) => path && isReact(path) !== react,
        )
    ) {
        throw new Error('Choose files from the same framework.');
    }

    let exportName: string | undefined;

    if (spec.include) {
        if (! spec.page) {
            throw new Error('Choose a page to use an existing component.');
        }

        const inputs = await componentInputs(project, spec.include);
        checkInputs(inputs, spec.values, spec.slots);
        exportName = inputs.exportName;
    } else if (spec.values || spec.slots) {
        throw new Error('Select an existing component first.');
    }

    if (spec.frame && ! spec.component) {
        throw new Error('Choose a component for the frame.');
    }

    const files: { path: string; code: string; isPage: boolean }[] = [];

    if (spec.component) {
        let code;

        if (spec.frame) {
            code = await frameCode(project, spec.component, spec.frame);
        } else if (react) {
            code = reactNote(spec);
        } else {
            code = vueNote(spec);
        }

        files.push({ path: spec.component, code, isPage: false });
    }

    if (spec.page) {
        files.push({
            path: spec.page,
            code: react ? reactPage(spec, exportName) : vuePage(spec),
            isPage: true,
        });
    }

    return files;
}
