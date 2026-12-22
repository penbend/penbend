import { typeKeys } from '../../core/typography.ts';
import { inheritedUtility, isOverridden } from '../../core/utilities.ts';

import type { PropValue } from '../../core/model.ts';
import type { Utility } from '../../core/utilities.ts';
import type { BoxModel } from './boxModel.ts';

export interface DesignValues {
    source: NonNullable<BoxModel['specified']>;
    inherited: Set<string>;
}

// Display only. Never feed resolved lengths or inherited declarations into the draft.
export function designValues(
    box: BoxModel | undefined,
    utilities: Utility[],
    scope: string,
    drafts: Record<string, PropValue>,
): DesignValues {
    const source = { ...box?.specified };
    const inherited = new Set<string>();

    for (const property of [...typeKeys, 'color'] as const) {
        const rule = box?.rules.find(
            (entry) =>
                entry.property === property &&
                entry.fromParent &&
                ! entry.overridden &&
                ! /^(inherit|unset)( !important)?$/.test(entry.value),
        );

        if (
            rule &&
            (! source[property] || source[property] === 'inherit' || source[property] === 'unset')
        ) {
            source[property] = rule.value.replace(/ !important$/, '');
            inherited.add(property);
        }
    }

    if (scope) {
        const active = utilities.filter(
            (field) => ! field.state && ! field.shadowed && field.matches !== false,
        );

        for (const field of active) {
            if (
                field.breakpoint !== scope ||
                field.property in drafts ||
                (drafts[field.key] ?? field.current)
            ) {
                continue;
            }

            const name = inheritedUtility(field, active, drafts);

            if (
                typeof name === 'string' &&
                name &&
                ! isOverridden(box?.overriddenClasses, name, field.property)
            ) {
                inherited.add(field.property);
            }
        }
    }

    return { source, inherited };
}

export function metricLabel(value?: string): string | undefined {
    if (! value || /^-?[\d.]+px$/.test(value)) {
        return;
    }

    return value
        .replace(/^var\(--([\w-]+)\)$/, '$1')
        .replace(/^calc\(var\(--([\w-]+)\) \* ([\d.]+)\)$/, '$1 × $2');
}
