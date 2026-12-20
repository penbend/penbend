import type { Box, PropValue } from '../../core/model';
import type { Utility } from '../../core/utilities';
import type { ChildView } from './session';

export type Side = 'left' | 'right' | 'top' | 'bottom' | 'gap-x' | 'gap-y'
export type Grip = { side: Side; area: Box; value: number }
export function spacingGrips(view: ChildView, views: ChildView[]): Grip[] {
    const style = view.element?.style;
    if (! style) return [];
    const { w, h } = view;
    const list: Grip[] = [];
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const value = parseFloat(style[('padding-' + side) as keyof typeof style] ?? '');
        if (! value) continue;
        const vertical = side === 'left' || side === 'right';
        list.push({
            side,
            value,
            area: {
                x: side === 'right' ? w - value : 0,
                y: side === 'bottom' ? h - value : 0,
                w: vertical ? value : w,
                h: vertical ? h : value,
            },
        });
    }
    if (! ['flex', 'grid', 'inline-flex', 'inline-grid'].includes(style.display ?? '')) return list;
    const value = parseFloat(style.gap ?? '');
    if (! Number.isFinite(value) || style.gap?.includes(' ')) return list;
    const items = views.filter((c) => c.parentId === view.id).slice(0, 100);
    for (const [i, a] of items.entries())
        for (const b of items.slice(i + 1)) {
            const x = Math.max(a.x, b.x),
                y = Math.max(a.y, b.y);
            const right = Math.min(a.x + a.w, b.x + b.w),
                bottom = Math.min(a.y + a.h, b.y + b.h);
            if (bottom > y && Math.abs(x - right - value) < 1)
                list.push({
                    side: 'gap-x',
                    value,
                    area: { x: right - view.x, y: y - view.y, w: value, h: bottom - y },
                });
            if (right > x && Math.abs(y - bottom - value) < 1)
                list.push({
                    side: 'gap-y',
                    value,
                    area: { x: x - view.x, y: bottom - view.y, w: right - x, h: value },
                });
        }
    return list;
}
export function spacingField(fields: Utility[], values: Record<string, PropValue>, side: Side) {
    const gap = side.startsWith('gap');
    const property = gap ? 'gap' : 'padding-' + side;
    if (property in values) return;
    const props = gap
        ? ['gap']
        : [property, ['left', 'right'].includes(side) ? 'padding-inline' : 'padding-block', 'padding'];
    // Prefer the most specific existing utility. Never invent breakpoint variants.
    const candidates = fields.filter((f) => (! f.breakpoint || f.matches) && props.includes(f.property));
    const used = candidates.filter((f) => f.current || values[f.key]);
    const field =
        used.sort(
            (a, b) =>
                props.indexOf(a.property) - props.indexOf(b.property) ||
                Number(!! b.breakpoint) - Number(!! a.breakpoint),
        )[0] ?? candidates.find((f) => ! f.breakpoint && f.property === (gap ? 'gap' : 'padding'));
    if (field && ! field.shadowed) return field;
}
export function spacingChange(side: Side, desired: number, field?: Utility, unit = 4) {
    const px = Math.max(0, Math.min(9999, Math.round(desired)));
    const stops =
        field?.choices.flatMap((value) => {
            const token = value.split('-').at(- 1);
            const size = token === 'px' ? 1 : Number(token) * unit;
            return Number.isFinite(size) ? [{ size, value }] : [];
        }) ?? [];
    if (field && stops.length) {
        const choice = stops.reduce((a, b) => (Math.abs(a.size - px) <= Math.abs(b.size - px) ? a : b));
        return {
            key: field.key,
            value: choice.value === field.current ? undefined : choice.value,
            label: choice.value + ' · ' + Number(choice.size.toFixed(2)) + ' px',
        };
    }
    return {
        key: side.startsWith('gap') ? 'gap' : 'padding-' + side,
        value: px + 'px',
        label: px + ' px',
    };
}
