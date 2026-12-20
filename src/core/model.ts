import type { Structure } from '../frameworks/vue/structure.ts';
export const isReact = (path: string) => /\.[jt]sx$/.test(path);
export type Kind = 'frame' | 'rect' | 'circle' | 'text' | 'image' | 'card' | 'vue'
export type PropValue = string | number | boolean
export type Instance = {
    slots?: Record<string, string>
    structure?: Structure
    nested?: Record<string, Record<string, PropValue>>
    path: string
    github?: { repo: string; sha: string; repositoryId?: number }
    sample?: boolean
    vite?: string
    stylesheet?: string
    values: Record<string, PropValue>
}
export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Breakpoint = 'tablet' | 'mobile'
export type Sizing = 'fixed' | 'hug' | 'fill'
export type Quad = [number, number, number, number]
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
] as const;
export const limits = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const;
export function constrained(n: LayoutValues) {
    return limits.some((k) => n[k] != null);
}
export function frameTag(n: Layer) {
    return n.kind === 'frame' && n.tag && frameTags.includes(n.tag) ? n.tag : 'div';
}
export type LayoutValues = Box & {
    insets?: Quad | null
    corners?: Quad | null
    layout: 'free' | 'row' | 'column' | 'grid'
    wrap?: boolean
    columns?: number
    rows?: number
    columnSpan?: number
    rowSpan?: number
    rowGap?: number | null
    minWidth?: number | null
    maxWidth?: number | null
    minHeight?: number | null
    maxHeight?: number | null
    padding: number
    gap: number
    items?: 'flex-start' | 'center' | 'flex-end' | 'stretch'
    justify?: 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly'
    widthMode?: Sizing
    heightMode?: Sizing
    radius: number
    size: number
    weight: number
    font: string
    align: 'left' | 'center' | 'right'
    italic?: boolean
    decoration?: 'none' | 'underline' | 'line-through'
    lineHeight?: number
    spacing?: number
    fill: string
}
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
export function atBreakpoint(d: Page, key: Breakpoint | 'base'): Page {
    if (key === 'base') return d;
    return {
        ...d,
        nodes: d.nodes.map((n) => (n.responsive?.[key] ? { ...n, ...n.responsive[key] } : n)),
    };
}
export type Variant = { name: string; values: Record<string, PropValue> }
export const validSlotName = (name: string) =>
    /^[a-zA-Z][\w-]{0,80}$/.test(name) && ! (name in Object.prototype);
export type Layer = LayoutValues & {
    metricLinks?: import('./metrics.ts').Links
    slotName?: string
    beforeText?: boolean
    tag?: (typeof frameTags)[number]
    textTag?: (typeof textTags)[number]
    viewportEditing?: boolean
    variations?: Record<string, Variant[]>

    hidden?: boolean
    locked?: boolean
    group?: boolean
    proportional?: boolean
    responsive?: Partial<Record<Breakpoint, Partial<LayoutValues>>>
    definitionVersion?: string
    id: string
    kind: Kind
    name: string
    parent: string | null
    border: string
    stroke: number
    opacity: number
    text: string
    photo: string
    country: string
    linked?: string
    comparisonLayout?: Box[]
    comparisonShift?: number
    source?: Instance
}
export type Page = {
    metrics?: Record<string, number>
    definitions?: Layer[]
    nodes: Layer[]
    tokens: Record<string, string>
    serial: number
    viteTokens?: Record<string, Record<string, string>>
}
export type History = { current: Page; past: Page[]; future: Page[] }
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
export const defaultCardPhoto = '6';
export const photoUrl = (id: string) => '/photos/' + id + '.svg';
export const photos: Record<string, string> = {
    0: 'Dolomites',
    4: 'Kyoto',
    6: 'Cinque Terre',
    7: 'Zion',
    9: 'Lake Braies',
};
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export function empty(): Page {
    return {
        nodes: [],
        tokens: { surface: '#ffffff', ink: '#1f2922', accent: '#307c65', subtle: '#cddfd6' },
        serial: 0,
    };
}
export const history = (): History => ({ current: empty(), past: [], future: [] });
export function commit(h: History, d: Page) {
    if (JSON.stringify(h.current) === JSON.stringify(d)) return;
    h.past = [...h.past.slice(- 49), h.current];
    h.future = [];
    h.current = d;
}
export function travel(h: History, step: - 1 | 1) {
    const [from, to] = step === - 1 ? [h.past, h.future] : [h.future, h.past];
    const page = from.pop();
    if (! page) return;
    to.push(h.current);
    h.current = page;
}
export const node = (d: Page, id: string | null) => d.nodes.find((n) => n.id === id);
export const children = (d: Page, parent: string | null) => d.nodes.filter((n) => n.parent === parent);
export function ordered(d: Page, parent: string | null = null): Layer[] {
    return children(d, parent).flatMap((n) => [n, ...ordered(d, n.id)]);
}
export function descendants(d: Page, id: string) {
    return ordered(d, id);
}
export function add(d: Page, kind: Kind, x: number, y: number, parent: string | null = null) {
    const [w, h] = sizes[kind];
    const n: Layer = {
        id: 'layer' + ++ d.serial,
        kind,
        parent,
        name: names[kind],
        x,
        y,
        w,
        h,
        layout: 'free',
        padding: 16,
        gap: 12,
        fill:
            kind === 'text'
                ? 'var(--ink)'
                : kind === 'frame'
                  ? 'var(--surface)'
                  : kind === 'circle'
                    ? 'var(--accent)'
                    : 'var(--subtle)',
        border: '#b5b9b7',
        stroke: 0,
        radius: kind === 'card' ? 13 : 0,
        opacity: 100,
        text: kind === 'card' ? 'Cinque Terre' : 'Text',
        size: 24,
        weight: 400,
        font: 'Arial',
        align: 'left',
        photo: kind === 'card' ? defaultCardPhoto : '0',
        country: 'Italy',
    };
    d.nodes.push(n);
    return n;
}

export function placePreview(page: Page, layer: Layer) {
    if (layer.parent) return false;
    const start = layer.x;
    for (const other of children(page, null).sort((a, b) => a.x - b.x)) {
        if (other.id === layer.id || other.y >= layer.y + layer.h || other.y + other.h <= layer.y)
            continue;
        if (other.x < layer.x + layer.w && layer.x < other.x + other.w) {
            layer.x = other.x + other.w + 36;
        }
    }
    return start !== layer.x;
}

export function local(d: Page, n: Layer): Point {
    const p = node(d, n.parent);
    if (! p || p.layout === 'free') return { x: n.x, y: n.y };
    const siblings = children(d, p.id);
    const before = siblings.slice(
        0,
        siblings.findIndex((l) => l.id === n.id),
    );
    const row = p.layout === 'row';
    const shift = before.reduce((dist, item) => dist + (row ? item.w : item.h) + p.gap, 0);
    return {
        x: (p.insets?.[3] ?? p.padding) + (row ? shift : 0),
        y: (p.insets?.[0] ?? p.padding) + (row ? 0 : shift),
    };
}
export function absolute(d: Page, id: string | null): Point {
    const n = node(d, id);
    if (! n) return { x: 0, y: 0 };
    const p = absolute(d, n.parent),
        l = local(d, n);
    return { x: p.x + l.x, y: p.y + l.y };
}
// Editor-only flags inherit down the tree without changing the saved child flags.
export function blockedLayer(page: Page, id: string | null, onlyHidden = false) {
    for (let n = node(page, id); n; n = node(page, n.parent)) {
        if (n.hidden || (! onlyHidden && n.locked)) return true;
    }
    return false;
}
export function frameAt(
    d: Page,
    x: number,
    y: number,
    exclude?: string | string[],
    measure?: (id: string) => Box | undefined,
) {
    const excluded = Array.isArray(exclude) ? exclude : exclude ? [exclude] : [];
    const skip = new Set(excluded.flatMap((id) => [id, ...descendants(d, id).map((n) => n.id)]));
    for (const n of ordered(d).reverse()) {
        if (n.kind !== 'frame' || skip.has(n.id) || blockedLayer(d, n.id)) continue;
        const a = measure?.(n.id) ?? { ...n, ...absolute(d, n.id) };
        if (x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) return n.id;
    }
    return null;
}
export function moveInto(d: Page, id: string, parent: string | null) {
    const item = node(d, id);
    if (! item || item.parent === parent || parent === id) return;
    if (parent && (node(d, parent)?.kind !== 'frame' || descendants(d, id).some((l) => l.id === parent)))
        return;
    if (parent) unlinkView(d, item);
    const prev = absolute(d, id),
        dest = absolute(d, parent);
    delete item.slotName;
    delete item.beforeText;
    Object.assign(item, { parent, x: prev.x - dest.x, y: prev.y - dest.y });
    d.nodes = d.nodes.filter((n) => n !== item).concat(item);
}
export function cloneTree(d: Page, id: string, dx = 24, dy = 24): Layer {
    const root = node(d, id)!;
    const mapping = new Map<string, string>();
    const clones = [root, ...descendants(d, id)].map((n) => {
        const newId = 'layer' + ++ d.serial;
        mapping.set(n.id, newId);
        return {
            ...copy(n),
            linked: undefined,
            comparisonShift: undefined,
            id: newId,
            parent: n === root ? root.parent : mapping.get(n.parent!)!,
        };
    });
    const first = clones[0];
    first.x += dx;
    first.y += dy;
    first.name += ' copy';
    d.nodes.push(...clones);
    return first;
}
export function removeTree(d: Page, id: string) {
    const remove = new Set([id, ...descendants(d, id).map((n) => n.id)]);
    d.nodes = d.nodes.filter((n) => ! remove.has(n.id));
    clearSingleViews(d);
}
export function reorder(d: Page, id: string, step: - 1 | 1) {
    const n = node(d, id);
    if (! n) return;
    const siblings = children(d, n.parent).filter(
        (s) => s.slotName === n.slotName && !! s.beforeText === !! n.beforeText,
    );
    const other = siblings[siblings.indexOf(n) + step];
    if (! other) return;
    const i = d.nodes.indexOf(n),
        j = d.nodes.indexOf(other);
    d.nodes[i] = other;
    d.nodes[j] = n;
}
export function drawBox(x: number, y: number, x2: number, y2: number, square: boolean): Box {
    let w = Math.max(8, Math.abs(x2 - x)),
        h = Math.max(8, Math.abs(y2 - y));
    if (square) w = h = Math.max(w, h);
    return { x: x2 < x ? x - w : x, y: y2 < y ? y - h : y, w, h };
}
export function resizeBox(
    b: Box,
    handle: string,
    dx: number,
    dy: number,
    lock = false,
    center = false,
    constraints: Pick<LayoutValues, (typeof limits)[number]> = {},
): Box {
    const x = handle.includes('w') ? - 1 : handle.includes('e') ? 1 : 0;
    const y = handle.includes('n') ? - 1 : handle.includes('s') ? 1 : 0;
    const factor = center ? 2 : 1;
    let w = x ? Math.max(8, b.w + x * dx * factor) : b.w;
    let h = y ? Math.max(8, b.h + y * dy * factor) : b.h;
    if (lock && (x || y) && b.w && b.h) {
        const desired = Math.abs(w - b.w) >= Math.abs(h - b.h) ? w / b.w : h / b.h;
        const ratio = Math.max(
            Math.max(8, constraints.minWidth ?? 0) / b.w,
            Math.max(8, constraints.minHeight ?? 0) / b.h,
            Math.min(
                desired,
                (constraints.maxWidth ?? Infinity) / b.w,
                (constraints.maxHeight ?? Infinity) / b.h,
            ),
        );
        w = Math.round(b.w * ratio);
        h = Math.round(b.h * ratio);
    }
    // Apply the same limits as CSS before computing the opposite edge or center.
    if (x || lock) w = Math.max(constraints.minWidth ?? 0, Math.min(w, constraints.maxWidth ?? Infinity));
    if (y || lock)
        h = Math.max(constraints.minHeight ?? 0, Math.min(h, constraints.maxHeight ?? Infinity));
    return {
        x: b.x + (b.w - w) * (center ? 0.5 : x < 0 ? 1 : 0),
        y: b.y + (b.h - h) * (center ? 0.5 : y < 0 ? 1 : 0),
        w,
        h,
    };
}
export function bounds(d: Page) {
    if (! d.nodes.length) return { x: 0, y: 0, w: 960, h: 720 };
    const rects = d.nodes.map((n) => ({ ...absolute(d, n.id), w: n.w, h: n.h }));
    const x = Math.min(...rects.map((r) => r.x)),
        y = Math.min(...rects.map((r) => r.y));
    return {
        x,
        y,
        w: Math.max(...rects.map((r) => r.x + r.w)) - x,
        h: Math.max(...rects.map((r) => r.y + r.h)) - y,
    };
}

// A group shares its source draft. Canvas geometry belongs to each viewport.
// Keep the history JSON-compatible so a reload has the same semantics as undo.
export function setSource(page: Page, layer: Layer, source: Instance) {
    layer.source = source;
    if (! layer.linked) return;
    for (const n of page.nodes) {
        if (n.id !== layer.id && n.linked === layer.linked) n.source = copy(source);
    }
}
export const viewports = [
    { label: 'Desktop', w: 1440, h: 960 },
    { label: 'Tablet', w: 768, h: 1024 },
    { label: 'Mobile', w: 390, h: 844 },
] as const;
export type Viewport = number | 'all'

// Keep a single Layers row in document order, using the active viewport for
// hit targets and media-dependent children.
export function layerRows(page: Page, active: string) {
    const current = node(page, active);
    return ordered(forExport(page)).map((n) =>
        current?.linked && n.linked === current.linked ? current : n,
    );
}
export function setViewport(page: Page, id: string, size: Viewport) {
    const current = node(page, id);
    if (! current?.source || current.parent) return id;
    if (size === 'all' && children(page, id).some((n) => n.slotName)) return id;
    current.viewportEditing = true;
    if (size === 'all') {
        const width = current.w;
        linkViews(page, id);
        return page.nodes.find((n) => n.linked === current.linked && n.w === width)?.id ?? id;
    }
    if (! Number.isInteger(size) || size < 8 || size > 9999) return id;
    const peers = current.linked ? page.nodes.filter((n) => n.linked === current.linked) : [current];
    const first = peers[0];
    if (peers.length > 1) {
        if (peers.length === viewports.length) {
            first.comparisonLayout = peers.map((n) => ({
                x: n.x - first.x,
                y: n.y - first.y,
                w: n.w,
                h: n.h,
            }));
        }
        page.nodes = page.nodes.filter((n) => n.id === first.id || n.linked !== current.linked);
        first.x -= first.comparisonShift ?? 0;
        delete first.comparisonShift;
        delete first.linked;
    }
    first.viewportEditing = true;
    const preset = viewports.find((v) => v.w === size);
    const previous = first.comparisonLayout?.find((v) => v.w === size);
    first.h = previous?.h ?? preset?.h ?? current.h;
    first.w = size;
    placePreview(page, first);
    return first.id;
}

export function linkViews(page: Page, id: string) {
    const first = node(page, id);
    if (! first?.source || first.parent || first.linked || children(page, id).some((n) => n.slotName))
        return;
    const group = 'views-' + (page.serial + 1);
    let offset = 0;
    const layout =
        first.comparisonLayout ??
        viewports.map(({ w, h }) => {
            const box = { x: offset, y: 0, w, h };
            offset += w + 56;
            return box;
        });
    delete first.comparisonLayout;
    // A height expanded in single-view mode also belongs to this width.
    const matching = layout.find((b) => b.w === first.w);
    if (matching) matching.h = first.h;
    // Place the complete strip together so unrelated pages never split it.
    const x = Math.min(...layout.map((b) => b.x)),
        y = Math.min(...layout.map((b) => b.y));
    const strip = {
        ...first,
        x: first.x + x,
        y: first.y + y,
        w: Math.max(...layout.map((b) => b.x + b.w)) - x,
        h: Math.max(...layout.map((b) => b.y + b.h)) - y,
    };
    if (placePreview(page, strip)) first.comparisonShift = strip.x - x - first.x;
    for (const [i, b] of layout.entries()) {
        const view = i ? cloneTree(page, first.id, 0, 0) : first;
        Object.assign(view, {
            w: b.w,
            h: b.h,
            name: first.name,
            linked: group,
            x: strip.x - x + b.x,
            y: strip.y - y + b.y,
        });
    }
}
function clearSingleViews(page: Page) {
    const counts = new Map<string, number>();
    for (const n of page.nodes) if (n.linked) counts.set(n.linked, (counts.get(n.linked) ?? 0) + 1);
    for (const n of page.nodes)
        if (n.linked && counts.get(n.linked) === 1) {
            delete n.linked;
            delete n.comparisonShift;
        }
}
export function unlinkView(page: Page, layer: Layer) {
    if (! layer.linked) return;
    delete layer.linked;
    delete layer.comparisonShift;
    clearSingleViews(page);
}
export function forExport(page: Page) {
    const seen = new Set<string>();
    const nodes = page.nodes.filter((n) => {
        if (! n.linked) return true;
        if (seen.has(n.linked)) return false;
        seen.add(n.linked);
        return true;
    });
    return nodes.length === page.nodes.length ? page : { ...page, nodes };
}
