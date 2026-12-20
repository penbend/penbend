import { randomBytes } from 'node:crypto';

import { editRow, moveRows } from '../core/layerActions.ts';
import {
    bindMetric,
    compatible,
    detachEdits,
    keys,
    updateMetric,
} from '../core/metrics.ts';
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
import { exportVue, styleFor, variables } from '../frameworks/vue/export.ts';
import { registry, validate } from './tools.ts';

import type { DesignDoc } from '../core/document.ts';

// Every input has passed the corresponding schema before dispatch.
export type Input = Record<string, unknown>
type ReadArgs = {
    canvas: string
    id: string
    parent?: string
    kind?: Layer['kind']
    format?: 'tsx' | 'jsx'
    query?: string
    token?: string
    depth?: number
    breakpoint?: 'base' | 'tablet' | 'mobile'
}
type EditArgs = Input & {
    canvas: string
    version: number
    id: string
    ids: string[]
    name: string
    kind: Layer['kind']
    parent?: string
    owner: string
    slot: string
    before?: string
    beforeText?: boolean
    html: string
    text: string
    x?: number
    y?: number
    dx?: number
    dy?: number
    width: number
    style: Input
    values: Input
    keys: string[]
    token: string
    property: Parameters<typeof compatible>[0] | 'fill' | 'border'
    operations: Array<{ tool: string; args: Input }>
}
type EditResult = { id?: string; ids?: string[]; token?: string; results?: EditResult[] }

export function check(value: unknown, message: string): asserts value {
    if (! value) throw Error(message);
}
const color = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
function paint(page: Page, value: string) {
    const key = /^var\(--([a-z][\w-]*)\)$/i.exec(value)?.[1];
    check(
        color.test(value) || (key && Object.hasOwn(page.tokens, key)),
        'Use a hex color or a defined var(--token).',
    );
}
export function style(page: Page, n: Layer, patch: Input) {
    check(Object.keys(patch).length, 'Provide at least one field.');
    for (const k of ['fill', 'border']) if (k in patch) paint(page, String(patch[k]));
    if ('font' in patch) check(/^[\w ,.'"-]+$/.test(String(patch.font)), 'Invalid font family.');
    if ('text' in patch) check(n.kind === 'text', 'Use set_slot_text for instance content.');
    if ('layout' in patch) check(n.kind === 'frame', 'Choose a frame for layout.');
    if ('name' in patch) check(typeof patch.name === 'string' && patch.name.trim(), 'Use a nonempty layer name.');
    if ('padding' in patch) delete n.insets;
    if ('radius' in patch) delete n.corners;
    Object.assign(n, patch);
}
function summary(n: Layer) {
    return {
        id: n.id,
        name: n.name,
        kind: n.kind,
        parent: n.parent,
        hidden: n.hidden,
        locked: n.locked,
        w: n.w,
        h: n.h,
    };
}
function uses(n: Layer, token: string) {
    return (
        Object.values(n.metricLinks ?? {}).includes(token) ||
        [n, ...Object.values(n.responsive ?? {})].some(
            (s) =>
                s.fill === 'var(--' + token + ')' ||
                ('border' in s && s.border === 'var(--' + token + ')'),
        )
    );
}
export function primitives(values: Input = {}) {
    const safe: Record<string, PropValue> = {};
    for (const [key, value] of Object.entries(values)) {
        check(
            validSlotName(key) &&
                ! /^(?:on|key$|ref(?:For|Key)?$|is$|class$|style$|innerHTML$|textContent$)/i.test(key),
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
export function getCanvas(doc: DesignDoc, id: string) {
    const canvas = doc.canvases.find((c) => c.id === id);
    check(canvas, 'Unknown canvas. Call get_basic_info.');
    return canvas;
}
export function getLayer(page: Page, id: string, editable = false) {
    const n = node(page, id);
    check(n, 'Unknown layer ' + id);
    if (editable) check(! blockedLayer(page, id), 'Layer or an ancestor is hidden or locked.');
    return n;
}
export function parentId(page: Page, id?: string) {
    if (! id || id === 'root') return null;
    check(getLayer(page, id, true).kind === 'frame', 'Choose a frame or use move_into_slot.');
    return id;
}
export function read(doc: DesignDoc, tool: string, a: ReadArgs) {
    if (tool === 'get_basic_info')
        return {
            active: doc.active,
            canvases: doc.canvases.map((c) => ({
                id: c.id,
                name: c.name,
                layers: c.page.nodes.length,
                bounds: bounds(c.page),
                roots: children(c.page, null).map(summary),
            })),
        };
    if (tool === 'read_file') return { document: doc };
    const { page } = getCanvas(doc, a.canvas);
    const layers = () => ordered(page);
    switch (tool) {
        case 'get_tree_summary': {
            function tree(n: Layer, depth: number): unknown {
                const list = children(page, n.id);
                return {
                    ...summary(n),
                    children: depth > 0 ? list.map((c) => tree(c, depth - 1)) : list.length,
                };
            }
            const roots = a.id ? [getLayer(page, a.id)] : children(page, null);
            return { tree: roots.map((n) => tree(n, a.depth ?? 8)) };
        }
        case 'get_layer':
            return { layer: getLayer(page, a.id), origin: absolute(page, a.id) };
        case 'get_children':
            return {
                children: children(
                    page,
                    a.parent && a.parent !== 'root' ? getLayer(page, a.parent).id : null,
                ).map(summary),
            };
        case 'find_layers':
        case 'find_token_usage':
            return {
                matches: layers()
                    .filter(
                        (n) =>
                            (! a.kind || a.kind === n.kind) &&
                            (! a.token || uses(n, a.token)) &&
                            (! a.query ||
                                [n.name, n.kind === 'text' ? n.text : '', n.source?.path]
                                    .join(' ')
                                    .toLowerCase()
                                    .includes(a.query.toLowerCase())),
                    )
                    .map(summary),
            };
        case 'get_layer_styles': {
            const d = atBreakpoint(page, a.breakpoint ?? 'base');
            return { css: styleFor(d, getLayer(d, a.id)), variables: variables(d) };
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
                    .filter((n) => n.source)
                    .map((n) => ({ ...summary(n), source: n.source, linked: n.linked })),
            };
        case 'get_slot_contents': {
            const n = getLayer(page, a.id);
            check(n.source, 'Choose a component instance.');
            return {
                slots: n.source.slots ?? {},
                layers: children(page, n.id).map((c) => ({
                    ...summary(c),
                    slot: c.slotName,
                    beforeText: c.beforeText,
                })),
            };
        }
        case 'export_react':
            if (a.id) check(getLayer(page, a.id).kind === 'frame', 'Pass a frame or omit id.');
            return { react: exportReact(page, a.id, { path: a.format === 'jsx' ? 'CanvasDesign.jsx' : 'CanvasDesign.tsx' }) };
        case 'export_vue':
            if (a.id) check(getLayer(page, a.id).kind === 'frame', 'Pass a frame or omit id.');
            return { vue: exportVue(page, a.id) };
        default:
            throw Error('Unknown read operation.');
    }
}
function canvasName(doc: DesignDoc, name: string, except?: string) {
    const next = name.trim();
    check(
        next &&
            ! doc.canvases.some((c) => c.id !== except && c.name.toLowerCase() === next.toLowerCase()),
        'Choose a unique canvas name.',
    );
    return next;
}
export async function edit(doc: DesignDoc, tool: string, input: Input): Promise<EditResult> {
    const a = input as EditArgs;
    if (tool === 'create_canvas' || tool === 'duplicate_canvas') {
        const id = randomBytes(16).toString('hex');
        const page = tool === 'create_canvas' ? empty() : copy(getCanvas(doc, a.canvas).page);
        doc.canvases.push({ id, page, name: canvasName(doc, a.name) });
        return { id };
    }
    const canvas = getCanvas(doc, a.canvas);
    if (tool === 'rename_canvas') {
        canvas.name = canvasName(doc, a.name, canvas.id);
        return { id: canvas.id };
    }
    const page = canvas.page;
    const { version, canvas: canvasId, parent, id, kind, ...fields } = a;
    if (tool === 'apply_batch') {
        const results: EditResult[] = [];
        for (const item of a.operations) {
            const spec = registry.find((t) => t.name === item.tool);
            check(
                spec?.mode === 'edit' &&
                    ! ['apply_batch', 'duplicate_canvas', 'create_canvas', 'rename_canvas'].includes(
                        item.tool,
                    ),
                'Only layer, layout, instance and token edits are supported in batches.',
            );
            const args: Input = { ...item.args, version, canvas: canvasId };
            const ref = (s: string) => {
                if (! /^\$\d+$/.test(s)) return s;
                const id = results[Number(s.slice(1))]?.id;
                check(id, 'Use an earlier operation with a layer ID.');
                return id;
            };
            for (const k of ['id', 'owner', 'before', 'parent'])
                if (typeof args[k] === 'string') args[k] = ref(args[k]);
            if (Array.isArray(args.ids)) args.ids = args.ids.map(ref);
            validate(spec.inputSchema, args);
            results.push(await edit(doc, item.tool, args));
        }
        return { results };
    }
    if (tool === 'write_html') {
        const { writeHtml } = await import('./html.ts');
        return writeHtml(page, a.html, parentId(page, parent), a.x ?? 0, a.y ?? 0);
    }
    if (tool === 'add_layer') {
        const n = add(page, kind, 0, 0, parentId(page, parent));
        if (Object.keys(fields).length) style(page, n, fields);
        return { id: n.id };
    }
    if (tool === 'update_styles') {
        for (const key of a.ids) style(page, getLayer(page, key, true), a.style);
        return { ids: a.ids };
    }
    if (a.token)
        check(
            /^[a-z][a-z0-9-]*$/i.test(a.token) && ! (a.token in Object.prototype),
            'Invalid token name.',
        );
    if (tool === 'set_color_token') {
        check(
            typeof a.value === 'string' && color.test(a.value) && ! Object.hasOwn(page.metrics ?? {}, a.token),
            'Use a hex color and a distinct color token name.',
        );
        page.tokens[a.token] = a.value;
        return { token: a.token };
    }
    if (tool === 'set_metric_token') {
        check(
            ! Object.hasOwn(page.tokens, a.token) && keys.some((k) => compatible(k, a.token)),
            'Use a suitable metric name such as space-md or radius-lg.',
        );
        check(typeof a.value === 'number', 'Use a numeric metric.');
        updateMetric(page, a.token, a.value);
        return { token: a.token };
    }
    if (tool === 'delete_token') {
        check(
            Object.hasOwn(page.tokens, a.token) || Object.hasOwn(page.metrics ?? {}, a.token),
            'Unknown token.',
        );
        check(
            ! [...page.nodes, ...(page.definitions ?? [])].some((n) => uses(n, a.token)) &&
                ! Object.values(page.tokens).some((v) => v.includes('var(--' + a.token + ')')),
            'Token is still in use.',
        );
        delete page.tokens[a.token];
        if (page.metrics) delete page.metrics[a.token];
        return { token: a.token };
    }
    const n = getLayer(page, id);
    if (tool === 'set_visibility' || tool === 'set_locked') {
        const key = tool === 'set_visibility' ? 'hidden' : 'locked';
        if (!! n[key] !== a[key]) check(editRow(page, id, key), 'Parent is locked or hidden.');
        return { id };
    }
    getLayer(page, id, true);
    switch (tool) {
        case 'edit_layer':
        case 'set_layout':
        case 'set_text_content':
            if (tool === 'set_layout') check(n.kind === 'frame', 'Choose a frame.');
            if (fields.name && fields.name !== n.name)
                check(editRow(page, id, 'name', fields.name), 'Invalid name.');
            style(page, n, fields);
            break;
        case 'set_breakpoint': {
            style(page, copy(n), a.style);
            const key = a.breakpoint as 'mobile' | 'tablet';
            n.responsive ??= {};
            n.responsive[key] = { ...n.responsive[key], ...a.style };
            break;
        }
        case 'clear_breakpoint':
            if (n.responsive) delete n.responsive[a.breakpoint as 'mobile' | 'tablet'];
            break;
        case 'duplicate_layer':
            return { id: cloneTree(page, id, a.dx, a.dy).id };
        case 'delete_layer':
            check(
                ! descendants(page, id).some((c) => c.locked),
                'Unlock descendants before deleting this layer.',
            );
            removeTree(page, id);
            break;
        case 'move_layer':
            check(
                moveRows(page, [id], { parent: parentId(page, parent), before: a.before }),
                'Invalid move or cycle.',
            );
            break;
        case 'move_into_slot':
            if (isReact(getLayer(page, a.owner).source?.path ?? ''))
                check(a.slot === 'default', 'Use the default slot for React children.');
            check(
                moveRows(page, [id], { parent: a.owner, slotName: a.slot, beforeText: a.beforeText }),
                'Choose an unlinked component and a static slot.',
            );
            break;
        case 'bind_token':
            if (a.property === 'fill' || a.property === 'border') {
                check(Object.hasOwn(page.tokens, a.token), 'Unknown color token.');
                style(page, n, { [a.property]: 'var(--' + a.token + ')' });
            } else {
                check(
                    Object.hasOwn(page.metrics ?? {}, a.token) && compatible(a.property, a.token),
                    'Incompatible or missing metric.',
                );
                if (a.property === 'padding') delete n.insets;
                if (a.property === 'radius') delete n.corners;
                bindMetric(page, n, a.property, a.token);
            }
            break;
        case 'set_slot_text':
        case 'set_instance_props':
        case 'reset_instance_props': {
            check(n.source, 'Choose a component instance.');
            const source = copy(n.source);
            if (tool === 'set_slot_text') {
                if (isReact(source.path)) check(a.slot === 'default', 'Use the default slot for React children.');
                check(validSlotName(a.slot), 'Invalid slot name.');
                source.slots = { ...source.slots, [a.slot]: a.text };
            } else if (tool === 'reset_instance_props') {
                for (const k of a.keys) delete source.values[k];
            } else source.values = { ...source.values, ...primitives(a.values) };
            setSource(page, n, source);
            break;
        }
        case 'set_viewport': {
            check(
                n.source && ! n.parent && (a.all === true) !== (a.width !== undefined),
                'Choose a root component layer and either all:true or width.',
            );
            check(
                ! a.all || ! children(page, n.id).some((c) => c.slotName),
                'Multi-size views do not support slotted layers.',
            );
            return { id: setViewport(page, id, a.all ? 'all' : a.width) };
        }
        default:
            throw Error('Unknown edit.');
    }
    return { id };
}
export function finalize(doc: DesignDoc) {
    for (const { page } of doc.canvases) {
        detachEdits(page);
        check(page.nodes.length <= 5000, 'Too many layers on this canvas.');
        for (const n of page.nodes) {
            let depth = 0;
            for (let p = n.parent; p; p = node(page, p)?.parent ?? null)
                check(++ depth <= 100, 'Layer nesting is too deep.');
        }
    }
}
