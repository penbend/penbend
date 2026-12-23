import { hiddenKey } from '../../core/elementStyle.ts';

import type { StyleChanges } from './styleEdits.ts';

// The styles of a layer as CSS. The value of a hidden style has a key of its own.
export type Styles = Record<string, string | undefined>;

export interface Part<T> {
    item: T;
    hidden: boolean;
}

export function isOff(values: Styles, key: string): boolean {
    return values[hiddenKey(key)] !== undefined;
}

export function toggleStyle(values: Styles, key: string, empty: string): StyleChanges {
    const hidden = values[hiddenKey(key)];

    return hidden === undefined
        ? { [key]: empty, [hiddenKey(key)]: values[key] }
        : { [key]: hidden, [hiddenKey(key)]: undefined };
}

// A list of shadows or filters. The hidden ones come after the visible ones.
export function readParts<T>(
    values: Styles,
    key: string,
    read: (value: string) => T[] | undefined,
): Part<T>[] | undefined {
    const visible = read(values[key] ?? 'none');
    const hidden = read(values[hiddenKey(key)] ?? 'none');

    if (visible && hidden) {
        return [
            ...visible.map((item) => ({ item, hidden: false })),
            ...hidden.map((item) => ({ item, hidden: true })),
        ];
    }
}

export function writeParts<T>(
    key: string,
    parts: Part<T>[],
    write: (items: T[]) => string,
): StyleChanges {
    const visible = parts.filter((part) => ! part.hidden).map((part) => part.item);
    const hidden = parts.filter((part) => part.hidden).map((part) => part.item);

    return { [key]: write(visible), [hiddenKey(key)]: hidden.length ? write(hidden) : undefined };
}

// Without a next part, this removes the part.
export function replacePart<T>(parts: Part<T>[], part: Part<T>, next?: Part<T>): Part<T>[] {
    return parts.flatMap((current) => (current === part ? (next ?? []) : current));
}

export const borderSides = ['top', 'right', 'bottom', 'left'] as const;

export type BorderSide = 'all' | 'custom' | (typeof borderSides)[number];

export function readWidths(value: string): number[] {
    const [top = 0, right = top, bottom = top, left = right] = value.split(' ').map(parseFloat);

    return [top, right, bottom, left];
}

export function sideOf(value: string): BorderSide {
    const widths = readWidths(value);

    if (widths.every((width) => width === widths[0])) {
        return 'all';
    }

    const used = borderSides.filter((_, index) => widths[index]);

    return used.length === 1 ? used[0] : 'custom';
}

export function widthsFor(side: BorderSide, width: number): string {
    return side === 'all'
        ? width + 'px'
        : borderSides.map((name) => (name === side ? width : 0) + 'px').join(' ');
}
