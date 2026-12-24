import { computedColor, outlineKeys, paintKeys, validStyle } from '../../core/elementStyle.ts';
import { readShadows, writeShadows } from '../../core/paint.ts';
import { minWidth } from '../../core/utilities.ts';
import { readWidths } from './appearance.ts';

import type { PropValue } from '../../core/model.ts';
import type { ChildView } from '../preview/session.ts';
import type { CodeStyle } from './styleEdits.ts';

type Element = NonNullable<ChildView['element']>;

export interface CopiedPaint {
    property: (typeof paintKeys)[number];
    css: string;
    utility: string | undefined;
}

function paintValue(
    property: CopiedPaint['property'],
    element: Element,
    values: Record<string, PropValue>,
    code: Record<string, CodeStyle>,
): PropValue | undefined {
    // The measured style can still have an edit that the design removed a moment ago.
    const measured = code[property]?.value ?? element.style[property];
    const value =
        values[property] ??
        element.links[property] ??
        (measured && property.endsWith('color') ? computedColor(measured) : measured);

    const shadows =
        property === 'box-shadow' && typeof value === 'string' ? readShadows(value) : undefined;

    // Browsers put the color first. A shadow that the fields cannot show stays as it is.
    return shadows ? writeShadows(shadows) : value;
}

export function capturePaint(
    element: Element,
    values: Record<string, PropValue> = {},
    code: Record<string, CodeStyle> = {},
): CopiedPaint[] {
    return paintKeys.flatMap((property) => {
        const field = element.utilities
            ?.filter(
                (utility) =>
                    utility.property === property &&
                    ! utility.state &&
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
        const css = paintValue(property, element, values, code);

        // Without a line, a border still has the color of the text.
        if (
            property === 'border-color' &&
            readWidths(String(paintValue('border-width', element, values, code))).every(
                (width) => width === 0,
            )
        ) {
            return [];
        }

        // Without a line, an outline still has a color and a distance.
        if (
            property !== 'outline-style' &&
            outlineKeys.some((key) => key === property) &&
            paintValue('outline-style', element, values, code) === 'none'
        ) {
            return [];
        }

        return validStyle(property, css) ? [{ property, css, utility }] : [];
    });
}

export function pastePaint(
    paint: ReturnType<typeof capturePaint>,
    element: Element,
    scope: string,
    values: Record<string, PropValue> = {},
    code: Record<string, CodeStyle> = {},
): Record<string, string | undefined> {
    const changes: Record<string, string | undefined> = {};

    for (const { property, utility, css } of paint) {
        const current = paintValue(property, element, values, code);

        if (
            (property === 'filter' || property === 'box-shadow') &&
            current &&
            ! validStyle(property, current)
        ) {
            continue;
        }

        const field = element.utilities?.find(
            (utility) =>
                ! utility.state &&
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
        } else if (! scope && current !== css) {
            changes[property] = css;
        }
    }

    return changes;
}
