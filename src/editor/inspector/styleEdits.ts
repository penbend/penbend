import { browserKey } from '../../core/browserStorage.ts';
import { layoutFields } from '../../core/layout.ts';

import type { PropValue } from '../../core/model.ts';
import type { Utility } from '../../core/utilities.ts';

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
    importantProperties?: string[];
    stylesheetProperties?: string[];
    overriddenClasses?: string[];
    scope?: string;
    preference?: Preference;
}

interface Plan {
    changes?: StyleChanges;
    conflict?: string;
    canOverride?: boolean;
}

function exactUtility(
    field: Utility,
    value: string,
    important: boolean,
    spacing?: number,
): string | undefined {
    const property = field.property;
    const layout = layoutFields.find((entry) => entry.property === property);
    const option = layout?.options.find(([css]) => css === value);
    const sizes: Record<string, string> = {
        auto: 'auto',
        '100%': 'full',
        'fit-content': 'fit',
        'min-content': 'min',
        'max-content': 'max',
    };

    return field.choices.find((candidate) => {
        if (candidate.endsWith('!') !== important) {
            return false;
        }

        const name = candidate.split(':').at(-1)!.replace(/!$/, '');

        if (option) {
            return name === option[1];
        }

        if (property === 'color' || property === 'background-color') {
            return value === 'var(--color-' + name.slice(name.indexOf('-') + 1) + ')';
        }

        if (! /^(gap|padding-.+|height|width)$/.test(property)) {
            return false;
        }

        const token = name.split('-').at(-1)!;

        if (sizes[value]) {
            return token === sizes[value];
        }

        const pixels = token === 'px' ? 1 : Number(token) * (spacing ?? NaN);

        return Number.isFinite(pixels) && value === pixels + 'px';
    });
}

function relatedProperties(property: string): string[] {
    if (! property.startsWith('padding-')) {
        return [property];
    }

    const horizontal = property === 'padding-left' || property === 'padding-right';

    return [property, horizontal ? 'padding-inline' : 'padding-block', 'padding'];
}

// A gesture may update several properties. Either the whole gesture is safe,
// or the user chooses the destination before any part enters the draft.
export function planStyles(context: Context, edits: StyleChanges): Plan {
    const changes: StyleChanges = {};
    const fields = context.utilities ?? [];
    const scope = context.scope ?? '';

    for (const [property, value] of Object.entries(edits)) {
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

        const related = relatedProperties(property);
        const sources = fields.filter(
            (candidate) =>
                related.includes(candidate.property) &&
                (context.values[candidate.key] ?? candidate.current),
        );
        const responsive = sources.some((candidate) => candidate.breakpoint && candidate.matches);
        const important = current?.endsWith('!') ?? false;
        const cascadeKey = property.startsWith('padding-') ? 'padding' : property;
        const protectedRule = context.importantProperties?.includes(cascadeKey);

        if ((! scope && responsive && ! inline) || (protectedRule && ! important)) {
            return { conflict: property, canOverride: false };
        }

        const useUtility =
            scope || (! inline && (sources.length || context.preference === 'tailwind'));

        if (! useUtility) {
            changes[property] = value;
            continue;
        }

        const name = field && exactUtility(field, value, important, context.spacing);
        const blocked =
            (! important && context.stylesheetProperties?.includes(cascadeKey)) ||
            (current && context.overriddenClasses?.includes(current));

        if (! field || ! name || inline || blocked || field.matches === false) {
            return { conflict: property, canOverride: ! scope && ! important && ! protectedRule };
        }

        changes[field.key] = name === field.current ? undefined : name;
    }

    return { changes };
}
