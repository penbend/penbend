import { imageKeys } from './elementStyle.ts';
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

type Measure = (id: string) => Box | undefined;

function getLayerBounds(page: Page, item: Layer, measure?: Measure): Box {
    return measure?.(item.id) ?? { ...absolute(page, item.id), w: item.w, h: item.h };
}

function moveOrigin(layer: Layer, deltaX: number, deltaY: number): void {
    layer.x += deltaX;
    layer.y += deltaY;

    for (const mode of Object.values(layer.responsive ?? {})) {
        if (mode.x !== undefined) {
            mode.x += deltaX;
        }

        if (mode.y !== undefined) {
            mode.y += deltaY;
        }
    }
}

// The first selected sibling anchors the wrapper in document order.
export function wrapSelection(
    page: Page,
    ids: string[],
    group: boolean,
    measure?: Measure,
): string | undefined {
    const members = page.nodes.filter((layer) => ids.includes(layer.id));
    const parent = members[0]?.parent;

    if (members.length === 0) {
        return;
    }

    const hasIncompatibleLayers = members.some((layer) => {
        return layer.parent !== parent || Boolean(layer.linked);
    });

    if (hasIncompatibleLayers) {
        return;
    }

    const container = node(page, parent);

    if (container && (container.source || container.layout !== 'free')) {
        return;
    }

    const origin = container ? getLayerBounds(page, container, measure) : { x: 0, y: 0 };
    const area = union(members.map((layer) => getLayerBounds(page, layer, measure)));
    const wrapper = add(page, 'frame', area.x - origin.x, area.y - origin.y, parent);
    Object.assign(wrapper, {
        w: area.w,
        h: area.h,
        fill: 'transparent',
        padding: 0,
        name: group ? 'Group' : 'Frame',
        group,
    });
    page.nodes.pop();
    page.nodes.splice(page.nodes.indexOf(members[0]), 0, wrapper);

    for (const currentLayer of members) {
        currentLayer.parent = wrapper.id;
        moveOrigin(currentLayer, -wrapper.x, -wrapper.y);
    }

    page.nodes = ordered(page);

    return wrapper.id;
}

// A flex layout has one direction, one gap and one cross-axis alignment.
// Fit those to the visible boxes before changing their parent or document order.
export function wrapFlexSelection(
    page: Page,
    ids: string[],
    measure?: Measure,
): string | undefined {
    const boxes = new Map(
        page.nodes
            .filter((layer) => ids.includes(layer.id))
            .map((layer) => [layer.id, getLayerBounds(page, layer, measure)]),
    );
    const id = wrapSelection(page, ids, false, (key) => boxes.get(key) ?? measure?.(key));

    if (! id) {
        return;
    }

    const frame = node(page, id)!;
    const members = children(page, id);
    const area = union([...boxes.values()]);

    function sum(size: 'w' | 'h'): number {
        return [...boxes.values()].reduce((bounds, second) => bounds + second[size], 0);
    }

    const width = sum('w');
    const height = sum('h');
    // Compare the space occupied along each axis relative to the combined child sizes.
    const row = members.length === 1 || area.w * height >= area.h * width;
    const axis = row ? 'x' : 'y';
    const cross = row ? 'y' : 'x';
    const span = row ? 'h' : 'w';
    const space = row ? area.w - width : area.h - height;
    frame.layout = row ? 'row' : 'column';

    if (members.length > 1) {
        frame.gap = Math.max(0, Math.round((100 * space) / (members.length - 1)) / 100);
    }

    frame.w = Math.max(area.w, row ? width : 0);
    frame.h = Math.max(area.h, row ? 0 : height);
    const offsets = [...boxes.values()].map((bounds) => ({
        at: bounds[cross] - area[cross],
        room: area[span] - bounds[span],
    }));

    function score(ratio: number): number {
        return offsets.reduce((sum, offset) => sum + Math.abs(offset.at - ratio * offset.room), 0);
    }

    const alignments = ['flex-start', 'center', 'flex-end'] as const;
    frame.items = alignments.reduce((best, item, index) =>
        score(index / 2) < score(alignments.indexOf(best) / 2) ? item : best,
    );

    // Keep an explicit size on any axis where a child needs a definite parent.
    if (! members.some((layer) => layer.widthMode === 'fill')) {
        frame.widthMode = 'hug';
    }

    if (! members.some((layer) => layer.heightMode === 'fill')) {
        frame.heightMode = 'hug';
    }

    members.sort((first, second) => boxes.get(first.id)![axis] - boxes.get(second.id)![axis]);
    page.nodes = ordered({
        ...page,
        nodes: [...page.nodes.filter((layer) => layer.parent !== id), ...members],
    });

    return id;
}

export function unwrapSelection(page: Page, id: string, measure?: Measure): string[] {
    const frame = node(page, id);

    if (frame?.kind !== 'frame') {
        return [];
    }

    const items = children(page, id);

    if (! items.length) {
        return [];
    }

    const parent = node(page, frame.parent);
    const origin = parent ? getLayerBounds(page, parent, measure) : { x: 0, y: 0 };
    const old = page.nodes.filter((layer) => ! items.includes(layer));
    const index = old.indexOf(frame);
    const positions = items.map((layer) => getLayerBounds(page, layer, measure));
    items.forEach((layer, index) => {
        const bounds = positions[index];

        if (frame.layout === 'free' && (! parent || parent.layout === 'free')) {
            moveOrigin(layer, frame.x, frame.y);
        } else {
            moveOrigin(layer, bounds.x - origin.x - layer.x, bounds.y - origin.y - layer.y);
        }

        layer.parent = frame.parent;

        if (frame.slotName) {
            layer.slotName = frame.slotName;

            if (frame.beforeText) {
                layer.beforeText = true;
            }
        }

        if (layer.widthMode === 'fill') {
            layer.widthMode = 'fixed';
            layer.w = bounds.w;
        }

        if (layer.heightMode === 'fill') {
            layer.heightMode = 'fixed';
            layer.h = bounds.h;
        }

        if (! layer.parent) {
            clearPositionOverrides(layer);
        }
    });
    old.splice(index, 1, ...items);
    page.nodes = ordered({ ...page, nodes: old });

    return items.map((layer) => layer.id);
}

function clearPositionOverrides(layer: Layer): void {
    for (const mode of Object.values(layer.responsive ?? {})) {
        delete mode.x;
        delete mode.y;
    }
}

export interface Clip {
    metrics?: Page['metrics'];
    nodes: Layer[];
    tokens: Page['tokens'];
    origin: Box;
}

export function copyLayers(page: Page, ids: string[], measure?: Measure): Clip {
    const roots = page.nodes.filter((layer) => ids.includes(layer.id));
    const boxes = roots.map((layer) => getLayerBounds(page, layer, measure));
    const nodes = roots.flatMap((layer, index) => {
        const root = copy(layer);
        const box = boxes[index];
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

        return [root, ...copy(descendants(page, layer.id))];
    });

    return {
        nodes,
        origin: union(boxes),
        tokens: copy(page.tokens),
        ...(page.metrics ? { metrics: copy(page.metrics) } : {}),
    };
}

export function exportSelection(page: Page, ids: string[]): Page {
    const selected = new Set(ids);
    const roots = ids.filter((id) => {
        let layer = node(page, id);

        while (layer?.parent) {
            if (selected.has(layer.parent)) {
                return false;
            }

            layer = node(page, layer.parent);
        }

        return !! layer;
    });

    return { ...page, nodes: copyLayers(page, roots).nodes };
}

// Preserve the appearance across canvases without changing existing token definitions.
// A value can have more than one color, for example a gradient.
function importColors(page: Page, tokens: Page['tokens'], text: string): string {
    return text.replace(/var\(--([\w-]+)\)/g, (color, name: string) => {
        if (! Object.hasOwn(tokens, name)) {
            return color;
        }

        page.tokens[name] ??= tokens[name];

        return page.tokens[name] === tokens[name] ? color : tokens[name];
    });
}

function importStyles(
    page: Page,
    tokens: Page['tokens'],
    styles: Layer['styles'],
): Layer['styles'] {
    return (
        styles &&
        Object.fromEntries(
            Object.entries(styles).map(([key, value]) => [key, importColors(page, tokens, value)]),
        )
    );
}

export function pasteLayers(
    page: Page,
    clip: Clip,
    parent: string | null,
    offset: Point,
): string[] {
    const ids: string[] = [];
    const map = new Map<string, string>();

    for (const currentLayer of copy(clip.nodes)) {
        map.set(currentLayer.id, 'layer' + ++page.serial);
        currentLayer.id = map.get(currentLayer.id)!;

        if (currentLayer.parent) {
            currentLayer.parent = map.get(currentLayer.parent)!;
        } else {
            currentLayer.parent = parent;
            moveOrigin(currentLayer, offset.x, offset.y);
            ids.push(currentLayer.id);
        }

        if (currentLayer.metricLinks && clip.metrics) {
            for (const name of Object.values(currentLayer.metricLinks)) {
                if (name && Object.hasOwn(clip.metrics, name)) {
                    (page.metrics ??= {})[name] ??= clip.metrics[name];
                }
            }
        }

        currentLayer.fill = importColors(page, clip.tokens, currentLayer.fill);
        currentLayer.border = importColors(page, clip.tokens, currentLayer.border);
        currentLayer.styles = importStyles(page, clip.tokens, currentLayer.styles);

        for (const mode of Object.values(currentLayer.responsive ?? {})) {
            if (mode.fill) {
                mode.fill = importColors(page, clip.tokens, mode.fill);
            }
        }

        page.nodes.push(currentLayer);
    }

    return ids;
}

// The place of a picture belongs to that picture. The fill of a layer goes with its color.
function pastedStyles(layer: Layer, styles: Layer['styles'] = {}): Layer['styles'] {
    function own([key]: [string, string]): boolean {
        return (
            imageKeys.some((name) => key === name) ||
            (layer.kind === 'image' && key.includes('background-'))
        );
    }

    const kept = [
        ...Object.entries(layer.styles ?? {}).filter(own),
        ...Object.entries(styles).filter((entry) => ! own(entry)),
    ];

    return kept.length ? Object.fromEntries(kept) : undefined;
}

export function pasteStyle(
    page: Page,
    ids: string[],
    style: Layer,
    tokens: Page['tokens'],
    mode: Breakpoint | 'base',
): void {
    for (const id of ids) {
        const layer = node(page, id);

        if (! layer) {
            continue;
        }

        layer.opacity = style.opacity;

        if (style.source || layer.source) {
            continue;
        }

        const values: Partial<Layer> = {};
        layer.styles = pastedStyles(layer, importStyles(page, tokens, style.styles));

        if (! ['card', 'image'].includes(style.kind) && ! ['card', 'image'].includes(layer.kind)) {
            values.fill = importColors(page, tokens, style.fill);
        }

        if (layer.kind === 'text' && style.kind === 'text') {
            for (const property of [
                'font',
                'weight',
                'size',
                'align',
                'italic',
                'lineHeight',
                'spacing',
                'decoration',
            ] as const) {
                Object.assign(values, { [property]: style[property] });
            }
        }

        if (layer.kind !== 'text' && style.kind !== 'text') {
            layer.stroke = style.stroke;
            layer.border = importColors(page, tokens, style.border);

            if (layer.kind !== 'circle') {
                values.radius = style.radius;
                values.corners = copy(style.corners ?? null);
            }
        }

        Object.assign(mode === 'base' ? layer : ((layer.responsive ??= {})[mode] ??= {}), values);
    }
}
