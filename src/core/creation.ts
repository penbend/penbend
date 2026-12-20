import type { Page } from './model.ts';

export type Creation = {
    insert?: { path: string; version: string; id: string; placement: 'inside' | 'before' | 'after' }
    page?: string
    component?: string
    include?: string
    values?: Record<string, string | number | boolean>
    slots?: Record<string, string>
    heading: string
    title: string
    description: string
    accent: string
    frame?: Page
}

export function importPath(target: string, dependency: string) {
    const directory = target.split('/').slice(0, - 1);
    const parts = dependency.split('/');
    while (directory.length && directory[0] === parts[0]) {
        directory.shift();
        parts.shift();
    }
    return (directory.length ? '../'.repeat(directory.length) : './') + parts.join('/');
}

export function projectFolders(folders: string[], kind: 'page' | 'component') {
    return folders.filter((path) => {
        const parts = path.toLowerCase().split('/');
        return kind === 'component'
            ? parts.includes('components')
            : parts.some((part) => part === 'views' || part === 'pages') &&
                  ! parts.some((part) => ['layouts', 'stories', 'components', 'partials'].includes(part));
    });
}
export function reactExtension(paths: string[]) {
    return paths.some(p => p.endsWith('.jsx')) && ! paths.some(p => p.endsWith('.tsx')) ? '.jsx' : '.tsx';
}
// JSX and TSX files share an extensionless import in generated source.
export function creationKey(path: string) {
    return path.toLowerCase().replace(/\.[jt]sx$/, '.jsx');
}
export function creationName(label: string, folder: string, existing: string[], extension = '.vue') {
    const base =
        label
            .match(/[a-zA-Z0-9]+/g)
            ?.map((w) => w[0].toUpperCase() + w.slice(1))
            .join('') || 'NewDesign';
    const stem = /^[A-Z]/.test(base) ? base : 'New' + base;
    let name = stem;
    const names = new Set(existing.map(creationKey));
    for (let i = 2; names.has(creationKey(folder + '/' + name + extension)); i ++) name = stem + i;
    return name;
}

export type ComponentInputs = {
    props: Record<string, 'string' | 'number' | 'boolean'>
    required: string[]
    slots: string[]
}
