import { lengthOf, plainName, utilityForCascade } from '../../core/utilities.ts';

import type { Box, PropValue } from '../../core/model';
import type { Utility } from '../../core/utilities';
import type { ChildView } from '../preview/session';

export type Side = 'left' | 'right' | 'top' | 'bottom' | 'gap-x' | 'gap-y';

export interface Grip {
    side: Side;
    area: Box;
    value: number;
}

export function spacingGrips(view: ChildView, views: ChildView[]): Grip[] {
    const style = view.element?.style;

    if (! style) {
        return [];
    }

    const { w: width, h: height } = view;
    const list: Grip[] = [];

    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const value = parseFloat(style[('padding-' + side) as keyof typeof style] ?? '');

        if (! value) {
            continue;
        }

        const vertical = side === 'left' || side === 'right';
        list.push({
            side,
            value,
            area: {
                x: side === 'right' ? width - value : 0,
                y: side === 'bottom' ? height - value : 0,
                w: vertical ? value : width,
                h: vertical ? height : value,
            },
        });
    }

    if (! ['flex', 'grid', 'inline-flex', 'inline-grid'].includes(style.display ?? '')) {
        return list;
    }

    const value = parseFloat(style.gap ?? '');

    if (! Number.isFinite(value) || style.gap?.includes(' ')) {
        return list;
    }

    const items = views.filter((child) => child.parentId === view.id).slice(0, 100);

    for (const [index, currentChild] of items.entries()) {
        for (const b of items.slice(index + 1)) {
            const x = Math.max(currentChild.x, b.x);
            const y = Math.max(currentChild.y, b.y);
            const right = Math.min(currentChild.x + currentChild.w, b.x + b.w);
            const bottom = Math.min(currentChild.y + currentChild.h, b.y + b.h);

            if (bottom > y && Math.abs(x - right - value) < 1) {
                list.push({
                    side: 'gap-x',
                    value,
                    area: { x: right - view.x, y: y - view.y, w: value, h: bottom - y },
                });
            }

            if (right > x && Math.abs(y - bottom - value) < 1) {
                list.push({
                    side: 'gap-y',
                    value,
                    area: { x: x - view.x, y: bottom - view.y, w: right - x, h: value },
                });
            }
        }
    }

    return list;
}

export function spacingField(
    fields: Utility[],
    values: Record<string, PropValue>,
    side: Side,
    stylesheetProperties?: string[],
): Utility | undefined {
    const gap = side.startsWith('gap');
    const property = gap ? 'gap' : 'padding-' + side;

    if (property in values) {
        return;
    }

    const props = gap
        ? ['gap']
        : [
              property,
              ['left', 'right'].includes(side) ? 'padding-inline' : 'padding-block',
              'padding',
          ];
    // Prefer the most specific existing utility. Never invent breakpoint variants.
    const candidates = fields.filter(
        (utility) =>
            ! utility.state &&
            (! utility.breakpoint || utility.matches) &&
            props.includes(utility.property),
    );
    const used = candidates.filter((utility) => utility.current || values[utility.key]);
    const field =
        used.sort(
            (first, second) =>
                props.indexOf(first.property) - props.indexOf(second.property) ||
                Number(!! second.breakpoint) - Number(!! first.breakpoint),
        )[0] ??
        candidates.find(
            (utility) => ! utility.breakpoint && utility.property === (gap ? 'gap' : 'padding'),
        );

    if (field && ! field.shadowed) {
        const current = String(values[field.key] ?? field.current);

        if (stylesheetProperties?.includes(field.property) && ! current.endsWith('!')) {
            return;
        }

        return utilityForCascade(field, values);
    }
}

export function utilityStops(field: Utility, unit = 4): { size: number; value: string }[] {
    return field.choices
        .flatMap((value) => {
            const compiled = field.compiled?.[plainName(value)] ?? '';
            const size = lengthOf(compiled, { rem: field.rootSize, step: unit });

            return Number.isFinite(size) ? [{ size, value }] : [];
        })
        .sort((first, second) => first.size - second.size);
}

export function spacingChange(
    side: Side,
    desired: number,
    field?: Utility,
    unit = 4,
): { key: string; value: string | undefined; label: string } {
    const position = Math.max(0, Math.min(9999, desired));
    const stops = field ? utilityStops(field, unit) : [];

    if (field && stops.length) {
        const choice = stops.reduce((first, second) =>
            Math.abs(first.size - position) <= Math.abs(second.size - position) ? first : second,
        );

        return {
            key: field.key,
            value: choice.value === field.current ? undefined : choice.value,
            label: choice.value + ' · ' + Number(choice.size.toFixed(2)) + ' px',
        };
    }

    const px = Math.round(position);

    return {
        key: side.startsWith('gap') ? 'gap' : 'padding-' + side,
        value: px + 'px',
        label: px + ' px',
    };
}
