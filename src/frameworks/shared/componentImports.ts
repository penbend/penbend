import type { Origin } from './componentGraph.ts';
import type { Site } from './nested.ts';
import type { Step } from './structure.ts';

export interface ComponentImports {
    declarations?: Map<string, { props: NonNullable<Site['props']>; required: string[] }>;
    names: Map<string, string>;
    // The src attribute of each image in the steps.
    images: Map<string, string>;
    sync: (source: string, ids: { name: string }[]) => string;
}

export type ImportPlanner = (
    source: string,
    entry: string,
    steps: Step[],
    lookup: (path: string) => Promise<string>,
    resolve: (specifier: string) => Promise<string | undefined>,
    readComponent?: (file: string) => Promise<string> | string,
    // The address of each image in the steps. A relative address needs an import in React.
    addresses?: ReadonlyMap<string, string>,
    // The components that the file already imports, also through an index file.
    listed?: ReadonlyMap<string, Origin>,
) => Promise<ComponentImports | undefined>;

export function unusedName(stem: string, source: string, names: Iterable<string>): string {
    const taken = new Set(names);
    let name = stem;

    for (let index = 2; taken.has(name) || new RegExp('\\b' + name + '\\b').test(source); index++) {
        name = stem + index;
    }

    return name;
}
