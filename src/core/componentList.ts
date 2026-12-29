interface ComponentFile {
    path: string;
    name: string;
    // A React file can export more components.
    exportName?: string;
}

export interface ListedComponent<File extends ComponentFile = ComponentFile> {
    file: File;
    label: string;
    // Where this component is, if another one has the same label.
    folder?: string;
}

export function labelOf({ path, name, exportName }: ComponentFile): string {
    const base = exportName && exportName !== 'default' ? exportName : name.replace(/\.\w+$/, '');

    return /^(?:page|index)$/i.test(base) ? path.split('/').at(-2) + ' / ' + base : base;
}

// Where each file is, without the part that all paths share. The folder of the components says
// nothing, so stop before it when the rest is enough to tell the files apart.
function foldersOf(paths: string[]): string[] {
    const folders = paths.map((path) => path.split('/').slice(0, -1));
    let start = 0;

    while (folders.every((folder) => folder[start] && folder[start] === folders[0][start])) {
        start++;
    }

    const names = folders.map((folder) => {
        const end = folder.findIndex((part, i) => i > start && /^components$/i.test(part));

        return folder.slice(start, end < 0 ? undefined : end).join('/');
    });

    return names.map((name, index) =>
        names.filter((other) => other === name).length > 1
            ? folders[index].slice(start).join('/')
            : name,
    );
}

function score(label: string, term: string): number {
    const name = label.toLowerCase();

    if (name === term) {
        return 0;
    }

    if (name.startsWith(term)) {
        return 1;
    }

    return name.includes(term) ? 2 : 3;
}

// The components with this text in their name or path, with the best match first.
export function findComponents<File extends ComponentFile>(
    files: File[],
    search = '',
): ListedComponent<File>[] {
    const term = search.toLowerCase().trim();
    const items = files.map((file) => ({ file, label: labelOf(file) }));
    const groups = new Map<string, File[]>();

    for (const { file, label } of items) {
        groups.set(label, [...(groups.get(label) ?? []), file]);
    }

    const folders = new Map(
        [...groups.values()]
            .filter((same) => same.length > 1)
            .flatMap((same) => {
                const names = foldersOf(same.map(({ path }) => path));

                return same.map((file, index) => [file, names[index]] as const);
            }),
    );

    return items
        .filter(({ file, label }) => (label + ' ' + file.path).toLowerCase().includes(term))
        .map((item) => ({ ...item, folder: folders.get(item.file) }))
        .sort((first, second) =>
            term
                ? score(first.label, term) - score(second.label, term) ||
                  first.label.localeCompare(second.label)
                : 0,
        );
}

export interface ComponentGroup<
    File extends ComponentFile = ComponentFile,
> extends ListedComponent<File> {
    parts: ListedComponent<File>[];
}

function plain(name: string): string {
    return name.replace(/\.\w+$|[-_]/g, '').toLowerCase();
}

// The component with the name of its file, such as Card in card.tsx, stands for the others in it.
function groupFiles<File extends ComponentFile>(
    items: ListedComponent<File>[],
): ComponentGroup<File>[] {
    const files = new Map<string, ListedComponent<File>[]>();

    for (const item of items) {
        files.set(item.file.path, [...(files.get(item.file.path) ?? []), item]);
    }

    return Array.from(files.values(), (found) => {
        const main = found.find(({ file, label }) => plain(label) === plain(file.name)) ?? found[0];

        return { ...main, parts: found.filter((item) => item !== main) };
    });
}

// A folder with the name of a component, such as Card/Card.vue, holds the parts of that component.
// Only the files beside it are its parts. A folder below it can have components of its own.
export function groupComponents<File extends ComponentFile>(
    items: ListedComponent<File>[],
): ComponentGroup<File>[] {
    const folders = new Map<string, ComponentGroup<File>[]>();

    for (const item of groupFiles(items)) {
        const folder = item.file.path.split('/').slice(0, -1).join('/');
        folders.set(folder, [...(folders.get(folder) ?? []), item]);
    }

    return Array.from(folders).flatMap(([folder, files]) => {
        const name = folder.split('/').findLast((part) => ! /^components$/i.test(part)) ?? '';
        const main = [name, 'index'].flatMap((wanted) =>
            files.filter(({ file }) => plain(file.name) === plain(wanted)),
        )[0];

        return main
            ? [
                  {
                      ...main,
                      parts: files.flatMap(({ parts, ...item }) =>
                          item.file === main.file ? parts : [item, ...parts],
                      ),
                  },
              ]
            : files;
    });
}
