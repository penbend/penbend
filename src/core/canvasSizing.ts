import { type Box, children, type Layer, node, type Page } from './model.ts';

// Only project runtime measurements into the displayed page. Keep the saved
// dimensions as the loading fallback and leave user-sized viewports alone.
export function componentHeight(layer: Layer, heights: ReadonlyMap<string, number>): Layer {
    if (! layer.source || (layer.heightMode && layer.heightMode !== 'hug')) {
        return layer;
    }

    const height = heights.get(layer.id);

    return height === undefined ? layer : { ...layer, heightMode: 'hug', h: height };
}

export function canHug(layer: Layer): boolean {
    return layer.kind === 'text' || layer.kind === 'frame';
}

export function sizeDescription(layer: Layer): string {
    const modes = [layer.widthMode ?? 'fixed', layer.heightMode ?? 'fixed'];

    return (
        (layer.proportional ? 'Linked · ' : '') +
        modes.map((sizing) => sizing[0].toUpperCase() + sizing.slice(1)).join(' × ')
    );
}

// Absolutely positioned children cannot contribute intrinsic CSS sizes.
// Fit the selected axes once, keeping the children's world positions fixed.
export function fitFreeFrame(
    page: Page,
    frame: Layer,
    handle: string,
    measure: (id: string) => Box | undefined,
): { patch: Partial<Layer>; offsets: { id: string; x?: number; y?: number }[] } | undefined {
    const origin = measure(frame.id);
    const contents = children(page, frame.id);
    const visible = contents
        .filter((layer) => ! layer.hidden)
        .map((layer) => measure(layer.id))
        .filter((bounds): bounds is Box => !! bounds);

    if (! origin || ! visible.length) {
        return;
    }

    const patch: Partial<Layer> = {};
    const movable = ! frame.parent || node(page, frame.parent)?.layout === 'free';
    const offsets: { id: string; x?: number; y?: number }[] = contents.map(({ id }) => ({ id }));

    for (const [position, size, mode, match] of [
        ['x', 'w', 'widthMode', /[ew]/],
        ['y', 'h', 'heightMode', /[ns]/],
    ] as const) {
        if (! match.test(handle)) {
            continue;
        }

        const low = movable
            ? Math.min(...visible.map((bounds) => bounds[position]))
            : origin[position];
        const high = Math.max(...visible.map((bounds) => bounds[position] + bounds[size]));
        const shift = Math.round(low - origin[position]);
        patch[size] = Math.max(8, Math.ceil(high - origin[position] - shift));
        patch[mode] = 'fixed';

        if (shift) {
            patch[position] = frame[position] + shift;
            offsets.forEach((value, index) => {
                value[position] = contents[index][position] - shift;
            });
        }
    }

    return { patch, offsets };
}
