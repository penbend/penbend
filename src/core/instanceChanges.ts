import type { Instance, PropValue } from './model';

// The suffix addresses a rendered row. Only the template id belongs in source edits.
export function templateId(id: string): string {
    return id.split('~', 1)[0];
}

// Draft insertions have no source revision. All other edits must agree before merging.
export function sameSourceRevision(sources: readonly Instance[]): boolean {
    let revision: string | undefined;

    for (const source of sources) {
        const ids = [...Object.keys(source.nested ?? {}), ...Object.keys(source.itemLabels ?? {})];

        for (const id of ids) {
            const template = templateId(id);

            if (/^n\d+(?:_\d+)?$/.test(template)) {
                continue;
            }

            const [, version] = template.split('_');

            if (! version || (revision && revision !== version)) {
                return false;
            }

            revision = version;
        }
    }

    return true;
}

export function editItemLabel(source: Instance, id: string, value: string): Instance {
    const itemLabels = { ...source.itemLabels };
    const label = value.trim();

    if (label) {
        itemLabels[id] = label;
    } else {
        delete itemLabels[id];
    }

    return { ...source, itemLabels: Object.keys(itemLabels).length ? itemLabels : undefined };
}

// A new revision of the source gives each layer a new id. Its label must follow.
export function moveItemLabels(source: Instance, newId: (id: string) => string | undefined): void {
    if (! source.itemLabels) {
        return;
    }

    source.itemLabels = Object.fromEntries(
        Object.entries(source.itemLabels).map(([id, label]) => {
            const template = templateId(id);

            return [(newId(template) ?? template) + id.slice(template.length), label];
        }),
    );
}

// The name of the file, or of the component that it exports by name.
export function fileLabel({ path, exportName }: Pick<Instance, 'path' | 'exportName'>): string {
    return exportName && exportName !== 'default' ? exportName : path.split('/').at(-1)!;
}

export function componentName({ path, exportName }: Pick<Instance, 'path' | 'exportName'>): string {
    const [name, folder] = path
        .replace(/\.\w+$/, '')
        .split('/')
        .reverse();

    if (exportName && exportName !== 'default') {
        return exportName;
    }

    return name === 'index' ? folder : name;
}

// A button without a text is an empty box. Start with the name of the component, as a person can
// then see it, select it and type another text.
export function startSource(
    source: Omit<Instance, 'values'>,
    entry?: { needsText?: boolean },
): Instance {
    return {
        ...source,
        values: {},
        ...(entry?.needsText ? { slots: { default: componentName(source) } } : {}),
    };
}

export function editSlot(source: Instance, name: string, value: string, initial: string): Instance {
    const slots = { ...source.slots };
    const text = value.trim();

    if (! text || text === initial) {
        delete slots[name];
    } else {
        slots[name] = text;
    }

    const next: Instance = { ...source, slots };

    if (! Object.keys(slots).length) {
        delete next.slots;
    }

    return next;
}

export function editInstance(
    source: Instance,
    target: string | undefined,
    changes: Record<string, PropValue | undefined>,
): Instance {
    const id = target && templateId(target);
    const edited = { ...(id ? source.nested?.[id] : source.values) };

    for (const [name, value] of Object.entries(changes)) {
        if (value === undefined) {
            delete edited[name];
        } else {
            edited[name] = value;
        }
    }

    if (! id) {
        return { ...source, values: edited };
    }

    const nested = { ...source.nested };

    if (Object.keys(edited).length) {
        nested[id] = edited;
    } else {
        delete nested[id];
    }

    return { ...source, nested };
}
