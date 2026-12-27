import { children, type Layer, type Page } from '../core/model.ts';

// The editor measures a layer when it shows it. Before that, the saved size of a layer that follows
// its content is an estimate, for the place of the next layer and the area of a canvas.
const characterWidth = 0.52;

function textSize(layer: Layer, width?: number): { w: number; h: number } {
    const character = layer.size * characterWidth + (layer.spacing ?? 0);
    const lines = layer.text.split('\n').map((line) => line.length * character);
    const count = lines.reduce(
        (sum, line) => sum + (width ? Math.max(1, Math.ceil(line / width)) : 1),
        0,
    );

    return {
        w: Math.max(1, Math.ceil(Math.max(...lines))),
        h: Math.max(1, Math.ceil(count * (layer.lineHeight ?? layer.size * 1.2))),
    };
}

function isFixed(layer: Layer, key: 'widthMode' | 'heightMode'): boolean {
    return layer.kind === 'image' || layer.kind === 'vue' || layer[key] === 'fixed';
}

export function estimateText(layer: Layer): void {
    const { w, h } = textSize(layer, layer.widthMode === 'hug' ? undefined : layer.w);

    if (layer.widthMode === 'hug') {
        layer.w = w;
    }

    if (layer.heightMode === 'hug') {
        layer.h = h;
    }
}

interface Estimate {
    page: Page;
    // These texts keep one line, also when they do not fit.
    oneLine: Set<Layer>;
}

// Give a layer and its contents an estimated size. The width comes from the parent, if it has one.
function place(estimate: Estimate, layer: Layer, width?: number): void {
    const { page, oneLine } = estimate;
    const own = isFixed(layer, 'widthMode') ? layer.w : width;

    if (layer.kind !== 'frame') {
        if (layer.kind === 'text') {
            const size = textSize(layer, own);
            layer.w = own ?? size.w;
            layer.h = isFixed(layer, 'heightMode') ? layer.h : size.h;
        }

        return;
    }

    const [top, right, bottom, left] = layer.insets ?? Array(4).fill(layer.padding);
    const inside = own === undefined ? undefined : Math.max(1, own - left - right);
    const items = children(page, layer.id);
    const gaps = Math.max(0, items.length - 1) * layer.gap;
    let content: { w: number; h: number };

    if (layer.layout === 'row') {
        items.forEach((item) => place(estimate, item));
        fillRow(estimate, items, inside === undefined ? undefined : inside - gaps, !! layer.wrap);
        content = {
            w: items.reduce((sum, item) => sum + item.w, gaps),
            h: Math.max(0, ...items.map((item) => item.h)),
        };
    } else if (layer.layout === 'grid') {
        const columns = layer.columns ?? 2;
        const space = (columns - 1) * layer.gap;
        const column = inside && Math.max(1, Math.floor((inside - space) / columns));
        items.forEach((item) => place(estimate, item, column));
        const rows = Math.ceil(items.length / columns);
        const tallest = Math.max(0, ...items.map((item) => item.h));
        content = {
            w: columns * Math.max(0, ...items.map((item) => item.w)) + space,
            h: rows * tallest + Math.max(0, rows - 1) * (layer.rowGap ?? layer.gap),
        };
    } else {
        for (const item of items) {
            place(estimate, item, item.widthMode === 'hug' ? undefined : inside);

            // A text that does not fit takes the complete width and gets more lines, as in a browser.
            if (item.widthMode === 'hug' && inside && item.w > inside && ! oneLine.has(item)) {
                item.widthMode = 'fill';
                place(estimate, item, inside);
            }
        }

        content = {
            w: Math.max(0, ...items.map((item) => item.w)),
            h: items.reduce((sum, item) => sum + item.h, gaps),
        };
    }

    layer.w = own ?? Math.max(1, content.w + left + right);
    layer.h = isFixed(layer, 'heightMode') ? layer.h : Math.max(1, content.h + top + bottom);
}

// A browser makes a text smaller when a row is too narrow. Here, the longest one takes the rest.
function fillRow(
    estimate: Estimate,
    items: Layer[],
    width: number | undefined,
    wraps: boolean,
): void {
    if (width === undefined) {
        return;
    }

    const growing = items.filter((item) => item.widthMode === 'fill');
    const total = items.reduce((sum, item) => sum + item.w, 0);

    if (! growing.length && ! wraps && total > width) {
        const candidates = items.filter(
            (item) => ! isFixed(item, 'widthMode') && ! estimate.oneLine.has(item),
        );
        const longest = candidates.sort((first, second) => second.w - first.w)[0];

        if (longest) {
            longest.widthMode = 'fill';
            growing.push(longest);
        }
    }

    const others = items.filter((item) => ! growing.includes(item));
    const rest = width - others.reduce((sum, item) => sum + item.w, 0);

    for (const item of growing) {
        place(estimate, item, Math.max(1, Math.floor(rest / growing.length)));
    }
}

export function arrange(page: Page, layer: Layer, owner?: Layer, oneLine = new Set<Layer>()): void {
    const [, right, , left] = owner?.insets ?? Array(4).fill(owner?.padding ?? 0);
    const follows = ! owner || owner.layout === 'free' || layer.widthMode === 'hug';
    place({ page, oneLine }, layer, follows ? undefined : Math.max(1, owner.w - left - right));
    settle(page, layer);
}

// The inspector shows Fill for a layer that a parent with a size of its own stretches.
function settle(page: Page, parent: Layer): void {
    const [size, mode] =
        parent.layout === 'row'
            ? ([parent.heightMode, 'heightMode'] as const)
            : ([parent.widthMode, 'widthMode'] as const);
    const stretches =
        parent.layout !== 'free' &&
        parent.items === 'stretch' &&
        (size === 'fixed' || size === 'fill');

    for (const layer of children(page, parent.id)) {
        if (stretches && layer.kind !== 'image') {
            layer[mode] ??= 'fill';
        }

        settle(page, layer);
    }
}
