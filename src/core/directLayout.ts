import {
    type Box,
    children,
    descendants,
    type Layer,
    type LayoutValues,
    node,
    type Page,
    type Point,
    type Quad,
} from './model.ts';

export type Handle = 'left' | 'right' | 'top' | 'bottom' | 'gap-x' | 'gap-y' | 'radius';

export type Flow = 'row' | 'column' | 'grid';

export type Cell = Box & { id: string };

export function propertyFor(handle: Handle): 'gap' | 'radius' | 'padding' {
    if (handle === 'radius') {
        return 'radius';
    }

    return handle === 'gap-x' || handle === 'gap-y' ? 'gap' : 'padding';
}

export function adjustedValue(
    handle: Handle,
    initial: number,
    deltaX: number,
    deltaY: number,
    zoom: number,
    box: Box,
): number {
    const shift = {
        left: deltaX,
        right: -deltaX,
        top: deltaY,
        bottom: -deltaY,
        'gap-x': deltaX,
        'gap-y': deltaY,
        radius: Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY,
    };
    const limit = handle === 'radius' ? Math.floor(Math.min(box.w, box.h) / 2) : 9999;

    return Math.max(0, Math.min(limit, Math.round(initial + shift[handle] / zoom)));
}

// Use the measured cells from drag start, before the CSS order preview moves them.
export function flowSlot(
    frame: Box,
    cells: Cell[],
    flow: Flow,
    id: string,
    point: Point,
): { before: string | undefined; marker: { x: number; y: number; w: number; h: number } } {
    const row = flow !== 'column';
    const axis = row ? 'x' : 'y';
    const size = row ? 'w' : 'h';
    const peers = cells.filter((cell) => cell.id !== id);

    // In a grid or a wrapped line the primary coordinate can repeat.
    // Find the closest original cell first, then choose its leading or trailing edge.
    if (
        cells.length &&
        (flow === 'grid' ||
            cells.some((cell, index) => index > 0 && cell[axis] <= cells[index - 1][axis]))
    ) {
        function distance(cell: Cell): number {
            return Math.hypot(
                Math.max(0, cell.x - point.x, point.x - cell.x - cell.w),
                Math.max(0, cell.y - point.y, point.y - cell.y - cell.h),
            );
        }

        const hit = cells.reduce((best, cell) => (distance(cell) < distance(best) ? cell : best));
        const after = point[axis] >= hit[axis] + hit[size] / 2;
        const index = cells.indexOf(hit) + (after ? 1 : 0);
        const before = cells.slice(index).find((cell) => cell.id !== id)?.id;
        const edge = hit[axis] + (after ? hit[size] : 0);
        const marker = row
            ? { x: edge, y: hit.y, w: 0, h: hit.h }
            : { x: hit.x, y: edge, w: hit.w, h: 0 };

        return { before, marker };
    }

    const next = peers.find((cell) => point[axis] < cell[axis] + cell[size] / 2);
    const slot = next ? peers.indexOf(next) : peers.length;
    const left = peers[slot - 1];
    let at;

    if (next) {
        at = next[axis];
    } else if (left) {
        at = left[axis] + left[size];
    } else {
        at = frame[axis];
    }

    if (left && next) {
        // Use the nearest visible gap if the original item still occupies this slot.
        const between = cells[cells.indexOf(next) - 1];
        at = (between[axis] + between[size] + next[axis]) / 2;
    }

    const currentCell = left ?? next ?? frame;
    const b = next ?? left ?? frame;
    const cross = row ? 'y' : 'x';
    const span = row ? 'h' : 'w';
    const start = Math.min(currentCell[cross], b[cross]);
    const length = Math.max(currentCell[cross] + currentCell[span], b[cross] + b[span]) - start;
    const marker = row
        ? { x: at, y: start, w: 0, h: length }
        : { x: start, y: at, w: length, h: 0 };

    return { before: next?.id, marker };
}

export function insertAtSlot(page: Page, id: string, before?: string): void {
    const item = node(page, id);

    if (! item) {
        return;
    }

    const peers = children(page, item.parent);

    if (peers[peers.indexOf(item) + 1]?.id === before) {
        return;
    }

    if (before && (before === id || ! peers.some((layer) => layer.id === before))) {
        return;
    }

    // Keep parents ahead of their children for component drafts and exports.
    const branch = [item, ...descendants(page, id)];
    const ids = new Set(branch.map((layer) => layer.id));
    const rest = page.nodes.filter((layer) => ! ids.has(layer.id));
    const index = before ? rest.findIndex((layer) => layer.id === before) : rest.length;
    rest.splice(index, 0, ...branch);
    page.nodes = rest;
}

export function edgeKey(
    layer: Layer,
    handle: Handle,
): { key: 'insets'; index: number } | { key: 'corners'; index: number } | undefined {
    const key = propertyFor(handle);

    if (key === 'padding' && layer.insets) {
        return {
            key: 'insets' as const,
            index: ['top', 'right', 'bottom', 'left'].indexOf(handle),
        };
    }

    if (key === 'radius' && layer.corners) {
        return { key: 'corners' as const, index: 0 };
    }
}

export function gripValue(layer: Layer, handle: Handle): number {
    if (layer.layout === 'grid' && handle === 'gap-y') {
        return layer.rowGap ?? layer.gap;
    }

    const edge = edgeKey(layer, handle);

    return edge ? layer[edge.key]![edge.index] : layer[propertyFor(handle)];
}

export function spacingPatch(
    base: Layer,
    handle: Handle,
    value: number,
    alt: boolean,
    shift: boolean,
): Partial<LayoutValues> {
    if (handle === 'gap-y' && base.layout === 'grid') {
        return { rowGap: value };
    }

    if (handle === 'gap-x' && base.layout === 'grid') {
        return { gap: value, rowGap: base.rowGap ?? base.gap };
    }

    const edge = edgeKey(base, handle);

    if (propertyFor(handle) === 'padding') {
        const side = ['top', 'right', 'bottom', 'left'].indexOf(handle);

        if (base.insets || alt || shift) {
            const values = [...(base.insets ?? Array(4).fill(base.padding))] as Quad;
            values[side] = value;

            if (shift) {
                values[(side + 2) % 4] = value;
            }

            return { insets: values };
        }

        return { padding: value, insets: base.insets };
    }

    if (edge && edge.key === 'corners') {
        const corners = [...base.corners!] as Quad;
        corners[edge.index] = value;

        return { corners };
    }

    return { [propertyFor(handle)]: value };
}
