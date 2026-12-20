import { validStyle } from '../../core/elementStyle.ts';
import { minWidth } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { ChildView } from './session.ts';

type Element = NonNullable<ChildView['element']>;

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

export interface CopiedPaint {
    property:
        | 'border-radius'
        | 'opacity'
        | 'color'
        | 'background-color'
        | 'font-family'
        | 'font-size'
        | 'font-weight'
        | 'font-style'
        | 'line-height'
        | 'letter-spacing'
        | 'text-align'
        | 'text-decoration-line';
    css: string;
    utility: string | undefined;
}

export function capturePaint(
    element: Element,
    values: Record<string, PropValue> = {},
): CopiedPaint[] {
    return keys.flatMap((property) => {
        const field = element.utilities
            ?.filter(
                (utility) =>
                    utility.property === property &&
                    ! utility.shadowed &&
                    (! utility.breakpoint || utility.matches) &&
                    (values[utility.key] ?? utility.current),
            )
            .sort((first, second) => minWidth(second) - minWidth(first))[0];
        const utility =
            field && ! values[property]
                ? String(values[field.key] ?? field.current)
                      .split(':')
                      .at(-1)
                : undefined;
        const css = values[property] ?? element.links[property] ?? element.style[property];

        return validStyle(property, css) ? [{ property, css, utility }] : [];
    });
}

export function pastePaint(
    paint: ReturnType<typeof capturePaint>,
    element: Element,
    scope: string,
    values: Record<string, PropValue> = {},
): Record<string, string | undefined> {
    const changes: Record<string, string | undefined> = {};

    for (const { property, utility, css } of paint) {
        const field = element.utilities?.find(
            (utility) =>
                ! utility.shadowed &&
                utility.property === property &&
                (utility.breakpoint ?? '') === scope,
        );
        const candidate = (scope ? scope + ':' : '') + utility;

        if (field && utility && field.choices.includes(candidate)) {
            if (values[property] !== undefined) {
                changes[property] = undefined;
            }

            if ((values[field.key] ?? field.current) !== candidate) {
                changes[field.key] = field.current === candidate ? undefined : candidate;
            }
        } else if (
            ! scope &&
            (values[property] ?? element.links[property] ?? element.style[property]) !== css
        ) {
            changes[property] = css;
        }
    }

    return changes;
}
