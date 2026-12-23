import { browserKey } from '../../core/browserStorage.ts';
import { covers, overlaps } from '../../core/cssProperties.ts';
import { isHiddenKey } from '../../core/elementStyle.ts';
import { isOverridden, lengthOf, plainName } from '../../core/utilities.ts';
import { utilityStops } from '../canvas/spacing.ts';

import type { ElementStyle } from '../../core/elementStyle.ts';
import type { PropValue } from '../../core/model.ts';
import type { OverriddenClass, Utility } from '../../core/utilities.ts';

export type StyleChanges = Record<string, string | undefined>;

export type Preference = 'inline' | 'tailwind';

export function loadPreference(project?: string): Preference {
    if (project) {
        try {
            if (localStorage.getItem(browserKey('new-styles.' + project)) === 'tailwind') {
                return 'tailwind';
            }
        } catch {
            // Storage is optional in private windows.
        }
    }

    return 'inline';
}

export function savePreference(project: string, value: Preference): void {
    try {
        localStorage.setItem(browserKey('new-styles.' + project), value);
    } catch {
        // Keep the choice for this selection even if storage is unavailable.
    }
}

interface Context {
    values: Record<string, PropValue>;
    utilities?: Utility[];
    spacing?: number;
    styleValues?: ElementStyle;
    importantProperties?: string[];
    stylesheetProperties?: string[];
    overriddenClasses?: OverriddenClass[];
    classStyles?: string[];
    scope?: string;
    preference?: Preference;
}

interface Plan {
    changes?: StyleChanges;
    conflict?: string;
    canOverride?: boolean;
}

// Compare the value of a class with a value from the panel, which reports
// pixels to two decimals and opacity as a fraction.
function hasValue(field: Utility, choice: string, value: string, context: Context): boolean {
    const name = plainName(choice);
    const compiled = field.compiled?.[name];

    if (field.tokens?.[name] === value || compiled === value) {
        return true;
    }

    if (! compiled) {
        return false;
    }

    if (value.endsWith('px')) {
        const pixels = lengthOf(compiled, {
            rem: field.rootSize,
            em: parseFloat(context.styleValues?.['font-size'] ?? ''),
            step: context.spacing,
        });

        return Math.abs(pixels - parseFloat(value)) < 0.005;
    }

    if (field.property === 'opacity' && compiled.endsWith('%')) {
        return parseFloat(compiled) / 100 === Number(value);
    }

    return Number(compiled) === Number(value);
}

function exactUtility(
    field: Utility,
    value: string,
    important: boolean,
    context: Context,
): string | undefined {
    const current = String(context.values[field.key] ?? field.current);

    // Two classes can have the same value. Keep the one that the element uses.
    return [current, ...field.choices].find(
        (choice) =>
            field.choices.includes(choice) &&
            choice.endsWith('!') === important &&
            hasValue(field, choice, value, context),
    );
}

function setByClass(context: Context, property: string): boolean {
    return !! context.classStyles?.some((name) => overlaps(name, property));
}

export function metricStops(context: Context, property: string): number[] {
    const field = context.utilities?.find(
        (candidate) =>
            ! candidate.state &&
            candidate.property === property &&
            (candidate.breakpoint ?? '') === (context.scope ?? ''),
    );

    if (! field || ! context.spacing || field.shadowed || property in context.values) {
        return [];
    }

    const current = String(context.values[field.key] ?? field.current);
    const important = current.endsWith('!');

    if (! context.scope && ! current && context.preference !== 'tailwind') {
        const existing = context.utilities?.some(
            (candidate) =>
                overlaps(candidate.property, property) &&
                (context.values[candidate.key] ?? candidate.current),
        );

        if (! existing && ! setByClass(context, property)) {
            return [];
        }
    }

    const minimum = property === 'width' || property === 'height' ? 1 : 0;
    const stops = utilityStops(field, context.spacing).filter(
        ({ value, size }) => value.endsWith('!') === important && size >= minimum && size <= 9999,
    );
    const first = stops[0];

    if (! first || planStyles(context, { [property]: first.size + 'px' }).conflict) {
        return [];
    }

    return stops.map(({ size }) => size);
}

// A gesture may update several properties. Either the whole gesture is safe,
// or the user chooses the destination before any part enters the draft.
export function planStyles(context: Context, edits: StyleChanges): Plan {
    const changes: StyleChanges = {};
    const fields = context.utilities?.filter((field) => ! field.state) ?? [];
    const scope = context.scope ?? '';

    for (const kind of ['padding', 'margin']) {
        // Change the existing shorthand when all edges are linked. A single
        // side must still use its own utility so its siblings stay untouched.
        const sides = ['top', 'right', 'bottom', 'left'].map((side) => kind + '-' + side);
        const value = edits[sides[0]];

        if (! sides.every((side) => side in edits && edits[side] === value)) {
            continue;
        }

        const spacingFields = fields.filter(
            (candidate) =>
                overlaps(candidate.property, kind) && (candidate.breakpoint ?? '') === scope,
        );

        if (value === undefined) {
            for (const field of spacingFields) {
                if (field.key in context.values) {
                    changes[field.key] = undefined;
                }
            }

            continue;
        }

        const shorthand = spacingFields.find((candidate) => candidate.property === kind);
        const narrow = spacingFields.some(
            (candidate) =>
                candidate !== shorthand && (context.values[candidate.key] ?? candidate.current),
        );

        if (
            ! shorthand ||
            narrow ||
            shorthand.shadowed ||
            sides.some((side) => side in context.values) ||
            ! (
                scope ||
                context.values[shorthand.key] ||
                shorthand.current ||
                context.preference === 'tailwind'
            )
        ) {
            continue;
        }

        const result = planStyles(context, { [kind]: value });

        if (result.conflict) {
            return { ...result, conflict: sides[0] };
        }

        Object.assign(changes, result.changes);
        edits = Object.fromEntries(Object.entries(edits).filter(([key]) => ! sides.includes(key)));
    }

    for (const [property, value] of Object.entries(edits)) {
        // A hidden style is only in the design, so it cannot be a class.
        if (isHiddenKey(property)) {
            changes[property] = value;
            continue;
        }

        const field = fields.find(
            (candidate) =>
                candidate.property === property && (candidate.breakpoint ?? '') === scope,
        );
        const inline = property in context.values || field?.shadowed;
        const current = field && String(context.values[field.key] ?? field.current);

        if (value === undefined) {
            const resetUtility =
                field && field.key in context.values && ! (property in context.values);
            changes[resetUtility ? field.key : property] = undefined;
            continue;
        }

        const sources = fields.filter(
            (candidate) =>
                overlaps(candidate.property, property) &&
                (context.values[candidate.key] ?? candidate.current),
        );
        const responsive = sources.some((candidate) => candidate.breakpoint && candidate.matches);
        const important = current?.endsWith('!') ?? false;
        const cascadeKey = property.startsWith('padding-')
            ? 'padding'
            : property.replace(/^(row|column)-gap$/, 'gap');
        const protectedRule = context.importantProperties?.includes(cascadeKey);

        if ((! scope && responsive && ! inline) || (protectedRule && ! important)) {
            return { conflict: property, canOverride: false };
        }

        const styled = sources.length > 0 || setByClass(context, property);
        const useUtility = scope || (! inline && (styled || context.preference === 'tailwind'));

        if (! useUtility) {
            changes[property] = value;
            continue;
        }

        const name = field && exactUtility(field, value, important, context);
        const hasOwnSide = context.classStyles?.some(
            (name) => overlaps(name, property) && ! covers(name, property),
        );
        const blocked =
            (! important && context.stylesheetProperties?.includes(cascadeKey)) ||
            (current && isOverridden(context.overriddenClasses, current, property));

        if (! field || ! name || inline || blocked || hasOwnSide || field.matches === false) {
            return { conflict: property, canOverride: ! scope && ! important && ! protectedRule };
        }

        changes[field.key] = name === field.current ? undefined : name;
    }

    return { changes };
}
