import { hasArea } from '../../core/geometry.ts';
import { type EntrySource, type Site, targets } from '../../frameworks/shared/nested.ts';
import { destinations, type Step } from '../../frameworks/shared/structure.ts';
import { markupText } from '../../frameworks/shared/texts.ts';
import { outletAt } from '../../frameworks/vue/slotOutlets.ts';

import type { Box, Point } from '../../core/model';

type Hit = Box & { id: string; title?: string; texts?: (Box & { key: string })[] };

// A layer of the page, a component of the project, a drawn frame or an image.
export type DropItem = string | { path: string } | { frame: true } | { replace: boolean };

export interface DropTarget {
    id: string;
    name: string;
    placement: 'before' | 'after' | 'inside';
    // The image under the pointer gets another picture.
    replace?: boolean;
    slotKey?: string;
    beforeLabel?: boolean;
    marker: Box;
    steps: Step[];
}

function contains(box: Box, point: Point): boolean {
    return (
        point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h
    );
}

// Keep wide open space available for nesting. Small gaps between consecutive
// children act as insertion slots, even in a visually reversed row.
function gapAt(
    container: Site,
    sites: Site[],
    views: Hit[],
    point: Point,
): { site: Site; marker: { x: number; y: number; w: number; h: number } } | undefined {
    const children = sites.filter((site) => site.tree?.parent === container.start);
    const boxes = new Map(views.map((view) => [view.id, view]));

    for (let currentIndex = 1; currentIndex < children.length; currentIndex++) {
        const currentSite = children[currentIndex - 1];
        const next = children[currentIndex];

        if (next.tree!.index !== currentSite.tree!.index + 1) {
            continue;
        }

        const hit = boxes.get(currentSite.id);
        const currentHit = boxes.get(next.id);

        if (! hit || ! currentHit) {
            continue;
        }

        const x = Math.max(hit.x, currentHit.x);
        const y = Math.max(hit.y, currentHit.y);
        const width = Math.min(hit.x + hit.w, currentHit.x + currentHit.w) - x;
        const height = Math.min(hit.y + hit.h, currentHit.y + currentHit.h) - y;

        if (
            height > 0 &&
            width < 0 &&
            width >= -48 &&
            contains({ x: x + width, y, w: -width, h: height }, point)
        ) {
            return { site: currentSite, marker: { x: x + width / 2, y, w: 0, h: height } };
        }

        if (
            width > 0 &&
            height < 0 &&
            height >= -48 &&
            contains({ x, y: y + height, w: width, h: -height }, point)
        ) {
            return { site: currentSite, marker: { x, y: y + height / 2, w: width, h: 0 } };
        }
    }
}

// Infer the local row or column from adjacent rendered siblings, including reversed flex layouts.
function flow(
    site: Site,
    box: Box,
    siblings: Site[],
    views: Hit[],
): { horizontal: boolean; reversed: boolean } {
    let stacked: { horizontal: boolean; reversed: boolean } | undefined;

    for (const direction of [1, -1]) {
        const neighbor = siblings.find(
            (currentSite) => currentSite.tree!.index === site.tree!.index + direction,
        );

        if (! neighbor) {
            continue;
        }

        const hit = views.find((view) => view.id === neighbor.id);

        if (! hit) {
            continue;
        }

        const deltaX = (hit.x + hit.w / 2 - box.x - box.w / 2) * direction;
        const deltaY = (hit.y + hit.h / 2 - box.y - box.h / 2) * direction;

        if (Math.abs(deltaY) < (hit.h + box.h) / 2 && Math.abs(deltaX) >= (hit.w + box.w) / 2) {
            return { horizontal: true, reversed: deltaX < 0 };
        }

        if (Math.abs(deltaY) >= (hit.h + box.h) / 2) {
            stacked = { horizontal: false, reversed: deltaY < 0 };
        }
    }

    return stacked ?? { horizontal: false, reversed: false };
}

export function dropTarget(
    entry: EntrySource,
    layers: Hit[],
    item: DropItem,
    point: Point,
): DropTarget | undefined {
    const views = layers.filter(hasArea);
    const sites = targets(entry);
    const source = sites.find((site) => site.id === item);
    const options = source && destinations(entry, source);

    if (typeof item === 'string' && ! options?.parent) {
        return;
    }

    function nameOf(site: Site): string {
        return layers.find((view) => view.id === site.id)?.title ?? site.name;
    }

    // Hit boxes follow template order, with children above their parents.
    const box = views.findLast((view) => contains(view, point));
    const hit = box && sites.find((site) => site.id === box.id);

    if (
        typeof item !== 'string' &&
        'replace' in item &&
        item.replace &&
        box &&
        hit?.element?.image
    ) {
        const { x, y, w: width, h: height } = box;

        return {
            id: hit.id,
            name: nameOf(hit),
            placement: 'inside',
            replace: true,
            marker: { x, y, w: width, h: height },
            steps: [],
        };
    }

    if (
        ! box ||
        ! hit?.tree ||
        (source?.tree && hit.start >= source.start && hit.start < source.tree.end)
    ) {
        return;
    }

    if (typeof item !== 'string' && ! hit.element) {
        const label = box.texts?.find(
            (textHit) => markupText(hit, textHit.key) && contains(textHit, point),
        );
        const deltaX = (point.x - box.x) / box.w;
        const deltaY = (point.y - box.y) / box.h;
        const empty =
            hit.emptySlots && deltaX > 0.08 && deltaX < 0.92 && deltaY > 0.16 && deltaY < 0.84
                ? outletAt(hit.emptySlots, deltaX)
                : undefined;
        const slotKey =
            label?.key ??
            (empty ? '$empty-' + empty : undefined) ??
            (markupText(hit) && point.x > box.x + box.w * 0.18 && point.x < box.x + box.w * 0.82
                ? '$text'
                : undefined);

        if (slotKey) {
            const [part] = slotKey.split('.');
            const name = part === '$text' ? 'default' : part.replace(/^\$(?:empty|slot)-/, '');

            const beforeLabel = point.x < (label ?? box).x + (label ?? box).w / 2;
            const target = { id: hit.id, placement: 'inside' as const, slotKey, beforeLabel };

            return {
                ...target,
                name:
                    nameOf(hit) +
                    ' · ' +
                    name +
                    ' slot' +
                    (empty ? '' : ' · ' + (beforeLabel ? 'before' : 'after') + ' label'),
                marker: { x: box.x, y: box.y, w: box.w, h: box.h },
                steps: 'path' in item ? [{ kind: 'component', ...target, path: item.path }] : [],
            };
        }
    }

    const gap = hit.tree.close !== undefined ? gapAt(hit, sites, views, point) : undefined;
    const target = gap?.site ?? hit;

    if (! target.tree || target === source) {
        return;
    }

    const tree = target.tree;
    const siblings = sites.filter((site) => site.tree?.parent === tree.parent);
    const { horizontal, reversed } = flow(
        target,
        views.find((hit) => hit.id === target.id) ?? box,
        siblings,
        views,
    );
    const fraction = horizontal ? (point.x - box.x) / box.w : (point.y - box.y) / box.h;
    const label = { id: target.id, name: nameOf(target) };
    const parent = (options?.containers ?? sites).find((site) => site.start === tree.parent);

    if (! gap && tree.close !== undefined && (! parent || (fraction > 0.23 && fraction < 0.77))) {
        if (target === options?.parent) {
            return;
        }

        const { x, y, w: width, h: height } = box;

        return {
            ...label,
            placement: 'inside',
            marker: { x, y, w: width, h: height },
            steps:
                typeof item !== 'string' && ! ('path' in item)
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

    if (! parent) {
        return;
    }

    const far = fraction >= 0.5;
    const after = !! gap || far !== reversed;
    const { x, y, w: currentWidth, h: currentHeight } = box;
    const marker =
        gap?.marker ??
        (horizontal
            ? { x: far ? x + currentWidth : x, y, w: 0, h: currentHeight }
            : { x, y: far ? y + currentHeight : y, w: currentWidth, h: 0 });
    const placement = after ? 'after' : 'before';

    if (typeof item !== 'string') {
        return {
            ...label,
            placement,
            marker,
            steps:
                'path' in item
                    ? [{ kind: 'component', id: target.id, path: item.path, placement }]
                    : [],
        };
    }

    const steps = moveSteps(entry, item, target.id, placement);

    if (steps) {
        return { ...label, placement, marker, steps };
    }
}

// Both the canvas and tree use compiler indices, never the filtered visible row order.
export function moveSteps(
    entry: EntrySource,
    id: string,
    targetId: string,
    placement: DropTarget['placement'],
): Step[] | undefined {
    const sites = targets(entry);
    const source = sites.find((site) => site.id === id);
    const target = sites.find((site) => site.id === targetId);

    if (
        ! source?.tree ||
        ! target?.tree ||
        (target.start >= source.start && target.start < source.tree.end)
    ) {
        return;
    }

    const options = destinations(entry, source);

    if (! options?.parent) {
        return;
    }

    if (placement === 'inside') {
        if (target.tree.close === undefined || target === options.parent) {
            return;
        }

        return [{ kind: 'nest', id, parent: targetId }] as Step[];
    }

    const tree = target.tree;
    const siblings = sites.filter((site) => site.tree?.parent === tree.parent);
    const parent = options.containers.find((site) => site.start === tree.parent);

    if (! parent) {
        return;
    }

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
    const indexes = new Set(siblings.map((site) => site.tree!.index));
    const direction = from < to ? 1 : -1;

    for (let currentIndex = from; currentIndex !== to; currentIndex += direction) {
        if (! indexes.has(currentIndex + direction)) {
            return;
        }

        steps.push({ kind: direction > 0 ? 'down' : 'up', id });
    }

    if (steps.length) {
        return steps;
    }
}
