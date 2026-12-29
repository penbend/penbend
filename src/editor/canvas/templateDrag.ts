import { hasArea } from '../../core/geometry.ts';
import { templateId } from '../../core/instanceChanges.ts';
import { type EntrySource, type Site, targets } from '../../frameworks/shared/nested.ts';
import { destinations, type Step } from '../../frameworks/shared/structure.ts';
import { markupText } from '../../frameworks/shared/texts.ts';
import { outletAt } from '../../frameworks/vue/slotOutlets.ts';

import type { Box, Point } from '../../core/model';

type Hit = Box & {
    id: string;
    title?: string;
    parentId?: string;
    texts?: (Box & { key: string })[];
};

// The order of the layers in the code: for a move, or for something new.
type Locate = (site: Site) => { parent: number; index: number } | undefined;

type FindView = (site: Site) => Hit | undefined;

// A layer of the page, a component of the project, a drawn frame or an image.
export type DropItem =
    string | { path: string; exportName?: string } | { frame: true } | { replace: boolean };

export interface DropTarget {
    id: string;
    name: string;
    placement: 'before' | 'after' | 'inside';
    // The image under the pointer gets another picture.
    replace?: boolean;
    slotKey?: string;
    beforeLabel?: boolean;
    // Each row of a list gets it.
    repeated?: boolean;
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
    viewOf: FindView,
    point: Point,
    locate: Locate,
): { site: Site; marker: { x: number; y: number; w: number; h: number } } | undefined {
    const children = sites.filter((site) => locate(site)?.parent === container.start);

    for (let currentIndex = 1; currentIndex < children.length; currentIndex++) {
        const currentSite = children[currentIndex - 1];
        const next = children[currentIndex];

        if (locate(next)!.index !== locate(currentSite)!.index + 1) {
            continue;
        }

        const hit = viewOf(currentSite);
        const currentHit = viewOf(next);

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
    viewOf: FindView,
    locate: Locate,
): { horizontal: boolean; reversed: boolean } {
    let stacked: { horizontal: boolean; reversed: boolean } | undefined;

    for (const direction of [1, -1]) {
        const neighbor = siblings.find(
            (currentSite) => locate(currentSite)!.index === locate(site)!.index + direction,
        );

        if (! neighbor) {
            continue;
        }

        const hit = viewOf(neighbor);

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

function nextTo({ x, y, w, h }: Box, horizontal: boolean, far: boolean): Box {
    return horizontal ? { x: far ? x + w : x, y, w: 0, h } : { x, y: far ? y + h : y, w, h: 0 };
}

// The place for something new. A layer that takes nothing leaves it to the layer around it.
function placeTarget(
    entry: EntrySource,
    views: Hit[],
    item: Exclude<DropItem, string>,
    point: Point,
    nameOf: (site: Site) => string,
): DropTarget | undefined {
    const sites = targets(entry);
    const byId = new Map(sites.map((site) => [site.id, site]));

    function locate(site: Site): Site['place'] {
        return site.place;
    }

    // Hit boxes follow template order, with children above their parents.
    const box = views.findLast((view) => contains(view, point));
    const hit = box && byId.get(templateId(box.id));

    if (! box || ! hit) {
        return;
    }

    function targetOf(
        site: Site,
        place: Pick<DropTarget, 'placement' | 'marker'> & Partial<DropTarget>,
    ): DropTarget {
        const { placement, slotKey, beforeLabel } = place;
        const slot = slotKey ? { slotKey, beforeLabel } : {};

        return {
            id: site.id,
            name: nameOf(site),
            ...(site.repeated ? { repeated: true } : {}),
            ...place,
            steps:
                'path' in item
                    ? [{ kind: 'component', id: site.id, placement, ...slot, ...item }]
                    : [],
        };
    }

    if ('replace' in item && item.replace && hit.element?.image) {
        const { x, y, w, h } = box;

        return {
            ...targetOf(hit, { placement: 'inside', marker: { x, y, w, h } }),
            replace: true,
        };
    }

    const slot = hit.element ? undefined : slotAt(hit, box, point);

    if (slot) {
        const { x, y, w, h } = box;
        const name = nameOf(hit) + slot.name;

        return targetOf(hit, { ...slot, name, placement: 'inside', marker: { x, y, w, h } });
    }

    function placeAt(site: Site, view: Hit): DropTarget | undefined {
        const { place } = site;

        if (! place) {
            return;
        }

        // A layer in a list has a box in each row. Stay in the row under the pointer.
        const row = view.id.slice(templateId(view.id).length);

        function viewOf(other: Site): Hit | undefined {
            return (
                views.find(({ id }) => id === other.id + row) ??
                views.find(({ id }) => id === other.id)
            );
        }

        const { x, y, w, h } = view;
        const gap =
            place.close === undefined ? undefined : gapAt(site, sites, viewOf, point, locate);

        if (gap?.site.place?.after) {
            return targetOf(gap.site, { placement: 'after', marker: gap.marker });
        }

        const siblings = sites.filter((other) => other.place?.parent === place.parent);
        const { horizontal, reversed } = flow(site, view, siblings, viewOf, locate);
        const fraction = horizontal ? (point.x - x) / w : (point.y - y) / h;
        const isEdge = fraction <= 0.23 || fraction >= 0.77;

        if (place.close !== undefined && ! (isEdge && (place.before || place.after))) {
            return targetOf(site, { placement: 'inside', marker: { x, y, w, h } });
        }

        if (! place.before && ! place.after) {
            return;
        }

        // Only one side is free next to a part of a condition.
        const after = place.before && place.after ? fraction >= 0.5 !== reversed : !! place.after;

        return targetOf(site, {
            placement: after ? 'after' : 'before',
            marker: nextTo(view, horizontal, after !== reversed),
        });
    }

    function around(view: Hit): Hit | undefined {
        const id = view.parentId ?? byId.get(templateId(view.id))?.selectionParent;

        return views.find((other) => other.id === id);
    }

    for (let view: Hit | undefined = box; view; view = around(view)) {
        const target = placeAt(byId.get(templateId(view.id))!, view);

        if (target) {
            return target;
        }
    }
}

// A component shows the text of its slot. A drop there goes before or after that text.
function slotAt(
    hit: Site,
    box: Hit,
    point: Point,
): Pick<DropTarget, 'slotKey' | 'beforeLabel' | 'name'> | undefined {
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

    if (! slotKey) {
        return;
    }

    const [part] = slotKey.split('.');
    const name = part === '$text' ? 'default' : part.replace(/^\$(?:empty|slot)-/, '');
    const beforeLabel = point.x < (label ?? box).x + (label ?? box).w / 2;

    return {
        slotKey,
        beforeLabel,
        name:
            ' · ' +
            name +
            ' slot' +
            (empty ? '' : ' · ' + (beforeLabel ? 'before' : 'after') + ' label'),
    };
}

export function dropTarget(
    entry: EntrySource,
    layers: Hit[],
    item: DropItem,
    point: Point,
): DropTarget | undefined {
    const views = layers.filter(hasArea);

    function nameOf(site: Site): string {
        return layers.find((view) => templateId(view.id) === site.id)?.title ?? site.name;
    }

    if (typeof item !== 'string') {
        return placeTarget(entry, views, item, point, nameOf);
    }

    const sites = targets(entry);
    const source = sites.find((site) => site.id === item);
    const options = source && destinations(entry, source);
    const box = views.findLast((view) => contains(view, point));
    const hit = box && sites.find((site) => site.id === box.id);

    if (
        ! options?.parent ||
        ! box ||
        ! hit?.tree ||
        (source?.tree && hit.start >= source.start && hit.start < source.tree.end)
    ) {
        return;
    }

    function locate(site: Site): Site['tree'] {
        return site.tree;
    }

    function viewOf(site: Site): Hit | undefined {
        return views.find((view) => view.id === site.id);
    }

    const gap = hit.tree.close !== undefined ? gapAt(hit, sites, viewOf, point, locate) : undefined;
    const target = gap?.site ?? hit;

    if (! target.tree || target === source) {
        return;
    }

    const tree = target.tree;
    const siblings = sites.filter((site) => site.tree?.parent === tree.parent);
    const { horizontal, reversed } = flow(target, viewOf(target) ?? box, siblings, viewOf, locate);
    const fraction = horizontal ? (point.x - box.x) / box.w : (point.y - box.y) / box.h;
    const label = { id: target.id, name: nameOf(target) };
    const parent = options.containers.find((site) => site.start === tree.parent);

    if (! gap && tree.close !== undefined && (! parent || (fraction > 0.23 && fraction < 0.77))) {
        if (target === options.parent) {
            return;
        }

        const { x, y, w, h } = box;

        return {
            ...label,
            placement: 'inside',
            marker: { x, y, w, h },
            steps: [{ kind: 'nest', id: item, parent: target.id }],
        };
    }

    if (! parent) {
        return;
    }

    const far = fraction >= 0.5;
    const placement = !! gap || far !== reversed ? 'after' : 'before';
    const marker = gap?.marker ?? nextTo(box, horizontal, far);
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
