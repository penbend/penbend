import { browserKey } from '../../core/browserStorage.ts';
import { covers, overlaps } from '../../core/cssProperties.ts';
import { computedColor, isHiddenKey } from '../../core/elementStyle.ts';
import {
    readFilters,
    readGradient,
    readShadows,
    writeFilters,
    writeGradient,
    writeShadows,
} from '../../core/paint.ts';
import { isOverridden, lengthOf, plainName } from '../../core/utilities.ts';
import { utilityStops } from '../canvas/spacing.ts';
import { readWidths } from './appearance.ts';

import type { ElementStyle } from '../../core/elementStyle.ts';
import type { PropValue } from '../../core/model.ts';
import type { OverriddenClass, Utility } from '../../core/utilities.ts';

export type StyleChanges = Record<string, string | undefined>;

export function isToken(value: unknown): value is string {
    return typeof value === 'string' && /^var\(--[\w-]+\)$/.test(value);
}

// What the code alone gives a style that the design also sets.
export interface CodeStyle {
    // The value that the browser calculates.
    value: string;
    // The value as the code writes it, if the code sets this style.
    source?: string;
    // Another edit of the design gives this value, for example a border style without a width.
    depends?: boolean;
}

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

// A token of the project is a class in a project with Tailwind, also on an element without one.
function tokenClass(field: Utility, value: string, context: Context): string | undefined {
    return isToken(value) ? exactUtility(field, value, false, context) : undefined;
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

export function canonical(property: string, value: string): string {
    const rounded = value.replace(/-?[\d.]+(?=px)/g, (size) =>
        String(Math.round(+size * 100) / 100),
    );

    if (rounded !== value) {
        return canonical(property, rounded);
    }

    if (value === 'normal' && /gap$|^letter-spacing$/.test(property)) {
        return '0px';
    }

    if (/^border-(?:width|radius)$/.test(property)) {
        return readWidths(value).join(' ');
    }

    if (property === 'box-shadow') {
        const shadows = readShadows(value);

        return shadows ? writeShadows(shadows) : value;
    }

    if (property === 'filter') {
        const filters = readFilters(value);

        return filters ? writeFilters(filters) : value;
    }

    if (property === 'background-image') {
        const gradient = readGradient(value);

        return gradient ? writeGradient(gradient) : value;
    }

    return property.endsWith('color') ? computedColor(value) : value;
}

// A relative or automatic size can change, so a fixed size is not the same.
const flexible = /%|auto|content|\d(?:[sdl]?v(?:w|h|min|max)|cq\w+|ch)\b/;

// The browser reports such a value in the form in which a field gives it.
export function isFixed(value: string): boolean {
    return ! flexible.test(value) && ! value.includes('var(');
}

function isFromCode(property: string, value: string, code?: CodeStyle): boolean {
    if (! code || code.depends) {
        return false;
    }

    const { source = '' } = code;

    if (source === value) {
        return true;
    }

    // The color field can replace a token by its current color.
    const isDetached = property.endsWith('color') && /^var\(--[\w-]+\)$/.test(source);

    return (
        ! isDetached &&
        ! flexible.test(source) &&
        canonical(property, value) === canonical(property, code.value)
    );
}

// An edit that gives the same result as the code is not a change, so the review does not show it.
export function withoutCode(
    changes: Record<string, PropValue | undefined>,
    code: Record<string, CodeStyle> = {},
    context: Context = { values: {} },
): Record<string, PropValue | undefined> {
    const fields = context.utilities ?? [];

    // The page measures one width without a pointer, so it cannot compare these classes.
    function isConditional(property: string): boolean {
        return fields.some(
            (field) =>
                field.breakpoint &&
                overlaps(field.property, property) &&
                (context.values[field.key] ?? field.current),
        );
    }

    function isSame(key: string, value: PropValue): boolean {
        const field = fields.find((utility) => utility.key === key);

        if (typeof value !== 'string' || field?.state || isConditional(field?.property ?? key)) {
            return false;
        }

        if (field) {
            return (
                value === field.current ||
                (!! code[key] &&
                    ! code[key].depends &&
                    hasValue(field, value, code[key].value, context))
            );
        }

        const style = key.replace('width', 'style');

        // The code draws no line. The design then has a width until the style of its line goes too.
        if (/^(?:border|outline)-width$/.test(key) && code[style]?.value === 'none') {
            return parseFloat(value) === 0 && style in changes && changes[style] === undefined;
        }

        return isFromCode(key, value, code[key]);
    }

    const kept = { ...changes };

    for (const [key, value] of Object.entries(changes)) {
        if (value === undefined || ! isSame(key, value)) {
            continue;
        }

        kept[key] = undefined;

        // The code has this value without the style and without the class of the design.
        for (const field of fields) {
            if (field.property === key && ! field.state && field.key in context.values) {
                kept[field.key] = undefined;
            }
        }
    }

    return kept;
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
                context.preference === 'tailwind' ||
                tokenClass(shorthand, value, context)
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
        const useUtility =
            scope ||
            (! inline &&
                (styled ||
                    context.preference === 'tailwind' ||
                    (field && tokenClass(field, value, context))));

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
