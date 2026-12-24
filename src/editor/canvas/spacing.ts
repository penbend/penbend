import { lengthOf, plainName, utilityForCascade } from '../../core/utilities.ts';

import type { Box, PropValue } from '../../core/model';
import type { Utility } from '../../core/utilities';
import type { ChildView } from '../preview/session';

export type Side = 'gap-x' | 'gap-y';

export interface Grip {
    side: Side;
    area: Box;
    value: number;
}

export function spacingGrips(view: ChildView, views: ChildView[]): Grip[] {
    const style = view.element?.style;

    if (! style || ! ['flex', 'grid', 'inline-flex', 'inline-grid'].includes(style.display ?? '')) {
        return [];
    }

    const value = parseFloat(style.gap ?? '');

    if (! Number.isFinite(value) || style.gap?.includes(' ')) {
        return [];
    }

    const list: Grip[] = [];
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
    stylesheetProperties?: string[],
): Utility | undefined {
    if ('gap' in values) {
        return;
    }

    // Prefer the existing utility of the active breakpoint. Never invent breakpoint variants.
    const candidates = fields.filter(
        (utility) =>
            utility.property === 'gap' &&
            ! utility.state &&
            (! utility.breakpoint || utility.matches),
    );
    const used = candidates.filter((utility) => utility.current || values[utility.key]);
    const field =
        used.find((utility) => utility.breakpoint) ??
        used[0] ??
        candidates.find((utility) => ! utility.breakpoint);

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
        key: 'gap',
        value: px + 'px',
        label: px + ' px',
    };
}
