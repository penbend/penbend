import { validStyle } from '../../core/elementStyle.ts';
import { minWidth } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { ChildView } from './session.ts';

type Element = NonNullable<ChildView['element']>
const keys = [
    'background-color',
    'border-radius',
    'opacity',
    'color',
    'font-size',
    'font-weight',
    'font-family',
    'font-style',
    'line-height',
    'letter-spacing',
    'text-align',
    'text-decoration-line',
] as const;
export function capturePaint(el: Element, values: Record<string, PropValue> = {}) {
    return keys.flatMap((property) => {
        const field = el.utilities
            ?.filter(
                (f) =>
                    f.property === property &&
                    ! f.shadowed &&
                    (! f.breakpoint || f.matches) &&
                    (values[f.key] ?? f.current),
            )
            .sort((a, b) => minWidth(b) - minWidth(a))[0];
        const utility =
            field && ! values[property]
                ? String(values[field.key] ?? field.current)
                      .split(':')
                      .at(- 1)
                : undefined;
        const css = values[property] ?? el.links[property] ?? el.style[property];
        return validStyle(property, css) ? [{ property, css, utility }] : [];
    });
}
export function pastePaint(
    paint: ReturnType<typeof capturePaint>,
    el: Element,
    scope: string,
    values: Record<string, PropValue> = {},
) {
    const changes: Record<string, string | undefined> = {};
    for (const { property, utility, css } of paint) {
        const field = el.utilities?.find(
            (f) => ! f.shadowed && f.property === property && (f.breakpoint ?? '') === scope,
        );
        const candidate = (scope ? scope + ':' : '') + utility;
        if (field && utility && field.choices.includes(candidate)) {
            if (values[property] !== undefined) changes[property] = undefined;
            if ((values[field.key] ?? field.current) !== candidate)
                changes[field.key] = field.current === candidate ? undefined : candidate;
        } else if (! scope && (values[property] ?? el.links[property] ?? el.style[property]) !== css)
            changes[property] = css;
    }
    return changes;
}
