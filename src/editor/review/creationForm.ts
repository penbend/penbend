import { type Creation, creationName } from '../../core/creation';
import { insertionFields } from '../interactions/usePageInsertion';

import type { Layer } from '../../core/model';

interface CreationDefaults {
    pages: string[];
    components: string[];
    paths: string[];
    initialExtension: string;
    chosen?: Layer;
}

interface CreationForm {
    extension: string;
    mode: string;
    pageFolder: string;
    componentFolder: string;
    page: string;
    component: string;
    frame: string;
    include: string;
    heading: string;
    title: string;
    description: string;
    accent: string;
    intoPage: string;
    intoLayer: string;
    intoVersion: string;
    placement: 'inside' | 'after' | 'before';
}

function creationMode(hasPage: boolean, hasComponent: boolean): string {
    if (! hasPage) {
        return 'Component';
    }

    return hasComponent ? 'Both' : 'Page';
}

export function newCreationForm({
    pages,
    components,
    paths,
    initialExtension,
    chosen,
}: CreationDefaults): CreationForm {
    return {
        ...insertionFields(),
        extension: initialExtension,
        mode: creationMode(pages.length > 0 && ! chosen, components.length > 0),
        pageFolder: pages[0] ?? '',
        componentFolder: components[0] ?? '',
        page: creationName('Studio Guide', pages[0], paths, initialExtension),
        component: creationName(
            chosen?.name || 'Welcome Card',
            components[0],
            paths,
            initialExtension,
        ),
        frame: chosen?.id ?? '',
        include: '',
        heading: 'A day at the studio',
        title: 'Open studio',
        description: 'Meet the makers and explore their work in progress.',
        accent: '#195349',
    };
}

function fileParts(path: string): { folder: string; name: string } {
    return {
        folder: path.slice(0, path.lastIndexOf('/')),
        name: path.split('/').at(-1)!.slice(0, -4),
    };
}

export function restoreCreationForm(
    spec: Creation,
    defaults: CreationDefaults,
    snapshotId: string,
): CreationForm {
    const { page, component, heading, title, description, include, accent } = spec;

    return {
        ...newCreationForm(defaults),
        ...insertionFields(spec.insert),
        extension: (page ?? component)?.slice(-4) ?? defaults.initialExtension,
        heading,
        title,
        description,
        accent,
        include: include || '',
        mode: creationMode(!! page, !! component),
        frame: spec.frame ? snapshotId : '',
        ...(page ? { pageFolder: fileParts(page).folder, page: fileParts(page).name } : {}),
        ...(component
            ? { componentFolder: fileParts(component).folder, component: fileParts(component).name }
            : {}),
    };
}
