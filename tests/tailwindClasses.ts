import { compile, optimize } from '@tailwindcss/node';
import postcss from 'postcss';

import { readClasses } from '../src/frameworks/shared/compiledClasses.ts';
import {
    classFields,
    compiledFamilies,
    utilityFamilies,
} from '../src/frameworks/shared/tailwind.ts';

import type { StaticStyle } from '../src/core/elementStyle.ts';
import type { ElementClasses } from '../src/core/utilities.ts';

type Utilities = (
    value: string,
    style?: StaticStyle,
    container?: boolean,
    root?: boolean,
) => ElementClasses;

// Compile the classes in a source with Tailwind, as a preview does.
export async function utilitiesFor(source: string): Promise<Utilities> {
    const families = utilityFamilies('', source);
    const compiler = await compile('@import "tailwindcss";', {
        base: process.cwd(),
        onDependency() {},
    });
    const names = families.flatMap((family) => family.choices);
    const css = compiler.build([...names, ...source.split(/[\s"']+/)]);
    const compiled = readClasses(postcss.parse(optimize(css).code));
    const choices = compiledFamilies(families, compiled, source);

    return (value, style, container, root) =>
        classFields(value, style, choices, compiled, container, root);
}
