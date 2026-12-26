interface ComponentFile {
    path: string;
    name: string;
}

export interface ListedComponent<File extends ComponentFile = ComponentFile> {
    file: File;
    label: string;
    // Where this component is, if another one has the same label.
    folder?: string;
}

function labelOf({ path, name }: ComponentFile): string {
    const base = name.replace(/\.\w+$/, '');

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
    const groups = new Map<string, string[]>();

    for (const { file, label } of items) {
        groups.set(label, [...(groups.get(label) ?? []), file.path]);
    }

    const folders = new Map(
        [...groups.values()]
            .filter((paths) => paths.length > 1)
            .flatMap((paths) => {
                const names = foldersOf(paths);

                return paths.map((path, index) => [path, names[index]] as const);
            }),
    );

    return items
        .filter(({ file, label }) => (label + ' ' + file.path).toLowerCase().includes(term))
        .map((item) => ({ ...item, folder: folders.get(item.file.path) }))
        .sort((first, second) =>
            term
                ? score(first.label, term) - score(second.label, term) ||
                  first.label.localeCompare(second.label)
                : 0,
        );
}
