export interface Size {
    w: number;
    h: number;
}

export const ratios = ['1 / 1', '4 / 3', '3 / 2', '16 / 9'] as const;

// The place of the picture in its box, as two percentages.
const places: Record<string, number> = { left: 0, top: 0, center: 50, right: 100, bottom: 100 };

export function ratioOf(value: string): number {
    const [width, height = 1] = value.split('/').map(Number);

    return width / height;
}

// Pixels are never exact, so a small difference is the same ratio.
export function sameRatio(first: number, second: number): boolean {
    return Math.abs(first / second - 1) < 0.01;
}

export function readPosition(value: string): [number, number] | undefined {
    const parts = value.split(' ');
    const [first, second = 'center'] = parts;
    const swapped = ['top', 'bottom'].includes(first) || ['left', 'right'].includes(second);
    const [x, y] = (swapped ? [second, first] : [first, second]).map((part) =>
        /^-?[\d.]+%$|^0$/.test(part) ? parseFloat(part) : places[part],
    );

    return parts.length < 3 && x !== undefined && y !== undefined ? [x, y] : undefined;
}
