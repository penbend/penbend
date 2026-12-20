import {
    absolute,
    blockedLayer,
    type Box,
    type Breakpoint,
    type Layer,
    node,
    ordered,
    type Page,
    validSlotName,
} from './model.ts';

export type RowEdit = 'name' | 'hidden' | 'locked';

export interface Destination {
    parent: string | null;
    before?: string;
    slotName?: string;
    beforeText?: boolean;
}

function peers(page: Page, item: Layer): Layer[] {
    return item.linked ? page.nodes.filter((layer) => layer.linked === item.linked) : [item];
}

export function editRow(page: Page, id: string, key: RowEdit, name = ''): boolean {
    const item = node(page, id);

    if (! item || blockedLayer(page, item.parent)) {
        return false;
    }

    const label = name.trim();

    if (key === 'name' && (! label || label === item.name || item.locked || item.hidden)) {
        return false;
    }

    const enabled = key !== 'name' && ! item[key];

    for (const layer of peers(page, item)) {
        if (key === 'name') {
            layer.name = label;
        } else if (enabled) {
            layer[key] = true;
        } else {
            delete layer[key];
        }
    }

    return true;
}

export function canMoveRows(page: Page, ids: string[], destination: Destination): boolean {
    const first = node(page, ids[0]);

    if (
        ! first ||
        ids.some((id) => {
            const layer = node(page, id);

            return (
                ! layer ||
                layer.parent !== first.parent ||
                blockedLayer(page, id) ||
                (layer.linked && destination.parent)
            );
        })
    ) {
        return false;
    }

    const owner = node(page, destination.parent);

    if (destination.slotName) {
        if (
            ! owner?.source ||
            owner.linked ||
            blockedLayer(page, owner.id) ||
            ! validSlotName(destination.slotName)
        ) {
            return false;
        }
    } else if (
        destination.parent &&
        (owner?.kind !== 'frame' || blockedLayer(page, destination.parent))
    ) {
        return false;
    }

    for (
        let currentLayer = node(page, destination.parent);
        currentLayer;
        currentLayer = node(page, currentLayer.parent)
    ) {
        if (ids.includes(currentLayer.id)) {
            return false;
        }
    }

    const next = destination.before && node(page, destination.before);

    return (
        ! destination.before ||
        (!! next && next.parent === destination.parent && next.slotName === destination.slotName)
    );
}

export function moveRows(
    page: Page,
    ids: string[],
    destination: Destination,
    measure?: (id: string) => Box | undefined,
    mode: Breakpoint | 'base' = 'base',
): boolean {
    if (! canMoveRows(page, ids, destination)) {
        return false;
    }

    const moving = new Set(ids.flatMap((id) => peers(page, node(page, id)!)));
    const items = page.nodes.filter((layer) => moving.has(layer));
    const remaining = page.nodes.filter((layer) => ! moving.has(layer));
    const before = destination.before && node(page, destination.before);
    const index = before
        ? remaining.findIndex(
              (layer) => layer === before || (before.linked && layer.linked === before.linked),
          )
        : remaining.length;

    if (index < 0) {
        return false;
    }

    if (items[0].parent !== destination.parent) {
        const parent = node(page, destination.parent);

        function box(layer: Layer): Box {
            return measure?.(layer.id) ?? { ...layer, ...absolute(page, layer.id) };
        }

        const origin = parent && box(parent);
        const boxes = items.map(box);
        let deltaX = -(origin?.x ?? 0);
        let deltaY = -(origin?.y ?? 0);

        // Keep overlapping artwork in place. Bring distant drops into view as a group.
        if (origin) {
            const left = Math.min(...boxes.map((bounds) => bounds.x)) + deltaX;
            const right = Math.max(...boxes.map((bounds) => bounds.x + bounds.w)) + deltaX;
            const top = Math.min(...boxes.map((bounds) => bounds.y)) + deltaY;
            const bottom = Math.max(...boxes.map((bounds) => bounds.y + bounds.h)) + deltaY;

            if (left >= origin.w || right <= 0 || top >= origin.h || bottom <= 0) {
                deltaX += Math.max(0, (origin.w - (right - left)) / 2) - left;
                deltaY += Math.max(0, (origin.h - (bottom - top)) / 2) - top;
            }
        }

        items.forEach((item, index) => {
            const override =
                mode !== 'base' && destination.parent ? item.responsive?.[mode] : undefined;
            const x = Math.round(boxes[index].x + deltaX) - ((override?.x ?? item.x) - item.x);
            const y = Math.round(boxes[index].y + deltaY) - ((override?.y ?? item.y) - item.y);

            for (const style of Object.values(item.responsive ?? {})) {
                if (! destination.parent) {
                    delete style.x;
                    delete style.y;
                } else {
                    if (style.x !== undefined) {
                        style.x += x - item.x;
                    }

                    if (style.y !== undefined) {
                        style.y += y - item.y;
                    }
                }
            }

            Object.assign(item, { parent: destination.parent, x, y });
        });
    }

    for (const currentLayer of items) {
        if (destination.slotName) {
            currentLayer.slotName = destination.slotName;
        } else {
            delete currentLayer.slotName;
        }

        if (destination.slotName && destination.beforeText) {
            currentLayer.beforeText = true;
        } else {
            delete currentLayer.beforeText;
        }
    }

    remaining.splice(index, 0, ...items);
    page.nodes = ordered({ ...page, nodes: remaining });

    return true;
}
