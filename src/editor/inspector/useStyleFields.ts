import type { StyleChanges } from './styleEdits';

export interface StyleEmits {
    edit: [changes: StyleChanges];
    preview: [changes?: StyleChanges];
    // Save a color as a token of the design, and use the token in the changes.
    create: [name: string, value: string, changes: StyleChanges];
}

interface Emit {
    (event: 'edit', changes: StyleChanges): void;
    (event: 'preview', changes?: StyleChanges): void;
    (event: 'create', name: string, value: string, changes: StyleChanges): void;
}

// Each field shows its value while it moves, and saves it at the end. The field only says how its
// value becomes a style.
export function useStyleFields(emit: Emit): {
    number: (write: (value: number) => StyleChanges) => {
        edit: (value: number) => void;
        preview: (value?: number) => void;
    };
    color: (write: (value: string) => StyleChanges) => {
        edit: (value: string) => void;
        preview: (value?: string) => void;
        create: (name: string, value: string) => void;
    };
} {
    function field<T>(write: (value: T) => StyleChanges): {
        edit: (value: T) => void;
        preview: (value?: T) => void;
    } {
        return {
            edit: (value) => emit('edit', write(value)),
            preview: (value) => emit('preview', value === undefined ? undefined : write(value)),
        };
    }

    return {
        number: field,
        color: (write) => ({
            ...field(write),
            create: (name, value) => emit('create', name, value, write('var(--' + name + ')')),
        }),
    };
}
