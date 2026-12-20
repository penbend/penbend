import { type EntrySource, type Site, targets } from '../../frameworks/vue/nested.ts';
import { outletAt } from '../../frameworks/vue/slotOutlets.ts';
import { destinations, type Step } from '../../frameworks/vue/structure.ts';

import type { Box, Point } from '../../core/model';

type Hit = Box & { id: string; texts?: (Box & { key: string })[] }
export type DropTarget = {
    id: string
    name: string
    placement: 'before' | 'after' | 'inside'
    slotKey?: string
    beforeLabel?: boolean
    marker: Box
    steps: Step[]
}

function contains(box: Box, point: Point) {
    return point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
}

// Keep wide open space available for nesting. Small gaps between consecutive
// children act as insertion slots, even in a visually reversed row.
function gapAt(container: Site, sites: Site[], views: Hit[], point: Point) {
    const children = sites.filter((s) => s.tree?.parent === container.start);
    const boxes = new Map(views.map((view) => [view.id, view]));
    for (let i = 1; i < children.length; i ++) {
        const prev = children[i - 1],
            next = children[i];
        if (next.tree!.index !== prev.tree!.index + 1) continue;
        const a = boxes.get(prev.id),
            b = boxes.get(next.id);
        if (! a || ! b) continue;
        const x = Math.max(a.x, b.x),
            y = Math.max(a.y, b.y);
        const w = Math.min(a.x + a.w, b.x + b.w) - x,
            h = Math.min(a.y + a.h, b.y + b.h) - y;
        if (h > 0 && w < 0 && w >= - 48 && contains({ x: x + w, y, w: - w, h }, point))
            return { site: prev, marker: { x: x + w / 2, y, w: 0, h } };
        if (w > 0 && h < 0 && h >= - 48 && contains({ x, y: y + h, w, h: - h }, point))
            return { site: prev, marker: { x, y: y + h / 2, w, h: 0 } };
    }
}

// Infer the local row or column from adjacent rendered siblings, including reversed flex layouts.
function flow(site: Site, box: Box, siblings: Site[], views: Hit[]) {
    let stacked: { horizontal: boolean; reversed: boolean } | undefined;
    for (const direction of [1, - 1]) {
        const neighbor = siblings.find((s) => s.tree!.index === site.tree!.index + direction);
        if (! neighbor) continue;
        const rect = views.find((view) => view.id === neighbor.id);
        if (! rect) continue;
        const dx = (rect.x + rect.w / 2 - box.x - box.w / 2) * direction;
        const dy = (rect.y + rect.h / 2 - box.y - box.h / 2) * direction;
        if (Math.abs(dy) < (rect.h + box.h) / 2 && Math.abs(dx) >= (rect.w + box.w) / 2)
            return { horizontal: true, reversed: dx < 0 };
        if (Math.abs(dy) >= (rect.h + box.h) / 2) stacked = { horizontal: false, reversed: dy < 0 };
    }
    return stacked ?? { horizontal: false, reversed: false };
}

export function dropTarget(
    entry: EntrySource,
    views: Hit[],
    item: string | { path: string } | { frame: true },
    point: Point,
): DropTarget | undefined {
    const sites = targets(entry);
    const source = sites.find((s) => s.id === item);
    const options = source && destinations(entry, source);
    if (typeof item === 'string' && ! options?.parent) return;
    // Hit boxes follow template order, with children above their parents.
    const box = views.findLast((view) => contains(view, point));
    const hit = box && sites.find((s) => s.id === box.id);
    if (! box || ! hit?.tree || (source?.tree && hit.start >= source.start && hit.start < source.tree.end))
        return;
    if (typeof item !== 'string' && ! hit.element) {
        const label = box.texts?.find((t) => t.key.startsWith('$') && contains(t, point));
        const dx = (point.x - box.x) / box.w;
        const dy = (point.y - box.y) / box.h;
        const empty =
            hit.emptySlots && dx > 0.08 && dx < 0.92 && dy > 0.16 && dy < 0.84
                ? outletAt(hit.emptySlots, dx)
                : undefined;
        const slotKey =
            label?.key ??
            (empty ? '$empty-' + empty : undefined) ??
            (hit.slotText && point.x > box.x + box.w * 0.18 && point.x < box.x + box.w * 0.82
                ? '$text'
                : undefined);
        if (slotKey) {
            const name =
                slotKey === '$text'
                    ? 'default'
                    : slotKey.startsWith('$empty-')
                      ? slotKey.slice(7)
                      : slotKey.slice(6);
            const beforeLabel = point.x < (label ?? box).x + (label ?? box).w / 2;
            const target = { id: hit.id, placement: 'inside' as const, slotKey, beforeLabel };
            return {
                ...target,
                name:
                    hit.name +
                    ' · ' +
                    name +
                    ' slot' +
                    (empty ? '' : ' · ' + (beforeLabel ? 'before' : 'after') + ' label'),
                marker: { x: box.x, y: box.y, w: box.w, h: box.h },
                steps: 'frame' in item ? [] : [{ kind: 'component', ...target, path: item.path }],
            };
        }
    }
    const gap = hit.tree.close !== undefined ? gapAt(hit, sites, views, point) : undefined;
    const target = gap?.site ?? hit;
    if (! target.tree || target === source) return;
    const tree = target.tree;
    const siblings = sites.filter((s) => s.tree?.parent === tree.parent);
    const { horizontal, reversed } = flow(
        target,
        views.find((v) => v.id === target.id) ?? box,
        siblings,
        views,
    );
    const fraction = horizontal ? (point.x - box.x) / box.w : (point.y - box.y) / box.h;
    const label = { id: target.id, name: target.name };
    const parent = (options?.containers ?? sites).find((s) => s.start === tree.parent);
    if (! gap && tree.close !== undefined && (! parent || (fraction > 0.23 && fraction < 0.77))) {
        if (target === options?.parent) return;
        const { x, y, w, h } = box;
        return {
            ...label,
            placement: 'inside',
            marker: { x, y, w, h },
            steps:
                typeof item !== 'string' && 'frame' in item
                    ? []
                    : [
                          typeof item === 'string'
                              ? { kind: 'nest', id: item, parent: target.id }
                              : {
                                    kind: 'component',
                                    id: target.id,
                                    path: item.path,
                                    placement: 'inside',
                                },
                      ],
        };
    }
    if (! parent) return;
    const far = fraction >= 0.5;
    const after = !! gap || far !== reversed;
    const { x, y, w, h } = box;
    const marker =
        gap?.marker ??
        (horizontal ? { x: far ? x + w : x, y, w: 0, h } : { x, y: far ? y + h : y, w, h: 0 });
    const placement = after ? 'after' : 'before';
    if (typeof item !== 'string')
        return {
            ...label,
            placement,
            marker,
            steps:
                'frame' in item
                    ? []
                    : [{ kind: 'component', id: target.id, path: item.path, placement }],
        };
    const steps = moveSteps(entry, item, target.id, placement);
    if (steps) return { ...label, placement, marker, steps };
}

// Both the canvas and tree use compiler indices, never the filtered visible row order.
export function moveSteps(
    entry: EntrySource,
    id: string,
    targetId: string,
    placement: DropTarget['placement'],
) {
    const sites = targets(entry);
    const source = sites.find((s) => s.id === id);
    const target = sites.find((s) => s.id === targetId);
    if (
        ! source?.tree ||
        ! target?.tree ||
        (target.start >= source.start && target.start < source.tree.end)
    )
        return;
    const options = destinations(entry, source);
    if (! options?.parent) return;
    if (placement === 'inside') {
        if (target.tree.close === undefined || target === options.parent) return;
        return [{ kind: 'nest', id, parent: targetId }] as Step[];
    }
    const tree = target.tree;
    const siblings = sites.filter((s) => s.tree?.parent === tree.parent);
    const parent = options.containers.find((s) => s.start === tree.parent);
    if (! parent) return;
    const after = placement === 'after';
    const steps: Step[] = [];
    // A cross-parent move appends first, then walks to the slot. Never cross a
    // template child that the compiler excluded (e.g. v-if, slots or text).
    let from = source.tree.index;
    if (parent !== options.parent) {
        steps.push({ kind: 'nest', id, parent: parent.id });
        from = parent.tree!.childCount!;
    }
    const slot = tree.index + Number(after);
    const to = slot > from ? slot - 1 : slot;
    const indexes = new Set(siblings.map((s) => s.tree!.index));
    const direction = from < to ? 1 : - 1;
    for (let i = from; i !== to; i += direction) {
        if (! indexes.has(i + direction)) return;
        steps.push({ kind: direction > 0 ? 'down' : 'up', id });
    }
    if (steps.length) return steps;
}
