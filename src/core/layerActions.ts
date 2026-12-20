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

export type RowEdit = 'name' | 'hidden' | 'locked'
export type Destination = {
    parent: string | null
    before?: string
    slotName?: string
    beforeText?: boolean
}

function peers(page: Page, item: Layer) {
    return item.linked ? page.nodes.filter((n) => n.linked === item.linked) : [item];
}
export function editRow(page: Page, id: string, key: RowEdit, name = '') {
    const item = node(page, id);
    if (! item || blockedLayer(page, item.parent)) return false;
    const label = name.trim();
    if (key === 'name' && (! label || label === item.name || item.locked || item.hidden)) return false;
    const enabled = key !== 'name' && ! item[key];
    for (const n of peers(page, item)) {
        if (key === 'name') n.name = label;
        else if (enabled) n[key] = true;
        else delete n[key];
    }
    return true;
}

export function canMoveRows(page: Page, ids: string[], dest: Destination) {
    const first = node(page, ids[0]);
    if (
        ! first ||
        ids.some((id) => {
            const n = node(page, id);
            return ! n || n.parent !== first.parent || blockedLayer(page, id) || (n.linked && dest.parent);
        })
    )
        return false;
    const owner = node(page, dest.parent);
    if (dest.slotName) {
        if (
            ! owner?.source ||
            owner.linked ||
            blockedLayer(page, owner.id) ||
            ! validSlotName(dest.slotName)
        )
            return false;
    } else if (dest.parent && (owner?.kind !== 'frame' || blockedLayer(page, dest.parent))) return false;
    for (let n = node(page, dest.parent); n; n = node(page, n.parent))
        if (ids.includes(n.id)) return false;
    const next = dest.before && node(page, dest.before);
    return ! dest.before || (!! next && next.parent === dest.parent && next.slotName === dest.slotName);
}

export function moveRows(
    page: Page,
    ids: string[],
    dest: Destination,
    measure?: (id: string) => Box | undefined,
    mode: Breakpoint | 'base' = 'base',
) {
    if (! canMoveRows(page, ids, dest)) return false;
    const moving = new Set(ids.flatMap((id) => peers(page, node(page, id)!)));
    const items = page.nodes.filter((n) => moving.has(n));
    const remaining = page.nodes.filter((n) => ! moving.has(n));
    const before = dest.before && node(page, dest.before);
    const index = before
        ? remaining.findIndex((n) => n === before || (before.linked && n.linked === before.linked))
        : remaining.length;
    if (index < 0) return false;
    if (items[0].parent !== dest.parent) {
        const parent = node(page, dest.parent);
        const box = (n: Layer) => measure?.(n.id) ?? { ...n, ...absolute(page, n.id) };
        const origin = parent && box(parent);
        const boxes = items.map(box);
        let dx = - (origin?.x ?? 0),
            dy = - (origin?.y ?? 0);
        // Keep overlapping artwork in place. Bring distant drops into view as a group.
        if (origin) {
            const left = Math.min(...boxes.map((b) => b.x)) + dx,
                right = Math.max(...boxes.map((b) => b.x + b.w)) + dx;
            const top = Math.min(...boxes.map((b) => b.y)) + dy,
                bottom = Math.max(...boxes.map((b) => b.y + b.h)) + dy;
            if (left >= origin.w || right <= 0 || top >= origin.h || bottom <= 0) {
                dx += Math.max(0, (origin.w - (right - left)) / 2) - left;
                dy += Math.max(0, (origin.h - (bottom - top)) / 2) - top;
            }
        }
        items.forEach((item, i) => {
            const override = mode !== 'base' && dest.parent ? item.responsive?.[mode] : undefined;
            const x = Math.round(boxes[i].x + dx) - ((override?.x ?? item.x) - item.x);
            const y = Math.round(boxes[i].y + dy) - ((override?.y ?? item.y) - item.y);
            for (const style of Object.values(item.responsive ?? {})) {
                if (! dest.parent) {
                    delete style.x;
                    delete style.y;
                } else {
                    if (style.x !== undefined) style.x += x - item.x;
                    if (style.y !== undefined) style.y += y - item.y;
                }
            }
            Object.assign(item, { parent: dest.parent, x, y });
        });
    }
    for (const n of items) {
        if (dest.slotName) n.slotName = dest.slotName;
        else delete n.slotName;
        if (dest.slotName && dest.beforeText) n.beforeText = true;
        else delete n.beforeText;
    }
    remaining.splice(index, 0, ...items);
    page.nodes = ordered({ ...page, nodes: remaining });
    return true;
}
