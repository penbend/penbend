import type { Box } from './model.ts';

export function union(boxes: Box[]): Box {
    const x = Math.min(...boxes.map((bounds) => bounds.x));
    const y = Math.min(...boxes.map((bounds) => bounds.y));

    return {
        x,
        y,
        w: Math.max(...boxes.map((bounds) => bounds.x + bounds.w)) - x,
        h: Math.max(...boxes.map((bounds) => bounds.y + bounds.h)) - y,
    };
}

export function intersects(first: Box, second: Box): boolean {
    return (
        first.x < second.x + second.w &&
        second.x < first.x + first.w &&
        first.y < second.y + second.h &&
        second.y < first.y + first.h
    );
}

// A vertical line has a constant x coordinate and spans from/to on y.
export interface Guide {
    vertical: boolean;
    at: number;
    from: number;
    to: number;
}

// Find a run of three boxes sharing a horizontal or vertical band. Only
// adjacent boxes can define a visible gap. Never bridge a nearer sibling.
function equalSpacing(
    box: Box,
    targets: Box[],
    vertical: boolean,
    tolerance: number,
): { delta: number; lines: Guide[] } | undefined {
    const [axis, size, cross, span] = vertical
        ? (['y', 'h', 'x', 'w'] as const)
        : (['x', 'w', 'y', 'h'] as const);

    function end(bounds: Box): number {
        return bounds[axis] + bounds[size];
    }

    const peers = targets.filter(
        (bounds) =>
            bounds[cross] < box[cross] + box[span] &&
            bounds[cross] + bounds[span] > box[cross] &&
            (end(bounds) <= box[axis] || bounds[axis] >= end(box)),
    );

    if (peers.length < 2) {
        return;
    }

    const row = [...peers, box].sort((first, second) => first[axis] - second[axis]);
    const index = row.indexOf(box);
    let best: { delta: number; lines: Guide[] } | undefined;

    for (
        let currentIndex = Math.max(0, index - 2);
        currentIndex <= Math.min(index, row.length - 3);
        currentIndex++
    ) {
        const currentBounds = row[currentIndex];
        const b = row[currentIndex + 1];
        const c = row[currentIndex + 2];
        const start = Math.max(currentBounds[cross], b[cross], c[cross]);
        const stop = Math.min(
            currentBounds[cross] + currentBounds[span],
            b[cross] + b[span],
            c[cross] + c[span],
        );

        if (stop <= start) {
            continue;
        }

        const first = b[axis] - end(currentBounds);
        const second = c[axis] - end(b);

        if (first <= 0 || second <= 0) {
            continue;
        }

        const delta = b === box ? (second - first) / 2 : first - second;

        if (Math.abs(delta) > tolerance || (best && Math.abs(delta) >= Math.abs(best.delta))) {
            continue;
        }

        const at = (start + stop) / 2;

        function line(
            left: Box,
            right: Box,
        ): { vertical: boolean; at: number; from: number; to: number } {
            return {
                vertical,
                at,
                from: end(left) + (left === box ? delta : 0),
                to: right[axis] + (right === box ? delta : 0),
            };
        }

        const lines = [line(currentBounds, b), line(b, c)];
        const gap = lines[0].to - lines[0].from;

        function aligned(item: Box): boolean {
            return item[cross] <= at && item[cross] + item[span] >= at;
        }

        for (
            let previousIndex = currentIndex - 1;
            previousIndex >= 0 && aligned(row[previousIndex]);
            previousIndex--
        ) {
            const extra = line(row[previousIndex], row[previousIndex + 1]);

            if (Math.abs(extra.to - extra.from - gap) > 0.01) {
                break;
            }

            lines.unshift(extra);
        }

        for (
            let nextIndex = currentIndex + 3;
            nextIndex < row.length && aligned(row[nextIndex]);
            nextIndex++
        ) {
            const extra = line(row[nextIndex - 1], row[nextIndex]);

            if (Math.abs(extra.to - extra.from - gap) > 0.01) {
                break;
            }

            lines.push(extra);
        }

        best = { delta, lines };
    }

    return best;
}

export function snap(
    box: Box,
    targets: Box[],
    zoom: number,
    handle = '',
): { dx: number; dy: number; guides: Guide[]; spacing: Guide[] } {
    const guides: Guide[] = [];
    const spacing: Guide[] = [];

    function axis(vertical: boolean): number {
        const [start, size, cross, span] = vertical
            ? (['x', 'w', 'y', 'h'] as const)
            : (['y', 'h', 'x', 'w'] as const);
        const first = vertical ? 'w' : 'n';
        const last = vertical ? 'e' : 's';

        if (handle && ! handle.includes(first) && ! handle.includes(last)) {
            return 0;
        }

        const candidates = handle ? [handle.includes(first) ? 0 : 1] : [0, 1, 0.5];
        let best = Infinity;
        const lines = new Map<number, Guide>();

        for (const target of targets) {
            for (const fraction of candidates) {
                const edge = box[start] + fraction * box[size];

                for (const opposite of fraction === 0.5 ? [0.5] : [0, 1]) {
                    const at = target[start] + opposite * target[size];
                    const delta = at - edge;

                    if (Math.abs(delta) * zoom > 5 || Math.abs(delta) > Math.abs(best)) {
                        continue;
                    }

                    if (Math.abs(delta) === Math.abs(best) && delta !== best) {
                        continue;
                    }

                    if (delta !== best) {
                        lines.clear();
                    }

                    best = delta;
                    const guide = lines.get(at);
                    lines.set(at, {
                        vertical,
                        at,
                        from: Math.min(guide?.from ?? Infinity, target[cross]),
                        to: Math.max(guide?.to ?? -Infinity, target[cross] + target[span]),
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

    const deltaX = axis(true);
    const deltaY = axis(false);

    for (const currentGuide of guides) {
        const start = currentGuide.vertical ? box.y : box.x;
        const end = start + (currentGuide.vertical ? box.h : box.w);
        const offset = currentGuide.vertical ? deltaY : deltaX;
        currentGuide.from = Math.min(
            currentGuide.from,
            start + (! handle || handle.includes(currentGuide.vertical ? 'n' : 'w') ? offset : 0),
        );
        currentGuide.to = Math.max(
            currentGuide.to,
            end + (! handle || handle.includes(currentGuide.vertical ? 's' : 'e') ? offset : 0),
        );
    }

    // A single perpendicular guide is enough alongside the two distance labels.
    return {
        dx: deltaX,
        dy: deltaY,
        guides: spacing.length ? guides.slice(0, 1) : guides,
        spacing,
    };
}

// An empty or hidden layer exists, but the pointer cannot reach it.
export function hasArea(box: Box): boolean {
    return box.w > 0 && box.h > 0;
}

export function distances(first: Box, second: Box): Guide[] {
    const lines: Guide[] = [];

    function inside(inner: Box, outer: Box): boolean {
        return (
            inner.x >= outer.x &&
            inner.y >= outer.y &&
            inner.x + inner.w <= outer.x + outer.w &&
            inner.y + inner.h <= outer.y + outer.h
        );
    }

    if (inside(second, first)) {
        [first, second] = [second, first];
    }

    const inset = inside(first, second);

    for (const vertical of [false, true]) {
        const [start, size, cross, span] = vertical
            ? (['y', 'h', 'x', 'w'] as const)
            : (['x', 'w', 'y', 'h'] as const);
        const low = Math.max(first[cross], second[cross]);
        const high = Math.min(first[cross] + first[span], second[cross] + second[span]);
        let at: number;

        if (low <= high) {
            at = (low + high) / 2;
        } else if (first[cross] < second[cross]) {
            at = first[cross] + first[span];
        } else {
            at = first[cross];
        }

        function add(from: number, to: number): void {
            if (to > from) {
                lines.push({ vertical, at, from, to });
            }
        }

        if (inset) {
            add(second[start], first[start]);
            add(first[start] + first[size], second[start] + second[size]);
        } else {
            add(first[start] + first[size], second[start]);
            add(second[start] + second[size], first[start]);
        }
    }

    return lines;
}
