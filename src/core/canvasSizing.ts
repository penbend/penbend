import { type Box, children, type Layer, node, type Page } from './model.ts';

// Only project runtime measurements into the displayed page. Keep the saved
// dimensions as the loading fallback and leave user-sized viewports alone.
export function componentHeight(layer: Layer, heights: ReadonlyMap<string, number>): Layer {
    if (! layer.source || (layer.heightMode && layer.heightMode !== 'hug')) return layer;
    const h = heights.get(layer.id);
    return h === undefined ? layer : { ...layer, heightMode: 'hug', h };
}
export function canHug(n: Layer) {
    return n.kind === 'text' || n.kind === 'frame';
}
export function sizeDescription(n: Layer) {
    const modes = [n.widthMode ?? 'fixed', n.heightMode ?? 'fixed'];
    return (
        (n.proportional ? 'Linked · ' : '') +
        modes.map((m) => m[0].toUpperCase() + m.slice(1)).join(' × ')
    );
}
// Absolutely positioned children cannot contribute intrinsic CSS sizes.
// Fit the selected axes once, keeping the children's world positions fixed.
export function fitFreeFrame(
    page: Page,
    frame: Layer,
    handle: string,
    measure: (id: string) => Box | undefined,
) {
    const origin = measure(frame.id);
    const contents = children(page, frame.id);
    const visible = contents
        .filter((n) => ! n.hidden)
        .map((n) => measure(n.id))
        .filter((b): b is Box => !! b);
    if (! origin || ! visible.length) return;
    const patch: Partial<Layer> = {};
    const movable = ! frame.parent || node(page, frame.parent)?.layout === 'free';
    const offsets: { id: string; x?: number; y?: number }[] = contents.map(({ id }) => ({ id }));
    for (const [pos, size, mode, match] of [
        ['x', 'w', 'widthMode', /[ew]/],
        ['y', 'h', 'heightMode', /[ns]/],
    ] as const) {
        if (! match.test(handle)) continue;
        const low = movable ? Math.min(...visible.map((b) => b[pos])) : origin[pos];
        const high = Math.max(...visible.map((b) => b[pos] + b[size]));
        const shift = Math.round(low - origin[pos]);
        patch[size] = Math.max(8, Math.ceil(high - origin[pos] - shift));
        patch[mode] = 'fixed';
        if (shift) {
            patch[pos] = frame[pos] + shift;
            offsets.forEach((v, i) => {
                v[pos] = contents[i][pos] - shift;
            });
        }
    }
    return { patch, offsets };
}
