import { type Creation, creationName } from './creation.ts';

export type CreationOption = { name: string; design: Creation }

function validOption(item: CreationOption) {
    const d = item?.design;
    return (
        typeof item?.name === 'string' &&
        !! item.name.trim() &&
        item.name.length <= 48 &&
        d &&
        [d.page, d.component].some(Boolean) &&
        [d.page, d.component, d.include].every((p) => p === undefined || typeof p === 'string') &&
        [d.heading, d.title, d.description, d.accent].every((v) => typeof v === 'string') &&
        (! d.frame || (Array.isArray(d.frame.nodes) && typeof d.frame.nodes[0]?.name === 'string'))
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
export function saveOption(list: CreationOption[], label: string, design: Creation) {
    const name = label.trim();
    if (! name || name.length > 48) throw Error('Use 1 to 48 characters for the name.');
    if (list.some((item) => item.name.toLowerCase() === name.toLowerCase()))
        throw Error('Choose a different name. This one is already saved.');
    return [...list, { name, design: JSON.parse(JSON.stringify(design)) as Creation }];
}
export function unusedNames(design: Creation, paths: string[]): Creation {
    function unique(path?: string) {
        if (! path) return;
        const folder = path.slice(0, path.lastIndexOf('/'));
        const name = path.slice(folder.length + 1, - 4);
        const extension = /\.[jt]sx$/.test(path) ? path.slice(- 4) : '.vue';
        return folder + '/' + creationName(name, folder, paths, extension) + extension;
    }
    return { ...design, page: unique(design.page), component: unique(design.component) };
}
