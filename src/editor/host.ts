import type { DropdownItem } from './controls';
import type { Component, InjectionKey, Ref } from 'vue';

export interface EditorHost {
    file: {
        id: string;
        name: string;
        project?: {
            connection: string;
            repository?: string | null;
            repository_id?: number | null;
            revision?: string | null;
            branch?: string | null;
        } | null;
    };
    store: Pick<Storage, 'getItem' | 'setItem'>;
    revision: Ref<number>;
    status: Ref<string>;
    error: Ref<string>;
    conflict?: Ref<boolean>;
    userId?: number;
    tools?: Component;
    review?: Component;
    actions?: () => DropdownItem[];
    retry: () => void;
    saveCopy: () => void;
    leave: () => void;
}

export const fileKey: InjectionKey<EditorHost> = Symbol('editorHost');
