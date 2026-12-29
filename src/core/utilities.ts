import { placeAddress, placeFor, type TextPlace } from '../frameworks/shared/texts.ts';
import { classFields, classNames, type ClassTable, isOnlyClass } from './classFields.ts';
import { overlaps } from './cssProperties.ts';
import { isHiddenKey, type StaticStyle } from './elementStyle.ts';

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

// One place in the code that holds fixed classes: an attribute, or a string in an expression.
export interface ClassPlace extends TextPlace {
    // The element always gets these classes, so a new class can go here.
    isAlways?: boolean;
    // The element has no attribute for its classes yet.
    isNew?: boolean;
}

export interface ClassList {
    places: ClassPlace[];
    // An expression gives classes too. Only the page knows which ones the element has.
    isDynamic?: boolean;
}

export interface ElementClasses {
    fields: Utility[];
    // Every CSS property that the element's Tailwind classes set.
    classStyles: string[];
    // The classes that Tailwind makes. The other ones are names of the project.
    names: string[];
}

export interface PlacedClasses extends ElementClasses {
    // The classes without one place in the code, for example those that the user of a component gives.
    unplaced: string[];
}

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

    const sum = /^calc\((.+) ([+-]) (.+)\)$/.exec(value);

    if (sum) {
        const [first, second] = [sum[1], sum[3]].map((part) => lengthOf(part, sizes));

        return sum[2] === '+' ? first + second : first - second;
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

const known = new WeakMap<ClassTable, Map<string, PlacedClasses | undefined>>();

// Many elements have the same classes, and a preview reports them after each change.
export function elementClasses(
    table: ClassTable | undefined,
    element: Pick<NonNullable<Site['element']>, 'classes' | 'style'>,
    shown?: string,
): PlacedClasses | undefined {
    if (! table || ! element.classes) {
        return;
    }

    const key = JSON.stringify([
        element.classes.places.map(({ value }) => value),
        element.style?.value,
        element.classes.isDynamic && shown,
    ]);
    const results = known.get(table) ?? new Map<string, PlacedClasses | undefined>();
    known.set(table, results);

    if (! results.has(key)) {
        results.set(key, placedClasses(table, element.classes, element.style, shown));
    }

    return results.get(key);
}

// Find the fields of an element. The key of a field also has the number of the place that it
// changes, except for the first one.
function placedClasses(
    table: ClassTable,
    { places, isDynamic }: ClassList,
    style?: StaticStyle,
    shown?: string,
): PlacedClasses {
    if (! isDynamic) {
        return { ...classFields(table, places[0].value, style), unplaced: [] };
    }

    const lists = places.map(({ value }) => classNames(value));
    const { fields, names, classStyles } = classFields(table, shown ?? lists.join(' '), style);
    const sure = places.findIndex(({ isAlways, isNew }) => isAlways && ! isNew);
    const target = sure < 0 ? places.findIndex(({ isNew }) => isNew) : sure;
    const free = classFields(table, places[target]?.value ?? '', style)
        .fields.filter(({ current }) => ! current)
        .map(({ key }) => key);

    // The element has a part of the code when it has a class that only this part gives.
    const used = lists.map(
        (list, index) =>
            places[index].isAlways ||
            list.some(
                (name) =>
                    names.includes(name) &&
                    lists.every((other, at) => at === index || ! other.includes(name)),
            ),
    );

    // Two used places with the same class do not say which one the element shows.
    function placeOf(name: string): number {
        const indexes = lists.flatMap((list, index) =>
            used[index] && list.includes(name) ? [index] : [],
        );

        return indexes.length === 1 ? indexes[0] : -1;
    }

    const placed = fields.flatMap((field) => {
        const added = free.includes(field.key) ? target : -1;
        const index = field.current ? placeOf(field.current) : added;

        return index < 0 ? [] : [{ ...field, key: field.key + (index ? ':' + index : '') }];
    });

    return {
        fields: placed,
        classStyles,
        names,
        unplaced: names.filter((name) => placeOf(name) < 0),
    };
}

// Remove the edits of the design from the classes on the page. The code decides which class can change.
export function withoutDrafts(shown: string, drafts: ClassDraft[] = []): string {
    let names = classNames(shown);

    for (const [from, to] of drafts) {
        if (to ? names.includes(to) : ! names.includes(from)) {
            names = [...names.filter((name) => name !== to), from].filter(Boolean);
        }
    }

    return names.join(' ');
}

// The place and the field that a key names, as they are in the code.
function placedField(
    table: ClassTable | undefined,
    { element }: Site,
    key: string,
): { place: ClassPlace; field: Utility } | undefined {
    const [name, index = '0'] = key.split(':');
    const place = element?.classes?.places[Number(index)];

    if (! table || ! place) {
        return;
    }

    const field = classFields(table, place.value, element?.style).fields.find(
        (utility) => utility.key === name,
    );

    return field && { place, field };
}

export function classField(
    { utilities }: EntrySource,
    site: Site,
    key: string,
): Utility | undefined {
    return placedField(utilities, site, key)?.field;
}

// The style that a new class gives, if no other class of the element sets it too. The page can show
// this style at once, and the class itself only after a build.
export function classStyle(
    { utilities }: EntrySource,
    site: Site,
    key: string,
    value: PropValue,
): [property: string, value: string] | undefined {
    const { place, field } = placedField(utilities, site, key) ?? {};

    if (! utilities || ! place || ! field || site.element?.classes?.isDynamic) {
        return;
    }

    const style = utilities.compiled[String(value)];
    const isAlone = isOnlyClass(utilities, place.value, field);
    const token = utilities.tokens[String(value)]?.replace(/\)$/, ', ' + style + ')');

    return style && isAlone ? [field.property, token ?? style] : undefined;
}

export interface ClassEdit {
    place: ClassPlace;
    property: string;
    // An empty name adds a class.
    from: string;
    // An empty name removes a class.
    to: string;
}

export function classEdits(
    { utilities }: EntrySource,
    site: Site,
    values: Record<string, PropValue>,
): ClassEdit[] {
    return Object.entries(values).map(([key, value]) => {
        if (! utilities || ! site.element?.classes) {
            throw new Error('This element has no editable Tailwind utility.');
        }

        const { place, field } = placedField(utilities, site, key) ?? {};
        const canRemove = field?.current && (field.breakpoint || field.state);

        if (
            ! place ||
            ! field ||
            typeof value !== 'string' ||
            ! (field.choices.includes(value) || (canRemove && value === ''))
        ) {
            throw new Error('Unsupported Tailwind utility. Reset the draft or refresh previews.');
        }

        return { place, property: field.property, from: field.current, to: value };
    });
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

// A class and the one that replaces it. The page applies them to the classes that the code gives.
export type ClassDraft = [from: string, to: string];

// Two layers can get their classes from one place in the code, so both show a draft of it.
export function previewClasses(
    entry: EntrySource,
    values: NestedValues,
): Record<string, ClassDraft[]> {
    const drafts = new Map<string, ClassDraft[]>();

    for (const site of entry.elements) {
        const { utilities } = splitEdits(values[site.id] ?? {});

        for (const { place, from, to } of classEdits(entry, site, utilities)) {
            const address = placeAddress(place);
            drafts.set(address, [...(drafts.get(address) ?? []), [from, to]]);
        }
    }

    return Object.fromEntries(
        (drafts.size ? entry.elements : []).flatMap(({ id, element }) => {
            const own = element?.classes?.places.flatMap(
                (place) => drafts.get(placeAddress(place)) ?? [],
            );

            return own?.length ? [[id, own]] : [];
        }),
    );
}

// Send separate class and style bindings so Vue retains the real cascade and responsive variants.
export interface PreviewEdits {
    nested: { [x: string]: Record<string, PropValue> };
    classes: Record<string, ClassDraft[]>;
    texts: TextDrafts;
}

export function previewEdits(entry: EntrySource | undefined, values: NestedValues): PreviewEdits {
    const elements = new Set(entry?.elements.map(({ id }) => id));
    const nested = Object.fromEntries(
        Object.entries(values).map(([id, edits]) => {
            const own = Object.entries(edits).filter(([key]) => ! key.startsWith('$'));
            const result = Object.fromEntries(own);

            return [id, elements.has(id) ? splitEdits(result).styles : result];
        }),
    );

    return {
        nested,
        classes: entry ? previewClasses(entry, values) : {},
        texts: textDrafts([...(entry?.sites ?? []), ...(entry?.elements ?? [])], values),
    };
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
