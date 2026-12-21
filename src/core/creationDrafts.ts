import { type Creation, creationName } from './creation.ts';

export interface CreationOption {
    name: string;
    design: Creation;
}

function validOption(item: CreationOption): boolean {
    const creation = item?.design;

    return (
        typeof item?.name === 'string' &&
        !! item.name.trim() &&
        item.name.length <= 48 &&
        creation &&
        [creation.page, creation.component].some(Boolean) &&
        [creation.page, creation.component, creation.include].every(
            (value) => value === undefined || typeof value === 'string',
        ) &&
        [creation.heading, creation.title, creation.description, creation.accent].every(
            (value) => typeof value === 'string',
        ) &&
        (! creation.frame ||
            (Array.isArray(creation.frame.nodes) &&
                typeof creation.frame.nodes[0]?.name === 'string'))
    );
}

export function readOptions(raw: string | null): CreationOption[] {
    try {
        const list = JSON.parse(raw || '[]');

        return Array.isArray(list) ? list.filter(validOption) : [];
    } catch {
        return [];
    }
}

export function writeOptions(
    storage: Pick<Storage, 'getItem' | 'setItem'>,
    key: string,
    previous: CreationOption[],
    next: CreationOption[],
): void {
    const latest = readOptions(storage.getItem(key));

    if (JSON.stringify(latest) !== JSON.stringify(previous)) {
        throw new Error('Saved versions changed in another window. Reopen New files.');
    }

    storage.setItem(key, JSON.stringify(next));
}

export function saveOption(
    list: CreationOption[],
    label: string,
    design: Creation,
): CreationOption[] {
    const name = label.trim();

    if (! name || name.length > 48) {
        throw new Error('Use 1 to 48 characters for the name.');
    }

    if (list.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('Choose a different name. This one is already saved.');
    }

    return [...list, { name, design: JSON.parse(JSON.stringify(design)) as Creation }];
}

export function unusedNames(design: Creation, paths: string[]): Creation {
    function unique(path?: string): string | undefined {
        if (! path) {
            return;
        }

        const folder = path.slice(0, path.lastIndexOf('/'));
        const name = path.slice(folder.length + 1, -4);
        const extension = /\.[jt]sx$/.test(path) ? path.slice(-4) : '.vue';

        return folder + '/' + creationName(name, folder, paths, extension) + extension;
    }

    return { ...design, page: unique(design.page), component: unique(design.component) };
}
