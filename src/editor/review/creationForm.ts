import { type Creation, creationName } from '../../core/creation';

import type { Layer } from '../../core/model';

interface CreationDefaults {
    components: string[];
    paths: string[];
    initialExtension: string;
    chosen?: Layer;
}

interface CreationForm {
    extension: string;
    componentFolder: string;
    component: string;
    frame: string;
    title: string;
    description: string;
    accent: string;
}

export function newCreationForm({
    components,
    paths,
    initialExtension,
    chosen,
}: CreationDefaults): CreationForm {
    return {
        extension: initialExtension,
        componentFolder: components[0] ?? '',
        component: creationName(
            chosen?.name || 'Welcome Card',
            components[0],
            paths,
            initialExtension,
        ),
        frame: chosen?.id ?? '',
        title: 'Open studio',
        description: 'Meet the makers and explore their work in progress.',
        accent: '#195349',
    };
}

export function restoreCreationForm(
    { component, title, description, accent, frame }: Creation,
    defaults: CreationDefaults,
    snapshotId: string,
): CreationForm {
    const folder = component.slice(0, component.lastIndexOf('/'));

    return {
        ...newCreationForm(defaults),
        extension: component.slice(-4),
        title,
        description,
        accent,
        frame: frame ? snapshotId : '',
        componentFolder: folder,
        component: component.slice(folder.length + 1, -4),
    };
}
