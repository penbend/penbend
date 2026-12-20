import { type Box, children, descendants, node, type Page, type Point } from './model.ts';

export type Handle = 'left' | 'right' | 'top' | 'bottom' | 'gap-x' | 'gap-y' | 'radius'
export type Flow = 'row' | 'column' | 'grid'
export type Cell = Box & { id: string }
export function propertyFor(handle: Handle) {
    if (handle === 'radius') return 'radius';
    return handle === 'gap-x' || handle === 'gap-y' ? 'gap' : 'padding';
}

export function adjustedValue(
    handle: Handle,
    initial: number,
    dx: number,
    dy: number,
    zoom: number,
    box: Box,
) {
    const shift = {
        left: dx,
        right: - dx,
        top: dy,
        bottom: - dy,
        'gap-x': dx,
        'gap-y': dy,
        radius: Math.abs(dx) > Math.abs(dy) ? dx : dy,
    };
    const limit = handle === 'radius' ? Math.floor(Math.min(box.w, box.h) / 2) : 9999;
    return Math.max(0, Math.min(limit, Math.round(initial + shift[handle] / zoom)));
}

// Use the measured cells from drag start, before the CSS order preview moves them.
export function flowSlot(frame: Box, cells: Cell[], flow: Flow, id: string, p: Point) {
    const row = flow !== 'column';
    const axis = row ? 'x' : 'y',
        size = row ? 'w' : 'h';
    const peers = cells.filter((c) => c.id !== id);
    // In a grid or a wrapped line the primary coordinate can repeat.
    // Find the closest original cell first, then choose its leading or trailing edge.
    if (
        cells.length &&
        (flow === 'grid' || cells.some((c, i) => i > 0 && c[axis] <= cells[i - 1][axis]))
    ) {
        const distance = (c: Cell) =>
            Math.hypot(Math.max(0, c.x - p.x, p.x - c.x - c.w), Math.max(0, c.y - p.y, p.y - c.y - c.h));
        const hit = cells.reduce((best, c) => (distance(c) < distance(best) ? c : best));
        const after = p[axis] >= hit[axis] + hit[size] / 2;
        const index = cells.indexOf(hit) + (after ? 1 : 0);
        const before = cells.slice(index).find((c) => c.id !== id)?.id;
        const edge = hit[axis] + (after ? hit[size] : 0);
        const marker = row
            ? { x: edge, y: hit.y, w: 0, h: hit.h }
            : { x: hit.x, y: edge, w: hit.w, h: 0 };
        return { before, marker };
    }
    const next = peers.find((c) => p[axis] < c[axis] + c[size] / 2);
    const slot = next ? peers.indexOf(next) : peers.length;
    const left = peers[slot - 1];
    let at = next ? next[axis] : left ? left[axis] + left[size] : frame[axis];
    if (left && next) {
        // Use the nearest visible gap if the original item still occupies this slot.
        const between = cells[cells.indexOf(next) - 1];
        at = (between[axis] + between[size] + next[axis]) / 2;
    }
    const a = left ?? next ?? frame,
        b = next ?? left ?? frame;
    const cross = row ? 'y' : 'x',
        span = row ? 'h' : 'w';
    const start = Math.min(a[cross], b[cross]);
    const length = Math.max(a[cross] + a[span], b[cross] + b[span]) - start;
    const marker = row ? { x: at, y: start, w: 0, h: length } : { x: start, y: at, w: length, h: 0 };
    return { before: next?.id, marker };
}

export function insertAtSlot(d: Page, id: string, before?: string) {
    const item = node(d, id);
    if (! item) return;
    const peers = children(d, item.parent);
    if (peers[peers.indexOf(item) + 1]?.id === before) return;
    if (before && (before === id || ! peers.some((n) => n.id === before))) return;
    // Keep parents ahead of their children for component drafts and exports.
    const branch = [item, ...descendants(d, id)];
    const ids = new Set(branch.map((n) => n.id));
    const rest = d.nodes.filter((n) => ! ids.has(n.id));
    const index = before ? rest.findIndex((n) => n.id === before) : rest.length;
    rest.splice(index, 0, ...branch);
    d.nodes = rest;
}

export function edgeKey(n: import('./model.ts').Layer, h: Handle) {
    const key = propertyFor(h);
    if (key === 'padding' && n.insets)
        return { key: 'insets' as const, index: ['top', 'right', 'bottom', 'left'].indexOf(h) };
    if (key === 'radius' && n.corners) return { key: 'corners' as const, index: 0 };
}
export function gripValue(n: import('./model.ts').Layer, h: Handle) {
    if (n.layout === 'grid' && h === 'gap-y') return n.rowGap ?? n.gap;
    const edge = edgeKey(n, h);
    return edge ? n[edge.key]![edge.index] : n[propertyFor(h)];
}

export function spacingPatch(
    base: import('./model.ts').Layer,
    handle: Handle,
    value: number,
    alt: boolean,
    shift: boolean,
) {
    if (handle === 'gap-y' && base.layout === 'grid') return { rowGap: value };
    if (handle === 'gap-x' && base.layout === 'grid')
        return { gap: value, rowGap: base.rowGap ?? base.gap };
    const edge = edgeKey(base, handle);
    if (propertyFor(handle) === 'padding') {
        const side = ['top', 'right', 'bottom', 'left'].indexOf(handle);
        if (base.insets || alt || shift) {
            const values = [...(base.insets ?? Array(4).fill(base.padding))] as import('./model.ts').Quad;
            values[side] = value;
            if (shift) values[(side + 2) % 4] = value;
            return { insets: values };
        }
        return { padding: value, insets: base.insets };
    }
    if (edge && edge.key === 'corners') {
        const corners = [...base.corners!] as import('./model.ts').Quad;
        corners[edge.index] = value;
        return { corners };
    }
    return { [propertyFor(handle)]: value };
}
