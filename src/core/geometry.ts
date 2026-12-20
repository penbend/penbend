import type { Box } from './model.ts';

export function union(boxes: Box[]): Box {
    const x = Math.min(...boxes.map((b) => b.x)),
        y = Math.min(...boxes.map((b) => b.y));
    return {
        x,
        y,
        w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
        h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
    };
}
export function intersects(a: Box, b: Box) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// A vertical line has a constant x coordinate and spans from/to on y.
export type Guide = { vertical: boolean; at: number; from: number; to: number }
// Find a run of three boxes sharing a horizontal or vertical band. Only
// adjacent boxes can define a visible gap. Never bridge a nearer sibling.
function equalSpacing(box: Box, targets: Box[], vertical: boolean, tolerance: number) {
    const [axis, size, cross, span] = vertical
        ? (['y', 'h', 'x', 'w'] as const)
        : (['x', 'w', 'y', 'h'] as const);
    const end = (b: Box) => b[axis] + b[size];
    const peers = targets.filter(
        (t) =>
            t[cross] < box[cross] + box[span] &&
            t[cross] + t[span] > box[cross] &&
            (end(t) <= box[axis] || t[axis] >= end(box)),
    );
    if (peers.length < 2) return;
    const row = [...peers, box].sort((a, b) => a[axis] - b[axis]);
    const index = row.indexOf(box);
    let best: { delta: number; lines: Guide[] } | undefined;
    for (let i = Math.max(0, index - 2); i <= Math.min(index, row.length - 3); i ++) {
        const a = row[i],
            b = row[i + 1],
            c = row[i + 2];
        const start = Math.max(a[cross], b[cross], c[cross]);
        const stop = Math.min(a[cross] + a[span], b[cross] + b[span], c[cross] + c[span]);
        if (stop <= start) continue;
        const first = b[axis] - end(a),
            second = c[axis] - end(b);
        if (first <= 0 || second <= 0) continue;
        const delta = b === box ? (second - first) / 2 : first - second;
        if (Math.abs(delta) > tolerance || (best && Math.abs(delta) >= Math.abs(best.delta))) continue;
        const at = (start + stop) / 2;
        function line(left: Box, right: Box) {
            return {
                vertical,
                at,
                from: end(left) + (left === box ? delta : 0),
                to: right[axis] + (right === box ? delta : 0),
            };
        }
        const lines = [line(a, b), line(b, c)];
        const gap = lines[0].to - lines[0].from;
        const aligned = (item: Box) => item[cross] <= at && item[cross] + item[span] >= at;
        for (let j = i - 1; j >= 0 && aligned(row[j]); j --) {
            const extra = line(row[j], row[j + 1]);
            if (Math.abs(extra.to - extra.from - gap) > 0.01) break;
            lines.unshift(extra);
        }
        for (let j = i + 3; j < row.length && aligned(row[j]); j ++) {
            const extra = line(row[j - 1], row[j]);
            if (Math.abs(extra.to - extra.from - gap) > 0.01) break;
            lines.push(extra);
        }
        best = { delta, lines };
    }
    return best;
}

export function snap(box: Box, targets: Box[], zoom: number, handle = '') {
    const guides: Guide[] = [];
    const spacing: Guide[] = [];
    function axis(vertical: boolean) {
        const [start, size, cross, span] = vertical
            ? (['x', 'w', 'y', 'h'] as const)
            : (['y', 'h', 'x', 'w'] as const);
        const first = vertical ? 'w' : 'n',
            last = vertical ? 'e' : 's';
        if (handle && ! handle.includes(first) && ! handle.includes(last)) return 0;
        const candidates = handle ? [handle.includes(first) ? 0 : 1] : [0, 1, 0.5];
        let best = Infinity;
        const lines = new Map<number, Guide>();
        for (const target of targets) {
            for (const fraction of candidates) {
                const edge = box[start] + fraction * box[size];
                for (const opposite of fraction === 0.5 ? [0.5] : [0, 1]) {
                    const at = target[start] + opposite * target[size];
                    const delta = at - edge;
                    if (Math.abs(delta) * zoom > 5 || Math.abs(delta) > Math.abs(best)) continue;
                    if (Math.abs(delta) === Math.abs(best) && delta !== best) continue;
                    if (delta !== best) lines.clear();
                    best = delta;
                    const prev = lines.get(at);
                    lines.set(at, {
                        vertical,
                        at,
                        from: Math.min(prev?.from ?? Infinity, target[cross]),
                        to: Math.max(prev?.to ?? - Infinity, target[cross] + target[span]),
                    });
                }
            }
        }
        if (! handle) {
            const match = equalSpacing(box, targets, ! vertical, Math.min(5 / zoom, Math.abs(best)));
            if (match) {
                spacing.push(...match.lines);
                return match.delta;
            }
        }
        guides.push(...lines.values());
        return Number.isFinite(best) ? best : 0;
    }
    const dx = axis(true),
        dy = axis(false);
    for (const g of guides) {
        const start = g.vertical ? box.y : box.x;
        const end = start + (g.vertical ? box.h : box.w);
        const offset = g.vertical ? dy : dx;
        g.from = Math.min(
            g.from,
            start + (! handle || handle.includes(g.vertical ? 'n' : 'w') ? offset : 0),
        );
        g.to = Math.max(g.to, end + (! handle || handle.includes(g.vertical ? 's' : 'e') ? offset : 0));
    }
    // A single perpendicular guide is enough alongside the two distance labels.
    return { dx, dy, guides: spacing.length ? guides.slice(0, 1) : guides, spacing };
}

export function distances(a: Box, b: Box) {
    const lines: Guide[] = [];
    const inside = (inner: Box, outer: Box) =>
        inner.x >= outer.x &&
        inner.y >= outer.y &&
        inner.x + inner.w <= outer.x + outer.w &&
        inner.y + inner.h <= outer.y + outer.h;
    if (inside(b, a)) [a, b] = [b, a];
    const inset = inside(a, b);
    for (const vertical of [false, true]) {
        const [start, size, cross, span] = vertical
            ? (['y', 'h', 'x', 'w'] as const)
            : (['x', 'w', 'y', 'h'] as const);
        const low = Math.max(a[cross], b[cross]),
            high = Math.min(a[cross] + a[span], b[cross] + b[span]);
        const at = low <= high ? (low + high) / 2 : a[cross] < b[cross] ? a[cross] + a[span] : a[cross];
        function add(from: number, to: number) {
            if (to > from) lines.push({ vertical, at, from, to });
        }
        if (inset) {
            add(b[start], a[start]);
            add(a[start] + a[size], b[start] + b[size]);
        } else {
            add(a[start] + a[size], b[start]);
            add(b[start] + b[size], a[start]);
        }
    }
    return lines;
}
