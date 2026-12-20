import type { Instance, PropValue } from './model';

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
    id: string | undefined,
    changes: Record<string, PropValue | undefined>,
): Instance {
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
