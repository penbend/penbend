import type { Page } from './model.ts';

// A new component file, from a drawn frame or from a title and a description.
export interface Creation {
    component: string;
    title: string;
    description: string;
    accent: string;
    frame?: Page;
}

export function importPath(target: string, dependency: string): string {
    const directory = target.split('/').slice(0, -1);
    const parts = dependency.split('/');

    while (directory.length && directory[0] === parts[0]) {
        directory.shift();
        parts.shift();
    }

    return (directory.length ? '../'.repeat(directory.length) : './') + parts.join('/');
}

export function componentFolders(folders: string[]): string[] {
    return folders.filter((path) => path.toLowerCase().split('/').includes('components'));
}

export function reactExtension(paths: string[]): '.jsx' | '.tsx' {
    return paths.some((path) => path.endsWith('.jsx')) &&
        ! paths.some((path) => path.endsWith('.tsx'))
        ? '.jsx'
        : '.tsx';
}

// JSX and TSX files share an extensionless import in generated source.
export function creationKey(path: string): string {
    return path.toLowerCase().replace(/\.[jt]sx$/, '.jsx');
}

export function creationName(
    label: string,
    folder: string,
    existing: string[],
    extension = '.vue',
): string {
    const base =
        label
            .match(/[a-zA-Z0-9]+/g)
            ?.map((width) => width[0].toUpperCase() + width.slice(1))
            .join('') || 'NewDesign';
    const stem = /^[A-Z]/.test(base) ? base : 'New' + base;
    let name = stem;
    const names = new Set(existing.map(creationKey));

    for (let index = 2; names.has(creationKey(folder + '/' + name + extension)); index++) {
        name = stem + index;
    }

    return name;
}

export interface ComponentInputs {
    props: Record<string, 'string' | 'number' | 'boolean'>;
    required: string[];
    slots: string[];
}
