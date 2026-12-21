import type { Site } from './nested.ts';
import type { Step } from './structure.ts';

export interface ComponentImports {
    declarations?: Map<string, { props: NonNullable<Site['props']>; required: string[] }>;
    names: Map<string, string>;
    sync: (source: string, ids: { name: string }[]) => string;
}

export type ImportPlanner = (
    source: string,
    entry: string,
    steps: Step[],
    lookup: (path: string) => Promise<string>,
    resolve: (specifier: string) => Promise<string | undefined>,
    readComponent?: (file: string) => Promise<string> | string,
) => Promise<ComponentImports | undefined>;
