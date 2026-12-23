import type { DropdownItem } from './controls';
import type { Component, InjectionKey, Ref } from 'vue';

// An image to choose: a file in a project, or the name of an image in a design.
export interface Asset {
    path: string;
    url: string;
    project?: string;
}

// Each host decides where the images of a person go. The name of an image comes from its contents.
export interface ImageStore {
    add: (file: File) => Promise<string>;
    url: (image: string) => string;
    list: (project?: string) => Promise<Asset[]>;
    // Choose the folder of a project for new images.
    saveIn: (project: string, folder: string) => Promise<void>;
}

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
    // Without a place for images, the editor does not offer them.
    images?: ImageStore;
    tools?: Component;
    review?: Component;
    actions?: () => DropdownItem[];
    retry: () => void;
    saveCopy: () => void;
    leave: () => void;
}

export const fileKey: InjectionKey<EditorHost> = Symbol('editorHost');
