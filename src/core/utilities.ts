import { placeAddress, placeFor } from '../frameworks/shared/texts.ts';
import { overlaps } from './cssProperties.ts';
import { isHiddenKey } from './elementStyle.ts';

import type { EntrySource, NestedValues, Site } from '../frameworks/shared/nested.ts';
import type { PropValue } from './model.ts';

// A person needs the reason, without the name of its JavaScript class.
export function errorMessage(error: unknown): string {
    return (error instanceof Error && error.message) || String(error);
}

export type PreviewState = 'hover' | 'focus' | 'disabled';

export interface Utility {
    // CSS values and theme variables behind each class, without breakpoint or state.
    compiled?: Record<string, string>;
    tokens?: Record<string, string>;
    rootSize?: number;
    state?: PreviewState;
    breakpoint?: string;
    media?: string;
    matches?: boolean;
    shadowed: boolean;
    key: string;
    label: string;
    current: string;
    choices: string[];
    property: string;
}

// The menu and canvas grips must offer the same verified choices.
export function utilityForCascade(
    field: Utility,
    values: Record<string, PropValue>,
    stylesheetProperties: string[] = [],
): Utility {
    if (field.breakpoint || ! field.choices.some((name) => name.endsWith('!'))) {
        return field;
    }

    const current = String(values[field.key] ?? field.current);
    const needsOverride =
        stylesheetProperties.includes(field.property) &&
        ! field.shadowed &&
        ! (field.property in values) &&
        ! (
            field.property === 'padding' &&
            Object.keys(values).some((key) => key.startsWith('padding-'))
        );
    const important = current.endsWith('!') || needsOverride;
    const choices = field.choices.filter((name) => name.endsWith('!') === important);

    if (! choices.length) {
        return field;
    }

    return { ...field, choices };
}

export interface ClassList {
    missing?: boolean;
    attrStart: number;
    start: number;
    end: number;
    value: string;
    fields: Utility[];
    // Every CSS property that the element's Tailwind classes set.
    classStyles?: string[];
    // The classes that Tailwind makes. The other ones are names of the project.
    names?: string[];
}

export type ElementClasses = Required<Pick<ClassList, 'fields' | 'classStyles'>> &
    Pick<ClassList, 'names'>;

// A class can lose one property and still set another, as text-xl does beside leading-none.
export interface OverriddenClass {
    name: string;
    property: string;
}

export function isOverridden(
    classes: OverriddenClass[] | undefined,
    name: string,
    property: string,
): boolean {
    return !! classes?.some((entry) => entry.name === name && overlaps(entry.property, property));
}

// Read a compiled length in canvas pixels. Other values return NaN.
export function lengthOf(
    value: string,
    sizes: { rem?: number; em?: number; step?: number },
): number {
    const product = /^calc\((.+) \* (-?[\d.]+)\)$/.exec(value);

    if (product) {
        return lengthOf(product[1], sizes) * Number(product[2]);
    }

    if (value === 'var(--spacing)') {
        return sizes.step ?? NaN;
    }

    const [, amount, unit] = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em)?$/.exec(value) ?? [];

    if (unit === 'rem') {
        return Number(amount) * (sizes.rem ?? NaN);
    }

    if (unit === 'em') {
        return Number(amount) * (sizes.em ?? NaN);
    }

    return unit || Number(amount) === 0 ? Number(amount) : NaN;
}

// Breakpoints, states and priority do not change the value of a class.
export function plainName(choice: string): string {
    return choice.split(':').at(-1)!.replace(/!$/, '');
}

export function replaceUtilities(
    list: ClassList | undefined,
    values: Record<string, PropValue>,
): string {
    if (! list) {
        throw new Error('This element has no editable Tailwind utility.');
    }

    const replacements = new Map<string, string>();
    const additions: string[] = [];

    for (const [key, value] of Object.entries(values)) {
        const field = list.fields.find((utility) => utility.key === key);

        if (
            ! field ||
            typeof value !== 'string' ||
            (! ((field.breakpoint || field.state) && field.current && value === '') &&
                ! field.choices.includes(value))
        ) {
            throw new Error('Unsupported Tailwind utility. Reset the draft or refresh previews.');
        }

        if (field.current) {
            replacements.set(field.current, value);
        } else {
            additions.push(value);
        }
    }

    const updated = list.value.replace(/\S+/g, (part) => replacements.get(part) ?? part);

    return additions.length
        ? updated + (updated && ! /\s$/.test(updated) ? ' ' : '') + additions.join(' ')
        : updated;
}

export function splitEdits(values: Record<string, PropValue>): {
    utilities: Record<string, PropValue>;
    styles: Record<string, PropValue>;
} {
    const utilities: Record<string, PropValue> = {};
    const styles: Record<string, PropValue> = {};

    for (const [key, value] of Object.entries(values)) {
        if (key.startsWith('tw-')) {
            utilities[key] = value;
        } else if (key !== 'alt' && ! isHiddenKey(key)) {
            styles[key] = value;
        }
    }

    return { utilities, styles };
}

// For each layer and text: the text in the code and its draft.
type TextDrafts = Record<string, Record<string, Record<string, string>>>;

// A draft follows its place in the code, so every layer with that text shows it.
function textDrafts(sites: Site[], values: NestedValues): TextDrafts {
    const drafts = new Map<string, string>();
    const texts: TextDrafts = {};

    for (const site of sites) {
        for (const [key, value] of Object.entries(values[site.id] ?? {})) {
            const place = placeFor(site, key);

            if (place && typeof value === 'string') {
                drafts.set(placeAddress(place), value);
            }
        }
    }

    for (const site of drafts.size ? sites : []) {
        for (const { key, places } of site.texts ?? []) {
            for (const place of places) {
                const draft = drafts.get(placeAddress(place));

                if (draft !== undefined) {
                    ((texts[site.id] ??= {})[key] ??= {})[place.value] = draft;
                }
            }
        }
    }

    return texts;
}

// Send separate class and style bindings so Vue retains the real cascade and responsive variants.
export interface PreviewEdits {
    nested: { [x: string]: Record<string, PropValue> };
    classes: Record<string, string>;
    texts: TextDrafts;
}

export function previewEdits(entry: EntrySource | undefined, values: NestedValues): PreviewEdits {
    const classes: Record<string, string> = {};
    const texts = textDrafts([...(entry?.sites ?? []), ...(entry?.elements ?? [])], values);
    const nested = Object.fromEntries(
        Object.entries(values).map(([id, edits]) => [
            id,
            Object.fromEntries(Object.entries(edits).filter(([key]) => ! key.startsWith('$'))),
        ]),
    );

    for (const site of entry?.elements ?? []) {
        if (! values[site.id]) {
            continue;
        }

        const { utilities, styles } = splitEdits(nested[site.id]);
        nested[site.id] = styles;

        if (Object.keys(utilities).length) {
            classes[site.id] = replaceUtilities(site.element?.classes, utilities);
        }
    }

    return { nested, classes, texts };
}

// Tailwind generates min-width media rules in the project's chosen units.
export function minWidth(utility: Utility): number {
    const currentMatch = utility.media?.match(/(?:min-width\s*:|width\s*>=)\s*([\d.]+)(rem|em|px)/);

    if (! utility.breakpoint) {
        return 0;
    }

    if (currentMatch) {
        return Number(currentMatch[1]) * (currentMatch[2] === 'px' ? 1 : 16);
    }

    return -1;
}

export function activeBreakpoint(fields: Utility[]): string {
    // The compiler offers breakpoint candidates even on elements without classes.
    // Keep those elements editable as plain CSS until a utility is in use.
    if (! fields.some((field) => field.current)) {
        return '';
    }

    return (
        fields
            .filter((utility) => utility.matches && minWidth(utility) > 0)
            .sort((first, second) => minWidth(second) - minWidth(first))[0]?.breakpoint ?? ''
    );
}

export function inheritedUtility(
    field: Utility,
    all: Utility[],
    values: Record<string, PropValue>,
): string | number | true {
    return (
        all
            .filter(
                (utility) =>
                    utility.property === field.property &&
                    minWidth(utility) >= 0 &&
                    ((utility.state === field.state && minWidth(utility) < minWidth(field)) ||
                        (field.state && ! utility.state && minWidth(utility) <= minWidth(field))),
            )
            .sort(
                (first, second) =>
                    Number(!! second.state) - Number(!! first.state) ||
                    minWidth(second) - minWidth(first),
            )
            .map((utility) => values[utility.key] ?? utility.current)
            .find(
                (value): value is string | number | true => typeof value !== 'object' && !! value,
            ) || ''
    );
}
