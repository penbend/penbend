import { randomBytes } from 'node:crypto';

import { editRow, moveRows } from '../core/layerActions.ts';
import { layerPatch, validLayerStyles } from '../core/layerStyle.ts';
import { bindMetric, compatible, detachEdits, keys, updateMetric } from '../core/metrics.ts';
import {
    absolute,
    add,
    atBreakpoint,
    blockedLayer,
    bounds,
    children,
    cloneTree,
    copy,
    descendants,
    empty,
    type Layer,
    node,
    ordered,
    type Page,
    type PropValue,
    removeTree,
    setSource,
    setViewport,
    validSlotName,
} from '../core/model.ts';
import { isReact } from '../frameworks/adapter.ts';
import { exportReact } from '../frameworks/react/export.ts';
import { styleFor, variables } from '../frameworks/shared/export.ts';
import { exportVue } from '../frameworks/vue/export.ts';
import { estimateText } from './estimate.ts';
import { registry, validate } from './tools.ts';

import type { DesignDoc } from '../core/document.ts';

// Every input has passed the corresponding schema before dispatch.
export type Input = Record<string, unknown>;

interface ReadArgs extends Input {
    canvas: string;
    id: string;
    parent?: string;
    kind?: Layer['kind'];
    format?: 'tsx' | 'jsx';
    query?: string;
    token?: string;
    depth?: number;
    breakpoint?: 'base' | 'tablet' | 'mobile';
}

type EditArgs = Input & {
    canvas: string;
    version: number;
    id: string;
    ids: string[];
    name: string;
    kind: Layer['kind'];
    parent?: string;
    owner: string;
    slot: string;
    before?: string;
    beforeText?: boolean;
    html: string;
    text: string;
    x?: number;
    y?: number;
    dx?: number;
    dy?: number;
    width: number;
    style: Input;
    values: Input;
    keys: string[];
    token: string;
    property: Parameters<typeof compatible>[0] | 'fill' | 'border';
    operations: Array<{ tool: string; args: Input }>;
};

export interface EditResult {
    id?: string;
    ids?: string[];
    // What is different from the HTML that the agent wrote.
    changed?: string[];
    token?: string;
    results?: EditResult[];
}

// The layers that an edit made or changed. The tokens of a canvas have no place on it.
export function changedLayers({ id, ids, results }: EditResult): string[] {
    const nested = (results ?? []).flatMap(changedLayers);

    return [...new Set([...(id ? [id] : []), ...(ids ?? []), ...nested])];
}

export function check(value: unknown, message: string): asserts value {
    if (! value) {
        throw new Error(message);
    }
}

const color = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;

function paint(page: Page, value: string): void {
    const key = /^var\(--([a-z][\w-]*)\)$/i.exec(value)?.[1];
    check(
        color.test(value) || (key && Object.hasOwn(page.tokens, key)),
        'Use a hex color or a defined var(--token).',
    );
}

export function style(page: Page, currentLayer: Layer, patch: Input): void {
    check(Object.keys(patch).length, 'Provide at least one field.');

    for (const key of ['fill', 'border']) {
        if (key in patch) {
            paint(page, String(patch[key]));
        }
    }

    if ('font' in patch) {
        check(/^[\w ,.'"-]+$/.test(String(patch.font)), 'Invalid font family.');
    }

    if ('text' in patch) {
        check(currentLayer.kind === 'text', 'Use set_slot_text for instance content.');
    }

    if ('layout' in patch) {
        check(currentLayer.kind === 'frame', 'Choose a frame for layout.');
    }

    if ('name' in patch) {
        check(typeof patch.name === 'string' && patch.name.trim(), 'Use a nonempty layer name.');
    }

    if ('padding' in patch) {
        delete currentLayer.insets;
    }

    if ('radius' in patch) {
        delete currentLayer.corners;
    }

    const { styles, ...fields } = patch;
    Object.assign(currentLayer, fields);

    if (styles) {
        check(
            Object.values(styles).every((value) => typeof value === 'string'),
            'Use CSS text.',
        );

        for (const [, token] of JSON.stringify(styles).matchAll(/var\(--([\w-]+)\)/g)) {
            check(Object.hasOwn(page.tokens, token), 'Unknown color token.');
        }

        Object.assign(currentLayer, layerPatch(currentLayer, styles as Layer['styles'] & {}));
        check(validLayerStyles(currentLayer.styles), 'Unsupported CSS.');
    }
}

interface LayerSummary {
    id: string;
    name: string;
    kind: Layer['kind'];
    parent: string | null;
    hidden: boolean | undefined;
    locked: boolean | undefined;
    w: number;
    h: number;
}

function summary(layer: Layer): LayerSummary {
    return {
        id: layer.id,
        name: layer.name,
        kind: layer.kind,
        parent: layer.parent,
        hidden: layer.hidden,
        locked: layer.locked,
        w: layer.w,
        h: layer.h,
    };
}

function uses(layer: Layer, token: string): boolean {
    return (
        Object.values(layer.metricLinks ?? {}).includes(token) ||
        Object.values(layer.styles ?? {}).some((value) => value.includes('var(--' + token + ')')) ||
        [layer, ...Object.values(layer.responsive ?? {})].some(
            (slot) =>
                slot.fill === 'var(--' + token + ')' ||
                ('border' in slot && slot.border === 'var(--' + token + ')'),
        )
    );
}

export function primitives(values: Input = {}): Record<string, PropValue> {
    const safe: Record<string, PropValue> = {};

    for (const [key, value] of Object.entries(values)) {
        check(
            validSlotName(key) &&
                ! /^(?:on|key$|ref(?:For|Key)?$|is$|class$|style$|innerHTML$|textContent$)/i.test(
                    key,
                ),
            'Unsupported prop ' + key,
        );
        check(
            (typeof value === 'string' && value.length <= 10000) ||
                typeof value === 'boolean' ||
                (typeof value === 'number' && Number.isFinite(value)),
            'Use a primitive prop value.',
        );
        safe[key] = value;
    }

    return safe;
}

export function getCanvas(
    document: DesignDoc,
    id: string,
): { id: string; name: string; page: Page } {
    const canvas = document.canvases.find((canvas) => canvas.id === id);
    check(canvas, 'Unknown canvas. Call get_basic_info.');

    return canvas;
}

export function getLayer(page: Page, id: string, editable = false): Layer {
    const currentLayer = node(page, id);
    check(currentLayer, 'Unknown layer ' + id);

    if (editable) {
        check(! blockedLayer(page, id), 'Layer or an ancestor is hidden or locked.');
    }

    return currentLayer;
}

export function parentId(page: Page, id?: string): string | null {
    if (! id || id === 'root') {
        return null;
    }

    check(getLayer(page, id, true).kind === 'frame', 'Choose a frame or use move_into_slot.');

    return id;
}

type Summary = ReturnType<typeof summary>;

interface ReadResult {
    active?: string;
    canvases?: {
        id: string;
        name: string;
        layers: number;
        bounds: ReturnType<typeof bounds>;
        roots: Summary[];
    }[];
    document?: DesignDoc;
    tree?: unknown[];
    layer?: Layer;
    origin?: ReturnType<typeof absolute>;
    children?: Summary[];
    matches?: Summary[];
    css?: ReturnType<typeof styleFor>;
    variables?: ReturnType<typeof variables>;
    colors?: Page['tokens'];
    metrics?: Page['metrics'];
    projectOverrides?: Page['viteTokens'];
    instances?: (Summary & Pick<Layer, 'source' | 'linked'>)[];
    slots?: Record<string, string>;
    layers?: (Summary & { slot?: string; beforeText?: boolean })[];
    vue?: string;
    react?: string;
}

export function read(currentDocument: DesignDoc, tool: string, input: ReadArgs): ReadResult {
    if (tool === 'get_basic_info') {
        return {
            active: currentDocument.active,
            canvases: currentDocument.canvases.map((canvas) => ({
                id: canvas.id,
                name: canvas.name,
                layers: canvas.page.nodes.length,
                bounds: bounds(canvas.page),
                roots: children(canvas.page, null).map(summary),
            })),
        };
    }

    if (tool === 'read_file') {
        return { document: currentDocument };
    }

    const { page } = getCanvas(currentDocument, input.canvas);

    function layers(): Layer[] {
        return ordered(page);
    }

    switch (tool) {
        case 'get_tree_summary': {
            function tree(layer: Layer, depth: number): unknown {
                const list = children(page, layer.id);

                return {
                    ...summary(layer),
                    children:
                        depth > 0
                            ? list.map((currentLayer) => tree(currentLayer, depth - 1))
                            : list.length,
                };
            }

            const roots = input.id ? [getLayer(page, input.id)] : children(page, null);

            return { tree: roots.map((layer) => tree(layer, input.depth ?? 8)) };
        }

        case 'get_layer':
            return { layer: getLayer(page, input.id), origin: absolute(page, input.id) };
        case 'get_children':
            return {
                children: children(
                    page,
                    input.parent && input.parent !== 'root'
                        ? getLayer(page, input.parent).id
                        : null,
                ).map(summary),
            };
        case 'find_layers':
        case 'find_token_usage':
            return {
                matches: layers()
                    .filter(
                        (layer) =>
                            (! input.kind || input.kind === layer.kind) &&
                            (! input.token || uses(layer, input.token)) &&
                            (! input.query ||
                                [
                                    layer.name,
                                    layer.kind === 'text' ? layer.text : '',
                                    layer.source?.path,
                                ]
                                    .join(' ')
                                    .toLowerCase()
                                    .includes(input.query.toLowerCase())),
                    )
                    .map(summary),
            };
        case 'get_layer_styles': {
            const currentPage = atBreakpoint(page, input.breakpoint ?? 'base');

            return {
                css: styleFor(currentPage, getLayer(currentPage, input.id)),
                variables: variables(currentPage),
            };
        }

        case 'get_tokens':
            return {
                colors: page.tokens,
                metrics: page.metrics ?? {},
                projectOverrides: page.viteTokens ?? {},
            };
        case 'list_instances':
            return {
                instances: layers()
                    .filter((layer) => layer.source)
                    .map((layer) => ({
                        ...summary(layer),
                        source: layer.source,
                        linked: layer.linked,
                    })),
            };
        case 'get_slot_contents': {
            const n = getLayer(page, input.id);
            check(n.source, 'Choose a component instance.');

            return {
                slots: n.source.slots ?? {},
                layers: children(page, n.id).map((layer) => ({
                    ...summary(layer),
                    slot: layer.slotName,
                    beforeText: layer.beforeText,
                })),
            };
        }

        case 'export_react':
            if (input.id) {
                check(getLayer(page, input.id).kind === 'frame', 'Pass a frame or omit id.');
            }

            return {
                react: exportReact(page, input.id, {
                    path: input.format === 'jsx' ? 'CanvasDesign.jsx' : 'CanvasDesign.tsx',
                }),
            };
        case 'export_vue':
            if (input.id) {
                check(getLayer(page, input.id).kind === 'frame', 'Pass a frame or omit id.');
            }

            return { vue: exportVue(page, input.id) };
        default:
            throw new Error('Unknown read operation.');
    }
}

function canvasName(document: DesignDoc, name: string, except?: string): string {
    const next = name.trim();
    check(
        next &&
            ! document.canvases.some(
                (canvas) =>
                    canvas.id !== except && canvas.name.toLowerCase() === next.toLowerCase(),
            ),
        'Choose a unique canvas name.',
    );

    return next;
}

export async function edit(document: DesignDoc, tool: string, input: Input): Promise<EditResult> {
    const currentInput = input as EditArgs;

    if (tool === 'create_canvas' || tool === 'duplicate_canvas') {
        const id = randomBytes(16).toString('hex');
        const page =
            tool === 'create_canvas'
                ? empty()
                : copy(getCanvas(document, currentInput.canvas).page);
        document.canvases.push({ id, page, name: canvasName(document, currentInput.name) });

        return { id };
    }

    const canvas = getCanvas(document, currentInput.canvas);

    if (tool === 'rename_canvas') {
        canvas.name = canvasName(document, currentInput.name, canvas.id);

        return { id: canvas.id };
    }

    const page = canvas.page;
    const { version, canvas: canvasId, parent, id, kind, ...fields } = currentInput;

    if (tool === 'apply_batch') {
        const results: EditResult[] = [];

        for (const item of currentInput.operations) {
            const spec = registry.find((currentTool) => currentTool.name === item.tool);
            check(
                spec?.mode === 'edit' &&
                    ! ['apply_batch', 'duplicate_canvas', 'create_canvas', 'rename_canvas'].includes(
                        item.tool,
                    ),
                'Only layer, layout, instance and token edits are supported in batches.',
            );
            const args: Input = { ...item.args, version, canvas: canvasId };

            function ref(source: string): string {
                if (! /^\$\d+$/.test(source)) {
                    return source;
                }

                const id = results[Number(source.slice(1))]?.id;
                check(id, 'Use an earlier operation with a layer ID.');

                return id;
            }

            for (const currentKey of ['id', 'owner', 'before', 'parent']) {
                if (typeof args[currentKey] === 'string') {
                    args[currentKey] = ref(args[currentKey]);
                }
            }

            if (Array.isArray(args.ids)) {
                args.ids = args.ids.map(ref);
            }

            validate(spec.inputSchema, args);
            results.push(await edit(document, item.tool, args));
        }

        return { results };
    }

    if (tool === 'write_html') {
        const { writeHtml } = await import('./html.ts');

        return writeHtml(
            page,
            currentInput.html,
            parentId(page, parent),
            currentInput.x ?? 0,
            currentInput.y ?? 0,
        );
    }

    if (tool === 'add_layer') {
        const currentLayer = add(page, kind, 0, 0, parentId(page, parent));

        if (Object.keys(fields).length) {
            style(page, currentLayer, fields);
        }

        // A text without a size follows its content, as in a browser.
        if (kind === 'text') {
            currentLayer.widthMode ??= fields.w === undefined ? 'hug' : undefined;
            currentLayer.heightMode ??= fields.h === undefined ? 'hug' : undefined;
            estimateText(currentLayer);
        }

        return { id: currentLayer.id };
    }

    if (tool === 'update_styles') {
        for (const key of currentInput.ids) {
            style(page, getLayer(page, key, true), currentInput.style);
        }

        return { ids: currentInput.ids };
    }

    if (currentInput.token) {
        check(
            /^[a-z][a-z0-9-]*$/i.test(currentInput.token) &&
                ! (currentInput.token in Object.prototype),
            'Invalid token name.',
        );
    }

    if (tool === 'set_color_token') {
        check(
            typeof currentInput.value === 'string' &&
                color.test(currentInput.value) &&
                ! Object.hasOwn(page.metrics ?? {}, currentInput.token),
            'Use a hex color and a distinct color token name.',
        );
        page.tokens[currentInput.token] = currentInput.value;

        return { token: currentInput.token };
    }

    if (tool === 'set_metric_token') {
        check(
            ! Object.hasOwn(page.tokens, currentInput.token) &&
                keys.some((metric) => compatible(metric, currentInput.token)),
            'Use a suitable metric name such as space-md or radius-lg.',
        );
        check(typeof currentInput.value === 'number', 'Use a numeric metric.');
        updateMetric(page, currentInput.token, currentInput.value);

        return { token: currentInput.token };
    }

    if (tool === 'delete_token') {
        check(
            Object.hasOwn(page.tokens, currentInput.token) ||
                Object.hasOwn(page.metrics ?? {}, currentInput.token),
            'Unknown token.',
        );
        check(
            ! [...page.nodes, ...(page.definitions ?? [])].some((layer) =>
                uses(layer, currentInput.token),
            ) &&
                ! Object.values(page.tokens).some((value) =>
                    value.includes('var(--' + currentInput.token + ')'),
                ),
            'Token is still in use.',
        );
        delete page.tokens[currentInput.token];

        if (page.metrics) {
            delete page.metrics[currentInput.token];
        }

        return { token: currentInput.token };
    }

    const n = getLayer(page, id);

    if (tool === 'set_visibility' || tool === 'set_locked') {
        const key = tool === 'set_visibility' ? 'hidden' : 'locked';

        if (!! n[key] !== currentInput[key]) {
            check(editRow(page, id, key), 'Parent is locked or hidden.');
        }

        return { id };
    }

    getLayer(page, id, true);

    switch (tool) {
        case 'edit_layer':
        case 'set_layout':
        case 'set_text_content':
            if (tool === 'set_layout') {
                check(n.kind === 'frame', 'Choose a frame.');
            }

            if (fields.name && fields.name !== n.name) {
                check(editRow(page, id, 'name', fields.name), 'Invalid name.');
            }

            style(page, n, fields);

            if (n.kind === 'text') {
                estimateText(n);
            }

            break;
        case 'set_breakpoint': {
            style(page, copy(n), currentInput.style);
            const key = currentInput.breakpoint as 'mobile' | 'tablet';
            n.responsive ??= {};
            n.responsive[key] = { ...n.responsive[key], ...currentInput.style };
            break;
        }

        case 'clear_breakpoint':
            if (n.responsive) {
                delete n.responsive[currentInput.breakpoint as 'mobile' | 'tablet'];
            }

            break;
        case 'duplicate_layer':
            return { id: cloneTree(page, id, currentInput.dx, currentInput.dy).id };
        case 'delete_layer':
            check(
                ! descendants(page, id).some((layer) => layer.locked),
                'Unlock descendants before deleting this layer.',
            );
            removeTree(page, id);
            break;
        case 'move_layer':
            check(
                moveRows(page, [id], {
                    parent: parentId(page, parent),
                    before: currentInput.before,
                }),
                'Invalid move or cycle.',
            );
            break;
        case 'move_into_slot':
            if (isReact(getLayer(page, currentInput.owner).source?.path ?? '')) {
                check(currentInput.slot === 'default', 'Use the default slot for React children.');
            }

            check(
                moveRows(page, [id], {
                    parent: currentInput.owner,
                    slotName: currentInput.slot,
                    beforeText: currentInput.beforeText,
                }),
                'Choose an unlinked component and a static slot.',
            );
            break;
        case 'bind_token':
            if (currentInput.property === 'fill' || currentInput.property === 'border') {
                check(Object.hasOwn(page.tokens, currentInput.token), 'Unknown color token.');
                style(page, n, { [currentInput.property]: 'var(--' + currentInput.token + ')' });
            } else {
                check(
                    Object.hasOwn(page.metrics ?? {}, currentInput.token) &&
                        compatible(currentInput.property, currentInput.token),
                    'Incompatible or missing metric.',
                );

                if (currentInput.property === 'padding') {
                    delete n.insets;
                }

                if (currentInput.property === 'radius') {
                    delete n.corners;
                }

                bindMetric(page, n, currentInput.property, currentInput.token);
            }

            break;
        case 'set_slot_text':
        case 'set_instance_props':
        case 'reset_instance_props': {
            check(n.source, 'Choose a component instance.');
            const source = copy(n.source);

            if (tool === 'set_slot_text') {
                if (isReact(source.path)) {
                    check(
                        currentInput.slot === 'default',
                        'Use the default slot for React children.',
                    );
                }

                check(validSlotName(currentInput.slot), 'Invalid slot name.');
                source.slots = { ...source.slots, [currentInput.slot]: currentInput.text };
            } else if (tool === 'reset_instance_props') {
                for (const k of currentInput.keys) {
                    delete source.values[k];
                }
            } else {
                source.values = { ...source.values, ...primitives(currentInput.values) };
            }

            setSource(page, n, source);
            break;
        }

        case 'set_viewport': {
            check(
                n.source &&
                    ! n.parent &&
                    (currentInput.all === true) !== (currentInput.width !== undefined),
                'Choose a root component layer and either all:true or width.',
            );
            check(
                ! currentInput.all || ! children(page, n.id).some((layer) => layer.slotName),
                'Multi-size views do not support slotted layers.',
            );

            return { id: setViewport(page, id, currentInput.all ? 'all' : currentInput.width) };
        }

        default:
            throw new Error('Unknown edit.');
    }

    return { id };
}

export function finalize(document: DesignDoc): void {
    for (const { page } of document.canvases) {
        detachEdits(page);
        check(page.nodes.length <= 5000, 'Too many layers on this canvas.');

        for (const layer of page.nodes) {
            let depth = 0;

            for (
                let parentId = layer.parent;
                parentId;
                parentId = node(page, parentId)?.parent ?? null
            ) {
                check(++depth <= 100, 'Layer nesting is too deep.');
            }
        }
    }
}
