import { legacyCardDefaults } from './legacyCard.ts';

import type { Structure } from '../frameworks/shared/structure.ts';
import type { Links } from './metrics.ts';

export type Kind = 'frame' | 'rect' | 'circle' | 'text' | 'image' | 'card' | 'vue';

export type Scalar = string | number | boolean;

export interface PropObject {
    [name: string]: PropValue;
}

export type PropValue = Scalar | PropObject | PropValue[];

export interface Instance {
    itemLabels?: Record<string, string>;
    exportName?: string;
    slots?: Record<string, string>;
    structure?: Structure;
    nested?: Record<string, Record<string, PropValue>>;
    path: string;
    github?: { repo: string; sha: string; repositoryId?: number };
    sample?: boolean;
    vite?: string;
    stylesheet?: string;
    // The start file of the application that shows this instance, in a project with more of them.
    app?: string;
    values: Record<string, PropValue>;
}

// The project colors of an instance. Two applications of one project can give a token of the same
// name another value.
export function themeKey({ vite, app }: Pick<Instance, 'vite' | 'app'>): string {
    return vite + (app ? '@' + app : '');
}

export interface Point {
    x: number;
    y: number;
}

export type Box = Point & { w: number; h: number };

export type Breakpoint = 'tablet' | 'mobile';

export type Sizing = 'fixed' | 'hug' | 'fill';

export type Quad = [number, number, number, number];

export const textTags = ['div', 'p', 'span', 'strong', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
export const frameTags = [
    'div',
    'section',
    'article',
    'header',
    'footer',
    'main',
    'nav',
    'aside',
    'button',
    'a',
    'label',
] as const;
export const limits = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const;

export function constrained(layoutValues: LayoutValues): boolean {
    return limits.some((property) => layoutValues[property] != null);
}

export function frameTag(layer: Layer): (typeof frameTags)[number] {
    return layer.kind === 'frame' && layer.tag && frameTags.includes(layer.tag) ? layer.tag : 'div';
}

export type LayoutValues = Box & {
    insets?: Quad | null;
    corners?: Quad | null;
    layout: 'free' | 'row' | 'column' | 'grid';
    wrap?: boolean;
    columns?: number;
    rows?: number;
    columnSpan?: number;
    rowSpan?: number;
    rowGap?: number | null;
    minWidth?: number | null;
    maxWidth?: number | null;
    minHeight?: number | null;
    maxHeight?: number | null;
    padding: number;
    gap: number;
    items?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
    justify?:
        'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly';
    widthMode?: Sizing;
    heightMode?: Sizing;
    radius: number;
    size: number;
    weight: number;
    font: string;
    align: 'left' | 'center' | 'right';
    italic?: boolean;
    decoration?: 'none' | 'underline' | 'line-through';
    lineHeight?: number;
    spacing?: number;
    fill: string;
};

export const layoutKeys = [
    'layout',
    'wrap',
    'columns',
    'rows',
    'columnSpan',
    'rowSpan',
    'rowGap',
    ...limits,
    'padding',
    'insets',
    'corners',
    'gap',
    'items',
    'justify',
    'widthMode',
    'heightMode',
    'x',
    'y',
    'w',
    'h',
    'radius',
    'size',
    'weight',
    'font',
    'align',
    'italic',
    'decoration',
    'lineHeight',
    'spacing',
    'fill',
] as const;
export const queries = {
    tablet: '(min-width: 640px) and (max-width: 1023px)',
    mobile: '(max-width: 639px)',
};

export function atBreakpoint(page: Page, key: Breakpoint | 'base'): Page {
    if (key === 'base') {
        return page;
    }

    return {
        ...page,
        nodes: page.nodes.map((layer) =>
            layer.responsive?.[key] ? { ...layer, ...layer.responsive[key] } : layer,
        ),
    };
}

export interface Variant {
    name: string;
    values: Record<string, PropValue>;
}

export function validSlotName(name: string): boolean {
    return /^[a-zA-Z][\w-]{0,80}$/.test(name) && ! (name in Object.prototype);
}

export type Layer = LayoutValues & {
    metricLinks?: Links;
    slotName?: string;
    beforeText?: boolean;
    tag?: (typeof frameTags)[number];
    textTag?: (typeof textTags)[number];
    viewportEditing?: boolean;
    variations?: Record<string, Variant[]>;

    hidden?: boolean;
    locked?: boolean;
    group?: boolean;
    proportional?: boolean;
    responsive?: Partial<Record<Breakpoint, Partial<LayoutValues>>>;
    definitionVersion?: string;
    id: string;
    kind: Kind;
    name: string;
    parent: string | null;
    border: string;
    stroke: number;
    opacity: number;
    text: string;
    // The name of an image of the user. Without it, the layer shows a sample photo.
    image?: string;
    // The text of the image for a person who cannot see it. An image without a meaning has none.
    alt?: string;
    // CSS without a field of its own, for example a shadow. See layerStyle.ts.
    styles?: Record<string, string>;
    photo: string;
    country?: string;
    linked?: string;
    comparisonLayout?: Box[];
    comparisonShift?: number;
    source?: Instance;
};

export interface Page {
    metrics?: Record<string, number>;
    definitions?: Layer[];
    nodes: Layer[];
    tokens: Record<string, string>;
    serial: number;
    viteTokens?: Record<string, Record<string, string>>;
}

export interface History {
    current: Page;
    past: Page[];
    future: Page[];
}

export const names: Record<Kind, string> = {
    frame: 'Frame',
    rect: 'Rectangle',
    circle: 'Ellipse',
    text: 'Text',
    image: 'Image',
    card: 'PlaceCard',
    vue: 'Vue component',
};
const sizes: Record<Kind, [number, number]> = {
    frame: [600, 440],
    rect: [160, 100],
    circle: [120, 120],
    text: [220, 42],
    image: [300, 200],
    card: [284, 230],
    vue: [360, 260],
};

export function photoUrl(id: string): string {
    return '/photos/' + id + '.svg';
}

export const photos: Record<string, string> = {
    0: 'Dolomites',
    4: 'Kyoto',
    6: 'Cinque Terre',
    7: 'Zion',
    9: 'Lake Braies',
};

export function copy<T>(value: T): T {
    return JSON.parse(JSON.stringify(value));
}

export function empty(): Page {
    return {
        nodes: [],
        tokens: { surface: '#ffffff', ink: '#1f2922', accent: '#307c65', subtle: '#cddfd6' },
        serial: 0,
    };
}

export function history(): History {
    return { current: empty(), past: [], future: [] };
}

export function commit(history: History, page: Page): void {
    if (JSON.stringify(history.current) === JSON.stringify(page)) {
        return;
    }

    history.past = [...history.past.slice(-49), history.current];
    history.future = [];
    history.current = page;
}

export function travel(history: History, step: -1 | 1): void {
    const [from, to] =
        step === -1 ? [history.past, history.future] : [history.future, history.past];
    const page = from.pop();

    if (! page) {
        return;
    }

    to.push(history.current);
    history.current = page;
}

export function node(page: Page, id: string | null): Layer | undefined {
    return page.nodes.find((layer) => layer.id === id);
}

export function children(page: Page, parent: string | null): Layer[] {
    return page.nodes.filter((layer) => layer.parent === parent);
}

export function ordered(page: Page, parent: string | null = null): Layer[] {
    return children(page, parent).flatMap((layer) => [layer, ...ordered(page, layer.id)]);
}

export function descendants(page: Page, id: string): Layer[] {
    return ordered(page, id);
}

function defaultFill(kind: Kind): string {
    switch (kind) {
        case 'text':
            return 'var(--ink)';
        case 'frame':
            return 'var(--surface)';
        case 'circle':
            return 'var(--accent)';
        default:
            return 'var(--subtle)';
    }
}

export function add(
    page: Page,
    kind: Kind,
    x: number,
    y: number,
    parent: string | null = null,
): Layer {
    const [width, height] = sizes[kind];
    const currentLayer: Layer = {
        id: 'layer' + ++page.serial,
        kind,
        parent,
        name: names[kind],
        x,
        y,
        w: width,
        h: height,
        layout: 'free',
        padding: 16,
        gap: 12,
        fill: defaultFill(kind),
        border: '#b5b9b7',
        stroke: 0,
        radius: 0,
        opacity: 100,
        text: 'Text',
        size: 24,
        weight: 400,
        font: 'Arial',
        align: 'left',
        photo: '0',
        ...(kind === 'card' ? legacyCardDefaults : {}),
    };
    page.nodes.push(currentLayer);

    return currentLayer;
}

// A component follows its text, so its size on the screen can differ from the saved one.
export function placePreview(
    page: Page,
    layer: Layer,
    sizeOf: (layer: Layer) => { w: number; h: number } = (item) => item,
): boolean {
    if (layer.parent) {
        return false;
    }

    const start = layer.x;

    for (const other of children(page, null).sort((first, second) => first.x - second.x)) {
        if (other.id === layer.id) {
            continue;
        }

        const { w, h } = sizeOf(other);

        if (other.y >= layer.y + layer.h || other.y + h <= layer.y) {
            continue;
        }

        if (other.x < layer.x + layer.w && layer.x < other.x + w) {
            layer.x = other.x + w + 36;
        }
    }

    return start !== layer.x;
}

export function local(page: Page, layer: Layer): Point {
    const currentLayer = node(page, layer.parent);

    if (! currentLayer || currentLayer.layout === 'free') {
        return { x: layer.x, y: layer.y };
    }

    const siblings = children(page, currentLayer.id);
    const before = siblings.slice(
        0,
        siblings.findIndex((l) => l.id === layer.id),
    );
    const row = currentLayer.layout === 'row';
    const shift = before.reduce(
        (dist, item) => dist + (row ? item.w : item.h) + currentLayer.gap,
        0,
    );

    return {
        x: (currentLayer.insets?.[3] ?? currentLayer.padding) + (row ? shift : 0),
        y: (currentLayer.insets?.[0] ?? currentLayer.padding) + (row ? 0 : shift),
    };
}

export function absolute(page: Page, id: string | null): Point {
    const layer = node(page, id);

    if (! layer) {
        return { x: 0, y: 0 };
    }

    const point = absolute(page, layer.parent);
    const currentPoint = local(page, layer);

    return { x: point.x + currentPoint.x, y: point.y + currentPoint.y };
}

// Editor-only flags inherit down the tree without changing the saved child flags.
export function blockedLayer(page: Page, id: string | null, onlyHidden = false): boolean {
    for (let layer = node(page, id); layer; layer = node(page, layer.parent)) {
        if (layer.hidden || (! onlyHidden && layer.locked)) {
            return true;
        }
    }

    return false;
}

export function frameAt(
    page: Page,
    x: number,
    y: number,
    exclude?: string | string[],
    measure?: (id: string) => Box | undefined,
): string | null {
    let excluded: string[];

    if (Array.isArray(exclude)) {
        excluded = exclude;
    } else if (exclude) {
        excluded = [exclude];
    } else {
        excluded = [];
    }

    const skip = new Set(
        excluded.flatMap((id) => [id, ...descendants(page, id).map((layer) => layer.id)]),
    );

    for (const currentLayer of ordered(page).reverse()) {
        if (
            currentLayer.kind !== 'frame' ||
            skip.has(currentLayer.id) ||
            blockedLayer(page, currentLayer.id)
        ) {
            continue;
        }

        const bounds = measure?.(currentLayer.id) ?? {
            ...currentLayer,
            ...absolute(page, currentLayer.id),
        };

        if (
            x >= bounds.x &&
            x <= bounds.x + bounds.w &&
            y >= bounds.y &&
            y <= bounds.y + bounds.h
        ) {
            return currentLayer.id;
        }
    }

    return null;
}

export function moveInto(page: Page, id: string, parent: string | null): void {
    const item = node(page, id);

    if (! item || item.parent === parent || parent === id) {
        return;
    }

    if (
        parent &&
        (node(page, parent)?.kind !== 'frame' ||
            descendants(page, id).some((layer) => layer.id === parent))
    ) {
        return;
    }

    if (parent) {
        unlinkView(page, item);
    }

    const point = absolute(page, id);
    const currentPoint = absolute(page, parent);
    delete item.slotName;
    delete item.beforeText;
    Object.assign(item, { parent, x: point.x - currentPoint.x, y: point.y - currentPoint.y });
    page.nodes = page.nodes.filter((layer) => layer !== item).concat(item);
}

export function cloneTree(page: Page, id: string, deltaX = 24, deltaY = 24): Layer {
    const root = node(page, id)!;
    const mapping = new Map<string, string>();
    const clones = [root, ...descendants(page, id)].map((currentLayer) => {
        const newId = 'layer' + ++page.serial;
        mapping.set(currentLayer.id, newId);

        return {
            ...copy(currentLayer),
            linked: undefined,
            comparisonShift: undefined,
            id: newId,
            parent: currentLayer === root ? root.parent : mapping.get(currentLayer.parent!)!,
        };
    });
    const first = clones[0];
    first.x += deltaX;
    first.y += deltaY;
    first.name += ' copy';
    page.nodes.push(...clones);

    return first;
}

export function removeTree(page: Page, id: string): void {
    const remove = new Set([id, ...descendants(page, id).map((layer) => layer.id)]);
    page.nodes = page.nodes.filter((layer) => ! remove.has(layer.id));
    clearSingleViews(page);
}

export function reorder(page: Page, id: string, step: -1 | 1): void {
    const layer = node(page, id);

    if (! layer) {
        return;
    }

    const siblings = children(page, layer.parent).filter(
        (currentLayer) =>
            currentLayer.slotName === layer.slotName &&
            !! currentLayer.beforeText === !! layer.beforeText,
    );
    const other = siblings[siblings.indexOf(layer) + step];

    if (! other) {
        return;
    }

    const index = page.nodes.indexOf(layer);
    const otherIndex = page.nodes.indexOf(other);
    page.nodes[index] = other;
    page.nodes[otherIndex] = layer;
}

export function drawBox(x: number, y: number, x2: number, y2: number, square: boolean): Box {
    let width = Math.max(8, Math.abs(x2 - x));
    let height = Math.max(8, Math.abs(y2 - y));

    if (square) {
        height = Math.max(width, height);
        width = height;
    }

    return { x: x2 < x ? x - width : x, y: y2 < y ? y - height : y, w: width, h: height };
}

export function resizeBox(
    bounds: Box,
    handle: string,
    deltaX: number,
    deltaY: number,
    lock = false,
    center = false,
    constraints: Pick<LayoutValues, (typeof limits)[number]> = {},
): Box {
    let x;

    if (handle.includes('w')) {
        x = -1;
    } else if (handle.includes('e')) {
        x = 1;
    } else {
        x = 0;
    }

    let y;

    if (handle.includes('n')) {
        y = -1;
    } else if (handle.includes('s')) {
        y = 1;
    } else {
        y = 0;
    }

    const factor = center ? 2 : 1;
    let width = x ? Math.max(8, bounds.w + x * deltaX * factor) : bounds.w;
    let height = y ? Math.max(8, bounds.h + y * deltaY * factor) : bounds.h;

    if (lock && (x || y) && bounds.w && bounds.h) {
        const desired =
            Math.abs(width - bounds.w) >= Math.abs(height - bounds.h)
                ? width / bounds.w
                : height / bounds.h;
        const ratio = Math.max(
            Math.max(8, constraints.minWidth ?? 0) / bounds.w,
            Math.max(8, constraints.minHeight ?? 0) / bounds.h,
            Math.min(
                desired,
                (constraints.maxWidth ?? Infinity) / bounds.w,
                (constraints.maxHeight ?? Infinity) / bounds.h,
            ),
        );
        width = Math.round(bounds.w * ratio);
        height = Math.round(bounds.h * ratio);
    }

    // Apply the same limits as CSS before computing the opposite edge or center.
    if (x || lock) {
        width = Math.max(
            constraints.minWidth ?? 0,
            Math.min(width, constraints.maxWidth ?? Infinity),
        );
    }

    if (y || lock) {
        height = Math.max(
            constraints.minHeight ?? 0,
            Math.min(height, constraints.maxHeight ?? Infinity),
        );
    }

    return {
        x: bounds.x + (bounds.w - width) * (center ? 0.5 : Number(x < 0)),
        y: bounds.y + (bounds.h - height) * (center ? 0.5 : Number(y < 0)),
        w: width,
        h: height,
    };
}

export function bounds(page: Page): { x: number; y: number; w: number; h: number } {
    if (! page.nodes.length) {
        return { x: 0, y: 0, w: 960, h: 720 };
    }

    const rects = page.nodes.map((layer) => ({
        ...absolute(page, layer.id),
        w: layer.w,
        h: layer.h,
    }));
    const x = Math.min(...rects.map((bounds) => bounds.x));
    const y = Math.min(...rects.map((bounds) => bounds.y));

    return {
        x,
        y,
        w: Math.max(...rects.map((bounds) => bounds.x + bounds.w)) - x,
        h: Math.max(...rects.map((bounds) => bounds.y + bounds.h)) - y,
    };
}

// A group shares its source draft. Canvas geometry belongs to each viewport.
// Keep the history JSON-compatible so a reload has the same semantics as undo.
export function setSource(page: Page, layer: Layer, source: Instance): void {
    layer.source = source;

    if (! layer.linked) {
        return;
    }

    for (const currentLayer of page.nodes) {
        if (currentLayer.id !== layer.id && currentLayer.linked === layer.linked) {
            currentLayer.source = copy(source);
        }
    }
}

export const viewports = [
    { label: 'Desktop', w: 1440, h: 960 },
    { label: 'Tablet', w: 768, h: 1024 },
    { label: 'Mobile', w: 390, h: 844 },
] as const;

export type Viewport = number | 'all';

// Keep a single Layers row in document order, using the active viewport for
// hit targets and media-dependent children.
export function layerRows(page: Page, active: string): Layer[] {
    const current = node(page, active);

    return ordered(forExport(page)).map((layer) =>
        current?.linked && layer.linked === current.linked ? current : layer,
    );
}

export function setViewport(page: Page, id: string, size: Viewport): string {
    const current = node(page, id);

    if (! current?.source || current.parent) {
        return id;
    }

    if (size === 'all' && children(page, id).some((layer) => layer.slotName)) {
        return id;
    }

    current.viewportEditing = true;

    if (size === 'all') {
        const width = current.w;
        linkViews(page, id);

        return (
            page.nodes.find((layer) => layer.linked === current.linked && layer.w === width)?.id ??
            id
        );
    }

    if (! Number.isInteger(size) || size < 8 || size > 9999) {
        return id;
    }

    const peers = current.linked
        ? page.nodes.filter((layer) => layer.linked === current.linked)
        : [current];
    const first = peers[0];

    if (peers.length > 1) {
        if (peers.length === viewports.length) {
            first.comparisonLayout = peers.map((layer) => ({
                x: layer.x - first.x,
                y: layer.y - first.y,
                w: layer.w,
                h: layer.h,
            }));
        }

        page.nodes = page.nodes.filter(
            (layer) => layer.id === first.id || layer.linked !== current.linked,
        );
        first.x -= first.comparisonShift ?? 0;
        delete first.comparisonShift;
        delete first.linked;
    }

    first.viewportEditing = true;
    const preset = viewports.find((viewport) => viewport.w === size);
    const previous = first.comparisonLayout?.find((bounds) => bounds.w === size);
    first.h = previous?.h ?? preset?.h ?? current.h;
    first.w = size;
    placePreview(page, first);

    return first.id;
}

export function linkViews(page: Page, id: string): void {
    const first = node(page, id);

    if (
        ! first?.source ||
        first.parent ||
        first.linked ||
        children(page, id).some((layer) => layer.slotName)
    ) {
        return;
    }

    const group = 'views-' + (page.serial + 1);
    let offset = 0;
    const layout =
        first.comparisonLayout ??
        viewports.map(({ w: width, h: height }) => {
            const box = { x: offset, y: 0, w: width, h: height };
            offset += width + 56;

            return box;
        });
    delete first.comparisonLayout;
    // A height expanded in single-view mode also belongs to this width.
    const matching = layout.find((bounds) => bounds.w === first.w);

    if (matching) {
        matching.h = first.h;
    }

    // Place the complete strip together so unrelated pages never split it.
    const x = Math.min(...layout.map((bounds) => bounds.x));
    const y = Math.min(...layout.map((bounds) => bounds.y));
    const strip = {
        ...first,
        x: first.x + x,
        y: first.y + y,
        w: Math.max(...layout.map((bounds) => bounds.x + bounds.w)) - x,
        h: Math.max(...layout.map((bounds) => bounds.y + bounds.h)) - y,
    };

    if (placePreview(page, strip)) {
        first.comparisonShift = strip.x - x - first.x;
    }

    for (const [index, currentBounds] of layout.entries()) {
        const view = index ? cloneTree(page, first.id, 0, 0) : first;
        Object.assign(view, {
            w: currentBounds.w,
            h: currentBounds.h,
            name: first.name,
            linked: group,
            x: strip.x - x + currentBounds.x,
            y: strip.y - y + currentBounds.y,
        });
    }
}

function clearSingleViews(page: Page): void {
    const counts = new Map<string, number>();

    for (const layer of page.nodes) {
        if (layer.linked) {
            counts.set(layer.linked, (counts.get(layer.linked) ?? 0) + 1);
        }
    }

    for (const currentLayer of page.nodes) {
        if (currentLayer.linked && counts.get(currentLayer.linked) === 1) {
            delete currentLayer.linked;
            delete currentLayer.comparisonShift;
        }
    }
}

export function unlinkView(page: Page, layer: Layer): void {
    if (! layer.linked) {
        return;
    }

    delete layer.linked;
    delete layer.comparisonShift;
    clearSingleViews(page);
}

export function forExport(page: Page): Page {
    const seen = new Set<string>();
    const nodes = page.nodes.filter((layer) => {
        if (! layer.linked) {
            return true;
        }

        if (seen.has(layer.linked)) {
            return false;
        }

        seen.add(layer.linked);

        return true;
    });

    return nodes.length === page.nodes.length ? page : { ...page, nodes };
}
