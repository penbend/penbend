import type { DropdownItem } from './design-system';
import type { Component, InjectionKey, Ref } from 'vue';


export type EditorHost = {
    file: { id: string; name: string; project?: {
        connection: string; repository?: string | null; repository_id?: number | null
        revision?: string | null; branch?: string | null
    } | null }
    store: Pick<Storage, 'getItem' | 'setItem'>
    revision: Ref<number>
    status: Ref<string>
    error: Ref<string>
    userId?: number
    tools?: Component
    review?: Component
    actions?: () => DropdownItem[]
    retry: () => void
    saveCopy: () => void
    leave: () => void
}
export const fileKey: InjectionKey<EditorHost> = Symbol('editorHost');
