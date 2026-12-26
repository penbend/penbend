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
        !! creation.component &&
        [creation.component, creation.title, creation.description, creation.accent].every(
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

export function unusedName(design: Creation, paths: string[]): Creation {
    const { component } = design;
    const folder = component.slice(0, component.lastIndexOf('/'));
    const extension = /\.[jt]sx$/.test(component) ? component.slice(-4) : '.vue';
    const name = component.slice(folder.length + 1, -4);

    return {
        ...design,
        component: folder + '/' + creationName(name, folder, paths, extension) + extension,
    };
}
