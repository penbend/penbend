import { covers, overlaps } from './cssProperties.ts';

import type { StaticStyle } from './elementStyle.ts';
import type { ElementClasses, PreviewState, Utility } from './utilities.ts';

export interface Declaration {
    value: string;
    important: boolean;
}

export interface CompiledClass {
    name: string;
    // Tailwind sorts its rules. With equal conditions, a later class wins.
    order: number;
    // The media queries and states that must match, or '' for a class that always applies.
    condition: string;
    media: string;
    declarations: Record<string, Declaration>;
}

// The choices for one property, at one breakpoint and in one state.
export interface ClassFamily {
    state?: PreviewState;
    key: string;
    // The family without a breakpoint or state.
    base: string;
    label: string;
    property: string;
    choices: string[];
    breakpoint?: string;
    condition: string;
    media?: string;
    firstOrder: number;
}

// What the project's Tailwind can do. Each element has the same choices, so a preview keeps them
// once, even with hundreds of elements.
export interface ClassTable {
    families: ClassFamily[];
    // The classes in the code of the component, and the first choice of each family.
    classes: Record<string, CompiledClass>;
    // The CSS values and theme variables behind each choice.
    compiled: Record<string, string>;
    tokens: Record<string, string>;
}

export function classNames(value: string): string[] {
    return [...new Set(value.split(/\s+/))].filter(Boolean);
}

function classesIn({ classes }: ClassTable, value: string): CompiledClass[] {
    return classNames(value).flatMap((name) =>
        Object.hasOwn(classes, name) ? [classes[name]] : [],
    );
}

function setsProperty({ declarations }: CompiledClass, property: string): boolean {
    return Object.keys(declarations).some((name) => overlaps(name, property));
}

// A class outside the menu, such as leading-[1.1], can be replaced when no other
// style would disappear with it. For example, size-5 also sets the other axis.
export function replaceable(
    { name: own, declarations }: CompiledClass,
    { choices, property }: Pick<ClassFamily, 'choices' | 'property'>,
    sample: CompiledClass,
): boolean {
    if (choices.includes(own)) {
        return true;
    }

    const current = declarations[property];

    return (
        !! current &&
        ! current.important &&
        Object.entries(declarations).every(
            ([name, { value }]) =>
                name === property ||
                name.startsWith('--') ||
                sample.declarations[name]?.value === value,
        )
    );
}

// Tailwind's order decides between two classes. A new choice wins from an earlier
// class that sets the whole property, but not from one that sets a single side.
function winsFrom(order: number, other: CompiledClass, property: string): boolean {
    return Object.entries(other.declarations).every(
        ([name, { important }]) =>
            ! overlaps(name, property) ||
            (! important && covers(name, property) && other.order < order),
    );
}

// A change of this field changes one property, and no other class has a say in it.
export function isOnlyClass(table: ClassTable, value: string, field: Utility): boolean {
    const { declarations } = table.classes[field.choices[0]] ?? { declarations: {} };
    const names = Object.keys(declarations).filter((name) => ! name.startsWith('--'));
    const others = classesIn(table, value).filter(
        (entry) => entry.name !== field.current && setsProperty(entry, field.property),
    );

    return ! field.breakpoint && ! field.state && names.length === 1 && ! others.length;
}

// The fields that can change these classes. A field without a class adds one.
export function classFields(table: ClassTable, value: string, style?: StaticStyle): ElementClasses {
    const used = classesIn(table, value);
    const inline =
        style?.value
            .split(';')
            .map((declaration) => declaration.split(':')[0].trim().toLowerCase())
            .filter(Boolean) ?? [];
    const fields: Utility[] = [];

    for (const family of table.families) {
        const { base, condition, firstOrder, ...choice } = family;
        const { property } = family;
        const sample = table.classes[family.choices[0]];
        const related = used.filter(
            (entry) => entry.condition === condition && setsProperty(entry, property),
        );
        const owners = related.filter((entry) => replaceable(entry, family, sample));

        if (owners.length > 1) {
            continue;
        }

        const [owner] = owners;
        const others = related.filter((entry) => entry !== owner);

        if (owner) {
            const overruled = others.some((entry) =>
                Object.entries(entry.declarations).some(
                    ([name, { important }]) =>
                        covers(name, property) && (important || entry.order > owner.order),
                ),
            );

            if (overruled) {
                continue;
            }
        } else if (
            (condition && ! fields.some((field) => field.key === base)) ||
            ! others.every((entry) => winsFrom(firstOrder, entry, property))
        ) {
            continue;
        }

        // An important class would also suppress breakpoints, states and single sides.
        const suppresses = used.some(
            (entry) =>
                entry !== owner &&
                setsProperty(entry, property) &&
                (entry.condition !== condition || ! winsFrom(Infinity, entry, property)),
        );
        const choices =
            suppresses && ! owner?.name.endsWith('!')
                ? family.choices.filter((name) => ! name.endsWith('!'))
                : family.choices;

        fields.push({
            ...choice,
            choices,
            compiled: table.compiled,
            tokens: table.tokens,
            current: owner?.name ?? '',
            shadowed: inline.some((name) => overlaps(name, property)),
        });
    }

    const classStyles = used
        .filter((entry) => ! entry.condition)
        .flatMap((entry) => Object.keys(entry.declarations))
        .filter((name) => ! name.startsWith('--'));

    return {
        fields,
        classStyles: [...new Set(classStyles)],
        names: used.map((entry) => entry.name),
    };
}
