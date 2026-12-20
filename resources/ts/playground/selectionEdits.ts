import { union } from './geometry.ts';
import {
    absolute,
    add,
    type Box,
    type Breakpoint,
    children,
    copy,
    descendants,
    type Layer,
    node,
    ordered,
    type Page,
    type Point,
} from './model.ts';

type Measure = (id: string) => Box | undefined
function rect(page: Page, item: Layer, measure?: Measure): Box {
    return measure?.(item.id) ?? { ...absolute(page, item.id), w: item.w, h: item.h };
}
function moveOrigin(n: Layer, dx: number, dy: number) {
    n.x += dx;
    n.y += dy;
    for (const mode of Object.values(n.responsive ?? {})) {
        if (mode.x !== undefined) mode.x += dx;
        if (mode.y !== undefined) mode.y += dy;
    }
}
// The first selected sibling anchors the wrapper in document order.
export function wrapSelection(d: Page, ids: string[], group: boolean, measure?: Measure) {
    const members = d.nodes.filter((n) => ids.includes(n.id));
    const parent = members[0]?.parent;
    if (! members.length || members.some((n) => n.parent !== parent || n.linked)) return;
    const container = node(d, parent);
    if (container && (container.source || container.layout !== 'free')) return;
    const origin = container ? rect(d, container, measure) : { x: 0, y: 0 };
    const area = union(members.map((n) => rect(d, n, measure)));
    const wrapper = add(d, 'frame', area.x - origin.x, area.y - origin.y, parent);
    Object.assign(wrapper, {
        w: area.w,
        h: area.h,
        fill: 'transparent',
        padding: 0,
        name: group ? 'Group' : 'Frame',
        group,
    });
    d.nodes.pop();
    d.nodes.splice(d.nodes.indexOf(members[0]), 0, wrapper);
    for (const n of members) {
        n.parent = wrapper.id;
        moveOrigin(n, - wrapper.x, - wrapper.y);
    }
    d.nodes = ordered(d);
    return wrapper.id;
}
// A flex layout has one direction, one gap and one cross-axis alignment.
// Fit those to the visible boxes before changing their parent or document order.
export function wrapFlexSelection(d: Page, ids: string[], measure?: Measure) {
    const boxes = new Map(
        d.nodes.filter((n) => ids.includes(n.id)).map((n) => [n.id, rect(d, n, measure)]),
    );
    const id = wrapSelection(d, ids, false, (key) => boxes.get(key) ?? measure?.(key));
    if (! id) return;
    const frame = node(d, id)!;
    const members = children(d, id);
    const area = union([...boxes.values()]);
    const sum = (size: 'w' | 'h') => [...boxes.values()].reduce((s, b) => s + b[size], 0);
    const width = sum('w'),
        height = sum('h');
    // Compare the space occupied along each axis relative to the combined child sizes.
    const row = members.length === 1 || area.w * height >= area.h * width;
    const axis = row ? 'x' : 'y',
        cross = row ? 'y' : 'x',
        span = row ? 'h' : 'w';
    const space = row ? area.w - width : area.h - height;
    frame.layout = row ? 'row' : 'column';
    if (members.length > 1)
        frame.gap = Math.max(0, Math.round((100 * space) / (members.length - 1)) / 100);
    frame.w = Math.max(area.w, row ? width : 0);
    frame.h = Math.max(area.h, row ? 0 : height);
    const offsets = [...boxes.values()].map((b) => ({
        at: b[cross] - area[cross],
        room: area[span] - b[span],
    }));
    const score = (ratio: number) => offsets.reduce((sum, o) => sum + Math.abs(o.at - ratio * o.room), 0);
    const alignments = ['flex-start', 'center', 'flex-end'] as const;
    frame.items = alignments.reduce((best, item, i) =>
        score(i / 2) < score(alignments.indexOf(best) / 2) ? item : best,
    );
    // Keep an explicit size on any axis where a child needs a definite parent.
    if (! members.some((n) => n.widthMode === 'fill')) frame.widthMode = 'hug';
    if (! members.some((n) => n.heightMode === 'fill')) frame.heightMode = 'hug';
    members.sort((a, b) => boxes.get(a.id)![axis] - boxes.get(b.id)![axis]);
    d.nodes = ordered({ ...d, nodes: [...d.nodes.filter((n) => n.parent !== id), ...members] });
    return id;
}

export function unwrapSelection(d: Page, id: string, measure?: Measure) {
    const frame = node(d, id);
    if (frame?.kind !== 'frame') return [];
    const items = children(d, id);
    if (! items.length) return [];
    const parent = node(d, frame.parent);
    const origin = parent ? rect(d, parent, measure) : { x: 0, y: 0 };
    const old = d.nodes.filter((n) => ! items.includes(n));
    const index = old.indexOf(frame);
    const positions = items.map((n) => rect(d, n, measure));
    items.forEach((n, i) => {
        const b = positions[i];
        if (frame.layout === 'free' && (! parent || parent.layout === 'free'))
            moveOrigin(n, frame.x, frame.y);
        else moveOrigin(n, b.x - origin.x - n.x, b.y - origin.y - n.y);
        n.parent = frame.parent;
        if (frame.slotName) {
            n.slotName = frame.slotName;
            if (frame.beforeText) n.beforeText = true;
        }
        if (n.widthMode === 'fill') {
            n.widthMode = 'fixed';
            n.w = b.w;
        }
        if (n.heightMode === 'fill') {
            n.heightMode = 'fixed';
            n.h = b.h;
        }
        if (! n.parent) clearPositionOverrides(n);
    });
    old.splice(index, 1, ...items);
    d.nodes = ordered({ ...d, nodes: old });
    return items.map((n) => n.id);
}
function clearPositionOverrides(n: Layer) {
    for (const mode of Object.values(n.responsive ?? {})) {
        delete mode.x;
        delete mode.y;
    }
}

export type Clip = { metrics?: Page['metrics']; nodes: Layer[]; tokens: Page['tokens']; origin: Box }
export function copyLayers(d: Page, ids: string[], measure?: Measure): Clip {
    const roots = d.nodes.filter((n) => ids.includes(n.id));
    const boxes = roots.map((n) => rect(d, n, measure));
    const nodes = roots.flatMap((n, i) => {
        const root = copy(n);
        const box = boxes[i];
        delete root.linked;
        delete root.comparisonShift;
        delete root.slotName;
        delete root.beforeText;
        root.parent = null;
        root.x = box.x;
        root.y = box.y;
        if (root.widthMode === 'fill') {
            root.w = box.w;
            root.widthMode = 'fixed';
        }
        if (root.heightMode === 'fill') {
            root.h = box.h;
            root.heightMode = 'fixed';
        }
        clearPositionOverrides(root);
        return [root, ...copy(descendants(d, n.id))];
    });
    return {
        nodes,
        origin: union(boxes),
        tokens: copy(d.tokens),
        ...(d.metrics ? { metrics: copy(d.metrics) } : {}),
    };
}

// Preserve the appearance across canvases without changing existing token definitions.
function importColor(page: Page, tokens: Page['tokens'], color: string) {
    const name = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
    if (! name || ! Object.hasOwn(tokens, name)) return color;
    const value = tokens[name];
    if (! Object.hasOwn(page.tokens, name)) page.tokens[name] = value;
    return page.tokens[name] === value ? color : value;
}
export function pasteLayers(d: Page, clip: Clip, parent: string | null, offset: Point) {
    const ids: string[] = [];
    const map = new Map<string, string>();
    for (const n of copy(clip.nodes)) {
        map.set(n.id, 'layer' + ++ d.serial);
        n.id = map.get(n.id)!;
        if (n.parent) n.parent = map.get(n.parent)!;
        else {
            n.parent = parent;
            moveOrigin(n, offset.x, offset.y);
            ids.push(n.id);
        }
        if (n.metricLinks && clip.metrics)
            for (const name of Object.values(n.metricLinks)) {
                if (name && Object.hasOwn(clip.metrics, name))
                    (d.metrics ??= {})[name] ??= clip.metrics[name];
            }
        n.fill = importColor(d, clip.tokens, n.fill);
        n.border = importColor(d, clip.tokens, n.border);
        for (const mode of Object.values(n.responsive ?? {}))
            if (mode.fill) mode.fill = importColor(d, clip.tokens, mode.fill);
        d.nodes.push(n);
    }
    return ids;
}

export function pasteStyle(
    d: Page,
    ids: string[],
    style: Layer,
    tokens: Page['tokens'],
    mode: Breakpoint | 'base',
) {
    for (const id of ids) {
        const n = node(d, id);
        if (! n) continue;
        n.opacity = style.opacity;
        if (style.source || n.source) continue;
        const values: Partial<Layer> = {};
        if (! ['card', 'image'].includes(style.kind) && ! ['card', 'image'].includes(n.kind))
            values.fill = importColor(d, tokens, style.fill);
        if (n.kind === 'text' && style.kind === 'text') {
            for (const k of [
                'font',
                'weight',
                'size',
                'align',
                'italic',
                'lineHeight',
                'spacing',
                'decoration',
            ] as const)
                Object.assign(values, { [k]: style[k] });
        }
        if (n.kind !== 'text' && style.kind !== 'text') {
            n.stroke = style.stroke;
            n.border = importColor(d, tokens, style.border);
            if (n.kind !== 'circle') {
                values.radius = style.radius;
                values.corners = copy(style.corners ?? null);
            }
        }
        Object.assign(mode === 'base' ? n : ((n.responsive ??= {})[mode] ??= {}), values);
    }
}
