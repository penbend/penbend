import { compile, optimize } from '@tailwindcss/node';
import postcss from 'postcss';

import { classFields, classNames, type ClassTable } from '../src/core/classFields.ts';
import { elementClasses, previewEdits } from '../src/core/utilities.ts';
import { readClasses } from '../src/frameworks/shared/compiledClasses.ts';
import {
    classTable,
    compiledFamilies,
    utilityFamilies,
} from '../src/frameworks/shared/tailwind.ts';

import type { StaticStyle } from '../src/core/elementStyle.ts';
import type { ElementClasses, Utility } from '../src/core/utilities.ts';
import type { EntrySource, NestedValues, Site } from '../src/frameworks/shared/nested.ts';

type Utilities = (value: string, style?: StaticStyle) => ElementClasses;

// Compile the classes in a source with Tailwind, as a preview does.
export async function tableFor(source: string): Promise<ClassTable> {
    const families = utilityFamilies('', source);
    const compiler = await compile('@import "tailwindcss";', {
        base: process.cwd(),
        onDependency() {},
    });
    const names = families.flatMap((family) => family.choices);
    const css = compiler.build([...names, ...source.split(/[\s"'`]+/)]);
    const compiled = readClasses(postcss.parse(optimize(css).code));

    return classTable(compiledFamilies(families, compiled, source), compiled, source);
}

export async function utilitiesFor(source: string): Promise<Utilities> {
    const table = await tableFor(source);

    return (value, style) => classFields(table, value, style);
}

export function fieldsOf(entry: EntrySource, site: Site, shown?: string): Utility[] {
    return elementClasses(entry.utilities, site.element!, shown)?.fields ?? [];
}

// The classes that the page shows for an element with these edits.
export function classesWith(
    entry: EntrySource,
    site: Site,
    edits: NestedValues,
    shown = site.element!.classes!.places[0].value,
): string {
    const names = classNames(shown);

    for (const [from, to] of previewEdits(entry, edits).classes[site.id] ?? []) {
        const index = from ? names.indexOf(from) : names.length;
        names.splice(index, from ? 1 : 0, ...(to ? [to] : []));
    }

    return names.join(' ');
}
